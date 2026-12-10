export interface CuratorComposer {
  id: number;
  name: string;
  slug: string;
  era: string;
  nationality: string;
  birth_year: number;
  death_year: number | null;
  gender: string | null;
  is_underrepresented: boolean;
}

export interface CuratorWork {
  id: number;
  slug: string | null;
  composer_id: number;
  title: string;
  catalog_display: string | null;
  genre: string;
  form: string | null;
  key_signature: string | null;
  year_composed: number | null;
  instrumentation: string | null;
  ensemble_size_category: string | null;
  duration_minutes: number | null;
  is_popular: boolean;
  difficulty_grade: string | null;
  description: string | null;
  mood_tags: string[];
  program_roles: string[];
  curatorial_tags: string[];
  featured_instruments: string[];
  composers: CuratorComposer | null;
}

export interface ComposerRelationLink {
  source_composer_id: number;
  target_composer_id: number;
  relation_type: string;
  strength: number;
  description: string | null;
}

export interface ProgramAnalysis {
  detectedInstruments: string[];
  instrumentLabel: string;
  half1Minutes: number;
  half2Minutes: number;
  targetHalf: 1 | 2;
  targetMinutes: number;
  remainingMinutes: number;
  existingEras: string[];
  existingNationalities: string[];
  existingKeys: string[];
  existingMoods: string[];
  existingForms: string[];
  hasWomenComposer: boolean;
}

export interface SuggestedWorkItem {
  work: CuratorWork;
  estimatedMinutes: number;
  score: number;
  reasons: string[];
  roleLabel: string;
}

export interface SuggestedHalfPackage {
  id: string;
  strategy: "dramaturgy" | "thematic" | "virtuoso" | "fresh" | "encore";
  title: string;
  subtitle: string;
  totalMinutes: number;
  highlights: string[];
  items: SuggestedWorkItem[];
}

export interface ProgramSuggestionResponse {
  analysis: ProgramAnalysis;
  packages: SuggestedHalfPackage[];
  singlePicks: SuggestedWorkItem[];
}

const ERA_RANK: Record<string, number> = {
  Medieval: 0,
  Renaissance: 1,
  Baroque: 2,
  Classical: 3,
  "Early Romantic": 4,
  Romantic: 5,
  "Late Romantic": 6,
  "20th Century": 7,
  Contemporary: 8,
};

const INSTRUMENT_DISPLAY: Record<string, string> = {
  cello: "Cello",
  violin: "Violin",
  viola: "Viola",
  "double-bass": "Double Bass",
  piano: "Piano",
  flute: "Flute",
  oboe: "Oboe",
  clarinet: "Clarinet",
  bassoon: "Bassoon",
  "french-horn": "French Horn",
  trumpet: "Trumpet",
  harp: "Harp",
  "classical-guitar": "Guitar",
  "pipe-organ": "Organ",
  harpsichord: "Harpsichord",
  voice: "Voice",
  "symphony-orchestra": "Orchestra",
};

const SINGLE_MOVEMENT_ROW_RE = /:\s*(?:I|II|III|IV|V|VI|VII|VIII|IX|X)\.\s/i;

export function estimateWorkDuration(work: CuratorWork): number {
  if (work.duration_minutes && work.duration_minutes > 0) {
    return work.duration_minutes;
  }
  switch (work.form) {
    case "Sonata":
      return 22;
    case "Suite":
    case "Partita":
      return 18;
    case "String Quartet":
    case "Piano Trio":
    case "Piano Quartet":
    case "Piano Quintet":
      return 26;
    case "Concerto":
      return 28;
    case "Symphony":
      return 32;
    case "Variations":
    case "Fantasia":
    case "Rhapsody":
    case "Ballade":
      return 12;
    case "Nocturne":
    case "Romance":
    case "Elegy":
    case "Caprice":
    case "Etude":
    case "Prelude":
      return 5;
    default:
      return 10;
  }
}

