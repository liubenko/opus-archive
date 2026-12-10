import {
  containsCyrillic,
  translateCyrillicSearchQuery,
} from "@/lib/cyrillic-search";

export const FORM_OPTIONS = [
  "Sonata",
  "Suite",
  "Partita",
  "Concerto",
  "Symphony",
  "String Quartet",
  "Piano Trio",
  "Piano Quartet",
  "Piano Quintet",
  "String Quintet",
  "String Trio",
  "Variations",
  "Etude",
  "Nocturne",
  "Prelude",
  "Fugue",
  "Fantasia",
  "Ballade",
  "Rhapsody",
  "Scherzo",
  "Serenade",
  "Overture",
  "Tone Poem",
  "Caprice",
  "Romance",
  "Elegy",
  "Dance / Waltz",
  "Character Piece",
  "Chamber Ensemble",
  "Lied / Song",
  "Choral / Mass",
  "Opera / Stage",
] as const;

export const MOOD_OPTIONS = [
  { value: "lyrical", label: "Lyrical" },
  { value: "dramatic", label: "Dramatic" },
  { value: "fiery", label: "Fiery" },
  { value: "melancholic", label: "Melancholic" },
  { value: "pastoral", label: "Pastoral" },
  { value: "playful", label: "Playful" },
  { value: "heroic", label: "Heroic" },
  { value: "meditative", label: "Meditative" },
  { value: "virtuosic", label: "Virtuosic" },
  { value: "sacred", label: "Sacred" },
] as const;

export const PROGRAM_ROLE_OPTIONS = [
  { value: "opener", label: "Opener" },
  { value: "centerpiece", label: "Centerpiece" },
  { value: "showpiece", label: "Showpiece / Closer" },
  { value: "encore", label: "Encore" },
  { value: "audition-standard", label: "Audition Standard" },
] as const;

export const CURATORIAL_TAG_OPTIONS = [
  { value: "underrepresented", label: "Fresh Voices & Overlooked" },
  { value: "unaccompanied", label: "Unaccompanied Solo" },
  { value: "folk-inspired", label: "Folk-Inspired" },
  { value: "impressionist", label: "Impressionist" },
  { value: "salon", label: "Salon" },
  { value: "war-elegy", label: "War & Elegy" },
  { value: "classical-canon", label: "Core Canon" },
] as const;

export const DIFFICULTY_OPTIONS = [
  { value: "intermediate", label: "Intermediate" },
  { value: "advanced", label: "Advanced" },
  { value: "conservatory", label: "Conservatory" },
  { value: "virtuoso", label: "Virtuoso" },
] as const;

export const ENSEMBLE_SIZE_OPTIONS = [
  { value: "solo", label: "Solo" },
  { value: "duo", label: "Duo" },
  { value: "chamber", label: "Chamber (3+)" },
  { value: "chamber_orchestra", label: "Chamber Orchestra" },
  { value: "full_orchestra", label: "Full Orchestra" },
  { value: "choral", label: "Choral" },
  { value: "opera_stage", label: "Opera / Stage" },
] as const;

export const ARRANGEMENT_TYPE_OPTIONS = [
  { value: "transcription", label: "Transcription" },
  { value: "orchestration", label: "Orchestration" },
  { value: "reduction", label: "Piano / Ensemble Reduction" },
  { value: "concert_edition", label: "Concert Edition" },
  { value: "arrangement", label: "Arrangement" },
] as const;

export function formatArrangementType(type: string | null | undefined): string {
  switch (type) {
    case "transcription":
      return "Transcription";
    case "orchestration":
      return "Orchestration";
    case "reduction":
      return "Reduction";
    case "concert_edition":
      return "Concert Edition";
    case "arrangement":
      return "Arrangement";
    default:
      return "Arrangement";
  }
}

export interface ParsedChip {
  key: string;
  label: string;
  category:
    | "era"
    | "gender"
    | "nationality"
    | "instrument"
    | "form"
    | "duration"
    | "mood"
    | "role"
    | "tag"
    | "difficulty"
    | "ensemble"
    | "key"
    | "anniversary"
    | "arrangement"
    | "voice"
    | "language";
  value: string;
}

export type ArrangementFilterMode =
  | "originals"
  | "arrangements"
  | "transcription"
  | "orchestration"
  | "reduction"
  | "concert_edition";

export interface ParsedRepertoireQuery {
  rawQuery: string;
  normalizedQuery: string;
  remainingText: string;
  hasStructuredFilters: boolean;
  eras: string[];
  gender: "female" | "male" | "non_binary" | null;
  nationalities: string[];
  instruments: string[];
  form: string | null;
  minDuration: number | null;
  maxDuration: number | null;
  moods: string[];
  programRoles: string[];
  curatorialTags: string[];
  difficulty: string | null;
  ensembleSize: string | null;
  unaccompanied: boolean;
  keyQuery: string | null;
  anniversaryYear: number | null;
  livingOnly: boolean;
  arrangementFilter: ArrangementFilterMode | null;
  arrangerQuery: string | null;
  voiceType: string | null;
  fachQuery: string | null;
  operaLanguage: string | null;
  chips: ParsedChip[];
}

