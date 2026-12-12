import {
  extractCatalog,
  extractKey,
  inferEraFromBirthYear,
  mapWorkGenre,
  transliterateCyrillic,
} from "../../scripts/lib/dedup.mjs";
import {
  doesWikiArticleMatchWork,
  trimToCompleteSentence,
} from "./program-note-validator";

const UA =
  "OpusArchive/2.0 (https://github.com/liubenko/opus-archive; classical catalog enrichment)";

export interface EnrichedComposerCandidate {
  id: string;
  name: string;
  full_name: string;
  birth_year: number | null;
  death_year: number | null;
  nationality: string;
  birth_place: string | null;
  era: string;
  avatar_url: string | null;
  short_bio: string;
  imslp_url: string | null;
  source_url: string | null;
  sources: string[];
}

export interface EnrichedWorkCandidate {
  id: string;
  title: string;
  composer_name: string;
  genre: string;
  catalog_display: string | null;
  key_signature: string | null;
  year_composed: number | null;
  duration_minutes: number | null;
  instrumentation: string | null;
  description: string | null;
  imslp_url: string | null;
  source_url: string | null;
  sources: string[];
  composer_meta: EnrichedComposerCandidate | null;
  wikidata_qid?: string | null;
  wiki_title?: string | null;
  wiki_lang?: WikiLang | null;
  musicbrainz_id?: string | null;
}

export interface WikidataWorkPivot {
  qid: string;
  year_composed: number | null;
  premiere_date: string | null;
  imslp_url: string | null;
  musicbrainz_id: string | null;
  duration_minutes: number | null;
}

export interface EnrichedPerformerCandidate {
  id: string;
  name: string;
  performer_type: "orchestra" | "ensemble" | "conductor" | "soloist";
  instrument_or_role: string;
  nationality: string | null;
  home_city: string | null;
  website_url: string | null;
  calendar_url: string | null;
  avatar_url: string | null;
  short_bio: string;
  wikidata_qid: string | null;
  source_url: string | null;
  sources: string[];
}

export interface EnrichedVenueCandidate {
  id: string;
  name: string;
  short_name: string;
  city: string;
  country: string;
  country_code: string | null;
  latitude: number | null;
  longitude: number | null;
  capacity: number | null;
  opened_year: number | null;
  architect_or_acoustics: string | null;
  website_url: string | null;
  calendar_url: string | null;
  photo_url: string | null;
  short_bio: string;
  wikidata_qid: string | null;
  source_url: string | null;
  sources: string[];
}

const CYRILLIC_RE = /[А-Яа-яІіЇїЄєҐґ]/;

const NATIONALITY_PATTERNS: [RegExp, string][] = [
  [/\bUkrainian\b|українськ|України|Україна/i, "Ukrainian"],
  [/\bGerman\b|\bdeutsche[rnms]?\b/i, "German"],
  [/\bAustrian\b|\bösterreichische[rnms]?\b/i, "Austrian"],
  [/\bFrench\b|\bfrançaise?s?\b/i, "French"],
  [/\bItalian\b|\bitalian[oaie]\b/i, "Italian"],
  [/\bPolish\b|\bpolsk[ia]\b|польськ/i, "Polish"],
  [/\bBritish\b|\bEnglish\b|\bScottish\b|\bWelsh\b/i, "British"],
  [/\bAmerican\b/i, "American"],
  [/\bCzech\b|чеськ/i, "Czech"],
  [/\bHungarian\b|угорськ/i, "Hungarian"],
  [/\bFinnish\b/i, "Finnish"],
  [/\bSpanish\b|\bespañol[ae]?\b/i, "Spanish"],
  [/\bArgentine\b/i, "Argentine"],
  [/\bBrazilian\b/i, "Brazilian"],
  [/\bMexican\b/i, "Mexican"],
  [/\bJapanese\b/i, "Japanese"],
  [/\bChinese\b/i, "Chinese"],
  [/\bSouth Korean\b|\bKorean\b/i, "South Korean"],
  [/\bEstonian\b|естонськ/i, "Estonian"],
  [/\bLatvian\b|латвійськ/i, "Latvian"],
  [/\bLithuanian\b|литовськ/i, "Lithuanian"],
  [/\bGeorgian\b|грузинськ/i, "Georgian"],
  [/\bArmenian\b|вірменськ/i, "Armenian"],
  [/\bTurkish\b/i, "Turkish"],
  [/\bNorwegian\b/i, "Norwegian"],
  [/\bSwedish\b/i, "Swedish"],
  [/\bDanish\b/i, "Danish"],
  [/\bDutch\b/i, "Dutch"],
  [/\bBelgian\b/i, "Belgian"],
  [/\bSwiss\b/i, "Swiss"],
  [/\bRomanian\b/i, "Romanian"],
  [/\bCanadian\b/i, "Canadian"],
  [/\bAustralian\b/i, "Australian"],
  [/\bIcelandic\b/i, "Icelandic"],
  [/\bRussian\b/i, "Russian"],
];

const WIKIDATA_CITIZENSHIP: Record<string, string> = {
  Q212: "Ukrainian",
  Q183: "German",
  Q40: "Austrian",
  Q142: "French",
  Q38: "Italian",
  Q36: "Polish",
  Q145: "British",
  Q30: "American",
  Q213: "Czech",
  Q28: "Hungarian",
  Q33: "Finnish",
  Q29: "Spanish",
  Q414: "Argentine",
  Q155: "Brazilian",
  Q96: "Mexican",
  Q17: "Japanese",
  Q148: "Chinese",
  Q884: "South Korean",
  Q191: "Estonian",
  Q211: "Latvian",
  Q37: "Lithuanian",
  Q230: "Georgian",
  Q399: "Armenian",
  Q20: "Norwegian",
  Q34: "Swedish",
  Q35: "Danish",
  Q55: "Dutch",
  Q31: "Belgian",
  Q39: "Swiss",
  Q218: "Romanian",
  Q16: "Canadian",
  Q408: "Australian",
  Q189: "Icelandic",
  Q159: "Russian",
};

const WIKIDATA_INSTRUMENTS: Record<string, string> = {
  Q5994: "Piano",
  Q8355: "Violin",
  Q8371: "Cello",
  Q8350: "Viola",
  Q8358: "Double Bass",
  Q11405: "Flute",
  Q8341: "Oboe",
  Q8343: "Clarinet",
  Q8348: "Bassoon",
  Q163829: "Horn",
  Q8338: "Trumpet",
  Q8353: "Trombone",
  Q47369: "Harp",
  Q1444: "Organ",
  Q131168: "Harpsichord",
  Q6607: "Guitar",
  Q207891: "Bandura",
  Q258896: "Bayan",
  Q79838: "Accordion",
  Q51290: "Saxophone",
  Q80284: "Viola da gamba",
  Q180733: "Mandolin",
  Q11404: "Recorder",
  Q186506: "Soprano",
  Q186520: "Mezzo-Soprano",
  Q37137: "Contralto",
  Q223166: "Countertenor",
  Q27914: "Tenor",
  Q31687: "Baritone",
  Q694181: "Bass-Baritone",
  Q27911: "Bass",
  Q17172850: "Voice",
  Q27939: "Voice",
};

const WIKIDATA_OCCUPATIONS: Record<
  string,
  { type: "conductor" | "soloist"; role: string }
> = {
  Q158852: { type: "conductor", role: "Conductor" },
  Q1075651: { type: "conductor", role: "Choir Conductor" },
  Q486748: { type: "soloist", role: "Piano" },
  Q1259917: { type: "soloist", role: "Violin" },
  Q13219587: { type: "soloist", role: "Cello" },
  Q12902372: { type: "soloist", role: "Flute" },
  Q855091: { type: "soloist", role: "Guitar" },
  Q765778: { type: "soloist", role: "Organ" },
  Q2865819: { type: "soloist", role: "Opera Singer" },
  Q177220: { type: "soloist", role: "Voice" },
};

type WikiLang = "en" | "uk" | "de" | "fr" | "it" | "pl";

interface WikiSummaryWithLang {
  wikiLang: WikiLang;
  title?: string;
  type?: string;
  wikibase_item?: string;
  description?: string;
  extract?: string;
  coordinates?: { lat?: number; lon?: number };
  thumbnail?: { source?: string };
  content_urls?: { desktop?: { page?: string } };
}

type OpenSearchTuple = [string, string[], string[], string[]];
type MediaWikiSearchJson = {
  query?: { search?: { title: string }[] };
};
type OpenOpusSearchJson = {
  composers?: {
    id?: string;
    name?: string;
    complete_name?: string;
    birth?: string;
    death?: string;
    epoch?: string;
    portrait?: string;
  }[];
};
type OpenLibraryAuthorsJson = {
  docs?: {
    key?: string;
    name?: string;
    birth_date?: string;
    death_date?: string;
    top_work?: string;
  }[];
};
type MusicBrainzWorkSearchJson = {
  works?: {
    id: string;
    title: string;
    type?: string;
    relations?: {
      type?: string;
      artist?: { name?: string };
    }[];
  }[];
};

function wikiSourceBadge(lang: WikiLang): string {
  return lang === "en" ? "Wikipedia" : `Wikipedia (${lang.toUpperCase()})`;
}

function commonsThumbFromFilename(filename: string | null | undefined): string | null {
  if (!filename) return null;
  const clean = filename.replace(/^File:/i, "").trim();
  if (!clean) return null;
  return `https://commons.wikimedia.org/w/index.php?title=Special:Redirect/file/${encodeURIComponent(
    clean
  )}&width=440`;
}

/**
 * Converts Ukrainian Wikipedia `Surname Firstname Patronymic` titles
 * (e.g. "Шутко Юрій Іванович" or "Чубарева Ольга Олексіївна") into natural
 * `Firstname Surname` order ("Юрій Шутко") and optionally transliterates to Latin.
 */
function normalizeBiographicalDisplayName(
  rawTitle: string,
  wdEnglishLabel?: string | null
): string {
  if (wdEnglishLabel && !/^Q\d+$/i.test(wdEnglishLabel.trim())) {
    return wdEnglishLabel.replace(/\s*\([^)]*\)\s*$/, "").trim();
  }
  const cleaned = rawTitle.replace(/\s*\([^)]*\)\s*$/, "").trim();
  const parts = cleaned.split(/\s+/);
  // Detect Slavic `Surname Firstname Patronymic` (3 words where 3rd ends in patronymic suffix)
  if (
    parts.length === 3 &&
    CYRILLIC_RE.test(cleaned) &&
    /(?:ович|івна|ївна|ич|овна|евна|ична)$/i.test(parts[2])
  ) {
    return transliterateCyrillic(`${parts[1]} ${parts[0]}`);
  }
  if (CYRILLIC_RE.test(cleaned)) {
    return transliterateCyrillic(cleaned);
  }
  return cleaned;
}

function extractYearsAndNationality(text: string): {
  birthYear: number | null;
  deathYear: number | null;
  nationality: string;
} {
  let birthYear: number | null = null;
  let deathYear: number | null = null;

  const spanMatch = text.match(
    /\((?:[^()]{0,45}?\b)?(1[3-9]\d{2}|20[01]\d)\s*[–—-]\s*(?:[^()]{0,40}?\b)?(1[3-9]\d{2}|20[0-2]\d)\)/
  );
  if (spanMatch) {
    birthYear = Number(spanMatch[1]);
    deathYear = Number(spanMatch[2]);
  } else {
    const bornMatch = text.match(
      /(?:\b(?:born|b\.|нар\.|народився|народилася|geb\.|geboren|né|née)\b[^()]{0,35}?\b|\(\s*[^()]{0,25}?\b)(1[4-9]\d{2}|20[01]\d)\b/i
    );
    if (bornMatch) birthYear = Number(bornMatch[1]);
  }

  let nationality = "International";
  for (const [rx, label] of NATIONALITY_PATTERNS) {
    if (rx.test(text)) {
      nationality = label;
      break;
    }
  }

  return { birthYear, deathYear, nationality };
}

/**
 * Searches MediaWiki full-text (`list=search`, order-independent so "Юрій Шутко"
 * matches "Шутко Юрій Іванович") on a given Wikipedia language edition and returns
 * REST page summaries.
 */
async function searchWikiEditionSummaries(
  lang: WikiLang,
  query: string,
  limit = 3
): Promise<WikiSummaryWithLang[]> {
  if (!query.trim()) return [];
  try {
    const searchUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
      query
    )}&srnamespace=0&srlimit=${limit}&format=json`;
    const res = await fetch(searchUrl, { headers: { "User-Agent": UA } });
    if (!res.ok) return [];
    const json = (await res.json()) as MediaWikiSearchJson;
    const titles = (json.query?.search ?? [])
      .map((s) => s.title)
      .filter(Boolean)
      .slice(0, limit);
    if (titles.length === 0) return [];

    const summaries = await Promise.all(
      titles.map(async (title) => {
        try {
          const sr = await fetch(
            `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
              title.replace(/ /g, "_")
            )}`,
            { headers: { "User-Agent": UA } }
          );
          if (!sr.ok) return null;
          const data = (await sr.json()) as Omit<WikiSummaryWithLang, "wikiLang">;
          if (!data || data.type === "disambiguation") return null;
          return { ...data, wikiLang: lang } as WikiSummaryWithLang;
        } catch {
          return null;
        }
      })
    );
    return summaries.filter((x): x is WikiSummaryWithLang => Boolean(x));
  } catch {
    return [];
  }
}

async function fetchWikiSummaryByTitle(
  lang: WikiLang,
  title: string
): Promise<WikiSummaryWithLang | null> {
  try {
    const sr = await fetch(
      `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
        title.replace(/ /g, "_")
      )}`,
      { headers: { "User-Agent": UA } }
    );
    if (!sr.ok) return null;
    const data = (await sr.json()) as Omit<WikiSummaryWithLang, "wikiLang">;
    if (!data || data.type === "disambiguation") return null;
    return { ...data, wikiLang: lang };
  } catch {
    return null;
  }
}

/**
 * Multilingual Wikipedia full-text search across `en`, `uk`, `de`, `fr`, `it`, `pl`
 * with automatic Cyrillic <-> Latin transliteration and QID deduplication.
 */
async function searchMultilingualWikipedia(
  query: string,
  options?: { enSuffix?: string; limit?: number }
): Promise<WikiSummaryWithLang[]> {
  const q = query.trim();
  if (!q) return [];
  const limit = options?.limit ?? 3;
  const isCyrillic = CYRILLIC_RE.test(q);
  const latinQuery = isCyrillic ? transliterateCyrillic(q) : q;

  let primaryResults: WikiSummaryWithLang[] = [];

  if (isCyrillic) {
    const [ukHits, enHits] = await Promise.all([
      searchWikiEditionSummaries("uk", q, limit),
      searchWikiEditionSummaries("en", latinQuery, 2),
    ]);
    primaryResults = [...ukHits, ...enHits];
  } else {
    const queries = options?.enSuffix
      ? [
          searchWikiEditionSummaries("en", `${q} ${options.enSuffix}`, limit),
          searchWikiEditionSummaries("en", q, 2),
        ]
      : [searchWikiEditionSummaries("en", q, limit)];
    const batches = await Promise.all(queries);
    primaryResults = batches.flat();

    // If English Wikipedia has zero title-matching hits, fan out across major European editions
    const qTokens = q
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 3);
    const hasTitleMatch = primaryResults.some((item) => {
      const tLow = (item.title || "").toLowerCase();
      return qTokens.length === 0 || qTokens.some((tok) => tLow.includes(tok));
    });

    if (primaryResults.length === 0 || !hasTitleMatch) {
      const regional = await Promise.all([
        searchWikiEditionSummaries("uk", q, 2),
        searchWikiEditionSummaries("de", q, 2),
        searchWikiEditionSummaries("fr", q, 2),
        searchWikiEditionSummaries("it", q, 1),
        searchWikiEditionSummaries("pl", q, 1),
      ]);
      primaryResults = hasTitleMatch
        ? [...primaryResults, ...regional.flat()]
        : [...regional.flat(), ...primaryResults];
    }
  }

  // Filter out full-text body-mention false positives where the article title has zero overlap with query tokens
  const rawTokens = q
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length >= 3);
  const latinTokens = latinQuery
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);
  // Require the last token (surname / main noun) or at least one 4+ char token to appear in title
  const surnameRaw = rawTokens[rawTokens.length - 1] || "";
  const surnameLat = latinTokens[latinTokens.length - 1] || "";

  const filteredResults = primaryResults.filter((item) => {
    const titleRaw = (item.title || "").toLowerCase();
    const titleLat = transliterateCyrillic(item.title || "").toLowerCase();
    if (surnameRaw && (titleRaw.includes(surnameRaw) || titleLat.includes(surnameRaw))) {
      return true;
    }
    if (
      surnameLat &&
      surnameLat.length >= 3 &&
      (titleLat.includes(surnameLat) ||
        titleLat.includes(surnameLat.slice(0, Math.max(4, surnameLat.length - 2))))
    ) {
      return true;
    }
    return rawTokens.some(
      (tok) => tok.length >= 4 && (titleRaw.includes(tok) || titleLat.includes(tok))
    );
  });

  // Deduplicate by Wikidata QID (preferring English extract ONLY when both articles match the person/topic, keeping thumbnail)
  const byKey = new Map<string, WikiSummaryWithLang>();
  for (const item of filteredResults) {
    const key = item.wikibase_item || `${item.wikiLang}:${item.title}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, item);
    } else if (existing.wikiLang !== "en" && item.wikiLang === "en" && item.extract) {
      byKey.set(key, {
        ...item,
        thumbnail: item.thumbnail?.source ? item.thumbnail : existing.thumbnail,
      });
    } else if (!existing.thumbnail?.source && item.thumbnail?.source) {
      byKey.set(key, { ...existing, thumbnail: item.thumbnail });
    }
  }

  // Rank exact biographical/topic titles above tangential articles ("Death of ...", "List of ...", "Works by ...")
  const qLower = q.toLowerCase();
  const latinLower = latinQuery.toLowerCase();
  const scoreWikiHit = (item: WikiSummaryWithLang) => {
    const t = String(item.title || "").replace(/\s*\([^)]*\)\s*$/, "").trim().toLowerCase();
    let score = 0;
    if (t === qLower || t === latinLower) score += 100;
    else if (t.startsWith(qLower) || t.startsWith(latinLower)) score += 40;
    if (/^(?:death of|list of|works by|compositions by|discography of|legacy of|category:)/i.test(t)) {
      score -= 80;
    }
    if (item.thumbnail?.source) score += 5;
    return score;
  };

  return Array.from(byKey.values())
    .sort((a, b) => scoreWikiHit(b) - scoreWikiHit(a))
    .slice(0, limit + 1);
}

