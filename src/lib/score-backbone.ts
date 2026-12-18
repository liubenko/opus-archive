import type { ScoreFile } from "@/types/database";

// ============================================================
// Shared Score Overlay & Fingerprinting Schemas
// ============================================================

export type ScoreKind =
  | "full_score"
  | "part"
  | "vocal_score"
  | "piano_reduction"
  | "study_score"
  | "arrangement"
  | "other";

export type ScoreLayerType =
  | "bowings"
  | "fingerings"
  | "dynamics"
  | "cuts"
  | "analysis"
  | "freehand"
  | "mixed";

export type ScoreVisibility = "private" | "unlisted" | "ensemble" | "public";

export type OverlayMarkType =
  | "down_bow"
  | "up_bow"
  | "fingering"
  | "thumb"
  | "string"
  | "string_span"
  | "shift"
  | "slur"
  | "dynamic"
  | "crescendo"
  | "decrescendo"
  | "accidental"
  | "breath"
  | "fermata"
  | "eyeglasses"
  | "harmonic"
  | "pizz"
  | "arco"
  | "cut"
  | "cut_box"
  | "whiteout"
  | "pencil"
  | "rehearsal"
  | "text"
  | "comment"
  | "line"
  | "arrow";

/** Marks that are on the page; what a photo layer keeps for its history doesn't count */
export const countMarks = (marks: unknown[]): number =>
  marks.filter((m) => {
    const o = m as Partial<OverlayMark> | null;
    return !o?.erasedOn && !o?.leftOut && !o?.gone;
  }).length;
export const countStrokes = (strokes: unknown[]): number => strokes.filter((s) => !(s as Partial<OverlayStroke> | null)?.gone).length;

/** A bow sign (its centre) or a slur (both ends and its curve), as read from handwriting */
export interface PrintedSign {
  type: "down_bow" | "up_bow" | "slur";
  x: number;
  y: number;
  x2?: number;
  y2?: number;
  curveHeight?: number;
  /** How the reader had adjusted the printed sign, kept while it is shown as pencil */
  curveShift?: number;
  scale?: number;
  anchorY?: number;
  anchorY2?: number;
  anchorOffset?: number;
}

/** The handwriting a printed sign was made from: its box, outline and colour */
export interface WrittenInk {
  x: number;
  y: number;
  x2: number;
  y2: number;
  mask: string;
  color?: string;
}

/**
 * Structured musical marking in normalized 0..1 page coordinates.
 */
export interface OverlayMark {
  id: string;
  type: OverlayMarkType;
  /** Normalized X coordinate (0..1 relative to CropBox or InkBox) */
  x: number;
  /** Normalized Y coordinate (0..1 relative to CropBox or InkBox) */
  y: number;
  /** Optional end point for slurs, hairpins, cuts, lines, arrows */
  x2?: number;
  y2?: number;
  /** Text payload (e.g. "1", "4", "sul G", "ff", "VI-DE", rehearsal "A", note) */
  text?: string;
  /** Optional bar/measure reference for semantic navigation */
  measure?: number;
  color?: string;
  /** Relative scale multiplier (0.5..2.5) */
  scale?: number;
  /** Slur curvature height in normalized page units (negative = arch above, positive = below) */
  curveHeight?: number;
  /** Slur horizontal apex shift (-0.45..+0.45, 0 = centered) */
  curveShift?: number;
  /** Optional snapped notehead centers & half-offset so flipping a slur above/below moves endpoints to top/bottom of noteheads */
  anchorY?: number;
  anchorY2?: number;
  anchorOffset?: number;
  /** Whiteout: outline of the covered ink; pencil: outline of the handwriting. SVG path data, in thousandths of the box (whiteout without it = whole box) */
  mask?: string;
  /** Whiteout only: staff-line pieces drawn back over the mask, their thickness (of page width) and colour */
  lines?: string;
  lineWidth?: number;
  lineColor?: string;
  /** From a photo of the paper part: when that photo was taken (ISO time; older marks have YYYY-MM-DD) */
  takenOn?: string;
  /** Kept for the history only, not part of the page any more: the photo in which it was gone (always `pencil`) */
  erasedOn?: string;
  /** The reader said this is not a marking (a stamp, a crease), so later photos leave it out too (always `pencil`) */
  leftOut?: boolean;
  /** When it got into the app: written there, or with its photo (ISO time). Set when the page is stored */
  since?: string;
  /** When it became what it is now in the app. What it was before is kept as a mark of its own, `gone` at that time */
  changedOn?: string;
  /** Kept for the history only: when it was removed or changed in the app, or the photo without it arrived */
  gone?: string;
  /** Pencil that was recognised as a sign, so it can be shown as a printed one */
  printed?: PrintedSign;
  /** Erased pencil that was shown as its printed sign */
  wasPrinted?: boolean;
  /** Printed sign that stands for handwriting: the handwriting itself, kept but not drawn */
  written?: WrittenInk;
  /** Optional Opus Archive music_terms slug for interactive definitions */
  termSlug?: string;
}