const ERA_PATTERNS: Array<{ re: RegExp; eras: string[]; label: string }> = [
  { re: /\b(?:early[\s-]+romantic)\b/gi, eras: ["Early Romantic"], label: "Early Romantic" },
  { re: /\b(?:late[\s-]+romantic|post[\s-]+romantic)\b/gi, eras: ["Late Romantic"], label: "Late Romantic" },
  { re: /\b(?:romantic|romanticism)\b/gi, eras: ["Early Romantic", "Romantic", "Late Romantic"], label: "Romantic" },
  { re: /\b(?:baroque)\b/gi, eras: ["Baroque"], label: "Baroque" },
  { re: /\b(?:renaissance)\b/gi, eras: ["Renaissance"], label: "Renaissance" },
  { re: /\b(?:medieval|middle ages)\b/gi, eras: ["Medieval"], label: "Medieval" },
  { re: /\b(?:classical era|classical period|viennese classical)\b/gi, eras: ["Classical"], label: "Classical" },
  { re: /\b(?:20th[\s-]+century|twentieth[\s-]+century|modernist|modern)\b/gi, eras: ["20th Century"], label: "20th Century" },
  { re: /\b(?:contemporary|21st[\s-]+century|new music)\b/gi, eras: ["Contemporary"], label: "Contemporary" },
];

const NATIONALITY_PATTERNS: Array<{ re: RegExp; matchValues: string[]; label: string }> = [
  { re: /\b(?:ukrainian|ukraine)\b/gi, matchValues: ["Ukraine", "Ukrainian"], label: "Ukrainian" },
  { re: /\b(?:french|france)\b/gi, matchValues: ["French", "France"], label: "French" },
  { re: /\b(?:german|germany)\b/gi, matchValues: ["German", "Germany"], label: "German" },
  { re: /\b(?:austrian|austria)\b/gi, matchValues: ["Austrian", "Austria"], label: "Austrian" },
  { re: /\b(?:russian|russia)\b/gi, matchValues: ["Russian", "Russia"], label: "Russian" },
  { re: /\b(?:italian|italy)\b/gi, matchValues: ["Italian", "Italy"], label: "Italian" },
  { re: /\b(?:polish|poland)\b/gi, matchValues: ["Polish", "Poland"], label: "Polish" },
  { re: /\b(?:czech|bohemian)\b/gi, matchValues: ["Czech", "Bohemian"], label: "Czech" },
  { re: /\b(?:english|british|united kingdom|uk)\b/gi, matchValues: ["English", "British", "United Kingdom"], label: "British / English" },
  { re: /\b(?:american|usa|united states)\b/gi, matchValues: ["American", "USA", "United States"], label: "American" },
  { re: /\b(?:spanish|spain)\b/gi, matchValues: ["Spanish", "Spain"], label: "Spanish" },
  { re: /\b(?:hungarian|hungary)\b/gi, matchValues: ["Hungarian", "Hungary"], label: "Hungarian" },
  { re: /\b(?:finnish|finland)\b/gi, matchValues: ["Finnish", "Finland"], label: "Finnish" },
  { re: /\b(?:norwegian|norway)\b/gi, matchValues: ["Norwegian", "Norway"], label: "Norwegian" },
  { re: /\b(?:swedish|sweden)\b/gi, matchValues: ["Swedish", "Sweden"], label: "Swedish" },
  { re: /\b(?:danish|denmark)\b/gi, matchValues: ["Danish", "Denmark"], label: "Danish" },
  { re: /\b(?:dutch|netherlands)\b/gi, matchValues: ["Dutch", "Netherlands"], label: "Dutch" },
  { re: /\b(?:croatian|croatia)\b/gi, matchValues: ["Croatian", "Croatia"], label: "Croatian" },
  { re: /\b(?:canadian|canada)\b/gi, matchValues: ["Canadian", "Canada"], label: "Canadian" },
  { re: /\b(?:icelandic|iceland)\b/gi, matchValues: ["Icelandic", "Iceland"], label: "Icelandic" },
  { re: /\b(?:brazilian|brazil)\b/gi, matchValues: ["Brazilian", "Brazil"], label: "Brazilian" },
  { re: /\b(?:argentine|argentinian|argentina)\b/gi, matchValues: ["Argentine", "Argentina"], label: "Argentine" },
  { re: /\b(?:japanese|japan)\b/gi, matchValues: ["Japanese", "Japan"], label: "Japanese" },
];

const INSTRUMENT_PATTERNS: Array<{ re: RegExp; slug: string; label: string }> = [
  { re: /\b(?:cellos?|violoncellos?|violoncelle)\b/gi, slug: "cello", label: "Cello" },
  { re: /\b(?:violins?|violon|violine)\b/gi, slug: "violin", label: "Violin" },
  { re: /\b(?:violas?)\b/gi, slug: "viola", label: "Viola" },
  { re: /\b(?:double[\s-]+bass|contrabass|upright bass)\b/gi, slug: "double-bass", label: "Double Bass" },
  { re: /\b(?:pianos?|pianoforte|klavier|keyboard)\b/gi, slug: "piano", label: "Piano" },
  { re: /\b(?:flutes?)\b/gi, slug: "flute", label: "Flute" },
  { re: /\b(?:oboes?)\b/gi, slug: "oboe", label: "Oboe" },
  { re: /\b(?:clarinets?)\b/gi, slug: "clarinet", label: "Clarinet" },
  { re: /\b(?:bassoons?)\b/gi, slug: "bassoon", label: "Bassoon" },
  { re: /\b(?:french[\s-]+horn|horns?)\b/gi, slug: "french-horn", label: "French Horn" },
  { re: /\b(?:trumpets?)\b/gi, slug: "trumpet", label: "Trumpet" },
  { re: /\b(?:harps?)\b/gi, slug: "harp", label: "Harp" },
  { re: /\b(?:guitars?|classical[\s-]+guitar)\b/gi, slug: "classical-guitar", label: "Guitar" },
  { re: /\b(?:pipe[\s-]+organ|organs?)\b/gi, slug: "pipe-organ", label: "Organ" },
  { re: /\b(?:harpsichords?)\b/gi, slug: "harpsichord", label: "Harpsichord" },
  { re: /\b(?:voice|vocal|soprano|mezzo|tenor|baritone|choir|choral)\b/gi, slug: "voice", label: "Voice / Choir" },
  { re: /\b(?:orchestras?|orchestral)\b/gi, slug: "symphony-orchestra", label: "Orchestra" },
];