/**
 * Searches Wikidata entities directly (catches aliases & spelling variants across all languages).
 */
async function searchWikidataQids(query: string, limit = 3): Promise<string[]> {
  const q = query.trim();
  if (!q) return [];
  const isCyr = CYRILLIC_RE.test(q);
  const langs = isCyr ? ["uk", "en"] : ["en"];
  try {
    const batches = await Promise.all(
      langs.map(async (lang) => {
        const term = lang === "en" && isCyr ? transliterateCyrillic(q) : q;
        const r = await fetch(
          `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(
            term
          )}&language=${lang}&limit=${limit}&format=json`,
          { headers: { "User-Agent": UA } }
        );
        if (!r.ok) return [];
        const j = (await r.json()) as { search?: { id?: string }[] };
        return (j.search ?? []).map((x) => x.id).filter((id): id is string => Boolean(id));
      })
    );
    return Array.from(new Set(batches.flat())).slice(0, limit);
  } catch {
    return [];
  }
}

/**
 * Fallback search on Wikimedia Commons (`File:` namespace 6) for a licensed portrait
 * or concert hall photograph when Wikipedia summary & Wikidata P18 lack an image.
 */
async function searchWikimediaCommonsThumb(query: string): Promise<string | null> {
  const q = query.trim();
  if (!q) return null;
  try {
    const r = await fetch(
      `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
        q
      )}&gsrnamespace=6&gsrlimit=3&prop=imageinfo&iiprop=url&iiurlwidth=440&format=json`,
      { headers: { "User-Agent": UA } }
    );
    if (!r.ok) return null;
    const j = (await r.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            title?: string;
            imageinfo?: { thumburl?: string; url?: string }[];
          }
        >;
      };
    };
    const pages = Object.values(j.query?.pages ?? {});
    const surname = q.split(/\s+/).pop()?.toLowerCase() || "";
    const surnameLatin = transliterateCyrillic(surname).toLowerCase();

    for (const p of pages) {
      const titleLower = (p.title || "").toLowerCase();
      if (/\.(?:svg|pdf|djvu|ogg|oga|flac|wav|mp3|webm|ogv)$/i.test(titleLower)) {
        continue;
      }
      if (
        surname.length >= 3 &&
        !titleLower.includes(surname) &&
        !titleLower.includes(surnameLatin)
      ) {
        continue;
      }
      const img = p.imageinfo?.[0];
      if (img?.thumburl || img?.url) return img.thumburl || img.url || null;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Queries National Philharmonic of Ukraine's public WordPress artist taxonomy
 * (`philarmonia.com.ua/wp-json/wp/v2/vikonavts`) to discover official artist
 * profile & concert schedule URLs + instrument roles for Ukrainian performers.
 */
async function lookupKyivPhilharmonicRoster(query: string): Promise<{
  rawName: string;
  instrumentHint: string;
  calendarUrl: string;
} | null> {
  const parts = query.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return null;
  // Query by surname (longest or last token) for highest recall across "First Last" / "Last First"
  const surname = parts[parts.length - 1];
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const r = await fetch(
      `https://philarmonia.com.ua/wp-json/wp/v2/vikonavts?search=${encodeURIComponent(
        surname
      )}&per_page=5`,
      { headers: { "User-Agent": UA }, signal: controller.signal }
    );
    clearTimeout(timer);
    if (!r.ok) return null;
    const items = (await r.json()) as {
      id?: number;
      name?: string;
      link?: string;
    }[];
    if (!Array.isArray(items) || items.length === 0) return null;

    const firstTokenLower = parts[0].toLowerCase();
    const matched =
      items.find((it) =>
        (it.name || "").toLowerCase().includes(firstTokenLower)
      ) || items[0];

    if (!matched?.link || !matched?.name) return null;
    return {
      rawName: matched.name,
      instrumentHint: matched.name,
      calendarUrl: matched.link,
    };
  } catch {
    return null;
  }
}

async function checkImslpComposerUrl(name: string): Promise<string | null> {
  const parts = transliterateCyrillic(name).trim().split(/\s+/);
  if (parts.length < 2) return null;
  const last = parts[parts.length - 1];
  const first = parts.slice(0, -1).join(" ");
  const catQuery = `Category:${last}, ${first}`;
  try {
    const res = await fetch(
      `https://imslp.org/api.php?action=opensearch&search=${encodeURIComponent(
        catQuery
      )}&namespace=14&limit=3&format=json`,
      { headers: { "User-Agent": UA } }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as OpenSearchTuple;
    const url = data?.[3]?.[0];
    return url || null;
  } catch {
    return null;
  }
}

const MUSIC_BIO_REGEX =
  /composer|musician|pianist|violinist|cellist|conductor|organist|harpsichordist|flutist|flautist|oboist|clarinetist|guitarist|harpist|soprano|mezzo|tenor|baritone|bass|singer|vocalist|komponist|dirigent|compositeur|compositore|kompozytor|композитор|музикант|піаніст|скрипал|віолончеліст|диригент|органіст|флейтист|гітарист|співак|співачка|соліст|заслужений артист|народний артист/i;

export async function lookupComposerCandidates(
  query: string
): Promise<EnrichedComposerCandidate[]> {
  const q = query.trim();
  if (!q) return [];
  const latinQ = CYRILLIC_RE.test(q) ? transliterateCyrillic(q) : q;

  const [wikiSummaries, openOpusRes, openLibRes] = await Promise.all([
    searchMultilingualWikipedia(q, { enSuffix: "composer", limit: 3 }),
    fetch(
      `https://api.openopus.org/composer/list/search/${encodeURIComponent(
        latinQ
      )}.json`,
      { headers: { "User-Agent": UA } }
    )
      .then((r) => (r.ok ? (r.json() as Promise<OpenOpusSearchJson>) : null))
      .catch(() => null),
    fetch(
      `https://openlibrary.org/search/authors.json?q=${encodeURIComponent(
        latinQ
      )}&limit=3`,
      { headers: { "User-Agent": UA } }
    )
      .then((r) =>
        r.ok ? (r.json() as Promise<OpenLibraryAuthorsJson>) : null
      )
      .catch(() => null),
  ]);

  const openOpusComposers = Array.isArray(openOpusRes?.composers)
    ? openOpusRes.composers
    : [];
  const openLibAuthors = Array.isArray(openLibRes?.docs) ? openLibRes.docs : [];

  // Batch-fetch birth (P569), death (P570), citizenship (P27), portrait (P18), and English label from Wikidata
  const qids = wikiSummaries
    .map((s) => s.wikibase_item)
    .filter((x): x is string => Boolean(x));

  const wikidataComposerMap = new Map<
    string,
    {
      labelEn: string | null;
      birth: number | null;
      death: number | null;
      nationality: string | null;
      commonsImg: string | null;
    }
  >();

  if (qids.length > 0) {
    try {
      const wdRes = await fetch(
        `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qids.join(
          "|"
        )}&props=claims|labels&languages=en|uk&format=json`,
        { headers: { "User-Agent": UA } }
      );
      if (wdRes.ok) {
        const wdJson = (await wdRes.json()) as {
          entities?: Record<
            string,
            {
              labels?: { en?: { value?: string } };
              claims?: {
                P569?: {
                  mainsnak?: { datavalue?: { value?: { time?: string } } };
                }[];
                P570?: {
                  mainsnak?: { datavalue?: { value?: { time?: string } } };
                }[];
                P27?: {
                  mainsnak?: { datavalue?: { value?: { id?: string } } };
                }[];
                P18?: { mainsnak?: { datavalue?: { value?: string } } }[];
              };
            }
          >;
        };
        for (const qid of qids) {
          const ent = wdJson.entities?.[qid];
          const claims = ent?.claims;
          const bStr =
            claims?.P569?.[0]?.mainsnak?.datavalue?.value?.time || "";
          const dStr =
            claims?.P570?.[0]?.mainsnak?.datavalue?.value?.time || "";
          const bMatch = bStr.match(/([12]\d{3})/);
          const dMatch = dStr.match(/([12]\d{3})/);
          const natQid =
            claims?.P27?.[0]?.mainsnak?.datavalue?.value?.id || "";
          const p18 = claims?.P18?.[0]?.mainsnak?.datavalue?.value || null;
          wikidataComposerMap.set(qid, {
            labelEn: ent?.labels?.en?.value || null,
            birth: bMatch ? Number(bMatch[1]) : null,
            death: dMatch ? Number(dMatch[1]) : null,
            nationality: WIKIDATA_CITIZENSHIP[natQid] || null,
            commonsImg: commonsThumbFromFilename(p18),
          });
        }
      }
    } catch {
      // Ignore Wikidata fallback error
    }
  }

  const candidates: EnrichedComposerCandidate[] = [];

  for (const sum of wikiSummaries) {
    if (!sum.extract) continue;
    const combined = `${sum.description || ""} ${sum.extract}`;
    if (wikiSummaries.length > 1 && !MUSIC_BIO_REGEX.test(combined)) {
      continue;
    }

    const wd = sum.wikibase_item
      ? wikidataComposerMap.get(sum.wikibase_item)
      : undefined;
    const cleanName = normalizeBiographicalDisplayName(
      String(sum.title || q),
      wd?.labelEn
    );
    const { birthYear, deathYear, nationality } =
      extractYearsAndNationality(combined);

    const lastLower = cleanName.split(" ").pop()?.toLowerCase() || "";
    const ooMatch = openOpusComposers.find((c) =>
      (c.complete_name || c.name || "").toLowerCase().includes(lastLower)
    );
    const olMatch = openLibAuthors.find((a) =>
      (a.name || "").toLowerCase().includes(lastLower)
    );
    const olBirthMatch = olMatch?.birth_date?.match(/\b(1[4-9]\d{2}|20[01]\d)\b/);
    const olDeathMatch = olMatch?.death_date?.match(/\b(1[4-9]\d{2}|20[0-2]\d)\b/);

    const finalBirth =
      wd?.birth ||
      birthYear ||
      (ooMatch?.birth ? Number(ooMatch.birth.slice(0, 4)) : null) ||
      (olBirthMatch ? Number(olBirthMatch[1]) : null);
    const finalDeath =
      wd?.death ||
      deathYear ||
      (ooMatch?.death && ooMatch.death !== "null"
        ? Number(ooMatch.death.slice(0, 4))
        : null) ||
      (olDeathMatch ? Number(olDeathMatch[1]) : null);

    const [imslpUrl, commonsFallback] = await Promise.all([
      checkImslpComposerUrl(cleanName),
      !sum.thumbnail?.source && !wd?.commonsImg && !ooMatch?.portrait
        ? searchWikimediaCommonsThumb(cleanName)
        : Promise.resolve(null),
    ]);

    const sources = [wikiSourceBadge(sum.wikiLang)];
    if (wd) sources.push("Wikidata");
    if (ooMatch) sources.push("OpenOpus");
    if (olMatch) sources.push("OpenLibrary");
    if (imslpUrl) sources.push("IMSLP");
    if (commonsFallback) sources.push("Wikimedia Commons");

    candidates.push({
      id: `wiki:${sum.wikibase_item || cleanName}`,
      name: cleanName,
      full_name: ooMatch?.complete_name || cleanName,
      birth_year: finalBirth,
      death_year: finalDeath,
      nationality:
        wd?.nationality ||
        (nationality !== "International" ? nationality : "International"),
      birth_place: null,
      era: inferEraFromBirthYear(finalBirth || 1950),
      avatar_url:
        sum.thumbnail?.source ||
        wd?.commonsImg ||
        ooMatch?.portrait ||
        commonsFallback ||
        null,
      short_bio: sum.extract.slice(0, 550),
      imslp_url: imslpUrl,
      source_url: sum.content_urls?.desktop?.page || imslpUrl || null,
      sources,
    });
  }

  if (candidates.length === 0 && openOpusComposers.length > 0) {
    for (const c of openOpusComposers.slice(0, 3)) {
      const bYear = c.birth ? Number(c.birth.slice(0, 4)) : null;
      const dYear =
        c.death && c.death !== "null" ? Number(c.death.slice(0, 4)) : null;
      const fullName = c.complete_name || c.name || latinQ;
      const imslpUrl = await checkImslpComposerUrl(fullName);
      candidates.push({
        id: `oo:${fullName}`,
        name: fullName,
        full_name: fullName,
        birth_year: bYear,
        death_year: dYear,
        nationality: "International",
        birth_place: null,
        era: inferEraFromBirthYear(bYear || 1900),
        avatar_url: c.portrait || null,
        short_bio: `${fullName} — classical composer indexed via OpenOpus.`,
        imslp_url: imslpUrl,
        source_url: imslpUrl,
        sources: imslpUrl ? ["OpenOpus", "IMSLP"] : ["OpenOpus"],
      });
    }
  }

  return candidates.slice(0, 4);
}

export interface ParsedImslpMovement {
  movement_number: number;
  label?: string | null;
  title: string;
  tempo_marking: string | null;
  duration_seconds?: number | null;
  duration_no_repeats_seconds?: number | null;
}

const ROMAN_LABELS = [
  "I.", "II.", "III.", "IV.", "V.", "VI.", "VII.", "VIII.", "IX.", "X.",
  "XI.", "XII.", "XIII.", "XIV.", "XV.", "XVI.", "XVII.", "XVIII.", "XIX.", "XX.",
];

const ROMAN_ORDER_MAP: Record<string, number> = {
  I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10,
  XI: 11, XII: 12, XIII: 13, XIV: 14, XV: 15, XVI: 16, XVII: 17, XVIII: 18, XIX: 19, XX: 20,
};

/**
 * Extracts an explicit leading Roman or Arabic movement number from a raw
 * movement title (e.g. " IV. Allegro" -> { order: 4, label: "IV.", title: "Allegro" }).
 */
export function parseMovementPrefix(raw: string): {
  order: number | null;
  label: string | null;
  title: string;
} {
  const trimmed = raw.trim();
  const romanMatch = trimmed.match(/^([IVX]{1,4})(?:\.|(?:\s*[:\-–—\)]))\s+(.+)$/);
  if (romanMatch && ROMAN_ORDER_MAP[romanMatch[1]]) {
    const order = ROMAN_ORDER_MAP[romanMatch[1]];
    return {
      order,
      label: `${romanMatch[1]}.`,
      title: romanMatch[2].trim(),
    };
  }
  const numMatch = trimmed.match(/^(?:No\.?\s*)?(\d{1,2})(?:\.|(?:\s*[:\-–—\)]))\s+(.+)$/i);
  if (numMatch) {
    const order = Number(numMatch[1]);
    if (order >= 1 && order <= 40) {
      return {
        order,
        label: ROMAN_LABELS[order - 1] ?? `${order}.`,
        title: numMatch[2].trim(),
      };
    }
  }
  return { order: null, label: null, title: trimmed };
}

