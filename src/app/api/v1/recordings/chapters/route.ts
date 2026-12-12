import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { apiJson, apiOptions } from "@/lib/api";
import { extractYouTubeId } from "@/lib/streaming";

export const dynamic = "force-dynamic";

interface ParsedChapter {
  start_seconds: number;
  label: string;
}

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

const ROMAN_TO_NUM: Record<string, number> = {
  I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10, XI: 11, XII: 12,
};

function detectExplicitMovementNumber(label: string): number | null {
  const roman = label.match(/^([IVX]{1,4})[.)\s:\-–—]/);
  if (roman && ROMAN_TO_NUM[roman[1]]) return ROMAN_TO_NUM[roman[1]];
  const num = label.match(/^(\d{1,2})\s*[.)]\s*(?:satz|mvt|mov|[A-Za-zÀ-ÿ])/i);
  if (num) {
    const n = Number(num[1]);
    if (n >= 1 && n <= 24) return n;
  }
  return null;
}

function extractChaptersFromDescription(desc: string): ParsedChapter[] {
  const chapters: ParsedChapter[] = [];
  const seenSec = new Set<number>();

  for (const rawLine of desc.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.length > 240) continue;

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
    const bare = cleanedLabel.replace(/[()[\]]/g, "").trim();
    if (
      /^(auftritt|einlass|entrance|stage entrance|tuning|stimmung|intro|outro|applause|applaus|subscribe|credits|encore|zugabe)\b/i.test(
        bare
      ) &&
      !explicitNum
    ) {
      continue;
    }

    seenSec.add(sec);
    chapters.push({ start_seconds: sec, label: cleanedLabel });
  }

  chapters.sort((a, b) => a.start_seconds - b.start_seconds);
  return chapters;
}

export async function OPTIONS() {
  return apiOptions();
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      youtubeUrl?: string;
      recordingId?: number;
      expectedMovementsCount?: number;
    };

    const videoId = extractYouTubeId(body.youtubeUrl);
    if (!videoId) {
      return apiJson(
        { error: "Valid YouTube URL is required." },
        { status: 400, privateNoStore: true }
      );
    }

    const ytRes = await fetch(`https://www.youtube.com/watch?v=${videoId}`, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        "Accept-Language": "en-US,en;q=0.9",
      },
    });

    if (!ytRes.ok) {
      return apiJson(
        { error: "Could not load YouTube video metadata." },
        { status: 502, privateNoStore: true }
      );
    }

    const html = await ytRes.text();
    let chapters: ParsedChapter[] = [];

    // 1. Parse YouTube shortDescription
    const descMatch = html.match(/"shortDescription":"((?:\\.|[^"\\])*)"/);
    if (descMatch) {
      try {
        const desc = JSON.parse(`"${descMatch[1]}"`) as string;
        chapters = extractChaptersFromDescription(desc);
      } catch {
        // ignore JSON unescape issues
      }
    }

    // 2. Fallback: native chapterRenderer entries if description had <2 timestamps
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
            nativeChapters.push({ start_seconds: sec, label: title });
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

    const movementTimestamps: Record<string, number> = {};
    const limit =
      body.expectedMovementsCount && body.expectedMovementsCount > 0
        ? Math.min(chapters.length, body.expectedMovementsCount)
        : Math.min(chapters.length, 32);

    for (let i = 0; i < limit; i++) {
      movementTimestamps[String(i + 1)] = chapters[i].start_seconds;
    }

    // Optional: persist directly onto work_recordings if recordingId + admin JWT provided
    let persisted = false;
    if (
      body.recordingId &&
      Object.keys(movementTimestamps).length >= 2 &&
      req.headers.get("Authorization")?.startsWith("Bearer ")
    ) {
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
      const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
      if (supabaseUrl && supabaseKey) {
        const client = createClient<Database>(supabaseUrl, supabaseKey, {
          auth: { persistSession: false, autoRefreshToken: false },
          global: {
            headers: {
              Authorization: req.headers.get("Authorization")!,
            },
          },
        });
        const {
          data: { user },
        } = await client.auth.getUser();
        if (user?.app_metadata?.role === "admin") {
          const { error: upErr } = await client
            .from("work_recordings")
            .update({ movement_timestamps: movementTimestamps })
            .eq("id", body.recordingId);
          if (!upErr) persisted = true;
        }
      }
    }

    return apiJson(
      {
        videoId,
        chapters,
        movement_timestamps: movementTimestamps,
        persisted,
      },
      { status: 200, privateNoStore: true }
    );
  } catch (err) {
    return apiJson(
      {
        error:
          err instanceof Error ? err.message : "Failed to parse YouTube chapters.",
      },
      { status: 500, privateNoStore: true }
    );
  }
}