const FORM_PATTERNS: Array<{ re: RegExp; form: string }> = [
  { re: /\b(?:string[\s-]+quartets?)\b/gi, form: "String Quartet" },
  { re: /\b(?:piano[\s-]+trios?)\b/gi, form: "Piano Trio" },
  { re: /\b(?:piano[\s-]+quartets?)\b/gi, form: "Piano Quartet" },
  { re: /\b(?:piano[\s-]+quintets?)\b/gi, form: "Piano Quintet" },
  { re: /\b(?:string[\s-]+quintets?)\b/gi, form: "String Quintet" },
  { re: /\b(?:string[\s-]+trios?)\b/gi, form: "String Trio" },
  { re: /\b(?:sonatas?|sonatinas?)\b/gi, form: "Sonata" },
  { re: /\b(?:suites?)\b/gi, form: "Suite" },
  { re: /\b(?:partitas?)\b/gi, form: "Partita" },
  { re: /\b(?:concertos?|concerti|concertino)\b/gi, form: "Concerto" },
  { re: /\b(?:symphonies|symphony)\b/gi, form: "Symphony" },
  { re: /\b(?:variations?|chaconne|passacaglia)\b/gi, form: "Variations" },
  { re: /\b(?:etudes?|études?|studies)\b/gi, form: "Etude" },
  { re: /\b(?:nocturnes?)\b/gi, form: "Nocturne" },
  { re: /\b(?:preludes?|préludes?)\b/gi, form: "Prelude" },
  { re: /\b(?:fugues?)\b/gi, form: "Fugue" },
  { re: /\b(?:fantasias?|fantasies|fantasy|fantasiestücke)\b/gi, form: "Fantasia" },
  { re: /\b(?:ballades?)\b/gi, form: "Ballade" },
  { re: /\b(?:rhapsodies|rhapsody)\b/gi, form: "Rhapsody" },
  { re: /\b(?:scherzos?|scherzi)\b/gi, form: "Scherzo" },
  { re: /\b(?:serenades?|divertimentos?)\b/gi, form: "Serenade" },
  { re: /\b(?:overtures?)\b/gi, form: "Overture" },
  { re: /\b(?:tone[\s-]+poems?|symphonic[\s-]+poems?)\b/gi, form: "Tone Poem" },
  { re: /\b(?:caprices?|capriccios?)\b/gi, form: "Caprice" },
  { re: /\b(?:romances?)\b/gi, form: "Romance" },
  { re: /\b(?:elegies|elegy|élégie|laments?)\b/gi, form: "Elegy" },
  { re: /\b(?:waltzes?|valses?|mazurkas?|polonaises?|tangos?|dances?)\b/gi, form: "Dance / Waltz" },
  { re: /\b(?:lieder|lied|songs?|mélodies|chansons?)\b/gi, form: "Lied / Song" },
  { re: /\b(?:masses|mass|requiems?|cantatas?|motets?|oratorios?)\b/gi, form: "Choral / Mass" },
  { re: /\b(?:operas?|ballets?|arias?)\b/gi, form: "Opera / Stage" },
];