/**
 * Freehand Apple Pencil / stylus ink or highlighter stroke in normalized 0..1 page coordinates.
 */
export interface OverlayStroke {
  id: string;
  tool: "pen" | "highlighter";
  color: string;
  /** Normalized stroke width relative to page width (e.g. 0.0025 for fine pencil) */
  width: number;
  opacity?: number;
  /** Polyline/pressure points: [x, y] or [x, y, pressure (0..1)] */
  points: ([number, number] | [number, number, number])[];
  /** When it was drawn and, kept for the history only, removed (ISO time). Set when the page is stored */
  since?: string;
  gone?: string;
}

export interface PageFingerprint {
  /** 1-based page number in the PDF */
  page: number;
  /** 16-char lowercase hex 64-bit perceptual ink hash (dHash/aHash) */
  dhash: string;
  /** Optional PDF CropBox dimensions in points */
  width_pt?: number;
  height_pt?: number;
  /** Optional normalized ink bounding box [x0, y0, x1, y1] in 0..1 */
  ink_box?: [number, number, number, number];
}

export interface PageAlignmentMapping {
  clientPage: number;
  canonicalPage: number;
  hammingDistance: number;
  transform?: {
    scaleX: number;
    scaleY: number;
    offsetX: number;
    offsetY: number;
  };
}

export interface ScoreMatchResult {
  score_file: ScoreFile;
  tier: "exact_id" | "exact_sha256" | "page_fingerprint" | "metadata_fuzzy";
  confidence: number;
  needs_alignment: boolean;
  page_offset: number | null;
  page_mapping: PageAlignmentMapping[];
  matched_pages: number;
}

// ============================================================
// Multi-Part IMSLP Wikitext Parser
// ============================================================

export interface ParsedImslpFile {
  blockIndex: number;
  fileIndex: number;
  scoreKind: ScoreKind;
  sectionHeading: string;
  partName: string;
  instrumentGroup: string;
  fileName: string;
  imslpFileId: string | null;
  imslpPageUrl: string;
  publisher: string | null;
  editor: string | null;
  plateNumber: string | null;
  editionYear: number | null;
  copyright: string | null;
  imageType: string | null;
  thumbUrl?: string | null;
  fileSizeBytes?: number | null;
}

export interface ParsedImslpBlock {
  blockIndex: number;
  scoreKind: ScoreKind;
  sectionHeading: string;
  description: string;
  publisher: string | null;
  editor: string | null;
  plateNumber: string | null;
  editionYear: number | null;
  copyright: string | null;
  imageType: string | null;
  fileName: string | null;
  imslpId: string | null;
  url: string;
  thumbUrl?: string | null;
  fileSizeBytes?: number | null;
  partCount: number;
  files: ParsedImslpFile[];
}