function parseKeyRootAndMode(key: string | null | undefined): {
  root: string | null;
  mode: "major" | "minor" | null;
} {
  if (!key) return { root: null, mode: null };
  const m = key.match(/\b([A-G](?:[- ]?(?:flat|sharp|#|b))?)\s+(major|minor)\b/i);
  if (!m) return { root: null, mode: null };
  return {
    root: m[1].toLowerCase().replace(/\s+/g, "-"),
    mode: m[2].toLowerCase() as "major" | "minor",
  };
}

export function detectStageInstruments(
  works: CuratorWork[],
  performerHint?: string
): string[] {
  const counts = new Map<string, number>();
  for (const w of works) {
    for (const inst of w.featured_instruments ?? []) {
      counts.set(inst, (counts.get(inst) ?? 0) + 1);
    }
  }

  // Also parse performerHint like "Cello & Piano" or "Solo Piano"
  if (performerHint) {
    const lower = performerHint.toLowerCase();
    const hints: Array<[RegExp, string]> = [
      [/\bcello|violoncello\b/, "cello"],
      [/\bviolin\b/, "violin"],
      [/\bviola\b/, "viola"],
      [/\bdouble bass|contrabass\b/, "double-bass"],
      [/\bpiano|pianist\b/, "piano"],
      [/\bflute\b/, "flute"],
      [/\boboe\b/, "oboe"],
      [/\bclarinet\b/, "clarinet"],
      [/\bbassoon\b/, "bassoon"],
      [/\bhorn\b/, "french-horn"],
      [/\bguitar\b/, "classical-guitar"],
      [/\bharp\b/, "harp"],
      [/\borgan\b/, "pipe-organ"],
      [/\bvoice|soprano|tenor|baritone|mezzo|vocal\b/, "voice"],
      [/\bstring quartet\b/, "string-quartet"],
    ];
    for (const [re, slug] of hints) {
      if (re.test(lower)) {
        if (slug === "string-quartet") {
          counts.set("violin", (counts.get("violin") ?? 0) + 2);
          counts.set("viola", (counts.get("viola") ?? 0) + 2);
          counts.set("cello", (counts.get("cello") ?? 0) + 2);
        } else {
          counts.set(slug, (counts.get(slug) ?? 0) + 1);
        }
      }
    }
  }

  // Keep instruments present in the program (max 4, sorted by frequency)
  const sorted = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([slug]) => slug);

  return sorted.slice(0, 4);
}

export function formatInstrumentStageLabel(slugs: string[]): string {
  if (slugs.length === 0) return "Any Ensemble";
  if (
    slugs.includes("violin") &&
    slugs.includes("viola") &&
    slugs.includes("cello") &&
    !slugs.includes("piano")
  ) {
    return "String Ensemble / Quartet";
  }
  if (
    slugs.includes("piano") &&
    slugs.includes("violin") &&
    slugs.includes("cello")
  ) {
    return "Piano Trio";
  }
  return slugs.map((s) => INSTRUMENT_DISPLAY[s] ?? s).join(" & ");
}

function relationLabel(type: string, sourceName: string): string {
  switch (type) {
    case "teacher_of":
      return `Pedagogical lineage with ${sourceName}`;
    case "influenced":
      return `Musical influence linked to ${sourceName}`;
    case "admired":
      return `Artistic circle of ${sourceName}`;
    case "contemporary_of":
      return `Contemporary & circle of ${sourceName}`;
    case "rival_of":
      return `Historic foil to ${sourceName}`;
    default:
      return `Connected to ${sourceName}`;
  }
}

function isStageCompatible(
  candidate: CuratorWork,
  stageInstruments: string[]
): { compatible: boolean; exact: boolean; unaccompaniedSubset: boolean } {
  const cInst = candidate.featured_instruments ?? [];
  if (stageInstruments.length === 0) {
    return { compatible: true, exact: false, unaccompaniedSubset: false };
  }
  if (cInst.length === 0) {
    return { compatible: false, exact: false, unaccompaniedSubset: false };
  }

  // Never suggest full orchestra works for a chamber/solo recital unless orchestra is on stage
  if (
    !stageInstruments.includes("symphony-orchestra") &&
    (cInst.includes("symphony-orchestra") ||
      candidate.ensemble_size_category === "full_orchestra" ||
      candidate.ensemble_size_category === "opera_stage")
  ) {
    return { compatible: false, exact: false, unaccompaniedSubset: false };
  }

  const stageSet = new Set(stageInstruments);
  // Every instrument required by the candidate must be available on stage
  const allOnStage = cInst.every((inst) => stageSet.has(inst));
  if (!allOnStage) {
    return { compatible: false, exact: false, unaccompaniedSubset: false };
  }

  // Exact match: same instruments (e.g. cello + piano -> cello + piano)
  const exact = cInst.length === stageInstruments.length;

  // Unaccompanied subset: e.g., Solo Cello works in a Cello + Piano recital (very common!)
  // Avoid suggesting solo piano in a cello+piano recital unless solo piano is the primary stage
  const nonPianoStage = stageInstruments.filter((i) => i !== "piano");
  if (
    nonPianoStage.length > 0 &&
    cInst.length === 1 &&
    cInst[0] === "piano"
  ) {
    return { compatible: false, exact: false, unaccompaniedSubset: false };
  }

  const unaccompaniedSubset =
    !exact &&
    cInst.length === 1 &&
    nonPianoStage.length > 0 &&
    nonPianoStage.includes(cInst[0]);

  return { compatible: true, exact, unaccompaniedSubset };
}

function dedupeCandidates(candidates: CuratorWork[]): CuratorWork[] {
  const seen = new Set<string>();
  const out: CuratorWork[] = [];
  for (const w of candidates) {
    if (SINGLE_MOVEMENT_ROW_RE.test(w.title)) continue;
    const key = w.catalog_display
      ? `${w.composer_id}::${w.catalog_display.toLowerCase().replace(/\s+/g, "")}`
      : `${w.composer_id}::${w.title.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 28)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(w);
  }
  return out;
}

export function buildProgramSuggestions(params: {
  half1Works: CuratorWork[];
  half2Works: CuratorWork[];
  targetHalf: 1 | 2;
  targetMinutes: number;
  performerHint?: string;
  focus?: "balanced" | "fresh" | "women" | "thematic" | "virtuoso" | "encore";
  candidates: CuratorWork[];
  relations: ComposerRelationLink[];
}): ProgramSuggestionResponse {
  const {
    half1Works,
    half2Works,
    targetHalf,
    targetMinutes,
    performerHint,
    focus = "balanced",
    relations,
  } = params;

  const allExisting = [...half1Works, ...half2Works];
  const anchorWorks = targetHalf === 2 ? half1Works : half2Works;
  const targetExisting = targetHalf === 2 ? half2Works : half1Works;

  const half1Minutes = half1Works.reduce((s, w) => s + estimateWorkDuration(w), 0);
  const half2Minutes = half2Works.reduce((s, w) => s + estimateWorkDuration(w), 0);
  const currentTargetMins = targetHalf === 2 ? half2Minutes : half1Minutes;
  const remainingMinutes = Math.max(5, targetMinutes - currentTargetMins);

  const detectedInstruments = detectStageInstruments(allExisting, performerHint);
  const instrumentLabel = formatInstrumentStageLabel(detectedInstruments);

  const existingWorkIds = new Set(allExisting.map((w) => w.id));
  const existingComposerIds = new Set(allExisting.map((w) => w.composer_id));
  const existingComposersById = new Map<number, CuratorComposer>();
  for (const w of allExisting) {
    if (w.composers) existingComposersById.set(w.composer_id, w.composers);
  }

  const anchorEras = Array.from(
    new Set(anchorWorks.map((w) => w.composers?.era).filter(Boolean) as string[])
  );
  const anchorEraRanks = anchorEras.map((e) => ERA_RANK[e] ?? 5);
  const anchorEraAvg =
    anchorEraRanks.length > 0
      ? anchorEraRanks.reduce((s, r) => s + r, 0) / anchorEraRanks.length
      : 3;
  const maxAnchorEraRank =
    anchorEraRanks.length > 0 ? Math.max(...anchorEraRanks) : 3;

  const existingNationalities = Array.from(
    new Set(
      allExisting
        .map((w) => w.composers?.nationality)
        .filter(Boolean) as string[]
    )
  );
  const existingKeys = Array.from(
    new Set(allExisting.map((w) => w.key_signature).filter(Boolean) as string[])
  );
  const existingMoods = Array.from(
    new Set(allExisting.flatMap((w) => w.mood_tags ?? []))
  );
  const existingForms = Array.from(
    new Set(allExisting.map((w) => w.form).filter(Boolean) as string[])
  );
  const hasWomenComposer = allExisting.some(
    (w) => w.composers?.gender === "female"
  );

  // Build relation lookup map: candidateComposerId -> { relation_type, sourceName, strength, description }
  const relatedComposerMap = new Map<
    number,
    { type: string; sourceName: string; strength: number; description: string | null }
  >();
  for (const r of relations) {
    if (
      existingComposerIds.has(r.source_composer_id) &&
      !existingComposerIds.has(r.target_composer_id)
    ) {
      const src = existingComposersById.get(r.source_composer_id);
      if (src) {
        const prev = relatedComposerMap.get(r.target_composer_id);
        if (!prev || r.strength > prev.strength) {
          relatedComposerMap.set(r.target_composer_id, {
            type: r.relation_type,
            sourceName: src.name,
            strength: r.strength,
            description: r.description,
          });
        }
      }
    } else if (
      existingComposerIds.has(r.target_composer_id) &&
      !existingComposerIds.has(r.source_composer_id)
    ) {
      const src = existingComposersById.get(r.target_composer_id);
      if (src) {
        const prev = relatedComposerMap.get(r.source_composer_id);
        if (!prev || r.strength > prev.strength) {
          relatedComposerMap.set(r.source_composer_id, {
            type: r.relation_type,
            sourceName: src.name,
            strength: r.strength,
            description: r.description,
          });
        }
      }
    }
  }

  // Last work before target half (for key/mood transition analysis)
  const lastAnchor = anchorWorks[anchorWorks.length - 1] ?? null;
  const lastKey = parseKeyRootAndMode(lastAnchor?.key_signature);

  const currentYear = new Date().getFullYear();

  const pool = dedupeCandidates(params.candidates).filter((w) => {
    if (existingWorkIds.has(w.id)) return false;
    const compat = isStageCompatible(w, detectedInstruments);
    return compat.compatible;
  });

  // Helper to score a candidate under a specific curatorial lens
  function scoreCandidate(
    w: CuratorWork,
    lens: "dramaturgy" | "thematic" | "virtuoso" | "fresh" | "encore"
  ): SuggestedWorkItem {
    const dur = estimateWorkDuration(w);
    const comp = w.composers;
    const reasons: string[] = [];
    let score = 0;

    // 1. Instrumentation fit
    const compat = isStageCompatible(w, detectedInstruments);
    if (compat.exact && detectedInstruments.length > 0) {
      score += 24;
      reasons.push(`Matches ${instrumentLabel}`);
    } else if (compat.unaccompaniedSubset) {
      score += 16;
      reasons.push("Unaccompanied solo spotlight");
    } else if (detectedInstruments.length > 0 && (w.featured_instruments?.length ?? 0) > 0) {
      score += 18;
      reasons.push(`Fits ${formatInstrumentStageLabel(w.featured_instruments)}`);
    }

    // 2. Real duration & catalog quality
    if (w.duration_minutes) score += 12;
    if (w.is_popular) score += 10;

    // 3. Avoid duplicate composer unless thematic
    if (existingComposerIds.has(w.composer_id)) {
      score -= lens === "thematic" ? 6 : 25;
    } else {
      score += 8;
    }

    // 4. Era dramaturgy (Half II ideally advances chronologically; avoid stepping backwards into Baroque after Romantic)
    const eraRank = comp?.era ? (ERA_RANK[comp.era] ?? 5) : 5;
    if (anchorEras.length > 0 && comp?.era) {
      if (targetHalf === 2) {
        if (eraRank > maxAnchorEraRank && eraRank - maxAnchorEraRank <= 4) {
          score += lens === "dramaturgy" ? 32 : 14;
          reasons.push(
            anchorEras.length === 1
              ? `Advances ${anchorEras[0]} Half I → ${comp.era}`
              : `Advances Half I → ${comp.era}`
          );
        } else if (eraRank > anchorEraAvg && !anchorEras.includes(comp.era)) {
          score += lens === "dramaturgy" ? 20 : 10;
          reasons.push(`Era contrast (${comp.era})`);
        } else if (eraRank === anchorEraAvg && lens !== "dramaturgy") {
          score += 6;
        } else if (eraRank < anchorEraAvg - 1) {
          // Stepping far backwards in Half II (e.g. Romantic Half I -> Baroque Half II) is unusual
          score -= lens === "dramaturgy" ? 16 : 6;
        } else if (!anchorEras.includes(comp.era)) {
          score += 8;
          reasons.push(`Era contrast (${comp.era})`);
        }
      } else {
        if (eraRank < anchorEraAvg) {
          score += lens === "dramaturgy" ? 26 : 12;
          reasons.push(`Classical arc into ${anchorEras[0]} Half II`);
        }
      }
    }

    // 5. Key & Mode contrast
    const candKey = parseKeyRootAndMode(w.key_signature);
    if (lastKey.root && candKey.root) {
      if (candKey.root !== lastKey.root && candKey.mode !== lastKey.mode) {
        score += 10;
        reasons.push(`Fresh key color (${w.key_signature})`);
      } else if (candKey.root !== lastKey.root) {
        score += 5;
      } else {
        score -= 6;
      }
    }

    // 6. Composer Relations & Nationality / Thematic links
    const rel = relatedComposerMap.get(w.composer_id);
    if (rel) {
      score += lens === "thematic" ? 46 : 8;
      reasons.push(relationLabel(rel.type, rel.sourceName));
    }

    if (
      comp?.nationality &&
      existingNationalities.some(
        (n) => n.toLowerCase() === comp.nationality.toLowerCase()
      )
    ) {
      score += lens === "thematic" ? 24 : 5;
      if (lens === "thematic") {
        reasons.push(`Shared ${comp.nationality} heritage`);
      }
    }

    // Anniversary milestone bonus
    if (comp) {
      const bDiff = currentYear - comp.birth_year;
      const dDiff = comp.death_year ? currentYear - comp.death_year : -1;
      if (
        (bDiff >= 25 && bDiff % 25 === 0) ||
        (dDiff >= 25 && dDiff % 25 === 0)
      ) {
        score += 10;
        reasons.push(`${currentYear} milestone anniversary`);
      }
    }

    // 7. Lens-specific scoring
    const roles = w.program_roles ?? [];
    const moods = w.mood_tags ?? [];
    const ctags = w.curatorial_tags ?? [];

    if (lens === "dramaturgy") {
      if (roles.includes("centerpiece") && dur >= 18 && dur <= remainingMinutes + 5) {
        score += 16;
      }
      if (roles.includes("showpiece") && targetHalf === 2) {
        score += 10;
      }
      // Reward mood contrast with Half I
      const contrastingMood = moods.find((m) => !existingMoods.includes(m));
      if (contrastingMood) {
        score += 8;
        reasons.push(`Adds ${contrastingMood} contrast`);
      }
    }

    if (lens === "virtuoso") {
      if (
        roles.includes("showpiece") ||
        moods.includes("fiery") ||
        moods.includes("virtuosic") ||
        w.difficulty_grade === "virtuoso"
      ) {
        score += 28;
        reasons.push("High-impact virtuoso closer");
      }
      if (ctags.includes("folk-inspired")) {
        score += 14;
        reasons.push("Vibrant folk-inspired color");
      }
      if (eraRank >= 6) {
        score += 10;
      }
    }

    if (lens === "fresh") {
      const isRareGem = !w.is_popular;
      const isUnderrepresented = Boolean(
        comp?.is_underrepresented || ctags.includes("underrepresented")
      );
      if (isRareGem && isUnderrepresented) {
        score += 46;
        reasons.push("Rarely performed hidden gem");
      } else if (isRareGem) {
        score += 36;
        reasons.push("Rarely programmed repertoire");
      } else if (isUnderrepresented) {
        score += 34;
        reasons.push("Fresh curatorial voice");
      } else {
        score -= 24;
      }
    }

    if (lens === "encore") {
      if (dur <= 8) {
        score += 32;
        reasons.push(`Crisp ${dur}-min encore length`);
      } else if (dur <= 11) {
        score += 8;
      } else {
        score -= 45;
      }
      if (roles.includes("encore")) {
        score += 26;
        reasons.push("Proven concert encore");
      }
      if (moods.includes("playful") || moods.includes("fiery") || moods.includes("lyrical")) {
        score += 10;
      }
    }

    // 8. Duration fit for single-piece timing
    if (lens !== "encore") {
      if (dur <= remainingMinutes + 4) {
        score += 10;
      } else if (dur > remainingMinutes + 12) {
        score -= 22;
      }
    }

    // Determine clear role label for UI
    let roleLabel = "Feature Work";
    if (lens === "encore" || roles.includes("encore") || dur <= 8) {
      roleLabel = "Encore / Miniature";
    } else if (roles.includes("showpiece") && dur <= 16) {
      roleLabel = "Showpiece Finale";
    } else if (roles.includes("centerpiece") || dur >= 18) {
      roleLabel = "Half Centerpiece";
    } else if (roles.includes("opener")) {
      roleLabel = "Half Opener";
    }

    return {
      work: w,
      estimatedMinutes: dur,
      score,
      reasons: Array.from(new Set(reasons)).slice(0, 3),
      roleLabel,
    };
  }

  // Helper to assemble a realistic 1–2 piece half package that fits remainingMinutes cleanly
  function assemblePackage(
    lens: "dramaturgy" | "thematic" | "virtuoso" | "fresh" | "encore",
    id: string,
    title: string,
    subtitle: string,
    excludeIds: Set<number>
  ): SuggestedHalfPackage | null {
    const scored = pool
      .filter((w) => !excludeIds.has(w.id))
      .map((w) => scoreCandidate(w, lens))
      .filter((s) => s.score > 10)
      .sort((a, b) => b.score - a.score);

    if (scored.length === 0) return null;

    if (lens === "encore") {
      const picks = scored.slice(0, 3);
      return {
        id,
        strategy: "encore",
        title,
        subtitle,
        totalMinutes: picks[0].estimatedMinutes,
        highlights: ["3–8 min concert encores", `Fits ${instrumentLabel}`],
        items: picks,
      };
    }

    // Pick a primary anchor work (prefer 16–32 min centerpiece if target >= 24 min)
    const primary =
      scored.find((s) =>
        remainingMinutes >= 24
          ? s.estimatedMinutes >= 15 && s.estimatedMinutes <= remainingMinutes + 4
          : s.estimatedMinutes <= remainingMinutes + 4
      ) ?? scored[0];

    const chosen: SuggestedWorkItem[] = [primary];
    let total = primary.estimatedMinutes;

    // If there's room for a complementary opener or fiery closer (8–18 min left), add a contrasting 2nd piece!
    const roomLeft = remainingMinutes - total;
    if (roomLeft >= 7) {
      const partner = scored.find((s) => {
        if (s.work.id === primary.work.id) return false;
        if (s.work.composer_id === primary.work.composer_id) return false;
        if (s.estimatedMinutes > roomLeft + 4) return false;
        if (s.estimatedMinutes < 3) return false;
        return true;
      });

      if (partner) {
        // Put shorter opener before centerpiece, or genuinely upbeat/virtuoso closer after centerpiece
        const isSlowOrLyricalTitle =
          /\b(adagio|lento|largo|air|elegy|élégie|elegie|nocturne|berceuse|sicilienne|meditation|méditation|romance|sarabande|prayer|vocalise)\b/i.test(
            partner.work.title
          );
        const partnerIsCloser =
          !isSlowOrLyricalTitle &&
          ((partner.work.program_roles ?? []).includes("showpiece") ||
            (partner.work.mood_tags ?? []).includes("fiery") ||
            (partner.work.mood_tags ?? []).includes("virtuosic"));

        if (partnerIsCloser) {
          partner.roleLabel = "Bravura Closer";
          chosen.push(partner);
        } else {
          partner.roleLabel = "Half Opener";
          chosen.unshift(partner);
        }
        total += partner.estimatedMinutes;
      }
    }

    const highlights: string[] = [];
    highlights.push(`~${total} min (target ${remainingMinutes} min)`);
    if (detectedInstruments.length > 0) highlights.push(instrumentLabel);
    const erasUsed = Array.from(
      new Set(chosen.map((c) => c.work.composers?.era).filter(Boolean))
    );
    if (erasUsed.length > 0) highlights.push(erasUsed.join(" → "));

    return {
      id,
      strategy: lens,
      title,
      subtitle,
      totalMinutes: total,
      highlights,
      items: chosen,
    };
  }

  const packages: SuggestedHalfPackage[] = [];
  const usedAcrossPackages = new Set<number>();

  const normalizedFocus = focus === "women" ? "fresh" : focus;

  if (normalizedFocus === "encore") {
    const encorePkg = assemblePackage(
      "encore",
      "encore-picks",
      "Curated Encore Options",
      "Short, memorable concert encores tailored to your stage ensemble and program arc.",
      usedAcrossPackages
    );
    if (encorePkg) packages.push(encorePkg);
  } else {
    const plan: Array<{
      lens: "dramaturgy" | "thematic" | "virtuoso" | "fresh";
      id: string;
      title: string;
      subtitle: string;
    }> =
      normalizedFocus === "fresh"
        ? [
            {
              lens: "fresh",
              id: "fresh-voices",
              title: "Fresh Voices & Hidden Gems",
              subtitle:
                "Rarely performed masterworks and overlooked repertoire matched to your ensemble and half duration.",
            },
            {
              lens: "dramaturgy",
              id: "dramaturgy-arc",
              title: "Classical Recital Contrast",
              subtitle:
                "Balances Half I with a fresh era, contrasting key centers, and cohesive recital pacing.",
            },
            {
              lens: "thematic",
              id: "thematic-circle",
              title: "Historical & Stylistic Lineage",
              subtitle:
                "Connects your program through composer circles, teacher-student lineages, and shared heritage.",
            },
          ]
        : normalizedFocus === "thematic"
        ? [
            {
              lens: "thematic",
              id: "thematic-circle",
              title: "Historical & Stylistic Lineage",
              subtitle:
                "Pairs your program with composers linked by artistic circle, lineage, or shared nationality.",
            },
            {
              lens: "dramaturgy",
              id: "dramaturgy-arc",
              title: "Classical Recital Contrast",
              subtitle:
                "Contrasts era, mood, and key center while hitting your target recital timing.",
            },
            {
              lens: "virtuoso",
              id: "virtuoso-closer",
              title: "Virtuoso & Folk Finale",
              subtitle:
                "Builds post-intermission excitement with fiery showpieces and vivid rhythmic color.",
            },
          ]
        : normalizedFocus === "virtuoso"
        ? [
            {
              lens: "virtuoso",
              id: "virtuoso-closer",
              title: "Virtuoso & Folk Finale",
              subtitle:
                "High-energy recital closer pairing dramatic breadth with dazzling virtuosity.",
            },
            {
              lens: "dramaturgy",
              id: "dramaturgy-arc",
              title: "Classical Recital Contrast",
              subtitle:
                "Balances Half I with contrasting era, key architecture, and cohesive timing.",
            },
            {
              lens: "fresh",
              id: "fresh-voices",
              title: "Fresh Voices & Hidden Gems",
              subtitle:
                "Brings curatorial depth with rarely heard chamber and solo gems beyond the standard canon.",
            },
          ]
        : [
            {
              lens: "dramaturgy",
              id: "dramaturgy-arc",
              title: "Option A · Classical Dramaturgy Arc",
              subtitle:
                "Contrasts era, key, and mood with your first half while matching stage timing and instrumentation.",
            },
            {
              lens: "thematic",
              id: "thematic-circle",
              title: "Option B · Historical Circle & Lineage",
              subtitle:
                "Weaves a curatorial story through composer relations, stylistic schools, and shared heritage.",
            },
            {
              lens: "fresh",
              id: "fresh-voices",
              title: "Option C · Fresh Voices & Hidden Gems",
              subtitle:
                "Enriches the recital with rarely performed works and overlooked voices beyond the standard canon.",
            },
          ];

    for (const p of plan) {
      const pkg = assemblePackage(
        p.lens,
        p.id,
        p.title,
        p.subtitle,
        usedAcrossPackages
      );
      if (pkg) {
        packages.push(pkg);
        pkg.items.forEach((it) => usedAcrossPackages.add(it.work.id));
      }
    }
  }

  // Also provide top individual swap-in recommendations
  const singleLens =
    normalizedFocus === "encore"
      ? "encore"
      : normalizedFocus === "fresh"
      ? "fresh"
      : normalizedFocus === "virtuoso"
      ? "virtuoso"
      : normalizedFocus === "thematic"
      ? "thematic"
      : "dramaturgy";

  const singlePicks = pool
    .map((w) => scoreCandidate(w, singleLens))
    .filter((s) => s.score > 12)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);

  return {
    analysis: {
      detectedInstruments,
      instrumentLabel,
      half1Minutes,
      half2Minutes,
      targetHalf,
      targetMinutes,
      remainingMinutes,
      existingEras: anchorEras,
      existingNationalities,
      existingKeys,
      existingMoods,
      existingForms,
      hasWomenComposer,
    },
    packages,
    singlePicks,
  };
}