const OPERA_VOICE_PATTERNS: Array<{
  re: RegExp;
  voiceType: string;
  fachQuery: string | null;
  label: string;
  specific: boolean;
}> = [
  { re: /\b(?:dramatic[\s-]+coloratura[\s-]+soprano)\b/gi, voiceType: "Soprano", fachQuery: "Coloratura", label: "Dramatic Coloratura Soprano", specific: true },
  { re: /\b(?:lyric[\s-]+coloratura[\s-]+soprano)\b/gi, voiceType: "Soprano", fachQuery: "Coloratura", label: "Lyric Coloratura Soprano", specific: true },
  { re: /\b(?:coloratura[\s-]+soprano|coloratura)\b/gi, voiceType: "Soprano", fachQuery: "Coloratura", label: "Coloratura Soprano", specific: true },
  { re: /\b(?:dramatic[\s-]+soprano)\b/gi, voiceType: "Soprano", fachQuery: "Dramatic", label: "Dramatic Soprano", specific: true },
  { re: /\b(?:spinto[\s-]+soprano)\b/gi, voiceType: "Soprano", fachQuery: "Spinto", label: "Spinto Soprano", specific: true },
  { re: /\b(?:lyric[\s-]+soprano)\b/gi, voiceType: "Soprano", fachQuery: "Lyric", label: "Lyric Soprano", specific: true },
  { re: /\b(?:soubrette)\b/gi, voiceType: "Soprano", fachQuery: "Soubrette", label: "Soubrette", specific: true },
  { re: /\b(?:dramatic[\s-]+mezzo(?:[\s-]+soprano)?)\b/gi, voiceType: "Mezzo-Soprano", fachQuery: "Dramatic", label: "Dramatic Mezzo-Soprano", specific: true },
  { re: /\b(?:lyric[\s-]+mezzo(?:[\s-]+soprano)?)\b/gi, voiceType: "Mezzo-Soprano", fachQuery: "Lyric", label: "Lyric Mezzo-Soprano", specific: true },
  { re: /\b(?:mezzo[\s-]+soprano|mezzo)\b/gi, voiceType: "Mezzo-Soprano", fachQuery: null, label: "Mezzo-Soprano", specific: true },
  { re: /\b(?:contralto)\b/gi, voiceType: "Contralto", fachQuery: null, label: "Contralto", specific: true },
  { re: /\b(?:countertenor|contratenor)\b/gi, voiceType: "Countertenor", fachQuery: null, label: "Countertenor", specific: true },
  { re: /\b(?:heldentenor)\b/gi, voiceType: "Tenor", fachQuery: "Heldentenor", label: "Heldentenor", specific: true },
  { re: /\b(?:dramatic[\s-]+tenor)\b/gi, voiceType: "Tenor", fachQuery: "Dramatic", label: "Dramatic Tenor", specific: true },
  { re: /\b(?:spinto[\s-]+tenor)\b/gi, voiceType: "Tenor", fachQuery: "Spinto", label: "Spinto Tenor", specific: true },
  { re: /\b(?:lyric[\s-]+tenor)\b/gi, voiceType: "Tenor", fachQuery: "Lyric", label: "Lyric Tenor", specific: true },
  { re: /\b(?:bass[\s-]+baritone|heldenbariton)\b/gi, voiceType: "Bass-Baritone", fachQuery: null, label: "Bass-Baritone", specific: true },
  { re: /\b(?:verdi[\s-]+baritone)\b/gi, voiceType: "Baritone", fachQuery: "Verdi", label: "Verdi Baritone", specific: true },
  { re: /\b(?:dramatic[\s-]+baritone)\b/gi, voiceType: "Baritone", fachQuery: "Dramatic", label: "Dramatic Baritone", specific: true },
  { re: /\b(?:lyric[\s-]+baritone)\b/gi, voiceType: "Baritone", fachQuery: "Lyric", label: "Lyric Baritone", specific: true },
  { re: /\b(?:basso[\s-]+profondo)\b/gi, voiceType: "Bass", fachQuery: "Profondo", label: "Basso Profondo", specific: true },
  { re: /\b(?:basso[\s-]+buffo|bass[\s-]+buffo)\b/gi, voiceType: "Bass", fachQuery: "Buffo", label: "Bass Buffo", specific: true },
  { re: /\b(?:soprano)\b/gi, voiceType: "Soprano", fachQuery: null, label: "Soprano", specific: false },
  { re: /\b(?:tenor)\b/gi, voiceType: "Tenor", fachQuery: null, label: "Tenor", specific: false },
  { re: /\b(?:baritone)\b/gi, voiceType: "Baritone", fachQuery: null, label: "Baritone", specific: false },
  { re: /\b(?:bass)\b/gi, voiceType: "Bass", fachQuery: null, label: "Bass", specific: false },
];

const OPERA_LANGUAGE_MAP: Record<string, string> = {
  italian: "Italian",
  german: "German",
  french: "French",
  czech: "Czech",
  russian: "Russian",
  english: "English",
  british: "English",
};

const MOOD_PATTERNS: Array<{ re: RegExp; mood: string; label: string }> = [
  { re: /\b(?:lyrical|cantabile|singing|melodic|romantic mood|tender|sweet)\b/gi, mood: "lyrical", label: "Lyrical" },
  { re: /\b(?:dramatic|stormy|turbulent|intense|passionate|tragic)\b/gi, mood: "dramatic", label: "Dramatic" },
  { re: /\b(?:fiery|explosive|energetic|brilliant|blazing|passionato|wild)\b/gi, mood: "fiery", label: "Fiery" },
  { re: /\b(?:melancholic|melancholy|sad|sorrowful|mournful|dark|somber|wistful|nostalgic)\b/gi, mood: "melancholic", label: "Melancholic" },
  { re: /\b(?:pastoral|nature|peaceful|bucolic|serene|gentle|spring)\b/gi, mood: "pastoral", label: "Pastoral" },
  { re: /\b(?:playful|witty|lighthearted|humorous|joyful|cheerful|sparkling|fun|festive)\b/gi, mood: "playful", label: "Playful" },
  { re: /\b(?:heroic|triumphant|majestic|grand|noble|epic)\b/gi, mood: "heroic", label: "Heroic" },
  { re: /\b(?:meditative|contemplative|spiritual|calm|still|quiet|introspective)\b/gi, mood: "meditative", label: "Meditative" },
  { re: /\b(?:virtuosic|dazzling|flashy|pyrotechnic)\b/gi, mood: "virtuosic", label: "Virtuosic" },
  { re: /\b(?:sacred|religious|liturgical|church|holiday|christmas)\b/gi, mood: "sacred", label: "Sacred" },
];

const ROLE_PATTERNS: Array<{ re: RegExp; role: string; label: string }> = [
  { re: /\b(?:encores?)\b/gi, role: "encore", label: "Encore" },
  { re: /\b(?:openers?|opening piece|warm[\s-]?up)\b/gi, role: "opener", label: "Opener" },
  { re: /\b(?:centerpieces?|main work|major work)\b/gi, role: "centerpiece", label: "Centerpiece" },
  { re: /\b(?:showpieces?|closers?|finale piece|crowd[\s-]?pleaser)\b/gi, role: "showpiece", label: "Showpiece" },
  { re: /\b(?:audition(?:[\s-]+standard)?|competition piece|excerpt)\b/gi, role: "audition-standard", label: "Audition Standard" },
];

