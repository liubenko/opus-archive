#!/usr/bin/env node
/**
 * DRY RUN — Catalog expansion report (writes nothing to the database).
 *
 * For composers with few works, resolves each one through Wikidata (the ID hub),
 * then gathers candidate works from four open sources:
 *   1. MusicBrainz  (artist ID from Wikidata P434, else alias-aware search)
 *   2. IMSLP        (category from Wikidata P839, else transliteration-tolerant search)
 *   3. Wikipedia    ("List of compositions by …" tables and bullet lists)
 *   4. Wikidata     (items whose composer (P86) is this person, films excluded)
 * Candidates are de-duplicated against existing works and against each other,
 * and the result is written as a JSON + Markdown report for review.
 *
 * Usage:
 *   node scripts/dry-run-catalog-expand.mjs                 # composers with <= 5 works
 *   node scripts/dry-run-catalog-expand.mjs --max-works=10
 *   node scripts/dry-run-catalog-expand.mjs --slug=borys-lyatoshynsky
 *
 * Reads Supabase with the public (read-only) key from .env.local.
 */
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  CATALOG_REGEX,
  transliterateCyrillic,
  buildWorkMatcher,
  extractCatalog,
  extractKey,
  extractLastName,
  isMovementSubworkTitle,
  mapWorkGenre,
  normalizeText,
  normalizeWorkBaseTitle,
} from "./lib/dedup.mjs";

// ---------- config ----------
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  })
);
const MAX_WORKS = Number(args["max-works"] ?? 5);
const ONLY_SLUG = typeof args.slug === "string" ? args.slug : null;
const MB_WORK_CAP = 600;
const OUT_DIR = path.resolve("scripts/data/dry-run");
const UA = "OpusArchive/1.0 ( https://opus-archive.mykolaliubenko.workers.dev ) catalog-dry-run";

function loadEnv() {
  const env = { ...process.env };
  try {
    for (const line of fs.readFileSync(".env.local", "utf8").split("\n")) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m && !env[m[1]]) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
    }
  } catch {}
  return env;
}
const env = loadEnv();
const SUPABASE_URL = env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL;
const SUPABASE_KEY = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
  process.exit(1);
}
if (!SUPABASE_URL.includes("iyfzoobqtegrrvexcqkk")) {
  console.error("Refusing to run: Supabase URL is not the `composers` project.");
  process.exit(1);
}
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });

// ---------- polite fetching ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lastHit = new Map();
const SPACING = { "musicbrainz.org": 1150, "imslp.org": 400, "www.wikidata.org": 250, "query.wikidata.org": 600, "en.wikipedia.org": 250 };

async function getJson(url, { retries = 4 } = {}) {
  const host = new URL(url).hostname;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const gap = SPACING[host] ?? 300;
    const wait = Math.max(0, gap - (Date.now() - (lastHit.get(host) ?? 0)));
    if (wait) await sleep(wait);
    lastHit.set(host, Date.now());
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } });
      if (res.status === 429 || res.status === 503) {
        await sleep(2000 * (attempt + 1));
        continue;
      }
      if (!res.ok) return null;
      const data = await res.json();
      if (data?.error && typeof data.error === "string" && /busy/i.test(data.error)) {
        await sleep(2500 * (attempt + 1));
        continue;
      }
      return data;
    } catch {
      await sleep(1500 * (attempt + 1));
    }
  }
  return null;
}

// ---------- transliteration-tolerant names ----------
/** "Lyatoshynsky" ≈ "Lyatoshinsky" ≈ "Лятошинський"; "Gretchaninoff" ≈ "Grechaninov". */
function looseName(s) {
  return normalizeText(s)
    .replace(/tch/g, "ch")
    .replace(/kh/g, "h")
    .replace(/(ii|iy|ij|yi|y|j)/g, "i")
    .replace(/w/g, "v")
    .replace(/ff$/, "v")
    .replace(/(.)\1+/g, "$1");
}
function lev(a, b) {
  const m = a.length, n = b.length;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[m][n];
}
function sameSurname(a, b) {
  const x = looseName(a), y = looseName(b);
  if (!x || !y) return false;
  if (x === y) return true;
  return Math.min(x.length, y.length) >= 6 && lev(x, y) <= 2;
}
const yearOf = (s) => {
  const m = String(s || "").match(/(\d{4})/);
  return m ? Number(m[1]) : null;
};