/**
 * Guarantees movements are sorted in canonical Roman/numeric order whenever
 * explicit movement numbers exist, strips redundant leading numerals from
 * titles, and re-indexes `movement_number` sequentially (1..N).
 */
export function normalizeAndOrderMovements(
  movs: ParsedImslpMovement[]
): ParsedImslpMovement[] {
  if (movs.length === 0) return [];
  const enriched = movs.map((m, idx) => {
    const parsedTitle = parseMovementPrefix(m.title || "");
    const parsedLabel = m.label ? parseMovementPrefix(`${m.label} x`) : { order: null };
    const explicitOrder = parsedTitle.order ?? parsedLabel.order;
    return {
      mov: {
        ...m,
        title: parsedTitle.title || m.title.trim(),
        tempo_marking:
          m.tempo_marking &&
          m.tempo_marking.trim().toLowerCase() === m.title.trim().toLowerCase()
            ? (parsedTitle.title || m.title.trim()).split(/[—–(]/)[0].trim().slice(0, 60) || null
            : m.tempo_marking,
      },
      explicitOrder,
      origIdx: idx,
    };
  });

  // Sort by explicit Roman/Arabic order if at least half the movements carry one
  const withExplicit = enriched.filter((e) => e.explicitOrder != null).length;
  if (withExplicit >= Math.max(2, Math.ceil(enriched.length / 2))) {
    enriched.sort(
      (a, b) =>
        (a.explicitOrder ?? 999) - (b.explicitOrder ?? 999) ||
        a.origIdx - b.origIdx
    );
  }

  return enriched.map((e, idx) => ({
    ...e.mov,
    movement_number: idx + 1,
    label: ROMAN_LABELS[idx] ?? `${idx + 1}.`,
  }));
}

/**
 * Fetches ordered movement titles & median durations (in seconds) from the
 * iTunes / Apple Music public classical catalog API. Fast (< 1s), no API key,
 * filters out arrangements, and computes median track lengths across albums.
 */
export async function fetchItunesMovementsWithDurations(
  workTitle: string,
  composerName: string,
  options?: {
    catalogDisplay?: string | null;
    instrumentation?: string | null;
    expectedMovementsCount?: number | null;
  }
): Promise<ParsedImslpMovement[]> {
  const composerLast = composerName.trim().split(/\s+/).pop() || "";
  const queryParts = [composerLast, workTitle, options?.catalogDisplay]
    .filter(Boolean)
    .join(" ");

  try {
    const res = await fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(
        queryParts
      )}&media=music&entity=song&limit=100`,
      { headers: { "User-Agent": UA } }
    );
    if (!res.ok) return [];
    const json = (await res.json()) as {
      results?: {
        collectionId?: number;
        collectionName?: string;
        trackNumber?: number;
        discNumber?: number;
        trackName?: string;
        trackTimeMillis?: number;
      }[];
    };
    const results = json.results ?? [];
    if (results.length === 0) return [];

    const escapeRx = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    let workFilterRe: RegExp | null = null;
    if (options?.catalogDisplay) {
      const m = options.catalogDisplay.trim().match(/^([A-Za-z]+\.?)\s*(\d+[a-z]?)/i);
      if (m) {
        workFilterRe = new RegExp(
          `\\b${escapeRx(m[1].replace(/\.$/, ""))}\\.?\\s*${escapeRx(m[2])}\\b`,
          "i"
        );
      }
    }
    if (!workFilterRe) {
      const numMatch = workTitle.match(/\bNo\.?\s*(\d+)\b/i);
      const firstWord = workTitle.split(/\s+/)[0] || "";
      if (numMatch && firstWord.length >= 4) {
        workFilterRe = new RegExp(
          `\\b${escapeRx(firstWord)}\\b.*\\bNo\\.?\\s*${numMatch[1]}\\b`,
          "i"
        );
      }
    }

    const workCtx = `${workTitle} ${options?.instrumentation || ""}`.toLowerCase();
    const arrChecks: [string, RegExp][] = [
      ["guitar", /\bguitar\b/],
      ["mandolin", /\bmandolin\b/],
      ["marimba", /\bmarimba\b/],
      ["accordion", /\baccordion\b/],
      ["saxophone", /\bsaxophone\b/],
      ["harp", /\bharp\b/],
      ["lute", /\blute\b/],
      ["arr.", /\barr\.\b|\btranscribed\b|\btranscription\b/],
    ];

    interface TrackCandidate {
      trackNumber: number;
      discNumber: number;
      order: number | null;
      label: string | null;
      title: string;
      duration_seconds: number;
    }

    const byAlbum = new Map<number, TrackCandidate[]>();

    for (const t of results) {
      if (!t.collectionId || !t.trackTimeMillis || !t.trackName) continue;
      const sec = Math.round(t.trackTimeMillis / 1000);
      if (sec < 15 || sec > 3600) continue;

      const combined = `${t.trackName} ${t.collectionName || ""}`.toLowerCase();
      if (arrChecks.some(([lbl, rx]) => rx.test(combined) && !workCtx.includes(lbl))) {
        continue;
      }
      if (workFilterRe && !workFilterRe.test(t.trackName)) continue;

      const colonIdx = t.trackName.lastIndexOf(":");
      const dashIdx = t.trackName.lastIndexOf(" - ");
      const splitIdx = Math.max(colonIdx, dashIdx);
      let part =
        splitIdx !== -1
          ? t.trackName.slice(splitIdx + (splitIdx === dashIdx ? 3 : 1)).trim()
          : t.trackName.trim();
      part = part
        .replace(/\s*[\(\[](?:live|remaster|mono|stereo|bonus)[^\)\]]*[\)\]]\s*$/gi, "")
        .trim();

      let order: number | null = null;
      let label: string | null = null;
      const romanMatch = part.match(/^([IVX]{1,4})\.\s+(.+)$/);
      if (romanMatch && ROMAN_ORDER_MAP[romanMatch[1]]) {
        order = ROMAN_ORDER_MAP[romanMatch[1]];
        label = `${romanMatch[1]}.`;
        part = romanMatch[2].trim();
      } else {
        const numMatch = part.match(/^(\d{1,2})\.\s+(.+)$/);
        if (numMatch) {
          order = Number(numMatch[1]);
          label = ROMAN_LABELS[order - 1] ?? `${order}.`;
          part = numMatch[2].trim();
        }
      }
      if (!part || part.length < 2 || part.length > 140) continue;

      const list = byAlbum.get(t.collectionId) ?? [];
      list.push({
        trackNumber: t.trackNumber || 0,
        discNumber: t.discNumber || 1,
        order,
        label,
        title: part,
        duration_seconds: sec,
      });
      byAlbum.set(t.collectionId, list);
    }

    const targetCount = options?.expectedMovementsCount ?? null;
    const candidateAlbums: { tracks: TrackCandidate[]; score: number }[] = [];
    for (const tracks of byAlbum.values()) {
      tracks.sort(
        (a, b) =>
          a.discNumber - b.discNumber ||
          (a.order ?? a.trackNumber) - (b.order ?? b.trackNumber) ||
          a.trackNumber - b.trackNumber
      );
      const dedup: TrackCandidate[] = [];
      const seen = new Set<string | number>();
      for (const tr of tracks) {
        const key = tr.order ?? tr.title.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        dedup.push(tr);
      }
      if (dedup.length < 2 && targetCount !== 1) continue;
      if (dedup.length > 24) continue;
      const hasRoman = dedup.filter((d) => d.order != null).length;
      const exactBonus = targetCount && dedup.length === targetCount ? 50 : 0;
      candidateAlbums.push({
        tracks: dedup,
        score: exactBonus + hasRoman * 4 + dedup.length,
      });
    }

    if (candidateAlbums.length === 0) return [];
    candidateAlbums.sort((a, b) => b.score - a.score);
    const primary = candidateAlbums[0].tracks;
    const sameLength = candidateAlbums
      .filter((a) => a.tracks.length === primary.length)
      .slice(0, 12);

    return primary.map((tr, idx) => {
      const rawDurations = sameLength
        .map((a) => a.tracks[idx]?.duration_seconds)
        .filter((n): n is number => typeof n === "number" && n > 0)
        .sort((a, b) => a - b);

      // Trim extreme abridged/excerpt outliers (< 55% of upper-median)
      const upperRef =
        rawDurations.length > 0
          ? rawDurations[Math.min(rawDurations.length - 1, Math.floor(rawDurations.length * 0.7))]
          : tr.duration_seconds;
      const durations =
        rawDurations.length >= 3
          ? rawDurations.filter((d) => d >= upperRef * 0.55)
          : rawDurations;

      let standardSec =
        durations.length > 0
          ? durations[Math.floor(durations.length / 2)]
          : tr.duration_seconds;
      let noRepeatsSec: number | null = null;

      // Detect bimodal repeat split across >= 4 recordings (e.g. exposition repeat adds 18%–45% and >= 60s)
      if (durations.length >= 4) {
        const lowQ = durations[Math.floor(durations.length * 0.2)];
        const highQ = durations[Math.floor(durations.length * 0.75)];
        const diff = highQ - lowQ;
        if (diff >= 60 && highQ / lowQ >= 1.18 && highQ / lowQ <= 1.65) {
          standardSec = highQ;
          noRepeatsSec = lowQ;
        }
      }

      return {
        movement_number: idx + 1,
        label: tr.label ?? ROMAN_LABELS[idx] ?? `${idx + 1}.`,
        title: tr.title,
        tempo_marking: tr.title.split(/[—–(]/)[0].trim().slice(0, 60) || null,
        duration_seconds: standardSec,
        duration_no_repeats_seconds: noRepeatsSec,
      };
    });
  } catch {
    return [];
  }
}

function parseInlineMovementDurationSec(text: string): number | null {
  const mmss = text.match(/\(\s*(?:ca\.?\s*)?(\d{1,2}):([0-5]\d)\s*\)/);
  if (mmss) return Number(mmss[1]) * 60 + Number(mmss[2]);
  const mins = text.match(/\(\s*(?:ca\.?\s*)?(\d{1,2})\s*(?:min|')\s*\)/i);
  if (mins) return Number(mins[1]) * 60;
  return null;
}

export function inferEnsembleSizeCategory(
  genre: string,
  instrumentation?: string | null
):
  | "solo"
  | "duo"
  | "chamber"
  | "chamber_orchestra"
  | "full_orchestra"
  | "choral"
  | "opera_stage"
  | null {
  const g = String(genre || "").toLowerCase();
  const i = String(instrumentation || "").toLowerCase();
  const combined = `${g} ${i}`;
  if (g === "opera" || g === "ballet" || g === "stage & incidental") {
    return "opera_stage";
  }
  if (g === "sacred" || g === "choral & vocal" || /\bchoir\b|\bchorus\b|\bsatb\b/.test(i)) {
    return "choral";
  }
  if (g === "symphony" || g === "orchestral" || g === "concerto") {
    if (/chamber orchestra|strings\b|string orchestra/i.test(i) && !/full orchestra|winds|brass/i.test(i)) {
      return "chamber_orchestra";
    }
    return "full_orchestra";
  }
  if (g === "piano solo" || g === "solo instrumental") {
    return /piano|accompaniment|and|&/.test(i) && !/solo piano|unaccompanied/i.test(i)
      ? "duo"
      : "solo";
  }
  if (g === "chamber") {
    if (/sonata|duo|2\s+/.test(combined) && !/trio|quartet|quintet|sextet|octet/.test(combined)) {
      return "duo";
    }
    return "chamber";
  }
  return null;
}

/**
 * Fetches ordered movement titles & median recording durations (in seconds)
 * from MusicBrainz work-rels (`parts`) + recordings.
 * Respects MusicBrainz's 1 req/sec rate limit with polite pacing & 503 retry.
 */
function stripDiacritics(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function simplifyClassicalQuery(workTitle: string, composerName: string): string {
  const base = (stripCatalogSuffix(workTitle) || workTitle)
    .replace(/\s+in\s+[A-G](?:[\s-]?(?:flat|sharp|#|b))?\s+(?:major|minor)\b/gi, "")
    .replace(/,\s*(?:op\.?|bwv|k\.?|kv\.?|hob\.?|rv|d\.?|b\.?|s\.?|wwv|woo|hwv)\s*[\w./-]+/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  const last = stripDiacritics(composerName.trim().split(/\s+/).pop() || "");
  return [stripDiacritics(base), last].filter(Boolean).join(" ").trim();
}

/**
 * Queries Wikidata EntityData directly via Q-ID (from Wikipedia's wikibase_item).
 * Unlocks exact composition year (P571), premiere date (P1191), IMSLP ID (P839),
 * MusicBrainz Work ID (P435), and duration (P2047) with zero search ambiguity.
 */
export async function fetchWikidataWorkPivot(
  qid: string
): Promise<WikidataWorkPivot | null> {
  const cleanQid = qid.trim().toUpperCase();
  if (!/^Q\d+$/.test(cleanQid)) return null;

  try {
    const res = await fetch(
      `https://www.wikidata.org/wiki/Special:EntityData/${cleanQid}.json`,
      { headers: { "User-Agent": UA, Accept: "application/json" } }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      entities?: Record<
        string,
        {
          claims?: Record<
            string,
            Array<{
              mainsnak?: {
                datavalue?: {
                  value?:
                    | string
                    | { time?: string; amount?: string; unit?: string };
                };
              };
            }>
          >;
        }
      >;
    };
    const claims = json.entities?.[cleanQid]?.claims;
    if (!claims) return null;

    const firstString = (prop: string): string | null => {
      const v = claims[prop]?.[0]?.mainsnak?.datavalue?.value;
      return typeof v === "string" && v.trim() ? v.trim() : null;
    };

    const parseWikidataTime = (
      prop: string
    ): { year: number | null; isoDate: string | null } => {
      const v = claims[prop]?.[0]?.mainsnak?.datavalue?.value;
      const t = typeof v === "object" && v && "time" in v ? v.time : null;
      if (!t) return { year: null, isoDate: null };
      const m = t.match(/^[+-]?(\d{4})-(\d{2})-(\d{2})/);
      if (!m) return { year: null, isoDate: null };
      const yr = Number(m[1]);
      if (yr < 1000 || yr > 2100) return { year: null, isoDate: null };
      const mo = Number(m[2]);
      const day = Number(m[3]);
      const isoDate =
        mo >= 1 && mo <= 12 && day >= 1 && day <= 31
          ? `${m[1]}-${m[2]}-${m[3]}`
          : null;
      return { year: yr, isoDate };
    };

    const inception = parseWikidataTime("P571");
    const pubDate = parseWikidataTime("P577");
    const premiere = parseWikidataTime("P1191");
    const imslpId = firstString("P839");
    const mbid = firstString("P435");

    let durationMinutes: number | null = null;
    const durVal = claims["P2047"]?.[0]?.mainsnak?.datavalue?.value;
    if (typeof durVal === "object" && durVal && "amount" in durVal && durVal.amount) {
      const num = Math.abs(Number(durVal.amount));
      const unit = durVal.unit || "";
      if (Number.isFinite(num) && num > 0) {
        if (unit.endsWith("Q11574")) {
          durationMinutes = Math.max(1, Math.round(num / 60));
        } else if (unit.endsWith("Q7727")) {
          durationMinutes = Math.max(1, Math.round(num));
        }
      }
    }

    return {
      qid: cleanQid,
      year_composed: inception.year || pubDate.year || premiere.year || null,
      premiere_date: premiere.isoDate,
      imslp_url: imslpId
        ? `https://imslp.org/wiki/${encodeURIComponent(imslpId.replace(/ /g, "_"))}`
        : null,
      musicbrainz_id: mbid,
      duration_minutes: durationMinutes,
    };
  } catch {
    return null;
  }
}

