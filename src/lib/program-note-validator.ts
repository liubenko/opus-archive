const BIO_OPENING_RE =
  /^\s*[A-ZÀ-ÿ][^.,;]{1,75}(?:\s*\([^)]{3,40}\))?\s+(?:was|is|è stato|était|war|fue|був|була)\s+(?:an?\s+|un\s+|une\s+|ein\s+|eine\s+)?(?:[a-zA-ZÀ-ÿА-яІіЇїЄє'-]+\s+){0,5}(?:composer|pianist|violinist|cellist|violist|conductor|musician|organist|harpsichordist|pedagogue|virtuoso|singer|musicologist|kapellmeister|compositore|compositeur|komponist|komponistin|композитор|композиторка)\b/i;

const COMPOSER_OVERVIEW_RE =
  /(?:^(?:the\s+)?list of (?:compositions|works)|'s\s+(?:vocal|chamber|orchestral|choral|keyboard|piano|instrumental|stage)\s+music\s+(?:includes|consists|comprises)|is a list of|are a group of .* works by|^the\s+(?:concerto grosso|sonata|symphony|string quartet|fugue|prelude|cantata|oratorio|opera)\s+is\s+a\s+(?:form|genre|type)\s+of\s+)/i;

const OVERVIEW_TITLE_RE =
  /^(?:list of |catalog(?:ue)? of |works by |compositions by |.+?'s (?:vocal|chamber|orchestral|choral|piano) music$|discography)/i;

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "that",
  "this",
  "into",
  "major",
  "minor",
  "flat",
  "sharp",
  "opus",
  "number",
  "no",
  "nr",
  "in",
  "of",
  "by",
  "on",
  "to",
  "a",
  "an",
  "de",
  "la",
  "le",
  "les",
  "des",
  "du",
  "und",
  "für",
  "der",
  "die",
  "das",
  "mit",
  "per",
  "con",
]);

function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractCatalogTokens(text: string): string[] {
  const matches = text.matchAll(
    /\b(op\.?|bwv|k\.?|kv\.?|hob\.?|rv|d\.?|s\.?|wwv|woo|hwv|sz\.?|twv|p\.?)\s*(\d+[a-z]?)\b/gi
  );
  const out = new Set<string>();
  for (const m of matches) {
    const sys = m[1].toLowerCase().replace(/\.$/, "");
    const num = m[2].toLowerCase();
    out.add(`${sys}:${num}`);
  }
  return Array.from(out);
}

/**
 * Trims text cleanly at the last complete sentence boundary within maxLen.
 * Never truncates mid-word (e.g. "contributio").
 */
export function trimToCompleteSentence(text: string, maxLen = 580): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  if (cleaned.length <= maxLen) return cleaned;

  const slice = cleaned.slice(0, maxLen);
  // Look for the last sentence-ending punctuation followed by space or end of slice
  const sentenceEnds = Array.from(slice.matchAll(/[.!?]["”')\]]*(?=\s|$)/g));
  for (let i = sentenceEnds.length - 1; i >= 0; i--) {
    const m = sentenceEnds[i];
    const endIdx = (m.index ?? 0) + m[0].length;
    if (endIdx >= Math.min(120, maxLen * 0.35)) {
      return slice.slice(0, endIdx).trim();
    }
  }

  // Fallback: trim to last whole word boundary + ellipsis
  const lastSpace = slice.lastIndexOf(" ");
  if (lastSpace > 80) {
    return `${slice.slice(0, lastSpace).replace(/[,;:\-–—]+$/, "").trim()}…`;
  }
  return `${slice.trim()}…`;
}

/**
 * Detects if an existing description appears truncated mid-word or mid-sentence.
 */
export function isTruncatedDescription(text: string | null | undefined): boolean {
  if (!text) return false;
  const t = text.trim();
  if (t.length < 180) return false;
  return !/[.!?…]["”')\]]*$/.test(t);
}

/**
 * Detects whether a program note or Wikipedia article is actually a composer biography
 * or generic catalog overview rather than a note about a specific musical work.
 */
export function isComposerBioOrOverview(
  text: string,
  articleTitle?: string | null,
  composerName?: string | null
): boolean {
  const t = text.trim();
  if (!t) return true;
  if (BIO_OPENING_RE.test(t)) return true;
  if (COMPOSER_OVERVIEW_RE.test(t)) return true;

  if (articleTitle) {
    const normArticle = normalizeText(articleTitle);
    if (OVERVIEW_TITLE_RE.test(articleTitle.trim())) return true;
    if (composerName) {
      const normComposer = normalizeText(composerName);
      // Article title IS the composer's name (e.g. "Emilie Mayer", "Emilie Mayer (composer)")
      if (
        normArticle === normComposer ||
        normArticle === `${normComposer} composer` ||
        normArticle === `${normComposer} musician`
      ) {
        return true;
      }
      // Article title contains ONLY tokens from the composer's name
      const compWords = new Set(normComposer.split(" ").filter(Boolean));
      const artWords = normArticle.split(" ").filter(Boolean);
      if (
        artWords.length > 0 &&
        artWords.every((w) => compWords.has(w) || w === "composer" || w === "musician")
      ) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Strict validator ensuring a Wikipedia article summary genuinely describes the specific
 * musical work being enriched — never a composer biography, list page, or different opus.
 */
export function doesWikiArticleMatchWork(params: {
  articleTitle?: string | null;
  extract: string;
  workTitle: string;
  catalogDisplay?: string | null;
  composerName?: string | null;
}): boolean {
  const { articleTitle, extract, workTitle, catalogDisplay, composerName } = params;
  if (!extract || extract.trim().length < 40) return false;
  if (isComposerBioOrOverview(extract, articleTitle, composerName)) return false;

  // Reject disambiguation pages
  if (/\bmay refer to:|\bdisambiguation\b/i.test(extract.slice(0, 180))) {
    return false;
  }

  // Must actually discuss music
  if (
    !/concerto|symphony|sonata|quartet|trio|quintet|opera|composed|premiered|music|suite|partita|prelude|fugue|nocturne|etude|variations|overture|cantata|mass|requiem|lied|song|oratorio|ballet|rhapsody|fantasia|scherzo|serenade|opus|orchestra|концерт|симфоні|соната|квартет|опера|сюїта|твір/i.test(
      extract
    )
  ) {
    return false;
  }

  // Reject conflicting opus/catalog numbers (e.g. work is Op. 17, article is Op. 49)
  const workCats = extractCatalogTokens(`${workTitle} ${catalogDisplay || ""}`);
  const wikiCats = extractCatalogTokens(
    `${articleTitle || ""} ${extract.slice(0, 220)}`
  );
  if (workCats.length > 0 && wikiCats.length > 0) {
    const anyShared = workCats.some((c) => wikiCats.includes(c));
    if (!anyShared) return false;
    // Exact shared catalog number -> strong positive signal!
    return true;
  }

  // Otherwise verify articleTitle meaningfully overlaps the work's own title (excluding composer name)
  if (!articleTitle) return false;

  const compTokens = new Set(
    composerName ? normalizeText(composerName).split(" ").filter((w) => w.length >= 2) : []
  );

  const workTokens = normalizeText(workTitle)
    .split(" ")
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w) && !compTokens.has(w));
  const artTokens = new Set(
    normalizeText(articleTitle)
      .split(" ")
      .filter((w) => w.length >= 3 && !STOP_WORDS.has(w) && !compTokens.has(w))
  );

  if (workTokens.length === 0 || artTokens.size === 0) return false;

  let overlap = 0;
  for (const wt of workTokens) {
    if (artTokens.has(wt)) overlap++;
  }

  const ratio = overlap / workTokens.length;
  // Require either strong overlap (>= 50% of work's key words) or at least 2 distinct shared keywords
  return overlap >= 2 || (overlap >= 1 && ratio >= 0.5);
}