const DIFFICULTY_PATTERNS: Array<{ re: RegExp; difficulty: string; label: string }> = [
  { re: /\b(?:intermediate|student|accessible|easy)\b/gi, difficulty: "intermediate", label: "Intermediate" },
  { re: /\b(?:conservatory|diploma|recital[\s-]+level)\b/gi, difficulty: "conservatory", label: "Conservatory" },
  { re: /\b(?:virtuoso|bravura|extremely hard|masterwork level)\b/gi, difficulty: "virtuoso", label: "Virtuoso" },
  { re: /\b(?:advanced)\b/gi, difficulty: "advanced", label: "Advanced" },
];

const CURATORIAL_PATTERNS: Array<{ re: RegExp; tag: string; label: string }> = [
  { re: /\b(?:underrepresented|overlooked|forgotten|rediscovered|diverse)\b/gi, tag: "underrepresented", label: "Underrepresented" },
  { re: /\b(?:folk[\s-]?inspired|folk|folklore|nationalist|gypsy|slavic|tango)\b/gi, tag: "folk-inspired", label: "Folk-Inspired" },
  { re: /\b(?:impressionist|impressionism)\b/gi, tag: "impressionist", label: "Impressionist" },
  { re: /\b(?:salon|intimate|miniatures?)\b/gi, tag: "salon", label: "Salon" },
  { re: /\b(?:war[\s-]?elegy|wartime|anti[\s-]?war|memorial)\b/gi, tag: "war-elegy", label: "War & Elegy" },
];

const FILLER_WORDS = new Set([
  "piece",
  "pieces",
  "work",
  "works",
  "music",
  "composition",
  "compositions",
  "repertoire",
  "composer",
  "composers",
  "long",
  "length",
  "duration",
  "for",
  "by",
  "with",
  "and",
  "or",
  "of",
  "in",
  "a",
  "an",
  "the",
  "some",
  "good",
  "great",
  "best",
  "nice",
  "something",
  "like",
  "written",
  "around",
  "about",
  "approximately",
  "minutes",
  "minute",
  "mins",
  "min",
  "role",
  "roles",
  "aria",
  "arias",
  "singer",
  "singers",
  "vocal",
]);

function stripMatches(text: string, re: RegExp): { next: string; matched: boolean } {
  const clone = new RegExp(re.source, re.flags);
  if (!clone.test(text)) return { next: text, matched: false };
  return { next: text.replace(new RegExp(re.source, re.flags), " "), matched: true };
}