/**
 * Parses numbered or bulleted movement lists from a Wikipedia work article's
 * Structure / Movements / Form section.
 */
export async function fetchWikipediaWorkMovements(
  wikiTitle: string,
  lang: WikiLang = "en"
): Promise<ParsedImslpMovement[]> {
  if (!wikiTitle.trim()) return [];
  try {
    const res = await fetch(
      `https://${lang}.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(
        wikiTitle
      )}&prop=wikitext&format=json`,
      { headers: { "User-Agent": UA, Accept: "application/json" } }
    );
    if (!res.ok) return [];
    const json = (await res.json()) as {
      parse?: { wikitext?: { "*"?: string } };
    };
    const wt = json.parse?.wikitext?.["*"] || "";
    if (!wt) return [];

    const secMatch = wt.match(
      /==+\s*(?:Structure|Movements?|Instrumentation and structure|Form|Composition|Структура|Частини|Sätze|Mouvements)\s*==+([\s\S]{0,4500}?)(?:\n==[^=]|$)/i
    );
    const searchRegion = secMatch ? secMatch[1] : wt.slice(0, 5000);

    const lines = searchRegion.split("\n");
    const rawMovs: ParsedImslpMovement[] = [];
    const TEMPO_OR_FORM_RE =
      /\b(allegro|andante|andantino|adagio|largo|larghetto|lento|moderato|presto|prestissimo|vivace|scherzo|menuet|minuet|finale|rondo|grave|maestoso|agitato|cantabile|animato|appassionato|molto|poco|con\s+(?:brio|moto|fuoco|spirito)|pr[ée]lude|allemande|courante|sarabande|gigue|bourr[ée]e|gavotte|toccata|fugue|variations?|intermezzo|romance|nocturne|march|marche|valse|waltz|polonaise|aria|recitative|overture|kyrie|gloria|credo|sanctus|agnus)\b/i;

    for (const rawLine of lines) {
      const m = rawLine.match(/^\s*(?:#|\*|:)\s+(.+)$/);
      if (!m) {
        if (rawMovs.length >= 2) break;
        continue;
      }
      const cleaned = m[1]
        .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, "")
        .replace(/<ref[^/]*\/>/gi, "")
        .replace(/\{\{[^}]*\}\}/g, "")
        .replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g, "$1")
        .replace(/''+/g, "")
        .replace(/\s+/g, " ")
        .trim();

      if (cleaned.length < 3 || cleaned.length > 160) continue;
      if (/^\d+\s+(?:flutes?|oboes?|clarinets?|bassoons?|horns?|trumpets?|trombones?|tuba|timpani|strings?)/i.test(cleaned)) {
        continue;
      }

      if (TEMPO_OR_FORM_RE.test(cleaned) || /^(?:[IVX]{1,4}\.|\d+\.)\s+/i.test(cleaned)) {
        const parsed = parseMovementPrefix(cleaned);
        const cleanTitle = parsed.title.replace(/\s*\([^)]{25,}\)\s*$/, "").trim();
        if (cleanTitle.length >= 2) {
          rawMovs.push({
            movement_number: rawMovs.length + 1,
            label: parsed.label,
            title: cleanTitle,
            tempo_marking: cleanTitle,
            duration_seconds: null,
          });
        }
      }
      if (rawMovs.length >= 16) break;
    }

    if (rawMovs.length < 2) return [];
    return normalizeAndOrderMovements(rawMovs);
  } catch {
    return [];
  }
}

export interface ParsedOperaRole {
  role_name: string;
  voice_type: string;
  fach: string | null;
  description: string | null;
  premiere_singer: string | null;
  is_lead: boolean;
  sort_order: number;
}

export interface ParsedOperaActSynopsis {
  act_label: string;
  title?: string;
  setting?: string;
  summary: string;
}

export interface OperaWikiEnrichment {
  librettist: string | null;
  original_language: string | null;
  literary_source: string | null;
  setting_place: string | null;
  setting_time: string | null;
  premiere_venue: string | null;
  cycle_name: string | null;
  acts_count: number | null;
  full_libretto_url: string | null;
  act_synopses: ParsedOperaActSynopsis[];
  roles: ParsedOperaRole[];
  sources: string[];
}

function cleanWikitextProse(raw: string): string {
  return raw
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, "")
    .replace(/<ref[^/]*\/>/gi, "")
    .replace(/\[\[(?:File|Image):[^\]]+\]\]/gi, "")
    .replace(/\{\{(?:lang|lang-[a-z-]+)\|[^|}]+\|([^}|]+)[^}]*\}\}/gi, "$1")
    .replace(/\{\{(?:ill|interlanguage link)\|([^|}]+)[^}]*\}\}/gi, "$1")
    .replace(/\{\{nowrap\|([^}]+)\}\}/gi, "$1")
    .replace(/\{\{[^}]*\}\}/g, "")
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g, "$1")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/''+/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&ndash;/gi, "–")
    .replace(/&mdash;/gi, "—")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeOperaVoiceType(raw: string): {
  voiceType: string;
  fach: string | null;
} | null {
  const cleaned = raw.replace(/\s+/g, " ").trim();
  const lower = cleaned.toLowerCase();
  if (!lower) return null;

  let voiceType: string | null = null;
  if (/\bbass[\s-]*baritone\b|\bbaritone[\s-]*bass\b|\bheldenbariton\b/.test(lower)) {
    voiceType = "Bass-Baritone";
  } else if (/\bmezzo[\s-]*soprano\b|\bmezzo\b/.test(lower)) {
    voiceType = "Mezzo-Soprano";
  } else if (/\bcontralto\b|\balto\b/.test(lower)) {
    voiceType = "Contralto";
  } else if (/\bcountertenor\b|\bcontratenor\b|\bcastrato\b/.test(lower)) {
    voiceType = "Countertenor";
  } else if (/\bsoprano\b|\bsoubrette\b|\btreble\b/.test(lower)) {
    voiceType = "Soprano";
  } else if (/\btenor\b|\bheldentenor\b|\bhaute[\s-]*contre\b/.test(lower)) {
    voiceType = "Tenor";
  } else if (/\bbaritone\b/.test(lower)) {
    voiceType = "Baritone";
  } else if (/\bbass\b|\bbasso\b/.test(lower)) {
    voiceType = "Bass";
  } else if (/\bspoken\b|\bspeaking\b|\bsilent\b|\bmime\b|\bnarrator\b/.test(lower)) {
    voiceType = "Spoken";
  }

  if (!voiceType) return null;

  const isMoreSpecific =
    cleaned.length <= 42 &&
    cleaned.toLowerCase() !== voiceType.toLowerCase() &&
    !/^(or|and)\b/i.test(cleaned);

  const fach = isMoreSpecific
    ? cleaned
        .split(/\s+/)
        .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
        .join(" ")
    : null;

  return { voiceType, fach };
}

function parseWikipediaOperaRoles(wt: string): ParsedOperaRole[] {
  const secMatch = wt.match(
    /==+\s*(?:Roles|Cast|Characters|Dramatis personae)\s*==+([\s\S]{0,12000}?)(?:\n==[^=]|$)/i
  );
  if (!secMatch) return [];
  const section = secMatch[1];
  const tableMatch = section.match(/\{\|[\s\S]*?\|\}/);
  if (!tableMatch) return [];

  const rawRows = tableMatch[0].split(/\n\|-+/);
  let roleCol = 0;
  let voiceCol = 1;
  let singerCol = 2;
  let headerParsed = false;

  const roles: ParsedOperaRole[] = [];

  for (const rawRow of rawRows) {
    const lines = rawRow
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("{|") && !l.startsWith("|}") && !l.startsWith("|+"));
    if (lines.length === 0) continue;

    // Detect header row (lines starting with !)
    if (!headerParsed && lines.some((l) => l.startsWith("!"))) {
      const headerCells: string[] = [];
      for (const line of lines) {
        if (!line.startsWith("!")) continue;
        const parts = line.slice(1).split("!!");
        for (const p of parts) {
          const cellText = p.includes("|") ? p.split("|").slice(1).join("|") : p;
          headerCells.push(cleanWikitextProse(cellText).toLowerCase());
        }
      }
      if (headerCells.length >= 2) {
        const rIdx = headerCells.findIndex((h) => /role|character|name/.test(h));
        const vIdx = headerCells.findIndex((h) => /voice|type|fach/.test(h));
        const sIdx = headerCells.findIndex((h) => /premiere|cast|creator|singer|original/.test(h));
        if (rIdx >= 0) roleCol = rIdx;
        if (vIdx >= 0) voiceCol = vIdx;
        if (sIdx >= 0) singerCol = sIdx;
        headerParsed = true;
        continue;
      }
    }

    const cells: string[] = [];
    for (const line of lines) {
      if (line.startsWith("!")) continue;
      if (!line.startsWith("|")) continue;
      const parts = line.slice(1).split("||");
      for (const p of parts) {
        // Strip wikitable cell attributes like `rowspan="2" |`
        let val = p;
        const attrPipe = val.match(/^\s*(?:rowspan|colspan|style|align|class|scope)\s*=[^|]*\|(.*)$/i);
        if (attrPipe) val = attrPipe[1];
        cells.push(cleanWikitextProse(val));
      }
    }

    if (cells.length < 2) continue;
    const rawRoleCell = cells[roleCol] || "";
    const rawVoiceCell = cells[voiceCol] || "";
    const rawSingerCell = cells[singerCol] || "";

    if (!rawRoleCell || !rawVoiceCell) continue;
    if (/^(chorus|satb|choir|ensemble|soldiers|peasants|villagers|guests|crowd)\b/i.test(rawRoleCell)) {
      continue;
    }

    const voice = normalizeOperaVoiceType(rawVoiceCell);
    if (!voice) continue;

    // Split "Don Giovanni, a young licentious nobleman" into name + short bio
    let roleName = rawRoleCell;
    let roleDesc: string | null = null;
    const commaIdx = rawRoleCell.indexOf(",");
    if (commaIdx > 2 && commaIdx < 48 && rawRoleCell.length - commaIdx > 8) {
      roleName = rawRoleCell.slice(0, commaIdx).trim();
      const rest = rawRoleCell.slice(commaIdx + 1).trim();
      roleDesc = rest.charAt(0).toUpperCase() + rest.slice(1);
    }

    if (roleName.length < 2 || roleName.length > 90) continue;

    roles.push({
      role_name: roleName,
      voice_type: voice.voiceType,
      fach: voice.fach,
      description: roleDesc ? roleDesc.slice(0, 220) : null,
      premiere_singer:
        rawSingerCell && rawSingerCell.length >= 3 && rawSingerCell.length <= 90 && !/^—|^-|^\?$/.test(rawSingerCell)
          ? rawSingerCell
          : null,
      is_lead: roles.length < 4,
      sort_order: roles.length + 1,
    });

    if (roles.length >= 16) break;
  }

  return roles;
}

function parseWikipediaOperaSynopsis(wt: string): {
  settingPlace: string | null;
  settingTime: string | null;
  acts: ParsedOperaActSynopsis[];
} {
  const secMatch = wt.match(
    /==+\s*(?:Synopsis|Plot)\s*==+([\s\S]{0,22000}?)(?:\n==[^=]|$)/i
  );
  if (!secMatch) {
    return { settingPlace: null, settingTime: null, acts: [] };
  }

  const section = secMatch[1];
  let settingPlace: string | null = null;
  let settingTime: string | null = null;

  const placeM = section.match(/(?:'''|'')?\s*(?:Place|Setting|Location)\s*:?\s*(?:'''|'')?\s*([^\n]{3,140})/i);
  if (placeM) settingPlace = cleanWikitextProse(placeM[1]).replace(/\.$/, "");

  const timeM = section.match(/(?:'''|'')?\s*Time\s*:?\s*(?:'''|'')?\s*([^\n]{3,140})/i);
  if (timeM) settingTime = cleanWikitextProse(timeM[1]).replace(/\.$/, "");

  const actHeaderRe = /\n===\s*([^=\n]+?)\s*===\s*\n/g;
  const matches: Array<{ heading: string; start: number; bodyStart: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = actHeaderRe.exec(`\n${section}`)) !== null) {
    matches.push({
      heading: cleanWikitextProse(m[1]),
      start: m.index,
      bodyStart: m.index + m[0].length,
    });
  }

  const acts: ParsedOperaActSynopsis[] = [];
  const paddedSection = `\n${section}`;

  for (let i = 0; i < matches.length; i++) {
    const cur = matches[i];
    if (!/^(?:prologue|act\s+[ivx\d]+|epilogue|part\s+[ivx\d]+|scene\s+[ivx\d]+)/i.test(cur.heading)) {
      continue;
    }
    const end = i + 1 < matches.length ? matches[i + 1].start : paddedSection.length;
    const rawBody = paddedSection.slice(cur.bodyStart, end);

    // Strip any sub-headers (==== Scene 1 ====) into inline spacing & drop leading Setting/Place italics
    const paragraphs = rawBody
      .replace(/====[^=\n]+====/g, "")
      .split(/\n\s*\n/)
      .map((p) => cleanWikitextProse(p))
      .filter((p) => p.length >= 45 && !/^(?:see also|main article|further information)/i.test(p));

    if (paragraphs.length === 0) continue;

    let actLabel = cur.heading;
    let actTitle: string | undefined;
    const colonSplit = cur.heading.match(/^((?:Prologue|Epilogue|Act\s+[IVX\d]+|Part\s+[IVX\d]+))\s*[:–—-]\s*(.+)$/i);
    if (colonSplit) {
      actLabel = colonSplit[1].trim();
      actTitle = colonSplit[2].trim();
    }

    const joined = paragraphs.slice(0, 2).join(" ");
    const summary = trimToCompleteSentence(joined, 760);
    if (summary.length < 40) continue;

    acts.push({
      act_label: actLabel,
      ...(actTitle ? { title: actTitle } : {}),
      summary,
    });
    if (acts.length >= 6) break;
  }

  return { settingPlace, settingTime, acts };
}

/**
 * Fetches rich opera dramatic metadata from Wikidata (librettist P87, language P407,
 * literary source P144, setting P840, premiere venue P4647, cycle P179) and Wikipedia
 * wikitext (Roles wikitable + Act-by-Act Synopsis + public-domain libretto link).
 */