// ---------- 0. Wikidata hub ----------
async function resolveWikidata(composer) {
  const names = [...new Set([composer.name, composer.full_name].filter(Boolean))];
  const ids = new Set();
  for (const n of names) {
    const s = await getJson(
      `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(n)}&language=en&limit=7&format=json`
    );
    for (const e of s?.search ?? []) ids.add(e.id);
  }
  if (!ids.size) return null;
  const ent = await getJson(
    `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${[...ids].join("|")}&props=claims|sitelinks|labels|aliases&languages=en|de|fr|ru|uk&sitefilter=enwiki&format=json`
  );
  const surname = extractLastName(composer.name, composer.sort_name);
  for (const id of ids) {
    const e = ent?.entities?.[id];
    if (!e?.claims) continue;
    const isHuman = (e.claims.P31 ?? []).some((c) => c.mainsnak?.datavalue?.value?.id === "Q5");
    if (!isHuman) continue;
    const born = yearOf(e.claims.P569?.[0]?.mainsnak?.datavalue?.value?.time);
    const label = e.labels?.en?.value ?? "";
    const yearOk = born && composer.birth_year ? Math.abs(born - composer.birth_year) <= 2 : false;
    if (!yearOk) continue;
    if (!sameSurname(label.split(" ").pop(), surname) && !sameSurname(label, composer.name)) continue;
    const val = (p) => e.claims[p]?.[0]?.mainsnak?.datavalue?.value ?? null;
    const aliases = Object.values(e.aliases ?? {})
      .flat()
      .map((a) => a.value)
      .filter((v) => /^[\p{Script=Latin}\s.,'’′-]+$/u.test(v));
    return {
      qid: id,
      aliases: [...new Set([label, ...aliases])],
      label,
      born,
      mbid: val("P434"),
      imslp: val("P839"),
      enwiki: e.sitelinks?.enwiki?.title ?? null,
    };
  }
  return null;
}

// ---------- 1. MusicBrainz ----------
async function resolveMbArtist(composer, wd) {
  if (wd?.mbid) return { id: wd.mbid, via: "wikidata" };
  const surname = extractLastName(composer.name, composer.sort_name);
  for (const q of [...new Set([composer.name, ...(wd?.aliases ?? []).slice(0, 4), surname])]) {
    const data = await getJson(
      `https://musicbrainz.org/ws/2/artist?query=${encodeURIComponent(`${q} AND type:person`)}&limit=8&fmt=json`
    );
    for (const a of data?.artists ?? []) {
      const born = yearOf(a["life-span"]?.begin);
      if (!born || !composer.birth_year || Math.abs(born - composer.birth_year) > 2) continue;
      const names = [a.name, a["sort-name"], ...(a.aliases ?? []).map((x) => x.name)];
      if (names.some((n) => sameSurname(String(n).split(/[ ,]+/).filter(Boolean).sort((x, y) => y.length - x.length)[0], surname) || sameSurname(n, composer.name)))
        return { id: a.id, via: "search" };
    }
  }
  return null;
}

async function fetchMbWorks(mbid) {
  const out = [];
  for (let offset = 0; offset < MB_WORK_CAP; offset += 100) {
    const d = await getJson(`https://musicbrainz.org/ws/2/work?artist=${mbid}&limit=100&offset=${offset}&fmt=json`);
    const works = d?.works ?? [];
    out.push(...works);
    if (works.length < 100 || out.length >= (d?.["work-count"] ?? 0)) break;
  }
  return out
    .filter((w) => w.title && !isMovementSubworkTitle(w.title))
    .map((w) => ({
      title: w.title.trim(),
      source: "musicbrainz",
      musicbrainz_id: w.id,
      genre_hint: w.type ?? null,
      key: (w.attributes ?? []).find((a) => String(a.type).toLowerCase() === "key")?.value ?? null,
      year: null,
    }));
}

// ---------- 2. IMSLP ----------
const IMSLP = "https://imslp.org/api.php?format=json&";
async function imslpCategoryHasPages(title) {
  const d = await getJson(`${IMSLP}action=query&list=categorymembers&cmnamespace=0&cmlimit=3&cmtitle=${encodeURIComponent(title)}`);
  return (d?.query?.categorymembers ?? []).length > 0;
}
async function resolveImslpCategory(composer, wd) {
  if (wd?.imslp) {
    const t = String(wd.imslp).startsWith("Category:") ? wd.imslp : `Category:${wd.imslp}`;
    if (await imslpCategoryHasPages(t)) return { title: t, via: "wikidata" };
  }
  for (const a of (wd?.aliases ?? []).slice(0, 8)) {
    const parts = a.split(/\s+/);
    if (parts.length < 2) continue;
    const t = `Category:${parts[parts.length - 1]}, ${parts.slice(0, -1).join(" ")}`;
    if (await imslpCategoryHasPages(t)) return { title: t, via: "alias" };
  }
  const surname = extractLastName(composer.name, composer.sort_name);
  const queries = [composer.name, ...(wd?.aliases ?? []), surname];
  if (composer.sort_name) queries.unshift(composer.sort_name);
  for (const q of [...new Set(queries)].slice(0, 10)) {
    const d = await getJson(`${IMSLP}action=query&list=search&srnamespace=14&srlimit=10&srsearch=${encodeURIComponent(q)}`);
    for (const h of d?.query?.search ?? []) {
      const body = String(h.title).replace(/^Category:/, "");
      if (!body.includes(",")) continue;
      const [last, first] = body.split(",").map((s) => s.trim());
      if (!sameSurname(last, surname)) continue;
      const myFirst = composer.name.split(" ")[0];
      if (first && myFirst && looseName(first)[0] !== looseName(myFirst)[0]) continue;
      if (await imslpCategoryHasPages(h.title)) return { title: h.title, via: "search" };
    }
  }
  return null;
}
async function fetchImslpWorks(categoryTitle) {
  const pages = [];
  let cont = null;
  do {
    const d = await getJson(
      `${IMSLP}action=query&list=categorymembers&cmnamespace=0&cmlimit=500&cmtitle=${encodeURIComponent(categoryTitle)}${cont ? `&cmcontinue=${encodeURIComponent(cont)}` : ""}`
    );
    pages.push(...(d?.query?.categorymembers ?? []).map((m) => m.title));
    cont = d?.continue?.cmcontinue ?? null;
  } while (cont && pages.length < 4000);
  return pages.map((p) => ({
    title: p.replace(/\s*\([^()]*,[^()]*\)\s*$/, "").trim(),
    source: "imslp",
    imslp_url: `https://imslp.org/wiki/${encodeURIComponent(p.replace(/ /g, "_"))}`,
    genre_hint: null,
    year: null,
  }));
}

// ---------- 3. Wikipedia "List of compositions by …" ----------
function stripTemplates(s) {
  let prev;
  let out = String(s || "");
  do {
    prev = out;
    out = out
      .replace(/\{\{ndash\}\}/gi, "–")
      .replace(/\{\{Ill\|(?:lt=)?([^|{}]+)[^{}]*\}\}/gi, "$1")
      .replace(/\{\{(?:lang|nowrap|transl|small)\|(?:[a-z-]+\|)?([^{}|]+)[^{}]*\}\}/gi, "$1")
      .replace(/\{\{[^{}]*\}\}/g, "");
  } while (out !== prev);
  return out;
}
function stripWiki(s) {
  return stripTemplates(String(s || "").replace(/<ref[^>]*\/>/g, "").replace(/<ref[\s\S]*?<\/ref>/g, ""))
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, "$1")
    .replace(/'{2,}/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/\s*\([^()]*[\u0400-\u04FF][^()]*\)?/g, "")
    .replace(/\(\s*[,;]?\s*\)/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
function splitCells(rowText, sep) {
  // split on "||"/"!!" and on new lines that start with "|"/"!"
  const lines = rowText.split("\n").filter((l) => l.startsWith(sep));
  const cells = [];
  for (const l of lines) for (const c of l.slice(1).split(sep + sep)) cells.push(c);
  return cells.map((c) => {
    // drop cell attributes: `rowspan="2" | text`
    const m = c.match(/^\s*[a-z-]+\s*=\s*"[^"]*"[^|[]*\|(?!\|)([\s\S]*)$/i);
    return stripWiki(m ? m[1] : c);
  });
}
const SKIP_SECTION = /(transcription|arrangement|orchestration|edition|completion|film|cinema|incidental|theatre|theater|doubtful|spurious|lost)/i;
const SKIP_ROW = /(film|cinema|movie|incidental|theatre|theater|\bplay\b|radio)/i;
function cleanTitle(t) {
  return t
    .replace(/\s*\((?:film|\d{4} film)\)/gi, "")
    .replace(/\.\s*\d{4}(?:[–-]\d{2,4})?\b.*$/, "")
    .replace(/\.\s+(?:words|lyrics|text|texts|romance|cantata|after|from|also|for)\b.*$/i, "")
    .replace(/,\s*(?:words|lyrics|text) by .*$/i, "")
    .replace(/\s+/g, " ")
    .replace(/[.;:,]\s*$/, "")
    .trim();
}
function parseCompositionList(wikitext) {
  const works = [];
  const skipped = [];
  let section = null;
  const blocks = wikitext.split(/\n(?==+[^=])/);
  for (const block of blocks) {
    const h = block.match(/^(=+)\s*([^=]+?)\s*\1/);
    if (h) section = stripWiki(h[2]);
    if (section && /^(references|notes|sources|see also|external links|bibliography|further reading)$/i.test(section)) continue;
    if (section && SKIP_SECTION.test(section)) continue;
    // tables
    for (const table of block.match(/\{\|[\s\S]*?\n\|\}/g) ?? []) {
      const rows = table.split(/\n\|-[^\n]*/);
      const header = rows.find((r) => /\n!/.test("\n" + r));
      if (!header) continue;
      const cols = splitCells(header.replace(/^\{\|[^\n]*\n?/, ""), "!").map((c) => c.toLowerCase());
      const ti = cols.findIndex((c) => /^(title|work|name|composition)/.test(c));
      if (ti < 0) continue;
      const oi = cols.findIndex((c) => /^(opus|op\.?|catalog|no\.?)$/.test(c));
      const di = cols.findIndex((c) => /^(date|year|composed|composition date)/.test(c));
      const gi = cols.findIndex((c) => /(genre|type|form|scoring)/.test(c));
      for (const r of rows) {
        if (r === header || !/(^|\n)\|/.test(r)) continue;
        const cells = splitCells("\n" + r.trim(), "|");
        const title = cleanTitle(cells[ti] ?? "");
        if (!title || title.length < 2) continue;
        const rowGenre = gi >= 0 ? cells[gi] : "";
        if (SKIP_ROW.test(rowGenre) || SKIP_ROW.test(cells.join(" ").slice(0, 300)) && /film|play/i.test(cells[ti])) { skipped.push(title); continue; }
        const opus = oi >= 0 ? cells[oi] : "";
        works.push({
          title: opus && /^\d+[a-z]?$/i.test(opus) && !/\bop\.?\s*\d/i.test(title) ? `${title}, Op. ${opus}` : title,
          source: "wikipedia",
          year: di >= 0 ? yearOf(cells[di]) : null,
          genre_hint: rowGenre || null,
          section,
        });
      }
    }
    // bullet lists outside tables
    const noTables = block.replace(/\{\|[\s\S]*?\n\|\}/g, "");
    for (const line of noTables.split("\n")) {
      if (!/^\*+\s/.test(line)) continue;
      let t = stripWiki(line.replace(/^\*+\s*/, ""));
      const yr = yearOf(t.match(/\((?:[^)]*?)(\d{4})[^)]*\)/)?.[0]);
      t = cleanTitle(t.replace(/\s*\([^)]*\d{4}[^)]*\)\s*/g, " ").split(/\s[–—-]\s/)[0]);
      if (t.length < 3 || t.length > 120) continue;
      if (SKIP_ROW.test(line) && /film|play/i.test(line)) { skipped.push(t); continue; }
      works.push({ title: t, source: "wikipedia", year: yr, genre_hint: null, section });
    }
  }
  return { works, skipped };
}
async function fetchWikipediaList(wd, composer) {
  const bases = [...new Set([wd?.enwiki, composer.name].filter(Boolean))];
  for (const b of bases) {
    const page = `List of compositions by ${b.replace(/\s*\(.*\)$/, "")}`;
    const d = await getJson(
      `https://en.wikipedia.org/w/api.php?action=parse&redirects=1&prop=wikitext&formatversion=2&format=json&page=${encodeURIComponent(page)}`
    );
    if (d?.parse?.wikitext) return { page: d.parse.title, ...parseCompositionList(d.parse.wikitext) };
  }
  return null;
}

// ---------- 4. Wikidata P86 ----------
async function fetchWikidataWorks(qid) {
  const q = `SELECT ?w ?wLabel ?date WHERE {
    ?w wdt:P86 wd:${qid} .
    FILTER NOT EXISTS { ?w wdt:P31/wdt:P279* wd:Q11424 }
    FILTER NOT EXISTS { ?w wdt:P31/wdt:P279* wd:Q5398426 }
    FILTER NOT EXISTS { ?w wdt:P31/wdt:P279* wd:Q134556 }
    OPTIONAL { ?w wdt:P571 ?date }
    SERVICE wikibase:label { bd:serviceParam wikibase:language "en,uk,ru,de,fr". }
  }`;
  const d = await getJson(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(q)}`);
  return (d?.results?.bindings ?? [])
    .map((b) => ({
      title: b.wLabel?.value,
      source: "wikidata",
      wikidata_id: b.w.value.split("/").pop(),
      year: yearOf(b.date?.value),
      genre_hint: null,
    }))
    .filter((w) => w.title && !/^Q\d+$/.test(w.title));
}

// ---------- genre ----------
const SECTION_GENRE = [
  [/choral|vocal|song|romance|cantata|lied|melod/i, "Choral & Vocal"],
  [/piano/i, "Piano Solo"],
  [/chamber|quartet|trio/i, "Chamber"],
  [/opera|stage/i, "Opera"],
  [/ballet/i, "Ballet"],
  [/sacred|church|liturg|mass/i, "Sacred"],
  [/concert/i, "Concerto"],
  [/organ|guitar|solo instrument|violin solo|cello solo/i, "Solo Instrumental"],
  [/orchestra|symphon|band|wind/i, "Orchestral"],
];
function pickGenre(title, hint, section) {
  const t = title.toLowerCase();
  if (/\bsymphon(y|ie)\b|sinfonia/.test(t)) return "Symphony";
  if (/concerto/.test(t)) return "Concerto";
  if (/\bopera\b/.test(t) || /^opera$/i.test(hint ?? "")) return "Opera";
  if (/ballet/.test(t)) return "Ballet";
  if (/string quartet|quintet|\btrio\b|for (violin|viola|cello|flute|clarinet|oboe|horn) and piano|violin sonata|cello sonata|viola sonata/.test(t)) return "Chamber";
  if (/piano sonata|prelude|mazurka|nocturne|etude|étude|waltz|polonaise|impromptu/.test(t) && !/orchestra/.test(t)) return "Piano Solo";
  if (/\b(songs?|romances?|cantata|chorus|choir)\b/.test(t)) return "Choral & Vocal";
  for (const [re, g] of SECTION_GENRE) if (section && re.test(section)) return g;
  for (const [re, g] of SECTION_GENRE) if (hint && re.test(hint)) return g;
  return mapWorkGenre(hint, title);
}

// ---------- merge ----------
const CATALOG_RE_G = new RegExp(CATALOG_REGEX.source, "gi");
const FORM_RE = /\b(symphony|string quartet|piano sonata|violin sonata|cello sonata|piano trio|piano concerto|violin concerto|cello concerto|concerto|sonata|quartet|trio|suite|mass)\s+no\.?\s*(\d+)/i;
const tokens = (s) => new Set(normalizeWorkBaseTitle(s).length ? String(s).toLowerCase().replace(/\bop\.?\s*\d+\w*/g, "").match(/[\p{L}\d]{3,}/gu) ?? [] : []);
function jaccard(a, b) {
  const A = tokens(a), B = tokens(b);
  if (!A.size || !B.size) return 0;
  let i = 0;
  for (const x of A) if (B.has(x)) i++;
  return i / (A.size + B.size - i);
}
function opusKey(cs, cn) {
  return cs === "Op." && cn ? `op:${String(cn).toLowerCase().replace(/\s+/g, "")}` : null;
}
function formKey(title) {
  const m = String(title).match(FORM_RE);
  return m ? `${m[1].toLowerCase()}#${m[2]}` : null;
}
function nums(title) {
  return (String(title).replace(CATALOG_RE_G, " ").replace(/\b1[5-9]\d\d\b|\b20\d\d\b/g, " ").match(/\d+/g) ?? []).join(",");
}
function wordNums(title) {
  const map = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
  return String(title).toLowerCase().replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|twelve)\b/g, (w) => String(map[w]));
}
/** True when two titles are certainly different works (different opus, number or key). */
function conflicts(aTitle, aCs, aCn, b) {
  const opA = opusKey(aCs, aCn), opB = opusKey(b.catalog_system, b.catalog_number);
  if (opA && opB && opA !== opB) return true;
  const sameOpus = opA && opB && opA === opB;
  const nA = nums(wordNums(aTitle)), nB = nums(wordNums(b.title));
  if (!sameOpus && nA && nB && nA !== nB) return true;
  if (sameOpus && formKey(aTitle) && formKey(b.title) && formKey(aTitle) !== formKey(b.title)) return true;
  const kA = extractKey(aTitle), kB = extractKey(b.title);
  if (!sameOpus && kA && kB && kA.toLowerCase() !== kB.toLowerCase()) return true;
  if (!sameOpus && !kA !== !kB && /prelude|mazurka|waltz|etude|nocturne/i.test(aTitle)) return true;
  return false;
}
/** Second-pass fuzzy match: same opus + similar title, or same "Symphony No. N" with no conflicting opus. */
function fuzzyFind(pool, title, cs, cn) {
  const op = opusKey(cs, cn);
  const fk = formKey(title);
  const base = looseName(normalizeWorkBaseTitle(title));
  for (const w of pool) {
    if (conflicts(title, cs, cn, w)) continue;
    const wop = opusKey(w.catalog_system, w.catalog_number);
    const wbase = looseName(normalizeWorkBaseTitle(w.title));
    if (op && wop && op === wop) {
      if (jaccard(title, w.title) >= 0.34 || lev(base, wbase) <= 3 || (base.length >= 6 && (wbase.includes(base) || base.includes(wbase)))) return w;
      if (formKey(w.title) && formKey(w.title) === fk) return w;
    }
    if (fk && formKey(w.title) === fk && !(op && wop && op !== wop)) return w;
    if (!op && !wop && base.length >= 8 && lev(base, wbase) <= 1) return w;
  }
  return null;
}

