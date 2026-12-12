import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { apiJson, apiOptions } from "@/lib/api";
import { extractYouTubeId } from "@/lib/streaming";

export const dynamic = "force-dynamic";

interface ParsedChapter {
  start_seconds: number;
  label: string;
  explicit_movement_number: number | null;
}

interface MovementHint {
  movement_number: number;
  label?: string | null;
  title: string;
}

interface WorkersAiBinding {
  run: (model: string, inputs: Record<string, unknown>) => Promise<unknown>;
}

const ROMAN_TO_NUM: Record<string, number> = {
  I: 1,
  II: 2,
  III: 3,
  IV: 4,
  V: 5,
  VI: 6,
  VII: 7,
  VIII: 8,
  IX: 9,
  X: 10,
  XI: 11,
  XII: 12,
};

function parseTimestampToken(raw: string): number | null {
  const parts = raw.split(":").map((n) => Number(n));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 3) {
    if (parts[1] >= 60 || parts[2] >= 60) return null;
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2) {
    if (parts[1] >= 60) return null;
    return parts[0] * 60 + parts[1];
  }
  return null;
}

function detectExplicitMovementNumber(label: string): number | null {
  const roman = label.match(/^([IVX]{1,4})[.)\s:\-–—]/);
  if (roman && ROMAN_TO_NUM[roman[1]]) {
    return ROMAN_TO_NUM[roman[1]];
  }
  const num = label.match(/^(\d{1,2})\s*[.)]\s*(?:satz|mvt|mov|[A-Za-zÀ-ÿ])/i);
  if (num) {
    const n = Number(num[1]);
    if (n >= 1 && n <= 24) return n;
  }
  return null;
}

function isNonMovementChapter(label: string): boolean {
  const clean = label.replace(/[()[\]]/g, "").trim();
  return /^(auftritt|einlass|entrance|stage entrance|tuning|stimmung|intro|outro|applause|applaus|credits|subscribe|encore|zugabe|verbeugung|bows)\b/i.test(
    clean
  );
}

function extractChaptersFromDescription(desc: string): ParsedChapter[] {
  const chapters: ParsedChapter[] = [];
  const seenSec = new Set<number>();

  for (const rawLine of desc.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.length > 240) continue;

    // Match timestamp anywhere (supports trailing dots, middle dots ∙, bullets •, parens, dashes)
    const tsMatch = line.match(
      /(?:^|[\s([\-–—∙•])((?:\d{1,2}:)?\d{1,2}:\d{2})(?:[\s)\]\-–—:|•∙.]|$)/
    );
    if (!tsMatch) continue;

    const sec = parseTimestampToken(tsMatch[1]);
    if (sec === null || seenSec.has(sec)) continue;

    const cleanedLabel = line
      .replace(tsMatch[1], "")
      .replace(/^[\s()[\]\-–—:|•∙]+/, "")
      .replace(/[\s()[\]\-–—:|•∙]+$/, "")
      .trim();

    if (!cleanedLabel) continue;
    const explicitNum = detectExplicitMovementNumber(cleanedLabel);
    if (isNonMovementChapter(cleanedLabel) && !explicitNum) continue;

    seenSec.add(sec);
    chapters.push({
      start_seconds: sec,
      label: cleanedLabel,
      explicit_movement_number: explicitNum,
    });
  }

  chapters.sort((a, b) => a.start_seconds - b.start_seconds);
  return chapters;
}

function mapChaptersDeterministically(
  chapters: ParsedChapter[],
  movements: MovementHint[]
): Record<string, number> {
  const out: Record<string, number> = {};
  const explicitCount = chapters.filter(
    (c) => c.explicit_movement_number !== null
  ).length;

  if (explicitCount >= 2) {
    for (const ch of chapters) {
      if (
        ch.explicit_movement_number !== null &&
        out[String(ch.explicit_movement_number)] === undefined
      ) {
        out[String(ch.explicit_movement_number)] = ch.start_seconds;
      }
    }
    return out;
  }

  const limit =
    movements.length > 0
      ? Math.min(chapters.length, movements.length)
      : Math.min(chapters.length, 24);
  for (let i = 0; i < limit; i++) {
    const movNum = movements[i]?.movement_number ?? i + 1;
    out[String(movNum)] = chapters[i].start_seconds;
  }
  return out;
}