export async function fetchOperaEnrichmentFromWiki(params: {
  qid?: string | null;
  wikiTitle?: string | null;
  wikiLang?: WikiLang;
}): Promise<OperaWikiEnrichment | null> {
  const cleanQid = params.qid?.trim().toUpperCase() || null;
  const wikiTitle = params.wikiTitle?.trim() || null;
  const wikiLang: WikiLang = params.wikiLang || "en";

  if (!cleanQid && !wikiTitle) return null;

  const sources: string[] = [];
  let librettist: string | null = null;
  let originalLanguage: string | null = null;
  let literarySource: string | null = null;
  let settingPlace: string | null = null;
  let settingTime: string | null = null;
  let premiereVenue: string | null = null;
  let cycleName: string | null = null;
  let fullLibrettoUrl: string | null = null;
  let roles: ParsedOperaRole[] = [];
  let actSynopses: ParsedOperaActSynopsis[] = [];

  const [wdRes, wikiRes] = await Promise.all([
    cleanQid && /^Q\d+$/.test(cleanQid)
      ? fetch(`https://www.wikidata.org/wiki/Special:EntityData/${cleanQid}.json`, {
          headers: { "User-Agent": UA, Accept: "application/json" },
        })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
      : Promise.resolve(null),
    wikiTitle
      ? fetch(
          `https://${wikiLang}.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(
            wikiTitle
          )}&prop=wikitext&format=json`,
          { headers: { "User-Agent": UA, Accept: "application/json" } }
        )
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
      : Promise.resolve(null),
  ]);

  // 1. Parse Wikidata claims & resolve Q-IDs in one batch
  if (wdRes && cleanQid) {
    type WdEntity = {
      claims?: Record<
        string,
        Array<{ mainsnak?: { datavalue?: { value?: { id?: string } | string } } }>
      >;
    };
    const claims = (wdRes as { entities?: Record<string, WdEntity> }).entities?.[cleanQid]?.claims;
    if (claims) {
      const getQids = (prop: string, max = 2): string[] => {
        const list = claims[prop] || [];
        const ids: string[] = [];
        for (const item of list) {
          const val = item?.mainsnak?.datavalue?.value;
          if (typeof val === "object" && val && typeof val.id === "string" && /^Q\d+$/.test(val.id)) {
            ids.push(val.id);
          }
          if (ids.length >= max) break;
        }
        return ids;
      };

      const libQids = getQids("P87", 2);
      const langQids = getQids("P407", 1);
      const sourceQids = getQids("P144", 1);
      const settingQids = getQids("P840", 1);
      const venueQids = getQids("P4647", 1);
      const cycleQids = getQids("P179", 1);

      const allIds = Array.from(
        new Set([...libQids, ...langQids, ...sourceQids, ...settingQids, ...venueQids, ...cycleQids])
      );

      if (allIds.length > 0) {
        try {
          const lblRes = await fetch(
            `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${allIds.join(
              "|"
            )}&props=labels&languages=en&format=json`,
            { headers: { "User-Agent": UA, Accept: "application/json" } }
          );
          if (lblRes.ok) {
            const lblJson = (await lblRes.json()) as {
              entities?: Record<string, { labels?: { en?: { value?: string } } }>;
            };
            const labelOf = (id?: string) =>
              id ? lblJson.entities?.[id]?.labels?.en?.value || null : null;

            const libLabels = libQids.map(labelOf).filter((x): x is string => Boolean(x));
            if (libLabels.length > 0) librettist = libLabels.join(" & ");
            originalLanguage = labelOf(langQids[0]);
            literarySource = labelOf(sourceQids[0]);
            settingPlace = labelOf(settingQids[0]);
            premiereVenue = labelOf(venueQids[0]);
            cycleName = labelOf(cycleQids[0]);
            sources.push("Wikidata Opera");
          }
        } catch {
          // Ignore Wikidata label batch failure
        }
      }
    }
  }

  // 2. Parse Wikipedia wikitext (Roles + Act-by-Act Synopsis + public-domain libretto link)
  const wt =
    (wikiRes as { parse?: { wikitext?: { "*"?: string } } } | null)?.parse?.wikitext?.["*"] || "";
  if (wt) {
    roles = parseWikipediaOperaRoles(wt);
    const syn = parseWikipediaOperaSynopsis(wt);
    actSynopses = syn.acts;
    if (!settingPlace && syn.settingPlace) settingPlace = syn.settingPlace;
    if (!settingTime && syn.settingTime) settingTime = syn.settingTime;

    const libLinkMatch = wt.match(
      /https?:\/\/(?:[a-z]{2}\.wikisource\.org|opera\.stanford\.edu|www\.murashev\.com|www\.librettidopera\.it)[^\s\]}|"<>]+/i
    );
    if (libLinkMatch) {
      fullLibrettoUrl = libLinkMatch[0].replace(/[.,;)]+$/, "");
    }
    if (roles.length > 0 || actSynopses.length > 0) {
      sources.push("Wikipedia Opera");
    }
  }

  const hasAny =
    Boolean(
      librettist ||
        originalLanguage ||
        literarySource ||
        settingPlace ||
        premiereVenue ||
        cycleName ||
        fullLibrettoUrl
    ) ||
    roles.length > 0 ||
    actSynopses.length > 0;

  if (!hasAny) return null;

  return {
    librettist,
    original_language: originalLanguage,
    literary_source: literarySource,
    setting_place: settingPlace,
    setting_time: settingTime,
    premiere_venue: premiereVenue,
    cycle_name: cycleName,
    acts_count: actSynopses.length > 0 ? actSynopses.length : null,
    full_libretto_url: fullLibrettoUrl,
    act_synopses: actSynopses,
    roles,
    sources,
  };
}

/**
 * Searches Deezer's free public API for classical album recordings of the work
 * and extracts consecutive movement track titles + exact durations in seconds.
 */
export async function fetchDeezerMovementsWithDurations(
  workTitle: string,
  composerName: string,
  expectedCount?: number | null
): Promise<ParsedImslpMovement[]> {
  const simplified = simplifyClassicalQuery(workTitle, composerName);
  if (!simplified) return [];

  const numMatch = workTitle.match(/\bno\.?\s*(\d+)\b/i);
  const targetNum = numMatch ? numMatch[1] : null;
  const opMatch = workTitle.match(/\b(?:op\.?|bwv|k\.?|kv\.?|d\.?|b\.?)\s*(\d+)\b/i);
  const targetOp = opMatch ? opMatch[1] : null;

  try {
    const searchRes = await fetch(
      `https://api.deezer.com/search/album?q=${encodeURIComponent(simplified)}&limit=6`,
      { headers: { "User-Agent": UA, Accept: "application/json" } }
    );
    if (!searchRes.ok) return [];
    const searchJson = (await searchRes.json()) as {
      data?: Array<{ id: number; title: string; nb_tracks?: number }>;
    };
    const albums = (searchJson.data ?? []).filter(
      (a) => a.id && (a.nb_tracks ?? 0) >= 2 && (a.nb_tracks ?? 0) <= 30
    );

    const workFormMatch = workTitle.match(
      /\b(symphony|concerto|sonata|quartet|trio|quintet|suite|partita|serenade|mass|requiem|variations)\b/i
    );
    const workFormWord = workFormMatch ? workFormMatch[1].toLowerCase() : null;

    for (const album of albums.slice(0, 3)) {
      const tracksRes = await fetch(
        `https://api.deezer.com/album/${album.id}/tracks?limit=40`,
        { headers: { "User-Agent": UA, Accept: "application/json" } }
      );
      if (!tracksRes.ok) continue;
      const tracksJson = (await tracksRes.json()) as {
        data?: Array<{ title: string; duration: number }>;
      };
      const tracks = tracksJson.data ?? [];
      if (tracks.length < 2) continue;

      const matching = tracks.filter((t) => {
        const lower = stripDiacritics(t.title || "").toLowerCase();
        if (workFormWord && !lower.includes(workFormWord)) return false;
        if (targetNum) {
          const hasNum = new RegExp(`\\bno\\.?\\s*${targetNum}\\b`, "i").test(lower);
          const hasOp = targetOp
            ? new RegExp(`\\b(?:op\\.?|bwv|k\\.?|d\\.?|b\\.?)\\s*${targetOp}\\b`, "i").test(lower)
            : false;
          if (!hasNum && !hasOp) return false;
        }
        return t.duration >= 30 && t.duration <= 2400;
      });

      if (matching.length >= 2 && matching.length <= 12) {
        if (expectedCount && Math.abs(matching.length - expectedCount) > 2) {
          continue;
        }
        const parsed = matching.map((t, idx) => {
          const colonIdx = t.title.lastIndexOf(":");
          const dashIdx = t.title.lastIndexOf(" - ");
          const rawTail =
            colonIdx !== -1
              ? t.title.slice(colonIdx + 1).trim()
              : dashIdx !== -1
              ? t.title.slice(dashIdx + 3).trim()
              : t.title.trim();
          const pm = parseMovementPrefix(rawTail);
          return {
            movement_number: idx + 1,
            label: pm.label,
            title: pm.title || rawTail,
            tempo_marking: pm.title || rawTail,
            duration_seconds: t.duration,
          };
        });
        return normalizeAndOrderMovements(parsed);
      }
    }
    return [];
  } catch {
    return [];
  }
}

export async function fetchMusicBrainzMovementsWithDurations(
  workTitle: string,
  composerName: string,
  knownMbid?: string | null
): Promise<ParsedImslpMovement[]> {
  const baseTitle = stripCatalogSuffix(workTitle) || workTitle;
  const shortTitleQuery = baseTitle
    .replace(/\s+in\s+[A-G](?:-?(?:flat|sharp))?\s+(?:major|minor)\b/i, "")
    .replace(/,\s*(?:op\.?|bwv|k\.?|kv\.?|hob\.?|rv|d\.?|b\.?|s\.?)\s*[\w./-]+/gi, "")
    .trim();
  const composerLast = stripDiacritics(
    composerName.trim().split(/\s+/).pop() || ""
  );

  let lastMbCallAt = 0;
  const mbFetch = async (url: string): Promise<Response | null> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const waitMs = Math.max(0, 1100 - (Date.now() - lastMbCallAt));
      if (waitMs > 0) {
        await new Promise((r) => setTimeout(r, waitMs));
      }
      lastMbCallAt = Date.now();
      const res = await fetch(url, {
        headers: {
          "User-Agent": UA,
          Accept: "application/json",
        },
      });
      if (res.status === 503 && attempt === 0) {
        await new Promise((r) => setTimeout(r, 1400));
        continue;
      }
      return res;
    }
    return null;
  };

  try {
    const queryCandidates = [
      composerLast ? `${baseTitle} AND artist:${composerLast}` : baseTitle,
      shortTitleQuery && shortTitleQuery !== baseTitle && composerLast
        ? `${shortTitleQuery} AND artist:${composerLast}`
        : null,
    ].filter((q): q is string => Boolean(q));

    let topWork: { id: string; title: string } | undefined = knownMbid
      ? { id: knownMbid, title: workTitle }
      : undefined;
    if (!topWork) {
      for (const q of queryCandidates) {
        const searchRes = await mbFetch(
          `https://musicbrainz.org/ws/2/work/?query=${encodeURIComponent(q)}&fmt=json&limit=5`
        );
        if (!searchRes?.ok) continue;
        const searchJson = (await searchRes.json()) as {
          works?: { id: string; title: string }[];
        };
        topWork = (searchJson.works ?? []).find(
          (w) => w.id && !/:\s*([IVX]+\.|No\.\s*\d+)/i.test(w.title || "")
        );
        if (topWork?.id) break;
      }
    }
    if (!topWork?.id) return [];

    const relRes = await mbFetch(
      `https://musicbrainz.org/ws/2/work/${topWork.id}?inc=work-rels&fmt=json`
    );
    if (!relRes?.ok) return [];
    const relJson = (await relRes.json()) as {
      relations?: {
        type?: string;
        direction?: string;
        "ordering-key"?: number;
        work?: { id?: string; title?: string };
      }[];
    };

    const rawParts = (relJson.relations ?? [])
      .filter((r) => r.type === "parts" && r.direction === "forward" && r.work?.id && r.work?.title)
      .map((r, origIdx) => {
        const rawTitle = String(r.work?.title || "");
        const colonIdx = rawTitle.lastIndexOf(":");
        const afterColon = (colonIdx !== -1 ? rawTitle.slice(colonIdx + 1) : rawTitle).trim();
        const parsed = parseMovementPrefix(afterColon);
        return {
          rel: r,
          origIdx,
          orderingKey: typeof r["ordering-key"] === "number" ? r["ordering-key"] : null,
          parsedOrder: parsed.order,
          shortTitle: parsed.title,
        };
      });

    const parts = rawParts
      .sort(
        (a, b) =>
          (a.orderingKey ?? a.parsedOrder ?? 999) -
            (b.orderingKey ?? b.parsedOrder ?? 999) ||
          (a.parsedOrder ?? 999) - (b.parsedOrder ?? 999) ||
          a.origIdx - b.origIdx
      )
      .slice(0, 12);

    if (parts.length === 0) return [];

    const out: ParsedImslpMovement[] = [];
    for (let idx = 0; idx < parts.length; idx++) {
      const part = parts[idx];
      const shortTitle = part.shortTitle;

      let medianSec: number | null = null;
      try {
        const recRes = await mbFetch(
          `https://musicbrainz.org/ws/2/work/${part.rel.work?.id}?inc=recording-rels&fmt=json`
        );
        if (recRes?.ok) {
          const recJson = (await recRes.json()) as {
            relations?: {
              type?: string;
              recording?: { length?: number | null };
            }[];
          };
          const lengths = (recJson.relations ?? [])
            .map((r) => r.recording?.length)
            .filter((len): len is number => typeof len === "number" && len >= 15000 && len <= 3600000)
            .sort((a, b) => a - b);
          if (lengths.length > 0) {
            const mid = lengths[Math.floor(lengths.length / 2)];
            medianSec = Math.round(mid / 1000);
          }
        }
      } catch {
        // Non-fatal duration lookup error
      }

      out.push({
        movement_number: idx + 1,
        label: ROMAN_LABELS[idx] ?? `${idx + 1}.`,
        title: shortTitle || `Movement ${idx + 1}`,
        tempo_marking: shortTitle.split(/[—–(]/)[0].trim().slice(0, 60) || null,
        duration_seconds: medianSec,
      });
    }

    return normalizeAndOrderMovements(out);
  } catch {
    return [];
  }
}