export function parseNaturalQuery(rawInput: string): ParsedRepertoireQuery {
  const rawQuery = rawInput.trim();
  let working = containsCyrillic(rawQuery)
    ? translateCyrillicSearchQuery(rawQuery)
    : rawQuery;
  const normalizedQuery = working;

  const chips: ParsedChip[] = [];
  const eras = new Set<string>();
  const nationalities = new Set<string>();
  const instruments = new Set<string>();
  const moods = new Set<string>();
  const programRoles = new Set<string>();
  const curatorialTags = new Set<string>();

  let gender: "female" | "male" | "non_binary" | null = null;
  let form: string | null = null;
  let minDuration: number | null = null;
  let maxDuration: number | null = null;
  let difficulty: string | null = null;
  let ensembleSize: string | null = null;
  let unaccompanied = false;
  let keyQuery: string | null = null;
  let anniversaryYear: number | null = null;
  let livingOnly = false;
  let arrangementFilter: ArrangementFilterMode | null = null;
  let arrangerQuery: string | null = null;
  let voiceType: string | null = null;
  let fachQuery: string | null = null;
  let operaLanguage: string | null = null;

  const hasOperaHint =
    /\b(?:operas?|arias?|libretto|heldentenor|coloratura|soubrette|basso|fach|opera\s+roles?)\b/i.test(
      working
    );
  const hasDoubleBassHint = /\b(?:double[\s-]+bass|contrabass|upright[\s-]+bass|figured[\s-]+bass)\b/i.test(
    working
  );

  // 0. Opera Voice Types & Fach (run before moods/instruments so "dramatic soprano" or "lyric tenor" stay intact)
  for (const vp of OPERA_VOICE_PATTERNS) {
    if (!vp.specific && !hasOperaHint) continue;
    if (vp.voiceType === "Bass" && !vp.fachQuery && hasDoubleBassHint) continue;
    const res = stripMatches(working, vp.re);
    if (res.matched) {
      working = res.next;
      voiceType = vp.voiceType;
      fachQuery = vp.fachQuery;
      chips.push({
        key: `voice-${vp.label.toLowerCase().replace(/\s+/g, "-")}`,
        label: vp.label,
        category: "voice",
        value: vp.fachQuery ? `${vp.voiceType}:${vp.fachQuery}` : vp.voiceType,
      });
      break;
    }
  }

  // 1. Duration ranges: "20-30 min", "20 to 30 minutes", "under 10 min", "over 25 min", "around 20 min"
  const rangeMatch = working.match(
    /\b(\d{1,3})\s*(?:[-–—]|to)\s*(\d{1,3})\s*(?:minutes?|mins?|m\b)/i
  );
  if (rangeMatch) {
    const a = Number(rangeMatch[1]);
    const b = Number(rangeMatch[2]);
    minDuration = Math.min(a, b);
    maxDuration = Math.max(a, b);
    working = working.replace(rangeMatch[0], " ");
    chips.push({
      key: `dur-${minDuration}-${maxDuration}`,
      label: `${minDuration}–${maxDuration} min`,
      category: "duration",
      value: `${minDuration}-${maxDuration}`,
    });
  } else {
    const underMatch = working.match(
      /(?:under|less than|shorter than|below|max|up to|<|<=)\s*(\d{1,3})\s*(?:minutes?|mins?|m\b)/i
    );
    if (underMatch) {
      maxDuration = Number(underMatch[1]);
      working = working.replace(underMatch[0], " ");
      chips.push({
        key: `dur-max-${maxDuration}`,
        label: `≤ ${maxDuration} min`,
        category: "duration",
        value: `0-${maxDuration}`,
      });
    } else {
      const overMatch = working.match(
        /(?:over|more than|longer than|above|at least|min|>|>=)\s*(\d{1,3})\s*(?:minutes?|mins?|m\b)/i
      );
      if (overMatch) {
        minDuration = Number(overMatch[1]);
        working = working.replace(overMatch[0], " ");
        chips.push({
          key: `dur-min-${minDuration}`,
          label: `≥ ${minDuration} min`,
          category: "duration",
          value: `${minDuration}+`,
        });
      } else {
        const plusMatch = working.match(/\b(\d{1,3})\+\s*(?:minutes?|mins?|m\b)/i);
        if (plusMatch) {
          minDuration = Number(plusMatch[1]);
          working = working.replace(plusMatch[0], " ");
          chips.push({
            key: `dur-min-${minDuration}`,
            label: `${minDuration}+ min`,
            category: "duration",
            value: `${minDuration}+`,
          });
        } else {
          const singleDurMatch = working.match(
            /(?:around|about|~|approx\.?)?\s*\b(\d{1,3})\s*(?:minutes?|mins?)\b/i
          );
          if (singleDurMatch) {
            const target = Number(singleDurMatch[1]);
            const pad = Math.max(3, Math.round(target * 0.2));
            minDuration = Math.max(1, target - pad);
            maxDuration = target + pad;
            working = working.replace(singleDurMatch[0], " ");
            chips.push({
              key: `dur-approx-${target}`,
              label: `~${target} min (${minDuration}–${maxDuration}m)`,
              category: "duration",
              value: `${minDuration}-${maxDuration}`,
            });
          } else if (/\bshort\b/i.test(working)) {
            maxDuration = 10;
            working = working.replace(/\bshort\b/gi, " ");
            chips.push({
              key: "dur-short",
              label: "Short (≤ 10 min)",
              category: "duration",
              value: "0-10",
            });
          }
        }
      }
    }
  }

  // 2. Anniversary year
  const annivYearMatch = working.match(
    /\b(?:(20\d{2})\s+anniversar(?:y|ies)|anniversar(?:y|ies)\s+(?:in\s+)?(20\d{2}))\b/i
  );
  if (annivYearMatch) {
    anniversaryYear = Number(annivYearMatch[1] || annivYearMatch[2]);
    working = working.replace(annivYearMatch[0], " ");
    chips.push({
      key: `anniv-${anniversaryYear}`,
      label: `${anniversaryYear} Anniversary`,
      category: "anniversary",
      value: String(anniversaryYear),
    });
  } else if (/\b(?:anniversary|milestone year)\b/i.test(working)) {
    anniversaryYear = new Date().getFullYear();
    working = working.replace(/\b(?:anniversary|milestone year)\b/gi, " ");
    chips.push({
      key: `anniv-${anniversaryYear}`,
      label: `${anniversaryYear} Anniversary`,
      category: "anniversary",
      value: String(anniversaryYear),
    });
  }

  // 3. Composer gender & living status (gender filters silently without a visible badge/chip)
  const femaleCheck = stripMatches(
    working,
    /\b(?:female|women|woman|woman's|women's|lady|ladies)(?:\s+composers?)?\b/gi
  );
  if (femaleCheck.matched) {
    gender = "female";
    working = femaleCheck.next;
  } else {
    const maleCheck = stripMatches(working, /\b(?:male(?:\s+composers?)?)\b/gi);
    if (maleCheck.matched) {
      gender = "male";
      working = maleCheck.next;
    }
  }

  const livingCheck = stripMatches(working, /\b(?:living(?:\s+composers?)?)\b/gi);
  if (livingCheck.matched) {
    livingOnly = true;
    working = livingCheck.next;
    chips.push({
      key: "living",
      label: "Living Composers",
      category: "tag",
      value: "living",
    });
  }

  // 3b. Arrangements, Transcriptions & Arranger credit
  const arrangerMatch = working.match(
    /\b(?:arranged|arr\.?|transcribed|orchestrated|edited)\s+by\s+([a-zA-ZÀ-ÿ'-]+(?:\s+[a-zA-ZÀ-ÿ'-]+)?)\b/i
  );
  if (arrangerMatch) {
    arrangerQuery = arrangerMatch[1].trim();
    arrangementFilter = /transcribed/i.test(arrangerMatch[0])
      ? "transcription"
      : /orchestrated/i.test(arrangerMatch[0])
      ? "orchestration"
      : "arrangements";
    working = working.replace(arrangerMatch[0], " ");
    chips.push({
      key: `arranger-${arrangerQuery.toLowerCase()}`,
      label: `Arr. ${arrangerQuery}`,
      category: "arrangement",
      value: arrangerQuery,
    });
  } else {
    const origCheck = stripMatches(
      working,
      /\b(?:original works?(?:\s+only)?|originals?(?:\s+only)?|no arrangements?|without arrangements?|no transcriptions?)\b/gi
    );
    if (origCheck.matched) {
      arrangementFilter = "originals";
      working = origCheck.next;
      chips.push({
        key: "arr-originals",
        label: "Original Works Only",
        category: "arrangement",
        value: "originals",
      });
    } else {
      const transCheck = stripMatches(working, /\b(?:transcriptions?)\b/gi);
      if (transCheck.matched) {
        arrangementFilter = "transcription";
        working = transCheck.next;
        chips.push({
          key: "arr-transcription",
          label: "Transcriptions",
          category: "arrangement",
          value: "transcription",
        });
      } else {
        const orchCheck = stripMatches(working, /\b(?:orchestrations?)\b/gi);
        if (orchCheck.matched) {
          arrangementFilter = "orchestration";
          working = orchCheck.next;
          chips.push({
            key: "arr-orchestration",
            label: "Orchestrations",
            category: "arrangement",
            value: "orchestration",
          });
        } else {
          const redCheck = stripMatches(
            working,
            /\b(?:piano reductions?|reductions?)\b/gi
          );
          if (redCheck.matched) {
            arrangementFilter = "reduction";
            working = redCheck.next;
            chips.push({
              key: "arr-reduction",
              label: "Reductions",
              category: "arrangement",
              value: "reduction",
            });
          } else {
            const ceCheck = stripMatches(
              working,
              /\b(?:concert editions?)\b/gi
            );
            if (ceCheck.matched) {
              arrangementFilter = "concert_edition";
              working = ceCheck.next;
              chips.push({
                key: "arr-concert-edition",
                label: "Concert Editions",
                category: "arrangement",
                value: "concert_edition",
              });
            } else {
              const arrCheck = stripMatches(working, /\b(?:arrangements?)\b/gi);
              if (arrCheck.matched) {
                arrangementFilter = "arrangements";
                working = arrCheck.next;
                chips.push({
                  key: "arr-all",
                  label: "Arrangements",
                  category: "arrangement",
                  value: "arrangements",
                });
              }
            }
          }
        }
      }
    }
  }

  // 4. Unaccompanied / solo / duo / chamber hints
  const unaccCheck = stripMatches(
    working,
    /\b(?:unaccompanied|without piano|no piano|solo[\s-]+unaccompanied)\b/gi
  );
  if (unaccCheck.matched) {
    unaccompanied = true;
    ensembleSize = "solo";
    curatorialTags.add("unaccompanied");
    working = unaccCheck.next;
    chips.push({
      key: "tag-unaccompanied",
      label: "Unaccompanied",
      category: "tag",
      value: "unaccompanied",
    });
  } else if (/\bsolo\s+(?:cello|violin|viola|flute|clarinet|oboe|bassoon|double bass|harp|guitar)\b/i.test(working)) {
    unaccompanied = true;
    ensembleSize = "solo";
    curatorialTags.add("unaccompanied");
    working = working.replace(/\bsolo\b/gi, " ");
    chips.push({
      key: "tag-unaccompanied",
      label: "Unaccompanied Solo",
      category: "tag",
      value: "unaccompanied",
    });
  } else {
    const duoCheck = stripMatches(working, /\b(?:duo|duet)\b/gi);
    if (duoCheck.matched) {
      ensembleSize = "duo";
      working = duoCheck.next;
      chips.push({
        key: "ensemble-duo",
        label: "Duo",
        category: "ensemble",
        value: "duo",
      });
    } else {
      const chamberCheck = stripMatches(working, /\b(?:chamber(?:\s+music)?)\b/gi);
      if (chamberCheck.matched) {
        ensembleSize = "chamber";
        working = chamberCheck.next;
        chips.push({
          key: "ensemble-chamber",
          label: "Chamber",
          category: "ensemble",
          value: "chamber",
        });
      }
    }
  }

  // 5. Key signature: "in C minor", "D-flat major", "minor key"
  const keyMatch = working.match(
    /\b(?:in\s+)?([A-G](?:[\s-]?(?:flat|sharp|#|b))?\s+(?:major|minor))\b/i
  );
  if (keyMatch) {
    const normalizedKey = keyMatch[1]
      .replace(/\s+/g, " ")
      .replace(/\bflat\b/i, "flat")
      .replace(/([A-G])\s+flat/i, "$1-flat")
      .replace(/([A-G])\s+sharp/i, "$1-sharp")
      .replace(/([A-G])b\b/, "$1-flat")
      .replace(/([A-G])#\b/, "$1-sharp");
    keyQuery = normalizedKey.charAt(0).toUpperCase() + normalizedKey.slice(1).toLowerCase();
    working = working.replace(keyMatch[0], " ");
    chips.push({
      key: `key-${keyQuery}`,
      label: `Key: ${keyQuery}`,
      category: "key",
      value: keyQuery,
    });
  }

  // 6. Eras
  for (const pat of ERA_PATTERNS) {
    const res = stripMatches(working, pat.re);
    if (res.matched) {
      working = res.next;
      pat.eras.forEach((e) => eras.add(e));
      chips.push({
        key: `era-${pat.label}`,
        label: pat.label,
        category: "era",
        value: pat.eras.join(","),
      });
    }
  }

  // 7. Nationalities (or Opera Language when searching operas/arias/voice types)
  for (const pat of NATIONALITY_PATTERNS) {
    const res = stripMatches(working, pat.re);
    if (res.matched) {
      working = res.next;
      const langKey = pat.matchValues
        .map((v) => v.toLowerCase())
        .find((v) => OPERA_LANGUAGE_MAP[v]);
      if ((hasOperaHint || voiceType !== null) && langKey && !operaLanguage) {
        operaLanguage = OPERA_LANGUAGE_MAP[langKey];
        pat.matchValues.forEach((n) => nationalities.add(n));
        chips.push({
          key: `lang-${operaLanguage.toLowerCase()}`,
          label: `${operaLanguage} Opera`,
          category: "language",
          value: operaLanguage,
        });
      } else {
        pat.matchValues.forEach((n) => nationalities.add(n));
        chips.push({
          key: `nat-${pat.label}`,
          label: pat.label,
          category: "nationality",
          value: pat.matchValues.join(","),
        });
      }
    }
  }

  // 8. Forms (before instruments so "string quartet" and "piano trio" match cleanly first)
  for (const pat of FORM_PATTERNS) {
    const res = stripMatches(working, pat.re);
    if (res.matched) {
      working = res.next;
      if (!form) {
        form = pat.form;
        chips.push({
          key: `form-${pat.form}`,
          label: pat.form,
          category: "form",
          value: pat.form,
        });
      }
      break;
    }
  }

  // 9. Instruments
  for (const pat of INSTRUMENT_PATTERNS) {
    const res = stripMatches(working, pat.re);
    if (res.matched) {
      working = res.next;
      if (!instruments.has(pat.slug)) {
        instruments.add(pat.slug);
        chips.push({
          key: `inst-${pat.slug}`,
          label: pat.label,
          category: "instrument",
          value: pat.slug,
        });
      }
    }
  }

  // 10. Mood tags
  for (const pat of MOOD_PATTERNS) {
    const res = stripMatches(working, pat.re);
    if (res.matched) {
      working = res.next;
      if (!moods.has(pat.mood)) {
        moods.add(pat.mood);
        chips.push({
          key: `mood-${pat.mood}`,
          label: pat.label,
          category: "mood",
          value: pat.mood,
        });
      }
    }
  }

  // 11. Program roles
  for (const pat of ROLE_PATTERNS) {
    const res = stripMatches(working, pat.re);
    if (res.matched) {
      working = res.next;
      if (!programRoles.has(pat.role)) {
        programRoles.add(pat.role);
        chips.push({
          key: `role-${pat.role}`,
          label: pat.label,
          category: "role",
          value: pat.role,
        });
      }
    }
  }

  // 12. Difficulty
  for (const pat of DIFFICULTY_PATTERNS) {
    const res = stripMatches(working, pat.re);
    if (res.matched) {
      working = res.next;
      if (!difficulty) {
        difficulty = pat.difficulty;
        chips.push({
          key: `diff-${pat.difficulty}`,
          label: pat.label,
          category: "difficulty",
          value: pat.difficulty,
        });
      }
    }
  }

  // 13. Curatorial tags
  for (const pat of CURATORIAL_PATTERNS) {
    const res = stripMatches(working, pat.re);
    if (res.matched) {
      working = res.next;
      if (!curatorialTags.has(pat.tag)) {
        curatorialTags.add(pat.tag);
        chips.push({
          key: `tag-${pat.tag}`,
          label: pat.label,
          category: "tag",
          value: pat.tag,
        });
      }
    }
  }

  // Clean up remaining free text (strip punctuation + filler words only if we actually found structured filters)
  const cleanedTokens = working
    .replace(/[,;:!?()]+/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const hasStructuredFilters =
    chips.length > 0 || gender !== null || livingOnly || anniversaryYear !== null;
  const remainingTokens = hasStructuredFilters
    ? cleanedTokens.filter((t) => !FILLER_WORDS.has(t.toLowerCase()))
    : cleanedTokens;

  return {
    rawQuery,
    normalizedQuery,
    remainingText: remainingTokens.join(" ").trim(),
    hasStructuredFilters,
    eras: Array.from(eras),
    gender,
    nationalities: Array.from(nationalities),
    instruments: Array.from(instruments),
    form,
    minDuration,
    maxDuration,
    moods: Array.from(moods),
    programRoles: Array.from(programRoles),
    curatorialTags: Array.from(curatorialTags),
    difficulty,
    ensembleSize,
    unaccompanied,
    keyQuery,
    anniversaryYear,
    livingOnly,
    arrangementFilter,
    arrangerQuery,
    voiceType,
    fachQuery,
    operaLanguage,
    chips,
  };
}

/**
 * Helper to tell if a query should trigger the Smart Repertoire Finder experience
 * in the global search bar (e.g. contains 2+ structured tags, or gender/duration/mood/role/tag facets).
 */
export function isNaturalDiscoveryQuery(parsed: ParsedRepertoireQuery): boolean {
  if (!parsed.hasStructuredFilters) return false;
  if (
    parsed.gender ||
    parsed.minDuration !== null ||
    parsed.maxDuration !== null ||
    parsed.moods.length > 0 ||
    parsed.programRoles.length > 0 ||
    parsed.curatorialTags.length > 0 ||
    parsed.difficulty ||
    parsed.unaccompanied ||
    parsed.anniversaryYear !== null ||
    parsed.livingOnly ||
    parsed.arrangementFilter !== null ||
    parsed.arrangerQuery !== null ||
    parsed.voiceType !== null ||
    parsed.operaLanguage !== null
  ) {
    return true;
  }
  return parsed.chips.length >= 2;
}

export function buildWorksFinderUrl(parsed: ParsedRepertoireQuery): string {
  const params = new URLSearchParams();
  if (parsed.rawQuery) params.set("q", parsed.rawQuery);
  return `/works?${params.toString()}`;
}
