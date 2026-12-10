export interface DedupWorkRow {
  id: number;
  composer_id: number;
  composer_name?: string;
  composer_slug?: string;
  slug: string | null;
  title: string;
  nickname: string | null;
  catalog_display: string | null;
  catalog_system: string | null;
  catalog_number: string | null;
  genre: string;
  form: string | null;
  key_signature: string | null;
  year_composed: number | null;
  instrumentation: string | null;
  duration_minutes: number | null;
  is_popular: boolean;
  is_arrangement: boolean;
  arranger_name: string | null;
  imslp_url: string | null;
  musicbrainz_id: string | null;
  description: string | null;
  featured_instruments: string[];
}

export interface DuplicateGroup {
  groupKey: string;
  tier: "high" | "borderline";
  confidence: number;
  reason: string;
  composerId: number;
  composerName: string;
  composerSlug: string;
  winnerId: number;
  loserIds: number[];
  preferredTitle: string;
  works: DedupWorkRow[];
}

const SINGLE_MOVEMENT_ROW_RE =
  /(?::\s*(?:I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII)\.\s|\b(?:op\.?|bwv|k\.?|kv\.?|hob\.?|rv|d\.?|s\.?|wwv|woo|hwv|twv|sz\.?)\s*[\w./-]+\s*:\s*\S|:\s*(?:No\.?|Nr\.?|Nº|Act|Acto|Scene|Part|Book|Kyrie|Gloria|Credo|Sanctus|Benedictus|Agnus Dei|Introit|Dies irae|Offertorium|Lacrimosa|Preludio|Prelude|Fugue|Alleluia|Overture)\b)/i;

export function normalizeCatalog(cat: string | null | undefined): string | null {
  if (!cat) return null;
  const cleaned = cat
    .toLowerCase()
    .replace(/\bposth\.?\b/g, "")
    .replace(/\s+/g, "")
    .replace(/,+/g, ",")
    .replace(/\.+/g, ".")
    .trim();
  return cleaned || null;
}

/**
 * Extracts explicit sub-number like "No. 1", "Nr. 3", "Book 2", "Vol. 1" so we NEVER merge
 * e.g. Op. 18 No. 1 with Op. 18 No. 2, or Cello Sonata No. 1 with Cello Sonata No. 2.
 */
export function extractSubNumber(text: string): string | null {
  const m = text.match(
    /\b(?:no\.?|nr\.?|n°|book|bk\.?|vol\.?|part|set)\s*(\d+|[ivx]{1,4})\b/i
  );
  if (!m) return null;
  const raw = m[1].toLowerCase();
  const romanMap: Record<string, string> = {
    i: "1",
    ii: "2",
    iii: "3",
    iv: "4",
    v: "5",
    vi: "6",
    vii: "7",
    viii: "8",
    ix: "9",
    x: "10",
  };
  return romanMap[raw] ?? raw;
}