function cleanWikiInline(raw: string): string {
  return raw
    .replace(
      /\{\{Key\|([a-g])([b#s]?)\}\}/g,
      (_, n, acc) =>
        `${n.toUpperCase()}${acc === "b" ? "-flat" : acc === "#" || acc === "s" ? "-sharp" : ""} minor`
    )
    .replace(
      /\{\{Key\|([A-G])([b#s]?)\}\}/g,
      (_, n, acc) =>
        `${n}${acc === "b" ? "-flat" : acc === "#" || acc === "s" ? "-sharp" : ""} major`
    )
    .replace(/\[\[([^\]|]+\|)?([^\]]+)\]\]/g, "$2")
    .replace(/\{\{[^}]*\}\}/g, "")
    .replace(/\{\{.*/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/''+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseImslpWorkInfo(wikitext: string) {
  const getField = (pattern: string) => {
    const m = wikitext.match(
      new RegExp(`^\\|[ \\t]*(?:${pattern})[ \\t]*=[ \\t]*([^\\r\\n]*)`, "im")
    );
    if (!m) return null;
    const cleaned = cleanWikiInline(m[1]);
    if (!cleaned || cleaned.startsWith("|") || cleaned.includes("=")) {
      return null;
    }
    return cleaned;
  };

  const yearRaw = getField("Year/Date of Composition|Composition Year");
  const yearMatch = yearRaw?.match(/\b(1[4-9]\d{2}|20[0-2]\d)\b/);
  const keyRaw = getField("Key");
  const instRaw = getField("Instrumentation");
  const durRaw = getField("Average Duration");
  const durMatch = durRaw?.match(/(\d+)\s*(?:min|m\b)/i);
  const catalogRaw = getField("Opus/Catalogue Number|Opus/Catalogue");
  const movHeaderRaw = getField("Movements Header|Movements/Sections");
  const movHeaderCountMatch = movHeaderRaw?.match(/\b(\d{1,2})\s+movements?\b/i);

  // Extract multi-line |Movements/Sections= block
  const movements: ParsedImslpMovement[] = [];
  const movBlockMatch = wikitext.match(
    /^\|[ \t]*Movements\/Sections[ \t]*=([\s\S]*?)(?=^\||^\}\})/im
  );
  if (movBlockMatch) {
    const lines = movBlockMatch[1].split(/\r?\n/);
    let num = 0;
    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;
      // Match `# Allegro moderato` or `* I. Allegro` or `1. Allegro`
      const itemMatch = trimmed.match(/^(?:#+|\*+|\d+\.)\s+(.+)$/);
      if (!itemMatch) continue;
      const cleaned = cleanWikiInline(itemMatch[1])
        .replace(/^(?:[IVXLCDM]+\.|\d+\.)\s*/, "")
        .trim();
      if (!cleaned || cleaned.length < 2 || cleaned.length > 140) continue;
      if (/^(?:movements?|sections?|act|part|book)\s*\d*$/i.test(cleaned)) continue;
      const durSec = parseInlineMovementDurationSec(cleaned);
      const cleanTitleNoDur = cleaned
        .replace(/\(\s*(?:ca\.?\s*)?(?:\d{1,2}:[0-5]\d|\d{1,2}\s*(?:min|'))\s*\)/gi, "")
        .trim();
      num++;
      if (num > 30) break;
      movements.push({
        movement_number: num,
        label: ROMAN_LABELS[num - 1] ?? `${num}.`,
        title: cleanTitleNoDur || cleaned,
        tempo_marking:
          (cleanTitleNoDur || cleaned).split(/[—–:(]/)[0].trim().slice(0, 60) ||
          null,
        duration_seconds: durSec,
      });
    }
  }

  const movementsCount =
    movements.length > 0
      ? movements.length
      : movHeaderCountMatch
        ? Number(movHeaderCountMatch[1])
        : null;

  return {
    year_composed: yearMatch ? Number(yearMatch[1]) : null,
    key_signature: keyRaw ? keyRaw.slice(0, 60) : null,
    instrumentation: instRaw ? instRaw.slice(0, 180) : null,
    duration_minutes: durMatch ? Number(durMatch[1]) : null,
    catalog_raw: catalogRaw ? catalogRaw.slice(0, 60) : null,
    movements_count: movementsCount,
    movements,
  };
}

/**
 * Fetches & parses the exact IMSLP `{{Work Info}}` wikitext from a known IMSLP URL.
 */
export async function fetchImslpWorkInfoByUrl(imslpUrl: string) {
  try {
    const u = new URL(imslpUrl);
    if (!u.hostname.includes("imslp.org")) return null;
    const rawPage = decodeURIComponent(
      u.pathname.replace(/^\/wiki\//i, "").replace(/_/g, " ")
    ).trim();
    if (!rawPage || rawPage.startsWith("Category:")) return null;

    const wtRes = await fetch(
      `https://imslp.org/api.php?action=parse&page=${encodeURIComponent(
        rawPage
      )}&prop=wikitext&format=json`,
      { headers: { "User-Agent": UA } }
    );
    if (!wtRes.ok) return null;
    const wtJson = (await wtRes.json()) as {
      parse?: { wikitext?: { "*"?: string } };
    };
    const wt = wtJson.parse?.wikitext?.["*"] || "";
    if (!wt) return null;
    return parseImslpWorkInfo(wt);
  } catch {
    return null;
  }
}

function stripCatalogSuffix(title: string): string {
  return title
    .replace(
      /,?\s*\b(?:Op\.?|BWV|KV|K\.?|Hob\.?|D\.?|S\.?|Sz\.?|TrV|WoO|RV|HWV|TWV|L\.?|M\.?|H\.?|B\.?)\s*[\dA-Za-z./-]+$/i,
      ""
    )
    .trim();
}

export async function lookupWorkCandidates(
  workQuery: string,
  composerQuery: string,
  options?: { includeComposerMeta?: boolean }
): Promise<EnrichedWorkCandidate[]> {
  const includeComposerMeta = options?.includeComposerMeta ?? true;
  const baseWorkQuery = stripCatalogSuffix(workQuery) || workQuery;
  const latinWork = CYRILLIC_RE.test(baseWorkQuery)
    ? transliterateCyrillic(baseWorkQuery)
    : baseWorkQuery;
  const latinComposer = CYRILLIC_RE.test(composerQuery)
    ? transliterateCyrillic(composerQuery)
    : composerQuery;
  const combinedSearch = [latinWork, latinComposer].filter(Boolean).join(" ");
  const composerLast = latinComposer.trim().split(/\s+/).pop() || "";

  type ImslpSearchJson = {
    query?: { search?: { title: string }[] };
  };

  const [mbRes, imslpRes, wikiSummaries, composerCands] = await Promise.all([
    fetch(
      `https://musicbrainz.org/ws/2/work/?query=${encodeURIComponent(
        composerLast
          ? `${latinWork} AND artist:${composerLast}`
          : latinWork
      )}&fmt=json&limit=4`,
      { headers: { "User-Agent": UA } }
    )
      .then((r) =>
        r.ok ? (r.json() as Promise<MusicBrainzWorkSearchJson>) : null
      )
      .catch(() => null),
    fetch(
      `https://imslp.org/api.php?action=query&list=search&srsearch=${encodeURIComponent(
        combinedSearch
      )}&srnamespace=0&srlimit=4&format=json`,
      { headers: { "User-Agent": UA } }
    )
      .then((r) => (r.ok ? (r.json() as Promise<ImslpSearchJson>) : null))
      .catch(() => null),
    searchMultilingualWikipedia(
      [workQuery, composerQuery].filter(Boolean).join(" "),
      { limit: 2 }
    ),
    includeComposerMeta && composerQuery.trim()
      ? lookupComposerCandidates(composerQuery)
      : Promise.resolve([]),
  ]);

  const primaryComposerMeta = composerCands[0] ?? null;

  let imslpTopTitle: string | null = null;
  let imslpTopUrl: string | null = null;
  let imslpParsed: ReturnType<typeof parseImslpWorkInfo> | null = null;

  let imslpHits = imslpRes?.query?.search || [];
  if (imslpHits.length === 0) {
    const simpleImslpQ = simplifyClassicalQuery(workQuery, composerQuery);
    if (simpleImslpQ && simpleImslpQ.toLowerCase() !== combinedSearch.toLowerCase()) {
      try {
        const retryRes = await fetch(
          `https://imslp.org/api.php?action=query&list=search&srsearch=${encodeURIComponent(
            simpleImslpQ
          )}&srnamespace=0&srlimit=4&format=json`,
          { headers: { "User-Agent": UA } }
        );
        if (retryRes.ok) {
          const retryJson = (await retryRes.json()) as ImslpSearchJson;
          imslpHits = retryJson.query?.search || [];
        }
      } catch {
        // Ignore IMSLP retry error
      }
    }
  }
  if (imslpHits.length > 0) {
    const preferredHit =
      (composerLast &&
        imslpHits.find((h) =>
          h.title.toLowerCase().includes(composerLast.toLowerCase())
        )) ||
      imslpHits[0];

    imslpTopTitle = preferredHit.title;
    imslpTopUrl = `https://imslp.org/wiki/${encodeURIComponent(
      imslpTopTitle.replace(/ /g, "_")
    )}`;
    if (imslpTopTitle) {
      try {
        const wtRes = await fetch(
          `https://imslp.org/api.php?action=parse&page=${encodeURIComponent(
            imslpTopTitle
          )}&prop=wikitext&format=json`,
          { headers: { "User-Agent": UA } }
        );
        if (wtRes.ok) {
          const wtJson = (await wtRes.json()) as {
            parse?: { wikitext?: { "*"?: string } };
          };
          const wt = wtJson.parse?.wikitext?.["*"] || "";
          if (wt) imslpParsed = parseImslpWorkInfo(wt);
        }
      } catch {
        // Ignore wikitext parse error
      }
    }
  }

  let wikiDesc: string | null = null;
  let wikiPageUrl: string | null = null;
  let wikiYear: number | null = null;
  let wikiBadge = "Wikipedia";
  let wikiQid: string | null = null;
  let wikiTitle: string | null = null;
  let wikiLang: WikiLang | null = null;

  const matchedWikiWork = wikiSummaries.find(
    (s) =>
      s.extract &&
      doesWikiArticleMatchWork({
        articleTitle: s.title,
        extract: s.extract,
        workTitle: workQuery,
        composerName: composerQuery,
      })
  );
  if (matchedWikiWork?.extract) {
    wikiDesc = trimToCompleteSentence(matchedWikiWork.extract, 620);
    wikiPageUrl = matchedWikiWork.content_urls?.desktop?.page || null;
    wikiBadge = wikiSourceBadge(matchedWikiWork.wikiLang);
    wikiQid = matchedWikiWork.wikibase_item || null;
    wikiTitle = matchedWikiWork.title || null;
    wikiLang = matchedWikiWork.wikiLang || "en";
    const ym = matchedWikiWork.extract.match(
      /\b(?:composed|written|completed|premiered|arranged|published|написан\S*|створен\S*|прем'єр\S*)\s+(?:in\s+|у\s+|в\s+)?(1[4-9]\d{2}|20[0-2]\d)\b/i
    );
    if (ym) wikiYear = Number(ym[1]);
  }

  const out: EnrichedWorkCandidate[] = [];

  if (imslpTopTitle && imslpTopUrl) {
    const m = imslpTopTitle.match(/^(.+?)\s*\(([^,()]+),\s*([^()]+)\)$/);
    const cleanWorkTitle = m ? m[1].trim() : imslpTopTitle;
    const inferredComp = m
      ? `${m[3].trim()} ${m[2].trim()}`
      : primaryComposerMeta?.name || composerQuery;
    const cat = extractCatalog(cleanWorkTitle);
    const catDisplay =
      cat.catalog_system && cat.catalog_number
        ? `${cat.catalog_system} ${cat.catalog_number}`
        : null;

    const sources = ["IMSLP"];
    if (wikiDesc) sources.push(wikiBadge);

    out.push({
      id: `imslp:${imslpTopTitle}`,
      title: cleanWorkTitle,
      composer_name: inferredComp || composerQuery,
      genre: mapWorkGenre("", cleanWorkTitle),
      catalog_display: catDisplay,
      key_signature:
        imslpParsed?.key_signature || extractKey(cleanWorkTitle) || null,
      year_composed: imslpParsed?.year_composed || wikiYear || null,
      duration_minutes: imslpParsed?.duration_minutes || null,
      instrumentation: imslpParsed?.instrumentation || null,
      description: wikiDesc,
      imslp_url: imslpTopUrl,
      source_url: imslpTopUrl,
      sources,
      composer_meta: primaryComposerMeta,
      wikidata_qid: wikiQid,
      wiki_title: wikiTitle,
      wiki_lang: wikiLang,
    });
  }

  const mbWorks = Array.isArray(mbRes?.works) ? mbRes.works : [];

  for (const w of mbWorks) {
    if (!w.title || /:\s*([IVX]+\.|No\.\s*\d+)/i.test(w.title)) continue;
    const compRel = w.relations?.find((r) => r.type === "composer");
    const cName =
      compRel?.artist?.name || primaryComposerMeta?.name || composerQuery;
    const cat = extractCatalog(w.title);
    const catDisplay =
      cat.catalog_system && cat.catalog_number
        ? `${cat.catalog_system} ${cat.catalog_number}`
        : null;

    if (
      out.some(
        (existing) => existing.title.toLowerCase() === w.title.toLowerCase()
      )
    ) {
      out[0].sources = Array.from(new Set([...out[0].sources, "MusicBrainz"]));
      continue;
    }

    const sources = ["MusicBrainz"];
    if (out.length === 0 && wikiDesc) sources.push(wikiBadge);

    out.push({
      id: `mb:${w.id}`,
      title: w.title,
      composer_name: cName || "Unknown Composer",
      genre: mapWorkGenre(w.type || "", w.title),
      catalog_display: catDisplay,
      key_signature: extractKey(w.title) || null,
      year_composed: out.length === 0 ? wikiYear : null,
      duration_minutes: null,
      instrumentation: null,
      description: out.length === 0 ? wikiDesc : null,
      imslp_url: out.length === 0 ? imslpTopUrl : null,
      source_url: wikiPageUrl || `https://musicbrainz.org/work/${w.id}`,
      sources,
      composer_meta: primaryComposerMeta,
      wikidata_qid: out.length === 0 ? wikiQid : null,
      wiki_title: out.length === 0 ? wikiTitle : null,
      wiki_lang: out.length === 0 ? wikiLang : null,
      musicbrainz_id: w.id,
    });
  }

  if (out.length === 0 && wikiDesc) {
    const cat = extractCatalog(workQuery);
    out.push({
      id: `wiki:${workQuery}`,
      title: workQuery,
      composer_name: primaryComposerMeta?.name || composerQuery,
      genre: mapWorkGenre("", workQuery),
      catalog_display:
        cat.catalog_system && cat.catalog_number
          ? `${cat.catalog_system} ${cat.catalog_number}`
          : null,
      key_signature: extractKey(workQuery) || null,
      year_composed: wikiYear,
      duration_minutes: null,
      instrumentation: null,
      description: wikiDesc,
      imslp_url: null,
      source_url: wikiPageUrl,
      sources: [wikiBadge],
      composer_meta: primaryComposerMeta,
      wikidata_qid: wikiQid,
      wiki_title: wikiTitle,
      wiki_lang: wikiLang,
    });
  }

  return out.slice(0, 4);
}

/**
 * Crawls an artist or venue homepage briefly to auto-discover their official
 * concert calendar / tour dates / schedule URL.
 */
export async function discoverCalendarUrl(
  websiteUrl: string | null | undefined
): Promise<string | null> {
  if (!websiteUrl) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3200);
    const res = await fetch(websiteUrl, {
      headers: { "User-Agent": UA },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const html = (await res.text()).slice(0, 180000);
    const base = new URL(websiteUrl);

    const anchorRegex =
      /<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]{0,90}?)<\/a>/gi;
    let bestUrl: string | null = null;
    let bestScore = 0;

    for (const m of html.matchAll(anchorRegex)) {
      const rawHref = m[1].trim();
      const label = m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      if (
        !rawHref ||
        rawHref.startsWith("mailto:") ||
        rawHref.startsWith("tel:") ||
        rawHref.startsWith("javascript:")
      ) {
        continue;
      }

      let resolved: URL;
      try {
        resolved = new URL(rawHref, base);
      } catch {
        continue;
      }
      const baseDomain = base.hostname.replace(/^www\./, "");
      if (!resolved.hostname.endsWith(baseDomain)) continue;

      const pathLower = resolved.pathname.toLowerCase();
      const labelLower = label.toLowerCase();

      let score = 0;
      if (
        /\/(concerts?|calendar|schedule|tour|events?|dates|live|whats-on|performances|agenda|season|konzerte|afisha|all-events)\/?$/i.test(
          pathLower
        )
      ) {
        score += 10;
      } else if (
        /(concerts?|calendar|schedule|tour|events|whats-on|performances|agenda|season|konzerte|afisha)/i.test(
          pathLower
        )
      ) {
        score += 5;
      }
      if (
        /\b(concerts?|calendar|schedule|tour|events?|dates|live|what'?s on|performances|season|agenda|афіша|концерти|події)\b/i.test(
          labelLower
        )
      ) {
        score += 6;
      }
      if (pathLower.split("/").filter(Boolean).length > 3) {
        score -= 4;
      }

      if (score > bestScore) {
        bestScore = score;
        bestUrl = resolved.toString();
      }
    }

    if (bestScore >= 5 && bestUrl) return bestUrl;

    // Fallback for JS SPAs (e.g. headless WordPress): check /page-sitemap.xml or /sitemap.xml
    for (const smPath of ["/page-sitemap.xml", "/sitemap.xml"]) {
      try {
        const smCtrl = new AbortController();
        const smTimer = setTimeout(() => smCtrl.abort(), 2500);
        const smRes = await fetch(`${base.origin}${smPath}`, {
          headers: { "User-Agent": UA },
          signal: smCtrl.signal,
        });
        clearTimeout(smTimer);
        if (!smRes.ok) continue;
        const xml = await smRes.text();
        const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/gi)].map((m) =>
          m[1].trim()
        );
        const calLoc =
          locs.find((u) =>
            /\/(?:en|de)?\/?(?:live|concerts?|konzerte|termine|tour|calendar|schedule|events|agenda)\/?$/i.test(
              u
            )
          ) ||
          locs.find((u) =>
            /(?:live|concerts?|konzerte|termine|tour|calendar|schedule)/i.test(u) &&
            !/archiv/i.test(u)
          );
        if (calLoc) return calLoc;
      } catch {
        // Ignore sitemap fallback error
      }
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Fallback official website discovery from a Wikipedia article's External Links (`prop=extlinks`)
 * when Wikidata P856 and MusicBrainz have no official homepage listed (e.g. Raphaela Gromes).
 */
async function findWikipediaOfficialWebsite(
  lang: WikiLang,
  pageTitle: string,
  artistName: string
): Promise<string | null> {
  if (!pageTitle) return null;
  const surname = artistName
    .trim()
    .split(/\s+/)
    .pop()
    ?.toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  if (!surname || surname.length < 4) return null;

  try {
    const r = await fetch(
      `https://${lang}.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(
        pageTitle
      )}&prop=extlinks&ellimit=15&format=json`,
      { headers: { "User-Agent": UA } }
    );
    if (!r.ok) return null;
    const j = (await r.json()) as {
      query?: {
        pages?: Record<string, { extlinks?: { "*"?: string }[] }>;
      };
    };
    const page = Object.values(j.query?.pages ?? {})[0];
    const links = (page?.extlinks ?? [])
      .map((x) => x["*"] || "")
      .filter(Boolean);

    for (const raw of links) {
      try {
        const u = new URL(raw);
        const host = u.hostname.toLowerCase();
        if (
          /wikipedia|wikimedia|wikidata|youtube|youtu\.be|facebook|instagram|twitter|x\.com|imdb|viaf|d-nb|spotify|apple|discogs|musicbrainz|toolforge|allmusic/i.test(
            host
          )
        ) {
          continue;
        }
        if (host.includes(surname)) {
          return `https://${u.hostname}`;
        }
      } catch {
        continue;
      }
    }
    return null;
  } catch {
    return null;
  }
}

function inferPerformerRoleAndInstrument(
  name: string,
  text: string,
  wdInstrumentQids: string[],
  wdOccupationQids: string[] = []
): {
  performer_type: "orchestra" | "ensemble" | "conductor" | "soloist";
  instrument_or_role: string;
} {
  const combined = `${name} ${text}`;
  if (
    /orchestra|philharmoni|symphony|sinfonie|staatskapelle|orchester|orchestre|симфонічний оркестр|філармонічний оркестр|камерний оркестр/i.test(
      name
    )
  ) {
    return {
      performer_type: "orchestra",
      instrument_or_role: "Symphony Orchestra",
    };
  }
  if (
    /quartet|trio|quintet|ensemble|consort|camerata|choir|chorus|квартет|тріо|квінтет|ансамбль|хор|капела|камерата/i.test(
      name
    )
  ) {
    return {
      performer_type: "ensemble",
      instrument_or_role: /quartet|квартет/i.test(name)
        ? "String Quartet"
        : /choir|chorus|хор|капела/i.test(name)
          ? "Choir"
          : "Chamber Ensemble",
    };
  }
  if (
    /(?:\bconductor\b|\bdirigent\b|chef d'orchestre|\bdyrygent\b|диригент)/i.test(
      text.slice(0, 180)
    ) &&
    !/pianist|violinist|cellist|піаніст|скрипал|віолончел|флейт/i.test(
      text.slice(0, 120)
    )
  ) {
    return { performer_type: "conductor", instrument_or_role: "Conductor" };
  }

  for (const qid of wdInstrumentQids) {
    if (WIKIDATA_INSTRUMENTS[qid]) {
      return {
        performer_type: "soloist",
        instrument_or_role: WIKIDATA_INSTRUMENTS[qid],
      };
    }
  }

  for (const qid of wdOccupationQids) {
    if (WIKIDATA_OCCUPATIONS[qid]) {
      return {
        performer_type: WIKIDATA_OCCUPATIONS[qid].type,
        instrument_or_role: WIKIDATA_OCCUPATIONS[qid].role,
      };
    }
  }

  const roleMap: [RegExp, string][] = [
    [/\bpianist\b|\bpianista\b|піаніст|фортепіан/i, "Piano"],
    [/\bviolinist\b|\bgeiger\b|\bvioloniste\b|\bskrzypek\b|скрипал|скрипк/i, "Violin"],
    [/\bcellist\b|\bvioloncellist\b|віолончел/i, "Cello"],
    [/\bviolist\b|альтист|\bальт\b/i, "Viola"],
    [/\bflutist|\bflautist|\bflötist|\bflûtiste|флейт/i, "Flute"],
    [/\boboist\b|гобоїст|гобой/i, "Oboe"],
    [/\bclarinett?ist\b|кларнет/i, "Clarinet"],
    [/\bbassoonist\b|фагот/i, "Bassoon"],
    [/\bmezzo-soprano\b|мецо-сопрано/i, "Mezzo-Soprano"],
    [/\bsoprano\b|сопрано/i, "Soprano"],
    [/\bcontralto\b|контральто/i, "Contralto"],
    [/\bcountertenor\b|контртенор/i, "Countertenor"],
    [/\btenor\b|тенор/i, "Tenor"],
    [/\bbass-baritone\b|бас-баритон/i, "Bass-Baritone"],
    [/\bbaritone\b|баритон/i, "Baritone"],
    [/\bbass\b|\bбас\b/i, "Bass"],
    [/\borganist\b|органіст|\bорган\b/i, "Organ"],
    [/\bharpsichordist\b|клавесин/i, "Harpsichord"],
    [/\bharpist\b|арфіст|\bарфа\b/i, "Harp"],
    [/\bguitarist\b|гітарист|гітар/i, "Guitar"],
    [/бандурист|бандур/i, "Bandura"],
    [/баяніст|\bбаян\b/i, "Bayan"],
    [/акордеон|\baccordionist\b/i, "Accordion"],
    [/\bsaxophonist\b|саксофон/i, "Saxophone"],
    [/\btrumpeter\b|трубач|\bтруба\b/i, "Trumpet"],
    [/\bpercussionist\b|ударн/i, "Percussion"],
    [/хормейстер/i, "Choir Conductor"],
    [/\bconductor\b|\bdirigent\b|диригент/i, "Conductor"],
    [/співак|співачка|\bsinger\b|вокал/i, "Voice"],
  ];

  for (const [rx, label] of roleMap) {
    if (rx.test(combined)) {
      return {
        performer_type: label.includes("Conductor") ? "conductor" : "soloist",
        instrument_or_role: label,
      };
    }
  }

  return { performer_type: "soloist", instrument_or_role: "Soloist" };
}

const PERFORMER_RELEVANCE_REGEX =
  /orchestra|philharmoni|symphony|conductor|pianist|violinist|cellist|singer|soprano|mezzo|tenor|baritone|bass|musician|quartet|ensemble|choir|violist|flutist|flautist|oboist|clarinetist|organist|guitarist|harpist|dirigent|geiger|komponist|оркестр|філармоні|симфоні|диригент|піаніст|скрипал|віолончел|співак|співачка|сопрано|мецо|тенор|баритон|музикант|квартет|ансамбль|хор|капела|флейт|гобо|кларнет|орган|гітар|арф|бандур|баян|соліст|артист/i;

/**
 * Looks up Performers (Soloists, Conductors, Orchestras, Ensembles) across:
 * 1. Multilingual Full-Text Wikipedia (`en`, `uk`, `de`, `fr`, `it`, `pl`)
 * 2. Wikidata cross-language aliases + claims (`P856` website, `P1303` instrument, `P412` voice, `P106` occupation, `P27` nationality, `P18` portrait, `P973` bio URL)
 * 3. MusicBrainz Artist + URL relations (with Cyrillic-to-Latin fallback)
 * 4. Institutional Artist Roster APIs (`philarmonia.com.ua/wp-json/wp/v2/vikonavts`)
 * 5. Wikimedia Commons portrait search + Homepage Tour/Calendar URL auto-discovery
 */
export async function lookupPerformerCandidates(
  query: string
): Promise<EnrichedPerformerCandidate[]> {
  const q = query.trim();
  if (!q) return [];
  const isCyrillic = CYRILLIC_RE.test(q);
  const latinQ = isCyrillic ? transliterateCyrillic(q) : q;

  type MbArtistUrlSearch = {
    artists?: {
      id: string;
      name: string;
      type?: string;
      country?: string;
      area?: { name?: string; type?: string };
      disambiguation?: string;
    }[];
  };

  const [initialSummaries, wdSearchQids, mbRes, kyivRoster] = await Promise.all([
    searchMultilingualWikipedia(q, { limit: 3 }),
    searchWikidataQids(q, 3),
    fetch(
      `https://musicbrainz.org/ws/2/artist/?query=${encodeURIComponent(
        q
      )}&fmt=json&limit=3`,
      { headers: { "User-Agent": UA } }
    )
      .then((r) => (r.ok ? (r.json() as Promise<MbArtistUrlSearch>) : null))
      .catch(() => null),
    isCyrillic ? lookupKyivPhilharmonicRoster(q) : Promise.resolve(null),
  ]);

  // If Cyrillic MusicBrainz query returned 0 artists, retry once with clean Latin transliteration
  let mbArtists = mbRes?.artists ?? [];
  if (mbArtists.length === 0 && isCyrillic && latinQ !== q) {
    const mbLatin = await fetch(
      `https://musicbrainz.org/ws/2/artist/?query=${encodeURIComponent(
        latinQ
      )}&fmt=json&limit=3`,
      { headers: { "User-Agent": UA } }
    )
      .then((r) => (r.ok ? (r.json() as Promise<MbArtistUrlSearch>) : null))
      .catch(() => null);
    mbArtists = mbLatin?.artists ?? [];
  }

  const summaries = [...initialSummaries];
  const allQids = Array.from(
    new Set([
      ...summaries.map((s) => s.wikibase_item).filter((x): x is string => Boolean(x)),
      ...wdSearchQids,
    ])
  ).slice(0, 5);

  interface WdPerformerMeta {
    labelEn: string | null;
    labelUk: string | null;
    descEn: string | null;
    descUk: string | null;
    website: string | null;
    describedAtUrl: string | null;
    instrumentQids: string[];
    occupationQids: string[];
    nationality: string | null;
    commonsImg: string | null;
    sitelinks: Partial<Record<`${WikiLang}wiki`, { title?: string }>>;
  }

  const wdMeta = new Map<string, WdPerformerMeta>();

  if (allQids.length > 0) {
    try {
      const wdRes = await fetch(
        `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${allQids.join(
          "|"
        )}&props=claims|labels|descriptions|sitelinks&languages=en|uk|de|fr&format=json`,
        { headers: { "User-Agent": UA } }
      );
      if (wdRes.ok) {
        const wdJson = (await wdRes.json()) as {
          entities?: Record<
            string,
            {
              labels?: Record<string, { value?: string }>;
              descriptions?: Record<string, { value?: string }>;
              sitelinks?: Partial<Record<`${WikiLang}wiki`, { title?: string }>>;
              claims?: {
                P856?: { mainsnak?: { datavalue?: { value?: string } } }[];
                P973?: { mainsnak?: { datavalue?: { value?: string } } }[];
                P18?: { mainsnak?: { datavalue?: { value?: string } } }[];
                P27?: {
                  mainsnak?: { datavalue?: { value?: { id?: string } } };
                }[];
                P1303?: {
                  mainsnak?: { datavalue?: { value?: { id?: string } } };
                }[];
                P412?: {
                  mainsnak?: { datavalue?: { value?: { id?: string } } };
                }[];
                P106?: {
                  mainsnak?: { datavalue?: { value?: { id?: string } } };
                }[];
              };
            }
          >;
        };
        for (const qid of allQids) {
          const ent = wdJson.entities?.[qid];
          const claims = ent?.claims;
          const site = claims?.P856?.[0]?.mainsnak?.datavalue?.value || null;
          const descUrl = claims?.P973?.[0]?.mainsnak?.datavalue?.value || null;
          const p18 = claims?.P18?.[0]?.mainsnak?.datavalue?.value || null;
          const natQid =
            claims?.P27?.[0]?.mainsnak?.datavalue?.value?.id || "";

          const instIds = [
            ...(claims?.P412 || []),
            ...(claims?.P1303 || []),
          ]
            .map((c) => c.mainsnak?.datavalue?.value?.id)
            .filter((id): id is string => Boolean(id));

          const occIds = (claims?.P106 || [])
            .map((c) => c.mainsnak?.datavalue?.value?.id)
            .filter((id): id is string => Boolean(id));

          wdMeta.set(qid, {
            labelEn: ent?.labels?.en?.value || null,
            labelUk: ent?.labels?.uk?.value || null,
            descEn: ent?.descriptions?.en?.value || null,
            descUk: ent?.descriptions?.uk?.value || null,
            website: site,
            describedAtUrl: descUrl,
            instrumentQids: instIds,
            occupationQids: occIds,
            nationality: WIKIDATA_CITIZENSHIP[natQid] || null,
            commonsImg: commonsThumbFromFilename(p18),
            sitelinks: ent?.sitelinks || {},
          });
        }
      }
    } catch {
      // Ignore Wikidata error
    }
  }

  // Hydrate any Wikidata alias hit whose Wikipedia sitelink wasn't in `summaries` yet
  const existingSummaryQids = new Set(
    summaries.map((s) => s.wikibase_item).filter(Boolean)
  );
  for (const qid of wdSearchQids) {
    if (existingSummaryQids.has(qid)) continue;
    const meta = wdMeta.get(qid);
    if (!meta) continue;
    const langOrder: WikiLang[] = ["en", "uk", "de", "fr", "it", "pl"];
    for (const lang of langOrder) {
      const slTitle = meta.sitelinks[`${lang}wiki`]?.title;
      if (slTitle) {
        const fetched = await fetchWikiSummaryByTitle(lang, slTitle);
        if (fetched) {
          summaries.push(fetched);
          existingSummaryQids.add(qid);
        }
        break;
      }
    }
  }

  // Optional MusicBrainz official homepage fallback for top artist match
  let mbOfficialSite: string | null = null;
  let mbCity: string | null = null;
  const topMb = mbArtists[0];
  if (topMb?.id) {
    const rawArea = topMb.area?.name || null;
    const areaType = topMb.area?.type || "";
    if (
      rawArea &&
      areaType !== "Country" &&
      !/^(?:Soviet Union|Ukraine|Russia|Germany|Austria|France|Italy|Poland|United Kingdom|United States|Canada|Japan|China|Spain|Netherlands|Switzerland|Belgium)$/i.test(
        rawArea
      )
    ) {
      mbCity = rawArea;
    }
    try {
      const mbDetail = await fetch(
        `https://musicbrainz.org/ws/2/artist/${topMb.id}?inc=url-rels&fmt=json`,
        { headers: { "User-Agent": UA } }
      ).then((r) =>
        r.ok
          ? (r.json() as Promise<{
              relations?: { type?: string; url?: { resource?: string } }[];
            }>)
          : null
      );
      const hp = mbDetail?.relations?.find(
        (rel) => rel.type === "official homepage"
      );
      mbOfficialSite = hp?.url?.resource || null;
    } catch {
      // Ignore MB detail error
    }
  }

  const out: EnrichedPerformerCandidate[] = [];

  for (let i = 0; i < summaries.length; i++) {
    const sum = summaries[i];
    if (!sum || !sum.extract || sum.type === "disambiguation") continue;
    const wd = sum.wikibase_item ? wdMeta.get(sum.wikibase_item) : undefined;
    const wikiOnlyText = `${sum.description || ""} ${wd?.descEn || ""} ${wd?.descUk || ""} ${sum.extract}`;

    const hasMusicalWdClaim =
      (wd?.instrumentQids.length ?? 0) > 0 ||
      (wd?.occupationQids.some((id) => Boolean(WIKIDATA_OCCUPATIONS[id])) ?? false);

    if (!hasMusicalWdClaim && !PERFORMER_RELEVANCE_REGEX.test(wikiOnlyText)) {
      continue;
    }

    const combined = `${wikiOnlyText} ${kyivRoster?.instrumentHint || ""}`;

    const displayName = normalizeBiographicalDisplayName(
      String(sum.title || q),
      wd?.labelEn
    );
    const { nationality: parsedNat } = extractYearsAndNationality(combined);
    const finalNationality =
      wd?.nationality ||
      (parsedNat !== "International"
        ? parsedNat
        : kyivRoster
          ? "Ukrainian"
          : null);

    const { performer_type, instrument_or_role } =
      inferPerformerRoleAndInstrument(
        displayName,
        combined,
        wd?.instrumentQids || [],
        wd?.occupationQids || []
      );

    let wikiExtSite: string | null = null;
    if (i === 0 && !wd?.website && !mbOfficialSite && sum.title) {
      wikiExtSite = await findWikipediaOfficialWebsite(
        sum.wikiLang,
        sum.title,
        displayName
      );
    }

    const websiteUrl =
      wd?.website ||
      (i === 0 ? mbOfficialSite : null) ||
      wikiExtSite ||
      wd?.describedAtUrl ||
      (i === 0 ? kyivRoster?.calendarUrl || null : null);

    const primarySiteForCrawl =
      wd?.website || (i === 0 ? mbOfficialSite : null) || wikiExtSite;

    const crawledCalendar =
      i === 0 && primarySiteForCrawl
        ? await discoverCalendarUrl(primarySiteForCrawl)
        : null;

    const calendarUrl =
      crawledCalendar ||
      (i === 0 && kyivRoster?.calendarUrl ? kyivRoster.calendarUrl : null) ||
      websiteUrl;

    let avatarUrl = sum.thumbnail?.source || wd?.commonsImg || null;
    let usedCommonsSearch = false;
    if (!avatarUrl && i === 0) {
      avatarUrl =
        (await searchWikimediaCommonsThumb(q)) ||
        (latinQ !== q ? await searchWikimediaCommonsThumb(displayName) : null);
      if (avatarUrl) usedCommonsSearch = true;
    }

    const inferredCity =
      (i === 0 && mbCity) ||
      (i === 0 && kyivRoster ? "Kyiv" : null) ||
      (/Національної філармонії України|Київ|Kyiv/i.test(combined) ? "Kyiv" : null);

    const sources = [wikiSourceBadge(sum.wikiLang)];
    if (wd) sources.push("Wikidata");
    if (i === 0 && topMb) sources.push("MusicBrainz");
    if (i === 0 && kyivRoster) sources.push("Kyiv Philharmonic Roster");
    if (usedCommonsSearch) sources.push("Wikimedia Commons");
    if (crawledCalendar) sources.push("Tour Page");

    out.push({
      id: `perf:${sum.wikibase_item || displayName}`,
      name: displayName,
      performer_type,
      instrument_or_role,
      nationality: finalNationality,
      home_city: inferredCity,
      website_url: websiteUrl,
      calendar_url: calendarUrl,
      avatar_url: avatarUrl,
      short_bio: sum.extract.slice(0, 500),
      wikidata_qid: sum.wikibase_item || null,
      source_url:
        sum.content_urls?.desktop?.page || websiteUrl || null,
      sources,
    });
  }

  // Wikidata-only fallback when an artist has a Wikidata item (e.g. QID) without a full Wikipedia prose article yet
  if (out.length === 0 && wdSearchQids.length > 0) {
    const qid = wdSearchQids[0];
    const wd = wdMeta.get(qid);
    if (
      wd &&
      (wd.instrumentQids.length > 0 ||
        wd.occupationQids.some((id) => Boolean(WIKIDATA_OCCUPATIONS[id])) ||
        PERFORMER_RELEVANCE_REGEX.test(`${wd.descEn || ""} ${wd.descUk || ""}`))
    ) {
      const displayName = normalizeBiographicalDisplayName(q, wd.labelEn);
      const descText = `${wd.descEn || wd.descUk || ""} ${kyivRoster?.instrumentHint || ""}`.trim();
      const { performer_type, instrument_or_role } =
        inferPerformerRoleAndInstrument(
          displayName,
          descText,
          wd.instrumentQids,
          wd.occupationQids
        );
      const websiteUrl =
        wd.website || mbOfficialSite || kyivRoster?.calendarUrl || null;
      const calendarUrl =
        (wd.website ? await discoverCalendarUrl(wd.website) : null) ||
        kyivRoster?.calendarUrl ||
        websiteUrl;
      const commonsFallback =
        wd.commonsImg || (await searchWikimediaCommonsThumb(q));

      const sources = ["Wikidata"];
      if (kyivRoster) sources.push("Kyiv Philharmonic Roster");
      if (commonsFallback) sources.push("Wikimedia Commons");

      out.push({
        id: `wd-perf:${qid}`,
        name: displayName,
        performer_type,
        instrument_or_role,
        nationality: wd.nationality || (kyivRoster ? "Ukrainian" : null),
        home_city: mbCity || (kyivRoster ? "Kyiv" : null),
        website_url: websiteUrl,
        calendar_url: calendarUrl,
        avatar_url: commonsFallback,
        short_bio: `${displayName} — ${wd.descEn || wd.descUk || `${instrument_or_role} soloist`}.`,
        wikidata_qid: qid,
        source_url: `https://www.wikidata.org/wiki/${qid}`,
        sources,
      });
    }
  }

  // MusicBrainz fallback if no Wikipedia/Wikidata match exists
  if (out.length === 0 && topMb) {
    const combinedMb = `${topMb.disambiguation || ""} ${kyivRoster?.instrumentHint || ""}`;
    const { performer_type, instrument_or_role } =
      inferPerformerRoleAndInstrument(topMb.name, combinedMb, []);
    const calendarUrl =
      (mbOfficialSite ? await discoverCalendarUrl(mbOfficialSite) : null) ||
      kyivRoster?.calendarUrl ||
      mbOfficialSite;
    const commonsFallback = await searchWikimediaCommonsThumb(q);

    const sources = ["MusicBrainz"];
    if (kyivRoster) sources.push("Kyiv Philharmonic Roster");
    if (commonsFallback) sources.push("Wikimedia Commons");

    out.push({
      id: `mb-perf:${topMb.id}`,
      name: CYRILLIC_RE.test(topMb.name)
        ? transliterateCyrillic(topMb.name)
        : topMb.name,
      performer_type:
        topMb.type === "Group" || topMb.type === "Orchestra"
          ? performer_type === "soloist"
            ? "ensemble"
            : performer_type
          : performer_type,
      instrument_or_role,
      nationality: kyivRoster ? "Ukrainian" : null,
      home_city: mbCity || (kyivRoster ? "Kyiv" : null),
      website_url: mbOfficialSite || kyivRoster?.calendarUrl || null,
      calendar_url: calendarUrl,
      avatar_url: commonsFallback,
      short_bio: `${CYRILLIC_RE.test(topMb.name) ? transliterateCyrillic(topMb.name) : topMb.name}${topMb.disambiguation ? ` — ${topMb.disambiguation}` : " — classical performing artist"}.`,
      wikidata_qid: null,
      source_url:
        mbOfficialSite || `https://musicbrainz.org/artist/${topMb.id}`,
      sources,
    });
  }

  // Institutional Roster fallback (e.g. rising soloist at National Philharmonic of Ukraine not yet on Wikipedia/MusicBrainz)
  if (out.length === 0 && kyivRoster) {
    const { performer_type, instrument_or_role } =
      inferPerformerRoleAndInstrument(q, kyivRoster.instrumentHint, []);
    const cleanLatin = normalizeBiographicalDisplayName(q);
    const commonsFallback = await searchWikimediaCommonsThumb(q);
    const sources = ["Kyiv Philharmonic Roster"];
    if (commonsFallback) sources.push("Wikimedia Commons");

    out.push({
      id: `roster:kyiv:${cleanLatin}`,
      name: cleanLatin,
      performer_type,
      instrument_or_role,
      nationality: "Ukrainian",
      home_city: "Kyiv",
      website_url: kyivRoster.calendarUrl,
      calendar_url: kyivRoster.calendarUrl,
      avatar_url: commonsFallback,
      short_bio: `${cleanLatin} (${q}) — ${instrument_or_role.toLowerCase()} soloist featured at the National Philharmonic of Ukraine in Kyiv.`,
      wikidata_qid: null,
      source_url: kyivRoster.calendarUrl,
      sources,
    });
  }

  return out.slice(0, 4);
}

/**
 * Looks up Concert Halls, Opera Houses & Venues outside our Top 100 via
 * Multilingual Wikipedia REST + Wikidata (coords P625, capacity P1083, opened P1619, website P856, photo P18) +
 * OpenStreetMap Nominatim geocoding fallback + calendar URL discovery.
 */
export async function lookupVenueCandidates(
  query: string,
  cityHint?: string
): Promise<EnrichedVenueCandidate[]> {
  const q = [query.trim(), cityHint?.trim()].filter(Boolean).join(" ");
  if (!q) return [];

  type NominatimHit = {
    place_id: number;
    name?: string;
    display_name: string;
    lat: string;
    lon: string;
    extratags?: {
      wikidata?: string;
      website?: string;
      capacity?: string;
      architect?: string;
    };
    address?: {
      city?: string;
      town?: string;
      municipality?: string;
      state?: string;
      country?: string;
      country_code?: string;
    };
  };

  const [summaries, osmRes] = await Promise.all([
    searchMultilingualWikipedia(q, { limit: 2 }),
    fetch(
      `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(
        q
      )}&format=jsonv2&addressdetails=1&extratags=1&limit=3`,
      { headers: { "User-Agent": UA, "Accept-Language": "en" } }
    )
      .then((r) => (r.ok ? (r.json() as Promise<NominatimHit[]>) : null))
      .catch(() => null),
  ]);

  const osmTop = osmRes?.[0] || null;
  const qids = Array.from(
    new Set(
      [
        ...summaries.map((s) => s.wikibase_item),
        osmTop?.extratags?.wikidata,
      ].filter((x): x is string => Boolean(x))
    )
  );

  const wdVenueMeta = new Map<
    string,
    {
      labelEn: string | null;
      lat: number | null;
      lng: number | null;
      capacity: number | null;
      openedYear: number | null;
      website: string | null;
      commonsImg: string | null;
    }
  >();

  if (qids.length > 0) {
    try {
      const wdRes = await fetch(
        `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qids.join(
          "|"
        )}&props=claims|labels&languages=en&format=json`,
        { headers: { "User-Agent": UA } }
      );
      if (wdRes.ok) {
        const wdJson = (await wdRes.json()) as {
          entities?: Record<
            string,
            {
              labels?: { en?: { value?: string } };
              claims?: {
                P625?: {
                  mainsnak?: {
                    datavalue?: {
                      value?: { latitude?: number; longitude?: number };
                    };
                  };
                }[];
                P1083?: {
                  mainsnak?: { datavalue?: { value?: { amount?: string } } };
                }[];
                P1619?: {
                  mainsnak?: { datavalue?: { value?: { time?: string } } };
                }[];
                P571?: {
                  mainsnak?: { datavalue?: { value?: { time?: string } } };
                }[];
                P856?: { mainsnak?: { datavalue?: { value?: string } } }[];
                P18?: { mainsnak?: { datavalue?: { value?: string } } }[];
              };
            }
          >;
        };
        for (const qid of qids) {
          const ent = wdJson.entities?.[qid];
          const c = ent?.claims;
          const coord = c?.P625?.[0]?.mainsnak?.datavalue?.value;
          const capStr = c?.P1083?.[0]?.mainsnak?.datavalue?.value?.amount;
          const openStr =
            c?.P1619?.[0]?.mainsnak?.datavalue?.value?.time ||
            c?.P571?.[0]?.mainsnak?.datavalue?.value?.time ||
            "";
          const ym = openStr.match(/([12]\d{3})/);
          const p18 = c?.P18?.[0]?.mainsnak?.datavalue?.value || null;
          wdVenueMeta.set(qid, {
            labelEn: ent?.labels?.en?.value || null,
            lat: coord?.latitude ?? null,
            lng: coord?.longitude ?? null,
            capacity: capStr ? Math.abs(parseInt(capStr, 10)) || null : null,
            openedYear: ym ? Number(ym[1]) : null,
            website: c?.P856?.[0]?.mainsnak?.datavalue?.value || null,
            commonsImg: commonsThumbFromFilename(p18),
          });
        }
      }
    } catch {
      // Ignore Wikidata error
    }
  }

  const out: EnrichedVenueCandidate[] = [];
  const osmCity =
    osmTop?.address?.city ||
    osmTop?.address?.town ||
    osmTop?.address?.municipality ||
    cityHint ||
    "";
  const osmCountry = osmTop?.address?.country || "";
  const osmCode = osmTop?.address?.country_code
    ? osmTop.address.country_code.toUpperCase()
    : null;

  for (let i = 0; i < summaries.length; i++) {
    const sum = summaries[i];
    if (!sum || !sum.extract || sum.type === "disambiguation") continue;
    const wd = sum.wikibase_item
      ? wdVenueMeta.get(sum.wikibase_item)
      : undefined;
    const cleanName = normalizeBiographicalDisplayName(
      String(sum.title || query),
      wd?.labelEn
    );

    const lat =
      sum.coordinates?.lat ??
      wd?.lat ??
      (i === 0 && osmTop ? Number(osmTop.lat) : null);
    const lng =
      sum.coordinates?.lon ??
      wd?.lng ??
      (i === 0 && osmTop ? Number(osmTop.lon) : null);
    const website =
      wd?.website || (i === 0 ? osmTop?.extratags?.website || null : null);
    const calendarUrl =
      i === 0 && website ? await discoverCalendarUrl(website) : null;

    const sources = [wikiSourceBadge(sum.wikiLang)];
    if (wd) sources.push("Wikidata");
    if (osmTop && i === 0) sources.push("OpenStreetMap");
    if (calendarUrl) sources.push("Calendar Page");

    out.push({
      id: `venue:${sum.wikibase_item || cleanName}`,
      name: cleanName,
      short_name: cleanName.slice(0, 32),
      city: osmCity || cityHint || "Unknown City",
      country: osmCountry || "International",
      country_code: osmCode,
      latitude: lat,
      longitude: lng,
      capacity:
        wd?.capacity ||
        (osmTop?.extratags?.capacity
          ? parseInt(osmTop.extratags.capacity, 10) || null
          : null),
      opened_year: wd?.openedYear || null,
      architect_or_acoustics: osmTop?.extratags?.architect || null,
      website_url: website,
      calendar_url: calendarUrl || website,
      photo_url: sum.thumbnail?.source || wd?.commonsImg || null,
      short_bio: trimToCompleteSentence(sum.extract, 420),
      wikidata_qid: sum.wikibase_item || null,
      source_url: sum.content_urls?.desktop?.page || website || null,
      sources,
    });
  }

  if (out.length === 0 && osmTop) {
    const wd = osmTop.extratags?.wikidata
      ? wdVenueMeta.get(osmTop.extratags.wikidata)
      : undefined;
    const website = wd?.website || osmTop.extratags?.website || null;
    const calendarUrl = website ? await discoverCalendarUrl(website) : null;
    const rawOsmName =
      osmTop.name || osmTop.display_name.split(",")[0].trim() || query.trim();
    const cleanName = normalizeBiographicalDisplayName(rawOsmName, wd?.labelEn);

    out.push({
      id: `osm:${osmTop.place_id}`,
      name: cleanName,
      short_name: cleanName.slice(0, 32),
      city: osmCity || cityHint || "Unknown City",
      country: osmCountry || "International",
      country_code: osmCode,
      latitude: Number(osmTop.lat),
      longitude: Number(osmTop.lon),
      capacity: wd?.capacity || null,
      opened_year: wd?.openedYear || null,
      architect_or_acoustics: osmTop.extratags?.architect || null,
      website_url: website,
      calendar_url: calendarUrl || website,
      photo_url: wd?.commonsImg || null,
      short_bio: `${cleanName} — concert venue in ${osmCity || "city"}, ${osmCountry || ""}.`,
      wikidata_qid: osmTop.extratags?.wikidata || null,
      source_url: website,
      sources: calendarUrl
        ? ["OpenStreetMap", "Calendar Page"]
        : ["OpenStreetMap"],
    });
  }

  return out.slice(0, 4);
}