function looksLikeSubwork(title) {
  return (
    isMovementSubworkTitle(title) ||
    /:\s*No\.?\s*\d+/i.test(title) ||
    /^(?:[\w-]+\s){0,3}from (?:the )?(?:string quartet|symphony|sonata|opera|ballet|suite|cantata)\b/i.test(title)
  );
}
function looksLikeJunk(title) {
  return (
    /^[\p{Lu}][\p{Ll}éè]+'s\s/u.test(title) || // "Glière's ballet Red Poppy" = someone else's work
    /\bwith [A-Z]\.\s/.test(title) && /'s\b/.test(title) ||
    /^(untitled|unknown|various|works?|other works|\[.*\])$/i.test(title) ||
    /\b(arr\.|arranged by|transcribed by)\b/i.test(title) ||
    title.length > 160
  );
}

function mergeCandidates(existing, batches) {
  const matcher = buildWorkMatcher(existing);
  const proposedById = new Map(); // existing-or-new object -> record
  const newWorks = [];
  const links = new Map(); // existing work id -> { title, add: {} }
  let duplicates = 0;
  let rejected = 0;

  for (const cand of batches.flat()) {
    let title = cand.title?.replace(/\s+/g, " ").trim();
    let original_title = null;
    if (title && /[\u0400-\u04FF]/.test(title)) {
      const latinPart = title.replace(/[\u0400-\u04FF][\u0400-\u04FF\s'’,.!-]*/g, "").replace(/\s+\.\s*/g, " ").trim();
      original_title = title.match(/[\u0400-\u04FF][\u0400-\u04FF\s'’,.!-]*/)?.[0].trim() ?? null;
      title = latinPart.length >= 4 ? latinPart : transliterateCyrillic(title);
    }
    if (title) title = title.replace(/^"([^"]+)"$/, "$1").replace(/^"([^"]+)",\s*/, "$1, ").replace(/\s*\((?:including |\d )[^)]*"[^)]*\)+\s*$/, "").replace(/\s+\.\s*$/, "").trim();
    if (!title || looksLikeJunk(title) || looksLikeSubwork(title)) {
      rejected++;
      continue;
    }
    const { catalog_system, catalog_number } = extractCatalog(title);
    let strict = matcher.findMatch({ musicbrainz_id: cand.musicbrainz_id, title, catalog_system, catalog_number });
    if (strict && !(cand.musicbrainz_id && strict.musicbrainz_id === cand.musicbrainz_id) && conflicts(title, catalog_system, catalog_number, strict)) strict = null;
    const hit = strict ?? fuzzyFind([...existing, ...newWorks], title, catalog_system, catalog_number);
    if (hit) {
      const rec = proposedById.get(hit);
      if (rec) {
        // another source confirms a work we are already proposing
        rec.sources.add(cand.source);
        if (cand.imslp_url && !rec.imslp_url) rec.imslp_url = cand.imslp_url;
        if (cand.musicbrainz_id && !rec.musicbrainz_id) rec.musicbrainz_id = cand.musicbrainz_id;
        if (cand.wikidata_id && !rec.wikidata_id) rec.wikidata_id = cand.wikidata_id;
        if (cand.year && !rec.year_composed) rec.year_composed = cand.year;
        rec.also_titled ??= [];
        if (title !== rec.title && !rec.also_titled.includes(title)) rec.also_titled.push(title);
      } else {
        // matches a work already in the database: maybe gains a link
        const add = {};
        if (cand.imslp_url && !hit.imslp_url) add.imslp_url = cand.imslp_url;
        if (cand.musicbrainz_id && !hit.musicbrainz_id) add.musicbrainz_id = cand.musicbrainz_id;
        if (Object.keys(add).length) {
          const l = links.get(hit.id) ?? { work_id: hit.id, title: hit.title, add: {} };
          Object.assign(l.add, add);
          links.set(hit.id, l);
        } else duplicates++;
      }
      continue;
    }
    const rec = {
      title,
      catalog_system,
      catalog_number,
      key_signature: cand.key ?? extractKey(title),
      genre: pickGenre(title, cand.genre_hint, cand.section),
      year_composed: cand.year ?? null,
      musicbrainz_id: cand.musicbrainz_id ?? null,
      imslp_url: cand.imslp_url ?? null,
      wikidata_id: cand.wikidata_id ?? null,
      sources: new Set([cand.source]),
      original_title,
      base_key: normalizeWorkBaseTitle(title),
    };
    const op = opusKey(catalog_system, catalog_number);
    if (op) {
      const twin = [...existing, ...newWorks].find((w) => opusKey(w.catalog_system, w.catalog_number) === op);
      if (twin) rec.review = `same opus as “${twin.title}”`;
    }
    matcher.add(rec);
    proposedById.set(rec, rec);
    newWorks.push(rec);
  }
  return {
    newWorks: newWorks.map((w) => ({ ...w, sources: [...w.sources] })),
    links: [...links.values()],
    duplicates,
    rejected,
  };
}

// ---------- main ----------
async function main() {
  const { data: composers, error } = await supabase
    .from("composers")
    .select("id, slug, name, full_name, sort_name, birth_year, death_year, nationality, musicbrainz_id, imslp_url, openopus_id");
  if (error) throw error;
  const allWorks = [];
  for (let from = 0; ; from += 1000) {
    const { data, error: wErr } = await supabase
      .from("works")
      .select("id, composer_id, title, canonical_key, catalog_system, catalog_number, musicbrainz_id, openopus_id, imslp_url")
      .order("id")
      .range(from, from + 999);
    if (wErr) throw wErr;
    allWorks.push(...data);
    if (data.length < 1000) break;
  }
  console.log(`Loaded ${composers.length} composers and ${allWorks.length} works (read-only).`);
  const worksBy = new Map();
  for (const w of allWorks) {
    if (!worksBy.has(w.composer_id)) worksBy.set(w.composer_id, []);
    worksBy.get(w.composer_id).push(w);
  }

  const targets = composers
    .filter((c) => (ONLY_SLUG ? c.slug === ONLY_SLUG : (worksBy.get(c.id)?.length ?? 0) <= MAX_WORKS))
    .sort((a, b) => (a.birth_year ?? 0) - (b.birth_year ?? 0));
  console.log(`Dry run: ${targets.length} composer(s)${ONLY_SLUG ? "" : ` with <= ${MAX_WORKS} works`}. Nothing will be written.\n`);

  const results = [];
  for (const c of targets) {
    const existing = worksBy.get(c.id) ?? [];
    const r = { composer: { id: c.id, slug: c.slug, name: c.name, birth_year: c.birth_year }, existing_count: existing.length, ids: {}, sources: {}, notes: [] };
    try {
      const wd = await resolveWikidata(c);
      if (wd) r.ids.wikidata = wd.qid;
      else r.notes.push("no confident Wikidata match");

      const mb = await resolveMbArtist(c, wd);
      const imslpCat = await resolveImslpCategory(c, wd);
      if (mb) r.ids.musicbrainz = { id: mb.id, via: mb.via, already_linked: c.musicbrainz_id === mb.id };
      if (imslpCat) r.ids.imslp = { category: imslpCat.title, via: imslpCat.via, already_linked: !!c.imslp_url };

      const mbWorks = mb ? await fetchMbWorks(mb.id) : [];
      const imslpWorks = imslpCat ? await fetchImslpWorks(imslpCat.title) : [];
      const wp = await fetchWikipediaList(wd, c);
      const wdWorks = wd ? await fetchWikidataWorks(wd.qid) : [];
      if (wp) {
        r.ids.wikipedia_list = wp.page;
        r.skipped_film_or_stage = wp.skipped;
      }

      r.sources = { musicbrainz: mbWorks.length, imslp: imslpWorks.length, wikipedia: wp?.works.length ?? 0, wikidata: wdWorks.length };
      // order = trust: MusicBrainz (IDs) → IMSLP (scores) → Wikipedia list → Wikidata
      const merged = mergeCandidates(existing, [mbWorks, imslpWorks, wp?.works ?? [], wdWorks]);
      Object.assign(r, merged);
    } catch (e) {
      r.notes.push(`error: ${e.message}`);
      r.newWorks = [];
      r.links = [];
    }
    results.push(r);
    console.log(
      `${c.name.padEnd(32)} has ${String(existing.length).padStart(3)} │ MB ${String(r.sources.musicbrainz ?? 0).padStart(3)} IMSLP ${String(r.sources.imslp ?? 0).padStart(3)} WP ${String(r.sources.wikipedia ?? 0).padStart(3)} WD ${String(r.sources.wikidata ?? 0).padStart(3)} │ +${r.newWorks.length} new, ${r.links.length} links${r.notes.length ? "  (" + r.notes.join("; ") + ")" : ""}`
    );
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 10);
  const suffix = ONLY_SLUG ? `-${ONLY_SLUG}` : `-max${MAX_WORKS}`;
  const jsonPath = path.join(OUT_DIR, `catalog-expand-${stamp}${suffix}.json`);
  fs.writeFileSync(jsonPath, JSON.stringify({ generated_at: new Date().toISOString(), max_works: MAX_WORKS, results }, null, 2));

  const totalNew = results.reduce((s, r) => s + r.newWorks.length, 0);
  const totalLinks = results.reduce((s, r) => s + r.links.length, 0);
  let md = `# Catalog expansion — dry run (${stamp})\n\nNothing was written to the database.\n\n`;
  md += `**${results.length} composers** · **+${totalNew} new works** · **${totalLinks} existing works gain a link**\n\n`;
  md += `| Composer | Has | MusicBrainz | IMSLP | Wikipedia list | Wikidata | New | Links | Notes |\n|---|--:|--:|--:|--:|--:|--:|--:|---|\n`;
  for (const r of results)
    md += `| ${r.composer.name} | ${r.existing_count} | ${r.sources.musicbrainz ?? 0}${r.ids.musicbrainz ? ` (${r.ids.musicbrainz.via})` : ""} | ${r.sources.imslp ?? 0}${r.ids.imslp ? ` (${r.ids.imslp.via})` : ""} | ${r.sources.wikipedia ?? 0} | ${r.sources.wikidata ?? 0} | **${r.newWorks.length}** | ${r.links.length} | ${r.notes.join("; ")} |\n`;
  for (const r of results) {
    if (!r.newWorks.length && !r.links.length) continue;
    md += `\n## ${r.composer.name} (+${r.newWorks.length})\n\n`;
    if (r.ids.wikidata) md += `Wikidata ${r.ids.wikidata}`;
    if (r.ids.musicbrainz) md += ` · MusicBrainz ${r.ids.musicbrainz.id}`;
    if (r.ids.imslp) md += ` · IMSLP ${r.ids.imslp.category}`;
    if (r.ids.wikipedia_list) md += ` · Wikipedia “${r.ids.wikipedia_list}”`;
    md += `\n\n| Title | Catalogue | Year | Genre | Sources |\n|---|---|---|---|---|\n`;
    for (const w of r.newWorks)
      md += `| ${w.title.replace(/\|/g, "/")} | ${w.catalog_system ? `${w.catalog_system} ${w.catalog_number}` : ""} | ${w.year_composed ?? ""} | ${w.genre ?? ""} | ${w.sources.join(", ")}${w.review ? ` ⚠️ ${w.review}` : ""}${w.original_title ? ` [${w.original_title}]` : ""}${w.also_titled?.length ? ` (also: ${w.also_titled.join(" / ").replace(/\|/g, "/")})` : ""} |\n`;
    if (r.skipped_film_or_stage?.length)
      md += `\nLeft out (film/theatre scores): ${r.skipped_film_or_stage.length}\n`;
    if (r.links.length) {
      md += `\nExisting works that gain links:\n\n`;
      for (const l of r.links) md += `- ${l.title}: ${Object.keys(l.add).join(", ")}\n`;
    }
  }
  const mdPath = jsonPath.replace(/\.json$/, ".md");
  fs.writeFileSync(mdPath, md);
  console.log(`\n+${totalNew} new works, ${totalLinks} links across ${results.length} composers.\nReport: ${mdPath}\nData:   ${jsonPath}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
