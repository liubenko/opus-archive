import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { apiJson, apiOptions } from "@/lib/api";
import { CLEF_META, type PdfClefType } from "@/lib/pdf-pitch-recognition";

async function verifyAdminRequest(req: NextRequest): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return { ok: false, status: 401, error: "Admin authentication required for beta Vision OMR." };
  }
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
  if (!supabaseUrl || !supabaseKey) {
    return { ok: false, status: 500, error: "Supabase auth configuration missing." };
  }
  const client = createClient<Database>(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authHeader } },
  });
  const {
    data: { user },
    error,
  } = await client.auth.getUser();
  if (error || !user || user.app_metadata?.role !== "admin") {
    return { ok: false, status: 403, error: "Admin privileges required for beta Vision OMR." };
  }
  return { ok: true };
}

interface DetectedNoteHint {
  index: number;
  id: string;
  staffSlot: number;
  localPitch: string;
  kind?: string;
}

interface ReadPassageRequestBody {
  imageDataUrl?: string;
  defaultClef?: PdfClefType;
  keyFifths?: number;
  workTitle?: string | null;
  instrument?: string | null;
  detectedNotes?: DetectedNoteHint[];
}

interface AiNoteResult {
  index: number;
  id: string;
  isNote: boolean;
  pitch: string | null;
  midi: number | null;
  clef: PdfClefType;
  slurredFromPrev: boolean;
  tiedFromPrev: boolean;
}

interface WorkersAiBinding {
  run: (model: string, inputs: Record<string, unknown>) => Promise<unknown>;
}

const DIATONIC_LETTERS: readonly ("C" | "D" | "E" | "F" | "G" | "A" | "B")[] = [
  "C",
  "D",
  "E",
  "F",
  "G",
  "A",
  "B",
];
const DIATONIC_SEMITONES = [0, 2, 4, 5, 7, 9, 11];
const SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6];
const FLAT_ORDER = [6, 2, 5, 1, 4, 0, 3];

function keyAlterForStep(stepIdx: number, keyFifths: number): -1 | 0 | 1 {
  if (keyFifths > 0) {
    for (let i = 0; i < Math.min(7, keyFifths); i++) {
      if (SHARP_ORDER[i] === stepIdx) return 1;
    }
  } else if (keyFifths < 0) {
    for (let i = 0; i < Math.min(7, -keyFifths); i++) {
      if (FLAT_ORDER[i] === stepIdx) return -1;
    }
  }
  return 0;
}

function describeStaffSlot(slot: number): string {
  if (slot === 0) return "line 1 (bottom line)";
  if (slot === 1) return "space 1";
  if (slot === 2) return "line 2";
  if (slot === 3) return "space 2";
  if (slot === 4) return "line 3 (middle line)";
  if (slot === 5) return "space 3";
  if (slot === 6) return "line 4";
  if (slot === 7) return "space 4";
  if (slot === 8) return "line 5 (top line)";
  if (slot === 9) return "space above top line";
  if (slot > 9) return `${slot - 8} steps above top line`;
  if (slot === -1) return "space below bottom line";
  return `${Math.abs(slot)} steps below bottom line`;
}

function computeExactPitchFromSlot(
  staffSlot: number,
  clef: PdfClefType,
  keyFifths: number,
  accidental: "sharp" | "flat" | "natural" | "key"
): { pitch: string; midi: number } {
  const bottomDiatonic = CLEF_META[clef].bottomLineDiatonic;
  const diatonicIndex = bottomDiatonic + staffSlot;
  const octave = Math.floor(diatonicIndex / 7);
  const stepIdx = ((diatonicIndex % 7) + 7) % 7;
  const letter = DIATONIC_LETTERS[stepIdx];
  const keyAlt = keyAlterForStep(stepIdx, keyFifths);

  let alter: -1 | 0 | 1 = keyAlt;
  let showNatural = false;
  if (accidental === "sharp") alter = 1;
  else if (accidental === "flat") alter = -1;
  else if (accidental === "natural") {
    alter = 0;
    if (keyAlt !== 0) showNatural = true;
  }

  const midi = (octave + 1) * 12 + DIATONIC_SEMITONES[stepIdx] + alter;
  const sym = alter === 1 ? "♯" : alter === -1 ? "♭" : showNatural ? "♮" : "";
  return { pitch: `${letter}${sym}${octave}`, midi };
}