async function getCloudflareAiBinding(): Promise<WorkersAiBinding | null> {
  try {
    const modName = "cloudflare:workers";
    const mod = (await import(/* @vite-ignore */ modName)) as {
      env?: Record<string, unknown>;
    };
    const ai = mod.env?.AI as WorkersAiBinding | undefined;
    return ai && typeof ai.run === "function" ? ai : null;
  } catch {
    return null;
  }
}

function normalizeForMatch(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function OPTIONS() {
  return apiOptions();
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      youtubeUrl?: string;
      workTitle?: string;
      composerName?: string | null;
      movements?: MovementHint[];
    };

    const videoId = extractYouTubeId(body.youtubeUrl);
    if (!videoId) {
      return apiJson(
        { error: "Please enter a valid YouTube video URL." },
        { status: 400, privateNoStore: true }
      );
    }

    // Fetch official YouTube oEmbed (always returns exact title + channel from datacenter IPs) + watch HTML in parallel
    const [oembedRes, ytRes] = await Promise.all([
      fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(
          `https://www.youtube.com/watch?v=${videoId}`
        )}&format=json`,
        {
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
          },
        }
      ).catch(() => null),
      fetch(`https://www.youtube.com/watch?v=${videoId}`, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
          "Accept-Language": "en-US,en;q=0.9",
        },
      }),
    ]);

    let oembedTitle = "";
    let oembedAuthor = "";
    if (oembedRes && oembedRes.ok) {
      const oj = (await oembedRes.json().catch(() => null)) as {
        title?: string;
        author_name?: string;
      } | null;
      oembedTitle = oj?.title?.trim() ?? "";
      oembedAuthor = oj?.author_name?.trim() ?? "";
    }

    const html = ytRes.ok ? await ytRes.text() : "";
    if (!html && !oembedTitle) {
      return apiJson(
        { error: "Could not load YouTube video metadata." },
        { status: 502, privateNoStore: true }
      );
    }

    // Extract title, description, lengthSeconds, channel author across YouTube HTML formats
    const titleTag = html.match(/<title>([\s\S]*?)<\/title>/i);
    const ogTitleTag = html.match(
      /<meta\s+property="og:title"\s+content="([^"]+)"/i
    );
    const htmlTitle = (ogTitleTag?.[1] || titleTag?.[1] || "")
      .replace(/\s*-\s*YouTube\s*$/i, "")
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .trim();
    const rawTitle = oembedTitle || htmlTitle;

    let description = "";
    const descPatterns = [
      /"shortDescription":"((?:\\.|[^"\\])*)"/,
      /"attributedDescriptionBodyText":\{"content":"((?:\\.|[^"\\])*)"/,
      /"attributedDescription":\{"content":"((?:\\.|[^"\\])*)"/,
    ];
    for (const rx of descPatterns) {
      const m = html.match(rx);
      if (m) {
        try {
          const decoded = JSON.parse(`"${m[1]}"`) as string;
          if (decoded.length > description.length) description = decoded;
        } catch {
          // ignore
        }
      }
    }
    if (!description) {
      const metaDesc = html.match(
        /<meta\s+name="description"\s+content="([^"]+)"/i
      );
      if (metaDesc) {
        description = metaDesc[1]
          .replace(/&amp;/g, "&")
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'");
      }
    }

    const lenMatch =
      html.match(/"lengthSeconds":"(\d+)"/) ||
      html.match(/"approxDurationMs":"(\d+)"/);
    const durationSeconds = lenMatch
      ? lenMatch[0].includes("approxDurationMs")
        ? Math.round(Number(lenMatch[1]) / 1000)
        : Number(lenMatch[1])
      : null;

    const authorMatch = html.match(/"author":"((?:\\.|[^"\\])*)"/);
    let htmlAuthor = "";
    if (authorMatch) {
      try {
        htmlAuthor = JSON.parse(`"${authorMatch[1]}"`) as string;
      } catch {
        htmlAuthor = "";
      }
    }
    const channelName = oembedAuthor || htmlAuthor;

    let chapters = extractChaptersFromDescription(description);
    if (chapters.length < 2) {
      const nativeRegex =
        /"chapterRenderer":\{"title":\{"simpleText":"((?:\\.|[^"\\])*)"\},"timeRangeStartMillis":(\d+)/g;
      const nativeChapters: ParsedChapter[] = [];
      let m: RegExpExecArray | null;
      while ((m = nativeRegex.exec(html)) !== null) {
        try {
          const title = JSON.parse(`"${m[1]}"`) as string;
          const sec = Math.floor(Number(m[2]) / 1000);
          if (Number.isFinite(sec) && sec >= 0) {
            const exp = detectExplicitMovementNumber(title);
            if (!isNonMovementChapter(title) || exp) {
              nativeChapters.push({
                start_seconds: sec,
                label: title,
                explicit_movement_number: exp,
              });
            }
          }
        } catch {
          // ignore
        }
      }
      if (nativeChapters.length >= 2) {
        chapters = nativeChapters.sort(
          (a, b) => a.start_seconds - b.start_seconds
        );
      }
    }

    const movements = Array.isArray(body.movements) ? body.movements : [];
    let movementTimestamps = mapChaptersDeterministically(chapters, movements);

    // Workers AI structured extraction for Soloists, Conductor, Orchestra, Year, Label, Notes, and Movement Mapping
    let soloists: string[] = [];
    let conductor: string | null = null;
    let orchestra: string | null = null;
    let performersText = rawTitle;
    let recordingYear: number | null = null;
    let label: string | null = null;
    let notes: string | null = null;

    const ai = await getCloudflareAiBinding();
    if (ai && (rawTitle || description)) {
      const movPrompt =
        movements.length > 0
          ? movements
              .map(
                (m) =>
                  `${m.movement_number}. ${m.label ? `${m.label} ` : ""}${m.title}`
              )
              .join("\n")
          : "None listed";

      const chPrompt =
        chapters.length > 0
          ? chapters
              .map((c) => `${c.start_seconds}s: ${c.label}`)
              .join("\n")
          : "None detected";

      const prompt = [
        "Extract structured classical recording metadata from this YouTube video for a classical music database.",
        body.composerName ? `Known Composer (from page): ${body.composerName}` : "",
        body.workTitle ? `Known Work (from page): ${body.workTitle}` : "",
        `YouTube Title: ${rawTitle}`,
        channelName ? `YouTube Channel: ${channelName}` : "",
        description ? `YouTube Description:\n${description.slice(0, 2200)}` : "",
        `\nWork Movements:\n${movPrompt}`,
        `\nParsed Video Chapters:\n${chPrompt}`,
        "",
        "Return ONLY valid compact JSON (no markdown, no explanation):",
        '{',
        '  "soloists": ["Soloist Full Name"],',
        '  "conductor": "Conductor Full Name or null",',
        '  "orchestra": "Orchestra or Ensemble Official Name or null",',
        '  "performers_text": "Clean concise billing (e.g. Hilary Hahn · Paavo Järvi · Frankfurt Radio Symphony Orchestra)",',
        '  "recording_year": 2014,',
        '  "label": "Record label or broadcast/hall if stated, else null",',
        '  "notes": "Short 1-line recording context (e.g. Live at Alte Oper Frankfurt), else null",',
        '  "movement_timestamps": {"1": 40, "2": 1450, "3": 1936}',
        '}',
        "Rules: Do NOT include the composer in soloists. Omit stage entrance/applause chapters from movement_timestamps. Use null if unknown.",
      ]
        .filter(Boolean)
        .join("\n");

      try {
        const raw = (await ai.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
          messages: [
            {
              role: "system",
              content:
                "You are a classical discography editor. Return strict JSON only. Never invent names or years not present in the source text.",
            },
            { role: "user", content: prompt },
          ],
          max_tokens: 800,
          temperature: 0.1,
        })) as {
          response?: unknown;
          choices?: Array<{ message?: { content?: string } }>;
        };

        const text =
          typeof raw?.response === "string"
            ? raw.response
            : typeof raw?.choices?.[0]?.message?.content === "string"
              ? raw.choices[0].message.content
              : typeof raw?.response === "object" && raw?.response !== null
                ? JSON.stringify(raw.response)
                : "";

        const match = text.match(/\{[\s\S]*\}/);
        if (match) {
          const parsed = JSON.parse(match[0]) as {
            soloists?: string[];
            conductor?: string | null;
            orchestra?: string | null;
            performers_text?: string | null;
            recording_year?: number | null;
            label?: string | null;
            notes?: string | null;
            movement_timestamps?: Record<string, number>;
          };

          if (Array.isArray(parsed.soloists)) {
            soloists = parsed.soloists
              .map((s) => String(s).trim())
              .filter(Boolean)
              .slice(0, 6);
          }
          if (typeof parsed.conductor === "string" && parsed.conductor.trim()) {
            conductor = parsed.conductor.trim();
          }
          if (typeof parsed.orchestra === "string" && parsed.orchestra.trim()) {
            orchestra = parsed.orchestra.trim();
          }
          if (
            typeof parsed.performers_text === "string" &&
            parsed.performers_text.trim()
          ) {
            performersText = parsed.performers_text.trim();
          }
          if (
            typeof parsed.recording_year === "number" &&
            parsed.recording_year >= 1900 &&
            parsed.recording_year <= 2035
          ) {
            recordingYear = Math.round(parsed.recording_year);
          }
          if (typeof parsed.label === "string" && parsed.label.trim()) {
            label = parsed.label.trim();
          }
          if (typeof parsed.notes === "string" && parsed.notes.trim()) {
            notes = parsed.notes.trim();
          }
          if (
            parsed.movement_timestamps &&
            typeof parsed.movement_timestamps === "object" &&
            Object.keys(parsed.movement_timestamps).length >= 2
          ) {
            const cleanTs: Record<string, number> = {};
            for (const [k, v] of Object.entries(parsed.movement_timestamps)) {
              if (
                /^\d+$/.test(k) &&
                typeof v === "number" &&
                Number.isFinite(v) &&
                v >= 0
              ) {
                cleanTs[k] = Math.floor(v);
              }
            }
            if (Object.keys(cleanTs).length >= 2) {
              movementTimestamps = cleanTs;
            }
          }
        }
      } catch {
        // Fallback to deterministic extraction below
      }
    }

    // Fallback year extraction from description if AI didn't catch it
    if (!recordingYear && description) {
      const yrMatch = description.match(/\b(19[3-9]\d|20[0-2]\d)\b/);
      if (yrMatch) recordingYear = Number(yrMatch[1]);
    }

    // Match extracted artists against World Stage `public.performers`
    const desiredArtists: {
      billing_role: "soloist" | "conductor" | "orchestra";
      extracted_name: string;
    }[] = [
      ...soloists.map((name) => ({
        billing_role: "soloist" as const,
        extracted_name: name,
      })),
      ...(conductor
        ? [{ billing_role: "conductor" as const, extracted_name: conductor }]
        : []),
      ...(orchestra
        ? [{ billing_role: "orchestra" as const, extracted_name: orchestra }]
        : []),
    ];

    let allPerformers: {
      id: number;
      slug: string;
      name: string;
      performer_type: string;
      instrument_or_role: string | null;
      avatar_url: string | null;
    }[] = [];

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
    const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
    if (supabaseUrl && supabaseKey && desiredArtists.length > 0) {
      const client = createClient<Database>(supabaseUrl, supabaseKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data } = await client
        .from("performers")
        .select("id, slug, name, performer_type, instrument_or_role, avatar_url")
        .limit(500);
      allPerformers = data ?? [];
    }

    const matchedPerformers = desiredArtists.map((item) => {
      const targetNorm = normalizeForMatch(item.extracted_name);
      const found =
        allPerformers.find((p) => normalizeForMatch(p.name) === targetNorm) ??
        allPerformers.find((p) => {
          const pn = normalizeForMatch(p.name);
          return (
            pn.length >= 5 &&
            targetNorm.length >= 5 &&
            (pn.includes(targetNorm) || targetNorm.includes(pn))
          );
        }) ??
        null;

      return {
        billing_role: item.billing_role,
        extracted_name: item.extracted_name,
        performer: found,
      };
    });

    return apiJson(
      {
        videoId,
        thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        rawTitle,
        channelName,
        performers_text: performersText,
        soloists,
        conductor,
        orchestra,
        recording_year: recordingYear,
        duration_seconds: durationSeconds,
        label,
        notes,
        chapters,
        movement_timestamps: movementTimestamps,
        matchedPerformers,
      },
      { status: 200, privateNoStore: true }
    );
  } catch (err) {
    return apiJson(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to inspect YouTube video.",
      },
      { status: 500, privateNoStore: true }
    );
  }
}