export function extractNormalizedKey(
  keySig: string | null | undefined,
  title: string
): string | null {
  const source = `${keySig || ""} ${title}`;
  const m = source.match(
    /\b([A-G](?:[\s-]?(?:flat|sharp|#|b))?)\s+(major|minor)\b/i
  );
  if (!m) return null;
  const root = m[1]
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/^([a-g])b$/, "$1-flat")
    .replace(/^([a-g])#$/, "$1-sharp");
  return `${root} ${m[2].toLowerCase()}`;
}

/**
 * Strips trailing opus/catalog numbers and key suffixes to compare the core work title.
 */
export function stripTitleNoise(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(
      /,?\s*\b(?:op\.?|bwv|k\.?|kv\.?|hob\.?|rv|d\.?|s\.?|wwv|woo|hwv|sz\.?|twv|l\.?|m\.?)\s*[\w./-]+(?:\s*,?\s*no\.?\s*\d+)?/gi,
      " "
    )
    .replace(
      /\bin\s+[a-g](?:[\s-]?(?:flat|sharp|#|b))?\s+(?:major|minor)\b/gi,
      " "
    )
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function titleTokens(cleanTitle: string): Set<string> {
  const stop = new Set(["for", "and", "the", "in", "of", "a", "an", "with", "de", "la", "le", "und", "für"]);
  return new Set(
    cleanTitle
      .split(" ")
      .filter((t) => t.length >= 2 && !stop.has(t))
  );
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/**
 * Computes a clean, publication-grade preferred title when merging duplicates.
 * Prefers the richer title (e.g. includes key like "Cello Concerto in E minor"),
 * and trims redundant trailing ", op. 85" when catalog_display already holds it.
 */
export function choosePreferredTitle(works: DedupWorkRow[]): string {
  const hasCatalog = works.some((w) => Boolean(w.catalog_display));
  const candidates = works.map((w) => {
    let t = w.title.trim();
    if (hasCatalog) {
      t = t
        .replace(
          /,?\s*\b(?:op\.?|bwv|k\.?|kv\.?|hob\.?|rv|d\.?|s\.?|wwv|woo|hwv)\s*[\w./-]+(?:\s*,?\s*no\.?\s*\d+)?\s*$/i,
          ""
        )
        .replace(/,\s*$/, "")
        .trim();
    }
    const hasKey = /\bin\s+[A-G](?:[\s-]?(?:flat|sharp|#|b))?\s+(?:major|minor)\b/i.test(
      t
    );
    const hasGoodCase = t !== t.toLowerCase();
    const score =
      (hasKey ? 30 : 0) +
      (hasGoodCase ? 10 : 0) +
      Math.min(25, t.length * 0.6) -
      (w.title.includes("  ") ? 5 : 0);
    return { title: t || w.title.trim(), score };
  });

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0].title;
}

function workRichnessScore(w: DedupWorkRow): number {
  let s = 0;
  if (w.is_popular) s += 25;
  if (w.imslp_url) s += 20;
  if (w.duration_minutes) s += 15;
  if (w.description) s += Math.min(20, Math.floor(w.description.length / 20));
  if (w.key_signature) s += 10;
  if (w.year_composed) s += 8;
  if (w.musicbrainz_id) s += 8;
  if (w.catalog_display) s += 8;
  if (w.instrumentation) s += 6;
  // Slightly prefer earlier ID for stability on ties
  s -= w.id * 0.00001;
  return s;
}

const PLURAL_SET_TITLE_RE =
  /^(?:\d+|two|three|four|five|six|seven|eight|nine|ten|twelve|deux|trois|quatre|cinq|six|douze|zwei|drei|vier|fünf|sechs|zwölf)\s+(?:sonat|concert|quartet|trio|quintet|suite|etude|étude|prelude|prélude|nocturne|caprice|romance|waltz|mazurka|piece|pièce|st[üu]ck|song|lied|cancion|chanson|mélodie)/i;

function arePairCompatible(
  a: DedupWorkRow,
  b: DedupWorkRow
): {
  compatible: boolean;
  tier?: "high" | "borderline";
  confidence?: number;
  reason?: string;
} {
  if (a.composer_id !== b.composer_id) return { compatible: false };
  // Never merge an original work with an arrangement, or two different arrangers
  if (a.is_arrangement !== b.is_arrangement) return { compatible: false };
  if (
    a.is_arrangement &&
    a.arranger_name &&
    b.arranger_name &&
    a.arranger_name.toLowerCase() !== b.arranger_name.toLowerCase()
  ) {
    return { compatible: false };
  }

  // Never merge different explicit keys
  const keyA = extractNormalizedKey(a.key_signature, a.title);
  const keyB = extractNormalizedKey(b.key_signature, b.title);
  if (keyA && keyB && keyA !== keyB) return { compatible: false };

  // Never merge different explicit sub-numbers (e.g. No. 1 vs No. 2, Book I vs Book II)
  const subA = extractSubNumber(`${a.title} ${a.catalog_display || ""}`);
  const subB = extractSubNumber(`${b.title} ${b.catalog_display || ""}`);
  if (subA && subB && subA !== subB) return { compatible: false };

  const catA = normalizeCatalog(a.catalog_display);
  const catB = normalizeCatalog(b.catalog_display);
  const cleanA = stripTitleNoise(a.title);
  const cleanB = stripTitleNoise(b.title);
  const tokA = titleTokens(cleanA);
  const tokB = titleTokens(cleanB);
  const sim = jaccard(tokA, tokB);
  const sameForm = Boolean(a.form && b.form && a.form === b.form);
  const oneContainsOther =
    cleanA.length >= 4 &&
    cleanB.length >= 4 &&
    (cleanA.includes(cleanB) || cleanB.includes(cleanA));

  // Rule 1A: Exact same catalog number + compatible sub-number + compatible form/title
  if (catA && catB && catA === catB) {
    // If one has a sub-number ("No. 1") and the other doesn't, treat as borderline (could be whole set vs single item)
    if ((subA && !subB) || (!subA && subB)) {
      return {
        compatible: true,
        tier: "borderline",
        confidence: 74,
        reason: `Same catalog (${a.catalog_display}), but one specifies a set number`,
      };
    }
    // If one is a plural set ("12 sonate...") and the other is a single work ("Cello Sonata in D minor"), treat as borderline
    const pluralA = PLURAL_SET_TITLE_RE.test(a.title.trim());
    const pluralB = PLURAL_SET_TITLE_RE.test(b.title.trim());
    if (pluralA !== pluralB) {
      return {
        compatible: true,
        tier: "borderline",
        confidence: 72,
        reason: `Same catalog (${a.catalog_display}), but one appears to be a multi-work set`,
      };
    }
    if (sameForm || oneContainsOther || sim >= 0.5) {
      return {
        compatible: true,
        tier: "high",
        confidence: 96,
        reason: `Exact catalog match (${a.catalog_display}) + matching ${a.form || "title"}`,
      };
    }
    return {
      compatible: true,
      tier: "borderline",
      confidence: 78,
      reason: `Exact catalog match (${a.catalog_display}) with differing title phrasing`,
    };
  }

  // Rule 1B: Identical cleaned title + same form + compatible instruments (catches uncataloged or one-sided catalog duplicates)
  if (cleanA.length >= 5 && cleanA === cleanB && sameForm) {
    // If both have different catalog numbers, DO NOT merge!
    if (catA && catB && catA !== catB) return { compatible: false };
    const instA = (a.featured_instruments ?? []).join(",");
    const instB = (b.featured_instruments ?? []).join(",");
    if (instA && instB && instA !== instB) {
      return {
        compatible: true,
        tier: "borderline",
        confidence: 72,
        reason: `Same normalized title & ${a.form}, slightly different scoring`,
      };
    }
    return {
      compatible: true,
      tier: "high",
      confidence: 92,
      reason: `Identical normalized title + ${a.form}`,
    };
  }

  // Rule 2: Borderline fuzzy match (same composer + same form + very high title overlap + no conflicting catalog)
  if (sameForm && sim >= 0.78 && !(catA && catB && catA !== catB)) {
    const durConflict =
      a.duration_minutes &&
      b.duration_minutes &&
      Math.abs(a.duration_minutes - b.duration_minutes) > 8;
    if (!durConflict) {
      return {
        compatible: true,
        tier: "borderline",
        confidence: 76,
        reason: `High title similarity (${Math.round(sim * 100)}%) + same ${a.form}`,
      };
    }
  }

  return { compatible: false };
}

/**
 * Scans a list of works and groups duplicates into Tier 1 (high confidence) and Tier 2 (borderline).
 * Skips single-movement fragment rows (e.g. ": I. Allegro").
 */
export function findDuplicateGroups(allWorks: DedupWorkRow[]): {
  highConfidence: DuplicateGroup[];
  borderline: DuplicateGroup[];
} {
  // Bucket by composer_id for fast O(N) grouping
  const byComposer = new Map<number, DedupWorkRow[]>();
  for (const w of allWorks) {
    if (SINGLE_MOVEMENT_ROW_RE.test(w.title)) continue;
    const arr = byComposer.get(w.composer_id);
    if (arr) arr.push(w);
    else byComposer.set(w.composer_id, [w]);
  }

  const highConfidence: DuplicateGroup[] = [];
  const borderline: DuplicateGroup[] = [];

  for (const [composerId, works] of byComposer.entries()) {
    if (works.length < 2) continue;

    // Pre-index within composer by normalized catalog & cleaned title to avoid O(n^2) on huge composers
    const candidateBuckets = new Map<string, Set<number>>();
    const addToBucket = (key: string, idx: number) => {
      let s = candidateBuckets.get(key);
      if (!s) {
        s = new Set();
        candidateBuckets.set(key, s);
      }
      s.add(idx);
    };

    works.forEach((w, idx) => {
      const cat = normalizeCatalog(w.catalog_display);
      if (cat) addToBucket(`cat:${cat}`, idx);
      const clean = stripTitleNoise(w.title);
      if (clean.length >= 5) {
        addToBucket(`title:${clean}`, idx);
        // Also bucket by form + first significant token for borderline detection
        const firstTok = Array.from(titleTokens(clean)).sort()[0];
        if (w.form && firstTok) {
          addToBucket(`ft:${w.form}:${firstTok}`, idx);
        }
      }
    });

    // Union-Find for connected duplicate components
    const parent = works.map((_, i) => i);
    const find = (i: number): number =>
      parent[i] === i ? i : (parent[i] = find(parent[i]));
    const union = (a: number, b: number) => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent[rb] = ra;
    };

    const edgeMeta = new Map<
      string,
      { tier: "high" | "borderline"; confidence: number; reason: string }
    >();

    for (const idxs of candidateBuckets.values()) {
      if (idxs.size < 2 || idxs.size > 40) continue;
      const arr = Array.from(idxs);
      for (let i = 0; i < arr.length; i++) {
        for (let j = i + 1; j < arr.length; j++) {
          const aIdx = arr[i];
          const bIdx = arr[j];
          const pairKey = aIdx < bIdx ? `${aIdx}:${bIdx}` : `${bIdx}:${aIdx}`;
          if (edgeMeta.has(pairKey)) continue;
          const res = arePairCompatible(works[aIdx], works[bIdx]);
          if (res.compatible && res.tier && res.confidence && res.reason) {
            union(aIdx, bIdx);
            edgeMeta.set(pairKey, {
              tier: res.tier,
              confidence: res.confidence,
              reason: res.reason,
            });
          }
        }
      }
    }

    // Collect components of size >= 2
    const comps = new Map<number, number[]>();
    for (let i = 0; i < works.length; i++) {
      const r = find(i);
      const list = comps.get(r);
      if (list) list.push(i);
      else comps.set(r, [i]);
    }

    for (const memberIdxs of comps.values()) {
      if (memberIdxs.length < 2) continue;
      // Determine worst-case tier inside the component (strictly high only if every edge is high)
      let minConf = 100;
      let anyBorderline = false;
      let topReason = "";
      for (let i = 0; i < memberIdxs.length; i++) {
        for (let j = i + 1; j < memberIdxs.length; j++) {
          const a = memberIdxs[i];
          const b = memberIdxs[j];
          const pk = a < b ? `${a}:${b}` : `${b}:${a}`;
          const m = edgeMeta.get(pk);
          if (m) {
            if (m.tier === "borderline") anyBorderline = true;
            if (m.confidence < minConf) minConf = m.confidence;
            if (!topReason) topReason = m.reason;
          }
        }
      }

      const groupWorks = memberIdxs
        .map((idx) => works[idx])
        .sort((a, b) => workRichnessScore(b) - workRichnessScore(a));

      const winner = groupWorks[0];
      const losers = groupWorks.slice(1);
      const preferredTitle = choosePreferredTitle(groupWorks);

      const grp: DuplicateGroup = {
        groupKey: `${composerId}:${winner.id}`,
        tier: anyBorderline ? "borderline" : "high",
        confidence: minConf,
        reason: topReason || "Matching catalog & title",
        composerId,
        composerName: winner.composer_name || "Unknown Composer",
        composerSlug: winner.composer_slug || "",
        winnerId: winner.id,
        loserIds: losers.map((l) => l.id),
        preferredTitle,
        works: groupWorks,
      };

      if (grp.tier === "high") highConfidence.push(grp);
      else borderline.push(grp);
    }
  }

  highConfidence.sort((a, b) => b.confidence - a.confidence || a.composerName.localeCompare(b.composerName));
  borderline.sort((a, b) => b.confidence - a.confidence || a.composerName.localeCompare(b.composerName));

  return { highConfidence, borderline };
}