function extractJsonObject(text: string): Record<string, unknown> | null {
  const cleaned = text
    .replace(/```json\s*/gi, "")
    .replace(/```\s*/g, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function buildHybridVisionPrompt(body: ReadPassageRequestBody): string {
  const clef = body.defaultClef || "bass";
  const fifths = typeof body.keyFifths === "number" ? body.keyFifths : 0;
  const keyText =
    fifths === 0
      ? "0 sharps/flats"
      : fifths > 0
        ? `${fifths} sharps`
        : `${Math.abs(fifths)} flats`;
  const hints = (body.detectedNotes ?? [])
    .slice(0, 48)
    .map(
      (n) =>
        `#${n.index}: measured ${describeStaffSlot(n.staffSlot)} (slot=${n.staffSlot}, local=${n.localPitch})`
    )
    .join("\n");

  return [
    "You are an expert classical music engraver verifying a cropped orchestral score image.",
    body.workTitle ? `Work: ${body.workTitle}.` : "",
    body.instrument ? `Part: ${body.instrument}.` : "Part: Cello.",
    `Default context: ${clef} clef, key signature ${keyText}.`,
    "",
    "Our geometric detector ALREADY measured each candidate notehead's exact vertical staff-line slot (0=bottom line .. 8=top line) and drew numbered crimson marker circles (#1, #2, ...) on the image.",
    "Do NOT guess raw pitch strings from scratch. Instead, verify the visual musical context for each marker:",
    '1. "clef": overall active clef ("bass"|"tenor"|"alto"|"treble") visible in this crop (or default if no clef is printed).',
    '2. "keyFifths": integer -7..+7 matching the key signature (or default if not printed).',
    "3. For EACH marker #1..#N:",
    '   - "index": integer marker number',
    '   - "isNote": boolean — false ONLY if the red circle sits on a rest, text letter, fermata, dynamic, or clef instead of a real notehead.',
    '   - "clef": active clef at this marker ("bass"|"tenor"|"alto"|"treble") if it changed mid-staff, else omit.',
    '   - "accidental": "sharp" | "flat" | "natural" | "key" — use "sharp"/"flat"/"natural" if a printed accidental applies to this note (either immediately before it or carried from earlier in the same measure), otherwise "key".',
    '   - "slotAdjust": integer -1, 0, or 1 — keep 0 unless the measured staff line/space is clearly off by 1 half-step.',
    '   - "slurred": boolean — true if a printed curved slur connects the previous note into this note.',
    '   - "tied": boolean — true if a printed tie connects an identical pitch from the previous note.',
    "",
    "Markers:",
    hints,
    "",
    "Respond ONLY with valid compact JSON (no prose, no markdown):",
    '{"clef":"bass","keyFifths":-3,"notes":[{"index":1,"isNote":true,"accidental":"natural","slotAdjust":0,"slurred":false,"tied":false}]}',
  ]
    .filter(Boolean)
    .join("\n");
}

async function getCloudflareEnv(): Promise<Record<string, unknown>> {
  try {
    const modName = "cloudflare:workers";
    const mod = (await import(/* @vite-ignore */ modName)) as {
      env?: Record<string, unknown>;
    };
    return mod.env ?? {};
  } catch {
    return {};
  }
}

export async function OPTIONS() {
  return apiOptions();
}

export async function POST(req: NextRequest) {
  try {
    const auth = await verifyAdminRequest(req);
    if (!auth.ok) {
      return apiJson({ error: auth.error }, { status: auth.status, privateNoStore: true });
    }

    const body = (await req.json()) as ReadPassageRequestBody;
    const imageDataUrl = body.imageDataUrl?.trim() ?? "";
    const detectedNotes = Array.isArray(body.detectedNotes)
      ? body.detectedNotes.slice(0, 48)
      : [];

    if (!imageDataUrl.startsWith("data:image/")) {
      return apiJson(
        { error: "Missing or invalid imageDataUrl (expected data:image/png or image/jpeg)." },
        { status: 400 }
      );
    }
    if (imageDataUrl.length > 2_600_000) {
      return apiJson(
        { error: "Cropped passage image is too large. Select a smaller passage (1–2 staves)." },
        { status: 413 }
      );
    }
    if (detectedNotes.length === 0) {
      return apiJson(
        { error: "No candidate noteheads provided in this passage." },
        { status: 400 }
      );
    }

    const prompt = buildHybridVisionPrompt({ ...body, detectedNotes });
    const cfEnv = await getCloudflareEnv();

    const geminiKey =
      (typeof cfEnv.GEMINI_API_KEY === "string" && cfEnv.GEMINI_API_KEY) ||
      process.env.GEMINI_API_KEY ||
      null;

    let rawResponseText = "";
    let provider = "";
    let modelUsed = "";
    const providerErrors: string[] = [];

    if (geminiKey) {
      try {
        const mimeMatch = imageDataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
        if (mimeMatch) {
          const geminiRes = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                contents: [
                  {
                    parts: [
                      { text: prompt },
                      {
                        inline_data: {
                          mime_type: mimeMatch[1],
                          data: mimeMatch[2],
                        },
                      },
                    ],
                  },
                ],
                generationConfig: {
                  temperature: 0.05,
                  responseMimeType: "application/json",
                },
              }),
            }
          );
          if (geminiRes.ok) {
            const gj = (await geminiRes.json()) as {
              candidates?: Array<{
                content?: { parts?: Array<{ text?: string }> };
              }>;
            };
            rawResponseText =
              gj.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
            provider = "gemini";
            modelUsed = "gemini-2.5-flash";
          } else {
            providerErrors.push(`Gemini HTTP ${geminiRes.status}`);
          }
        }
      } catch (err) {
        providerErrors.push(
          `Gemini error: ${err instanceof Error ? err.message : "unknown"}`
        );
      }
    }

    const aiBinding = cfEnv.AI as WorkersAiBinding | undefined;
    if (!rawResponseText && aiBinding && typeof aiBinding.run === "function") {
      const visionModels = [
        "@cf/meta/llama-4-scout-17b-16e-instruct",
        "@cf/google/gemma-3-12b-it",
      ];

      for (const model of visionModels) {
        try {
          const res = (await aiBinding.run(model, {
            messages: [
              {
                role: "user",
                content: [
                  { type: "text", text: prompt },
                  {
                    type: "image_url",
                    image_url: { url: imageDataUrl },
                  },
                ],
              },
            ],
            max_tokens: 1400,
            temperature: 0.05,
          })) as {
            response?: string | Record<string, unknown>;
            choices?: Array<{ message?: { content?: string } }>;
          };

          const text =
            typeof res?.response === "string"
              ? res.response
              : res?.response && typeof res.response === "object"
                ? JSON.stringify(res.response)
                : res?.choices?.[0]?.message?.content ?? "";

          if (text && text.includes("{")) {
            rawResponseText = text;
            provider = "cloudflare-workers-ai";
            modelUsed = model;
            break;
          }
          providerErrors.push(`${model}: empty response`);
        } catch (err) {
          providerErrors.push(
            `${model}: ${err instanceof Error ? err.message : "failed"}`
          );
        }
      }
    }

    if (!rawResponseText) {
      return apiJson(
        {
          error:
            providerErrors.length > 0
              ? `AI Vision service unavailable (${providerErrors.join("; ")}).`
              : "AI Vision binding is not configured in this environment.",
        },
        { status: 503 }
      );
    }

    const parsed = extractJsonObject(rawResponseText);
    if (!parsed || !Array.isArray(parsed.notes)) {
      return apiJson(
        {
          error: "AI Vision returned an unexpected format. Try selecting a shorter 1-staff passage.",
          provider,
          model: modelUsed,
        },
        { status: 502 }
      );
    }

    const validClefs = new Set<PdfClefType>(["bass", "tenor", "alto", "treble"]);
    const baseClef: PdfClefType =
      typeof parsed.clef === "string" &&
      validClefs.has(parsed.clef.toLowerCase() as PdfClefType)
        ? (parsed.clef.toLowerCase() as PdfClefType)
        : body.defaultClef ?? "bass";
    const keyFifths =
      typeof parsed.keyFifths === "number" &&
      parsed.keyFifths >= -7 &&
      parsed.keyFifths <= 7
        ? Math.round(parsed.keyFifths)
        : body.keyFifths ?? 0;

    const byIndex = new Map<number, Record<string, unknown>>();
    for (const item of parsed.notes) {
      if (item && typeof item === "object") {
        const rec = item as Record<string, unknown>;
        const idx = Number(rec.index);
        if (Number.isFinite(idx)) byIndex.set(idx, rec);
      }
    }

    let runningClef: PdfClefType = baseClef;
    const normalizedNotes: AiNoteResult[] = detectedNotes.map((hint) => {
      const rec = byIndex.get(hint.index);
      const isNote = rec ? rec.isNote !== false : true;
      if (!isNote) {
        return {
          index: hint.index,
          id: hint.id,
          isNote: false,
          pitch: null,
          midi: null,
          clef: runningClef,
          slurredFromPrev: false,
          tiedFromPrev: false,
        };
      }

      if (
        rec &&
        typeof rec.clef === "string" &&
        validClefs.has(rec.clef.toLowerCase() as PdfClefType)
      ) {
        runningClef = rec.clef.toLowerCase() as PdfClefType;
      }

      const rawAcc =
        rec && typeof rec.accidental === "string"
          ? rec.accidental.toLowerCase()
          : "key";
      const acc: "sharp" | "flat" | "natural" | "key" =
        rawAcc === "sharp" || rawAcc === "flat" || rawAcc === "natural"
          ? rawAcc
          : "key";

      const rawAdj = rec ? Number(rec.slotAdjust ?? 0) : 0;
      const slotAdjust = Number.isFinite(rawAdj)
        ? Math.max(-1, Math.min(1, Math.round(rawAdj)))
        : 0;

      const finalSlot =
        (typeof hint.staffSlot === "number" ? hint.staffSlot : 0) + slotAdjust;
      const computed = computeExactPitchFromSlot(finalSlot, runningClef, keyFifths, acc);

      return {
        index: hint.index,
        id: hint.id,
        isNote: true,
        pitch: computed.pitch,
        midi: computed.midi,
        clef: runningClef,
        slurredFromPrev: Boolean(rec?.slurred ?? rec?.slurredFromPrev),
        tiedFromPrev: Boolean(rec?.tied ?? rec?.tiedFromPrev),
      };
    });

    return apiJson(
      {
        clef: baseClef,
        keyFifths,
        notes: normalizedNotes,
        provider,
        model: modelUsed,
      },
      { privateNoStore: true }
    );
  } catch (err) {
    return apiJson(
      {
        error:
          err instanceof Error
            ? err.message
            : "Unexpected error reading score passage.",
      },
      { status: 500 }
    );
  }
}