function cleanWikiValue(raw: string): string {
  let out = raw
    .replace(/\{\{flat\}\}/gi, "♭")
    .replace(/\{\{sharp\}\}/gi, "♯")
    .replace(/\{\{natural\}\}/gi, "♮")
    .replace(/\{\{FE\}\}/gi, "First Edition")
    .replace(
      /\{\{(?:LinkEd|LinkCopy|LinkArr|LinkName)\|([^|}]*)\|([^|}]*)[^}]*\}\}/gi,
      (_m, first, last) => `${first} ${last}`.trim()
    )
    .replace(/\{\{P\|([^}]+)\}\}/gi, (_m, inner: string) => {
      const f = inner.split("|").map((s) => s.trim());
      const pub = f[0] || "";
      const loc = f[2] || "";
      const yrSrc = f[3] || f[4] || "";
      const yrMatch = yrSrc.match(/\b(1[6-9]\d{2}|20[0-2]\d)\b/);
      const yr = yrMatch ? yrMatch[1] : "";
      return [pub, loc, yr].filter(Boolean).join(", ");
    })
    .replace(
      /\{\{BachComplete\|[^|}]*\|(\d{4})[^}]*\}\}/gi,
      "Bach-Gesellschaft Ausgabe ($1)"
    )
    .replace(/\{\{Mss\|[^}]*\}\}/gi, "Historical Manuscript")
    .replace(/\[mailto:[^\]]+\]/gi, " ")
    .replace(/\[https?:\/\/[^\s\]]+\s+([^\]]+)\]/gi, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/\[\[(?:[^|\]]+\|)?([^\]]+)\]\]/g, "$1");

  // Iteratively strip any remaining nested {{...}} templates
  for (let pass = 0; pass < 3; pass++) {
    const next = out.replace(/\{\{[^{}]*\}\}/g, " ");
    if (next === out) break;
    out = next;
  }

  return out
    .replace(/'''?/g, "")
    .replace(/\{\{|\}\}|\[\[|\]\]/g, " ")
    .replace(/\|+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/[:;,\-\s]+$/g, "")
    .trim();
}

function extractPlateAndYear(rawPublisher: string | null): {
  plateNumber: string | null;
  editionYear: number | null;
} {
  if (!rawPublisher) return { plateNumber: null, editionYear: null };

  // Template {{P|Publisher|?|Location|DateLabel|Year|?|PlateNumber|...}}
  const pMatch = rawPublisher.match(/\{\{P\|([^}]+)\}\}/i);
  let plateNumber: string | null = null;
  let editionYear: number | null = null;

  if (pMatch) {
    const fields = pMatch[1].split("|").map((s) => s.trim());
    const yrCandidate = fields[4] || fields[3] || "";
    const yrMatch = yrCandidate.match(/\b(1[6-9]\d{2}|20[0-2]\d)\b/);
    if (yrMatch) editionYear = Number(yrMatch[1]);
    const plateCandidate = cleanWikiValue(fields[6] || fields[5] || "");
    if (plateCandidate && !/^(?:1[6-9]\d{2}|20[0-2]\d)$/.test(plateCandidate)) {
      plateNumber = plateCandidate.slice(0, 60);
    }
  } else {
    const yrMatch = rawPublisher.match(/\b(1[6-9]\d{2}|20[0-2]\d)\b/);
    if (yrMatch) editionYear = Number(yrMatch[1]);
    const plMatch = rawPublisher.match(/\bPlate\s+([A-Za-z0-9.\-/\s]{2,32})/i);
    if (plMatch) {
      const cleaned = cleanWikiValue(plMatch[1]);
      if (cleaned) plateNumber = cleaned.slice(0, 60);
    }
  }

  return { plateNumber, editionYear };
}

export function classifyScoreKind(heading: string, description: string): ScoreKind {
  const h = `${heading} ${description}`.toLowerCase();
  if (/\b(?:parts?|stimmen|parties)\b/.test(h) && !/\bscore\s+and\s+parts\b/.test(h)) {
    return "part";
  }
  if (/\bvocal\s+score|klavierauszug|piano[\s-]vocal\b/.test(h)) {
    return "vocal_score";
  }
  if (/\bpiano\s+reduction|reduction\b/.test(h)) {
    return "piano_reduction";
  }
  if (/\bstudy\s+score|pocket\s+score|miniature\s+score\b/.test(h)) {
    return "study_score";
  }
  if (/\barrangement|transcription\b/.test(h)) {
    return "arrangement";
  }
  if (/\bcomplete\s+score|full\s+score|orchestral\s+score|partitur|score\b/.test(h)) {
    return "full_score";
  }
  return "other";
}

export function classifyInstrumentGroup(partName: string, scoreKind: ScoreKind): string {
  if (scoreKind === "full_score" || scoreKind === "study_score") {
    if (!partName || /\b(?:complete|full|score|partitur)\b/i.test(partName)) {
      return "full_score";
    }
  }
  // "Bass Clarinet", "Alto Trombone" and "Bass Clef" are not string parts
  const s = partName
    .toLowerCase()
    .replace(/\b(?:contrabass|bass|alto|tenor)\s+(clarinet|trombone|flute|oboe|tuba|horn|trumpet|saxophone|drum|clef)/g, "$1");
  if (/\b(?:violoncello|cello|cellos|vc\b|violoncelle)\b/.test(s)) return "cello";
  if (/\b(?:violin|violins|violon|violine|vn\b|vl\b)\b/.test(s)) return "violin";
  if (/\b(?:viola|violas|alto|bratsche|va\b)\b/.test(s)) return "viola";
  if (/\b(?:double\s+bass|contrabass|kontrabass|bass(?:es)?\b|db\b|cb\b)\b/.test(s)) return "double_bass";
  if (/\b(?:piano|klavier|pianoforte|pf\b)\b/.test(s)) return "piano";
  if (/\b(?:piccolo|flute|flutes|flöte|flûte|fl\b)\b/.test(s)) return "flute";
  if (/\b(?:oboe|oboes|hautbois|cor\s+anglais|english\s+horn|ob\b)\b/.test(s)) return "oboe";
  if (/\b(?:clarinet|clarinets|klarinette|clarinette|cl\b)\b/.test(s)) return "clarinet";
  if (/\b(?:bassoon|bassoons|contrabassoon|fagott|basson|bn\b)\b/.test(s)) return "bassoon";
  if (/\b(?:horn|horns|cor\b|waldhorn|hn\b)\b/.test(s)) return "horn";
  if (/\b(?:trumpet|trumpets|trompete|trompette|tpt\b)\b/.test(s)) return "trumpet";
  if (/\b(?:trombone|trombones|posaune|tbn\b)\b/.test(s)) return "trombone";
  if (/\b(?:tuba)\b/.test(s)) return "tuba";
  if (/\b(?:timpani|timbales|pauken|percussion|timp\b)\b/.test(s)) return "percussion";
  if (/\b(?:harp|harfe|harpe)\b/.test(s)) return "harp";
  if (/\b(?:organ|orgel|orgue)\b/.test(s)) return "organ";
  if (/\b(?:guitar|gitarre)\b/.test(s)) return "guitar";
  if (/\b(?:voice|soprano|alto|tenor|baritone|vocal|choir|chorus)\b/.test(s)) return "voice";
  if (/\b(?:complete|full)\s+score\b/.test(s)) return "full_score";
  return "other";
}

export function buildImslpFileUrl(fileName: string | null, imslpId: string | null, fallbackUrl: string): string {
  if (fileName) {
    return `https://imslp.org/wiki/File:${encodeURIComponent(fileName.replace(/ /g, "_"))}`;
  }
  if (imslpId) {
    const digits = imslpId.replace(/\D/g, "");
    if (digits) return `https://imslp.org/wiki/Special:ImagefromIndex/${digits}`;
  }
  return fallbackUrl;
}

/**
 * Extracts all brace-balanced {{#fte:imslpfile ... }} blocks along with the nearest
 * preceding MediaWiki heading (===Complete Score===, ===Parts===, etc.).
 */
function extractImslpBlocksWithHeadings(
  wikitext: string,
  maxBlocks = 30
): { heading: string; body: string }[] {
  const results: { heading: string; body: string }[] = [];
  const marker = "{{#fte:imslpfile";
  let cursor = 0;

  // Pre-index all MediaWiki section headings (== ... ==, === ... ===, ==== ... ====)
  const headingRegex = /^(={2,5})\s*([^=\r\n]+?)\s*\1\s*$/gm;
  const headings: { pos: number; level: number; text: string }[] = [];
  let hm: RegExpExecArray | null;
  while ((hm = headingRegex.exec(wikitext)) !== null) {
    headings.push({
      pos: hm.index,
      level: hm[1].length,
      text: hm[2].trim(),
    });
  }

  function getHeadingAt(pos: number): string {
    let h3 = "";
    let h4 = "";
    for (const h of headings) {
      if (h.pos > pos) break;
      if (h.level === 3) {
        h3 = h.text;
        h4 = "";
      } else if (h.level === 4) {
        h4 = h.text;
      } else if (h.level === 2) {
        h3 = "";
        h4 = "";
      }
    }
    return [h3, h4].filter(Boolean).join(" · ") || "Scores";
  }

  while (results.length < maxBlocks) {
    const start = wikitext.indexOf(marker, cursor);
    if (start === -1) break;

    let depth = 0;
    let i = start;
    while (i < wikitext.length - 1) {
      if (wikitext[i] === "{" && wikitext[i + 1] === "{") {
        depth++;
        i += 2;
      } else if (wikitext[i] === "}" && wikitext[i + 1] === "}") {
        depth--;
        i += 2;
        if (depth === 0) {
          results.push({
            heading: getHeadingAt(start),
            body: wikitext.slice(start + marker.length, i - 2),
          });
          break;
        }
      } else {
        i++;
      }
    }
    cursor = i > start ? i : start + marker.length;
  }

  return results;
}

export function parseImslpWikitext(
  wikitext: string,
  pageUrl: string
): { blocks: ParsedImslpBlock[]; allFiles: ParsedImslpFile[] } {
  const rawBlocks = extractImslpBlocksWithHeadings(wikitext, 30);
  const blocks: ParsedImslpBlock[] = [];
  const allFiles: ParsedImslpFile[] = [];

  for (let blockIdx = 0; blockIdx < rawBlocks.length; blockIdx++) {
    const { heading, body } = rawBlocks[blockIdx];

    const getRaw = (key: string): string | null => {
      const m = body.match(new RegExp(`^\\|[ \\t]*${key}[ \\t]*=[ \\t]*([^\\r\\n]*)`, "im"));
      return m ? m[1].trim() : null;
    };

    const getClean = (key: string): string | null => {
      const raw = getRaw(key);
      if (!raw) return null;
      const cleaned = cleanWikiValue(raw);
      if (!cleaned || cleaned.startsWith("|") || cleaned.includes("=")) return null;
      return cleaned;
    };

    const rawPublisher = getRaw("Publisher Information") || getRaw("Publisher") || getRaw("Reprint");
    const { plateNumber, editionYear } = extractPlateAndYear(rawPublisher);
    const publisher = getClean("Publisher Information") || getClean("Publisher") || getClean("Reprint");
    const editor = getClean("Editor");
    const copyright = getClean("Copyright");
    const imageType = getClean("Image Type");

    // Extract ALL numbered File Name N / File Description N pairs inside this block!
    const fileNames = new Map<number, string>();
    const fileDescs = new Map<number, string>();
    const fileImslpIds = new Map<number, string>();

    const fileNameRegex = /^\|\s*File Name(?:\s+(\d+))?\s*=\s*([^\r\n]+)/gim;
    let fnm: RegExpExecArray | null;
    while ((fnm = fileNameRegex.exec(body)) !== null) {
      const idx = fnm[1] ? Number(fnm[1]) : 1;
      const val = fnm[2].trim();
      if (
        val &&
        !val.startsWith("|") &&
        !/\.(?:mp3|ogg|flac|wav|m4a|mid|midi|zip|sib|mus|mscz|xml|mxl)$/i.test(val)
      ) {
        fileNames.set(idx, val);
        const embeddedId = val.match(/IMSLP\d{4,}/i);
        if (embeddedId) fileImslpIds.set(idx, embeddedId[0].toUpperCase());
      }
    }

    const fileDescRegex = /^\|\s*File Description(?:\s+(\d+))?\s*=\s*([^\r\n]+)/gim;
    let fdm: RegExpExecArray | null;
    while ((fdm = fileDescRegex.exec(body)) !== null) {
      const idx = fdm[1] ? Number(fdm[1]) : 1;
      const val = cleanWikiValue(fdm[2]);
      if (val && !val.startsWith("|")) {
        fileDescs.set(idx, val);
      }
    }

    const blockImslpMatch = body.match(/IMSLP\d{4,}/i);
    const blockImslpId = blockImslpMatch ? blockImslpMatch[0].toUpperCase() : null;

    const sortedIndices = Array.from(fileNames.keys()).sort((a, b) => a - b);
    if (sortedIndices.length === 0 && !publisher && !editor) continue;

    const firstDesc = fileDescs.get(sortedIndices[0] ?? 1) || "Complete Score";
    const blockScoreKind = classifyScoreKind(heading, firstDesc);
    const blockFiles: ParsedImslpFile[] = [];

    for (const idx of sortedIndices) {
      const fName = fileNames.get(idx)!;
      const fDesc = fileDescs.get(idx) || (sortedIndices.length > 1 ? `Part ${idx}` : firstDesc);
      const partKind =
        sortedIndices.length > 1 && blockScoreKind === "other"
          ? "part"
          : classifyScoreKind(heading, fDesc);
      const imslpId =
        fileImslpIds.get(idx) ?? (sortedIndices.length === 1 ? blockImslpId : null);

      const parsedFile: ParsedImslpFile = {
        blockIndex: blockIdx,
        fileIndex: idx,
        scoreKind: partKind,
        sectionHeading: heading,
        partName: fDesc.slice(0, 120),
        instrumentGroup: classifyInstrumentGroup(fDesc, partKind),
        fileName: fName.slice(0, 220),
        imslpFileId: imslpId,
        imslpPageUrl: buildImslpFileUrl(fName, imslpId, pageUrl),
        publisher: publisher ? publisher.slice(0, 140) : null,
        editor: editor ? editor.slice(0, 100) : null,
        plateNumber,
        editionYear,
        copyright: copyright ? copyright.slice(0, 80) : null,
        imageType: imageType ? imageType.slice(0, 60) : null,
      };
      blockFiles.push(parsedFile);
      allFiles.push(parsedFile);
    }

    const primaryFile = blockFiles[0] ?? null;
    const summaryLabel =
      blockFiles.length > 1
        ? `${heading} (${blockFiles.length} parts)`
        : [firstDesc, imageType].filter(Boolean).join(" · ");

    blocks.push({
      blockIndex: blockIdx,
      scoreKind: blockScoreKind,
      sectionHeading: heading,
      description: summaryLabel.slice(0, 140),
      publisher: publisher ? publisher.slice(0, 140) : null,
      editor: editor ? editor.slice(0, 100) : null,
      plateNumber,
      editionYear,
      copyright: copyright ? copyright.slice(0, 80) : null,
      imageType: imageType ? imageType.slice(0, 60) : null,
      fileName: primaryFile?.fileName ?? null,
      imslpId: primaryFile?.imslpFileId ?? blockImslpId,
      url: primaryFile?.imslpPageUrl ?? buildImslpFileUrl(null, blockImslpId, pageUrl),
      partCount: blockFiles.length,
      files: blockFiles,
    });
  }

  return { blocks, allFiles };
}

/**
 * Batch-fetches official IMSLP first-page PNG thumbnail URLs (`cdn.imslp.org/images/thumb/...`)
 * via MediaWiki's public `imageinfo` API (up to 45 files per call, no PDF download needed).
 */
export async function fetchImslpThumbnails(
  fileNames: string[],
  width = 380
): Promise<Map<string, { thumbUrl: string | null; fileSizeBytes: number | null }>> {
  const result = new Map<string, { thumbUrl: string | null; fileSizeBytes: number | null }>();
  const unique = Array.from(
    new Set(fileNames.map((f) => f.trim()).filter(Boolean))
  ).slice(0, 90);
  if (unique.length === 0) return result;

  const normalizeKey = (raw: string) =>
    raw
      .replace(/^File:/i, "")
      .replace(/_/g, " ")
      .trim()
      .toLowerCase();

  for (let start = 0; start < unique.length; start += 45) {
    const batch = unique.slice(start, start + 45);
    const titles = batch
      .map((f) => `File:${f.replace(/^File:/i, "").replace(/ /g, "_")}`)
      .join("|");

    try {
      const url = new URL("https://imslp.org/api.php");
      url.searchParams.set("action", "query");
      url.searchParams.set("prop", "imageinfo");
      url.searchParams.set("iiprop", "url|size");
      url.searchParams.set("iiurlwidth", String(width));
      url.searchParams.set("format", "json");
      url.searchParams.set("titles", titles);

      const res = await fetch(url.toString(), {
        headers: {
          "User-Agent":
            "OpusArchive/1.0 (https://opus-archive.mykolaliubenko.workers.dev; classical music catalog)",
        },
      });
      if (!res.ok) continue;

      const data = (await res.json()) as {
        query?: {
          pages?: Record<
            string,
            {
              title?: string;
              imageinfo?: Array<{
                thumburl?: string;
                size?: number;
              }>;
            }
          >;
        };
      };

      const pages = data.query?.pages ? Object.values(data.query.pages) : [];
      for (const page of pages) {
        if (!page.title) continue;
        const info = page.imageinfo?.[0];
        if (!info) continue;
        let thumbUrl: string | null = info.thumburl ?? null;
        if (thumbUrl && thumbUrl.startsWith("//")) {
          thumbUrl = `https:${thumbUrl}`;
        }
        const fileSizeBytes = typeof info.size === "number" ? info.size : null;
        result.set(normalizeKey(page.title), { thumbUrl, fileSizeBytes });
      }
    } catch {
      // Non-fatal: editions still render cleanly without thumbnails
    }
  }

  return result;
}

export async function fetchAndParseImslpCatalog(
  imslpUrl: string,
  options?: { includeThumbnails?: boolean }
): Promise<{
  pageTitle: string;
  blocks: ParsedImslpBlock[];
  allFiles: ParsedImslpFile[];
}> {
  const rawTitle = imslpUrl.slice("https://imslp.org/wiki/".length);
  let pageTitle = rawTitle;
  try {
    pageTitle = decodeURIComponent(rawTitle).replace(/_/g, " ");
  } catch {
    pageTitle = rawTitle.replace(/_/g, " ");
  }

  const apiUrl = new URL("https://imslp.org/api.php");
  apiUrl.searchParams.set("action", "query");
  apiUrl.searchParams.set("prop", "revisions");
  apiUrl.searchParams.set("rvprop", "content");
  apiUrl.searchParams.set("format", "json");
  apiUrl.searchParams.set("redirects", "1");
  apiUrl.searchParams.set("titles", pageTitle);

  const res = await fetch(apiUrl.toString(), {
    headers: {
      "User-Agent":
        "OpusArchive/1.0 (https://opus-archive.mykolaliubenko.workers.dev; classical music catalog)",
    },
  });

  if (!res.ok) {
    return { pageTitle, blocks: [], allFiles: [] };
  }

  const data = (await res.json()) as {
    query?: {
      pages?: Record<string, { revisions?: Array<{ "*"?: string }> }>;
    };
  };

  const pages = data.query?.pages ? Object.values(data.query.pages) : [];
  const wikitext = pages[0]?.revisions?.[0]?.["*"] ?? "";
  if (!wikitext) {
    return { pageTitle, blocks: [], allFiles: [] };
  }

  const { blocks, allFiles } = parseImslpWikitext(wikitext, imslpUrl);

  if (options?.includeThumbnails !== false && blocks.length > 0) {
    const primaryNames = blocks
      .map((b) => b.fileName)
      .filter((f): f is string => Boolean(f));
    const thumbMap = await fetchImslpThumbnails(primaryNames, 380);
    const norm = (s: string) => s.replace(/^File:/i, "").replace(/_/g, " ").trim().toLowerCase();

    for (const block of blocks) {
      if (block.fileName) {
        const hit = thumbMap.get(norm(block.fileName));
        if (hit) {
          block.thumbUrl = hit.thumbUrl;
          block.fileSizeBytes = hit.fileSizeBytes;
        }
      }
      for (const f of block.files) {
        const hit = thumbMap.get(norm(f.fileName));
        if (hit) {
          f.thumbUrl = hit.thumbUrl;
          f.fileSizeBytes = hit.fileSizeBytes;
        }
      }
    }
  }

  return { pageTitle, blocks, allFiles };
}

// ============================================================
// 3-Tier PDF Fingerprint Matcher (dHash Hamming + InkBox Affine)
// ============================================================

const POPCOUNT_NIBBLE = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];

/**
 * Computes Hamming distance between two hex perceptual hashes (e.g. 64-bit dHash = 16 hex chars).
 */
export function hexHammingDistance(a: string, b: string): number {
  const ha = a.trim().toLowerCase();
  const hb = b.trim().toLowerCase();
  const len = Math.min(ha.length, hb.length);
  if (len === 0) return 64;

  let dist = Math.abs(ha.length - hb.length) * 4;
  for (let i = 0; i < len; i++) {
    const na = parseInt(ha[i], 16);
    const nb = parseInt(hb[i], 16);
    if (Number.isNaN(na) || Number.isNaN(nb)) {
      dist += 4;
    } else {
      dist += POPCOUNT_NIBBLE[na ^ nb];
    }
  }
  return dist;
}

/**
 * Computes affine transform mapping canonical normalized coordinates (0..1)
 * onto a client PDF's cropped/shifted page coordinates using ink bounding boxes.
 */
function computeInkBoxTransform(
  canonicalBox?: [number, number, number, number],
  clientBox?: [number, number, number, number]
): { scaleX: number; scaleY: number; offsetX: number; offsetY: number } | undefined {
  if (!canonicalBox || !clientBox) return undefined;
  const [cx0, cy0, cx1, cy1] = canonicalBox;
  const [ux0, uy0, ux1, uy1] = clientBox;
  const cw = cx1 - cx0;
  const ch = cy1 - cy0;
  const uw = ux1 - ux0;
  const uh = uy1 - uy0;
  if (cw <= 0.05 || ch <= 0.05 || uw <= 0.05 || uh <= 0.05) return undefined;

  const scaleX = Number((uw / cw).toFixed(5));
  const scaleY = Number((uh / ch).toFixed(5));
  const offsetX = Number((ux0 - cx0 * scaleX).toFixed(5));
  const offsetY = Number((uy0 - cy0 * scaleY).toFixed(5));
  return { scaleX, scaleY, offsetX, offsetY };
}

export function normalizePageFingerprints(raw: unknown): PageFingerprint[] {
  if (!Array.isArray(raw)) return [];
  const out: PageFingerprint[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const page = Number(obj.page);
    const dhash = typeof obj.dhash === "string" ? obj.dhash.trim().toLowerCase() : "";
    if (!Number.isInteger(page) || page < 1 || !/^[0-9a-f]{8,32}$/.test(dhash)) continue;
    const fp: PageFingerprint = { page, dhash };
    if (typeof obj.width_pt === "number" && obj.width_pt > 0) fp.width_pt = obj.width_pt;
    if (typeof obj.height_pt === "number" && obj.height_pt > 0) fp.height_pt = obj.height_pt;
    if (
      Array.isArray(obj.ink_box) &&
      obj.ink_box.length === 4 &&
      obj.ink_box.every((n) => typeof n === "number" && Number.isFinite(n))
    ) {
      fp.ink_box = obj.ink_box as [number, number, number, number];
    }
    out.push(fp);
  }
  return out;
}

export interface MatchCandidateInput {
  imslp_file_id?: string | null;
  imslp_filename?: string | null;
  file_sha256?: string | null;
  page_fingerprints?: PageFingerprint[];
  page_count?: number | null;
  part_name?: string | null;
  instrument_group?: string | null;
  publisher?: string | null;
  plate_number?: string | null;
}

export function stripImslpFilenamePrefix(name: string): string {
  return normalizeDownloadedFilename(name).replace(/^IMSLP\d+-/i, "").toLowerCase();
}

/**
 * Undoes the renaming browsers and operating systems do when a file is saved
 * twice: "…a (3).pdf", "…a-2.pdf" is left alone (IMSLP uses hyphens), "…a copy.pdf".
 */
export function normalizeDownloadedFilename(name: string): string {
  return name
    .trim()
    .replace(/(?:\s\(\d{1,3}\)|\s+copy(?:\s\d{1,3})?)+(?=\.[a-z0-9]{2,5}$)/i, "");
}

/**
 * Ranks candidate `score_files` rows against a client PDF's identifiers,
 * SHA-256, per-page perceptual ink hashes, and metadata.
 */
export function rankScoreFileMatches(
  candidates: ScoreFile[],
  input: MatchCandidateInput
): ScoreMatchResult[] {
  const results: ScoreMatchResult[] = [];
  const targetImslpId = input.imslp_file_id?.trim().toUpperCase() || null;
  const targetFilename = input.imslp_filename?.trim().toLowerCase() || null;
  const targetFilenameBase = input.imslp_filename
    ? stripImslpFilenamePrefix(input.imslp_filename)
    : null;
  const targetSha = input.file_sha256?.trim().toLowerCase() || null;
  const clientPages = input.page_fingerprints ?? [];

  for (const sf of candidates) {
    const sfFilename = sf.imslp_filename?.toLowerCase() || null;
    const sfFilenameBase = sf.imslp_filename
      ? stripImslpFilenamePrefix(sf.imslp_filename)
      : null;

    // Tier 1a: Exact IMSLP file ID or canonical IMSLP filename (with or without IMSLP#####- prefix)
    if (
      (targetImslpId && sf.imslp_file_id?.toUpperCase() === targetImslpId) ||
      (targetFilename && sfFilename === targetFilename) ||
      (targetFilenameBase && sfFilenameBase && sfFilenameBase === targetFilenameBase)
    ) {
      results.push({
        score_file: sf,
        tier: "exact_id",
        confidence: 1.0,
        needs_alignment: false,
        page_offset: 0,
        page_mapping: [],
        matched_pages: sf.page_count ?? clientPages.length,
      });
      continue;
    }

    // Tier 1b: Exact PDF byte SHA-256
    if (targetSha && sf.file_sha256?.toLowerCase() === targetSha) {
      results.push({
        score_file: sf,
        tier: "exact_sha256",
        confidence: 1.0,
        needs_alignment: false,
        page_offset: 0,
        page_mapping: [],
        matched_pages: sf.page_count ?? clientPages.length,
      });
      continue;
    }

    // Tier 2: Per-page perceptual ink dHash matching (survives re-saves, cropping, cover-page removal)
    const canonicalPages = normalizePageFingerprints(sf.page_fingerprints);
    if (clientPages.length > 0 && canonicalPages.length > 0) {
      const mapping: PageAlignmentMapping[] = [];
      const offsetCounts = new Map<number, number>();
      let distSum = 0;

      for (const cp of clientPages) {
        let bestCan: PageFingerprint | null = null;
        let bestDist = 999;
        for (const can of canonicalPages) {
          const d = hexHammingDistance(cp.dhash, can.dhash);
          if (d < bestDist) {
            bestDist = d;
            bestCan = can;
          }
        }
        // Threshold: <= 10 bits out of 64 bits (~84% perceptual ink similarity)
        if (bestCan && bestDist <= 10) {
          const offset = bestCan.page - cp.page;
          offsetCounts.set(offset, (offsetCounts.get(offset) ?? 0) + 1);
          distSum += bestDist;
          mapping.push({
            clientPage: cp.page,
            canonicalPage: bestCan.page,
            hammingDistance: bestDist,
            transform: computeInkBoxTransform(bestCan.ink_box, cp.ink_box),
          });
        }
      }

      const matchRatio = mapping.length / clientPages.length;
      if (mapping.length >= Math.min(2, clientPages.length) && matchRatio >= 0.5) {
        const avgDist = distSum / mapping.length;
        const simScore = Math.max(0, 1 - avgDist / 32);
        const confidence = Number(
          Math.min(0.98, 0.65 + matchRatio * 0.23 + simScore * 0.1).toFixed(3)
        );
        let dominantOffset: number | null = null;
        let bestOffsetCount = 0;
        for (const [off, cnt] of offsetCounts.entries()) {
          if (cnt > bestOffsetCount) {
            bestOffsetCount = cnt;
            dominantOffset = off;
          }
        }

        const hasTransforms = mapping.some((m) => m.transform !== undefined);
        results.push({
          score_file: sf,
          tier: "page_fingerprint",
          confidence,
          needs_alignment: !hasTransforms && avgDist > 4,
          page_offset: dominantOffset,
          page_mapping: mapping,
          matched_pages: mapping.length,
        });
        continue;
      }
    }

    // Tier 3: Metadata fuzzy fallback (for offering "2-corner snap" alignment)
    let fuzzyScore = 0;
    if (
      input.instrument_group &&
      sf.instrument_group &&
      input.instrument_group.toLowerCase() === sf.instrument_group.toLowerCase()
    ) {
      fuzzyScore += 0.3;
    }
    if (
      input.part_name &&
      sf.part_name &&
      sf.part_name.toLowerCase().includes(input.part_name.toLowerCase())
    ) {
      fuzzyScore += 0.2;
    }
    if (
      input.plate_number &&
      sf.plate_number &&
      sf.plate_number.toLowerCase() === input.plate_number.toLowerCase()
    ) {
      fuzzyScore += 0.3;
    } else if (
      input.publisher &&
      sf.publisher &&
      sf.publisher.toLowerCase().includes(input.publisher.toLowerCase())
    ) {
      fuzzyScore += 0.15;
    }
    if (
      input.page_count &&
      sf.page_count &&
      Math.abs(input.page_count - sf.page_count) <= 2
    ) {
      fuzzyScore += 0.2;
    }

    if (fuzzyScore >= 0.4) {
      results.push({
        score_file: sf,
        tier: "metadata_fuzzy",
        confidence: Number(Math.min(0.74, fuzzyScore).toFixed(3)),
        needs_alignment: true,
        page_offset: null,
        page_mapping: [],
        matched_pages: 0,
      });
    }
  }

  return results.sort((a, b) => b.confidence - a.confidence);
}
