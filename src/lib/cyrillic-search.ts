import { transliterateCyrillic } from "../../scripts/lib/dedup.mjs";

const CYRILLIC_RE = /[А-Яа-яІіЇїЄєҐґЁё]/;

/**
 * Multi-word Ukrainian/Russian Cyrillic musical phrases -> canonical English catalog terms.
 * Applied before single-token matching.
 */
const PHRASE_ALIASES: [RegExp, string][] = [
  [/пори\s+року|времена\s+года/gi, "four seasons"],
  [/лебедин\S*\s+озер\S*/gi, "swan lake"],
  [/спляч\S*\s+красун\S*|спящ\S*\s+красавиц\S*/gi, "sleeping beauty"],
  [/місячн\S*\s+сонат\S*|лунн\S*\s+сонат\S*/gi, "moonlight sonata"],
  [/маленьк\S*\s+нічн\S*\s+серенад\S*|маленьк\S*\s+ночн\S*\s+серенад\S*/gi, "eine kleine nachtmusik"],
  [/картинк\S*\s+з\s+виставк\S*|картинк\S*\s+с\s+выставк\S*/gi, "pictures at an exhibition"],
  [/весна\s+священн\S*/gi, "rite of spring"],
  [/жар[-\s]?птиц\S*/gi, "firebird"],
  [/варіаці\S*\s+на\s+тему\s+рококо|вариаци\S*\s+на\s+тему\s+рококо/gi, "rococo"],
  [/римськ\S*[-\s]+корсаков\S*|римск\S*[-\s]+корсаков\S*/gi, "rimsky-korsakov"],
  [/сен[-\s]+санс\S*/gi, "saint-saens"],
  [/де\s+фаль\S*/gi, "falla"],
  [/сі[-\s]?бемоль\s+мінор\S*|си[-\s]?бемоль\s+минор\S*/gi, "b-flat minor"],
  [/сі[-\s]?бемоль\s+мажор\S*|си[-\s]?бемоль\s+мажор\S*/gi, "b-flat major"],
  [/мі[-\s]?бемоль\s+мажор\S*|ми[-\s]?бемоль\s+мажор\S*/gi, "e-flat major"],
  [/до[-\s]?дієз\s+мінор\S*|до[-\s]?диез\s+минор\S*/gi, "c-sharp minor"],
  [/фа[-\s]?дієз\s+мінор\S*|фа[-\s]?диез\s+минор\S*/gi, "f-sharp minor"],
  [/до\s+мінор\S*|до\s+минор\S*/gi, "c minor"],
  [/до\s+мажор\S*|до\s+мажор\S*/gi, "c major"],
  [/ре\s+мінор\S*|ре\s+минор\S*/gi, "d minor"],
  [/ре\s+мажор\S*|ре\s+мажор\S*/gi, "d major"],
  [/мі\s+мінор\S*|ми\s+минор\S*/gi, "e minor"],
  [/мі\s+мажор\S*|ми\s+мажор\S*/gi, "e major"],
  [/фа\s+мінор\S*|фа\s+минор\S*/gi, "f minor"],
  [/фа\s+мажор\S*|фа\s+мажор\S*/gi, "f major"],
  [/соль\s+мінор\S*|соль\s+минор\S*/gi, "g minor"],
  [/соль\s+мажор\S*|соль\s+мажор\S*/gi, "g major"],
  [/ля\s+мінор\S*|ля\s+минор\S*/gi, "a minor"],
  [/ля\s+мажор\S*|ля\s+мажор\S*/gi, "a major"],
  [/сі\s+мінор\S*|си\s+минор\S*/gi, "b minor"],
];

/**
 * Stem/prefix dictionary for classical composers (Ukrainian & Russian Cyrillic) + musical terms.
 * Ordered longest-first at match time so specific prefixes win cleanly.
 */
const STEM_ALIASES: [string, string][] = [
  // Major Classical Composers
  ["шопен", "chopin"],
  ["шоп", "chopin"],
  ["бах", "bach"],
  ["бетховен", "beethoven"],
  ["бетх", "beethoven"],
  ["моцарт", "mozart"],
  ["моц", "mozart"],
  ["чайковськ", "tchaikovsky"],
  ["чайковск", "tchaikovsky"],
  ["чайк", "tchaikovsky"],
  ["рахманінов", "rachmaninoff"],
  ["рахманинов", "rachmaninoff"],
  ["рахм", "rachmaninoff"],
  ["вівальді", "vivaldi"],
  ["вивальди", "vivaldi"],
  ["вівал", "vivaldi"],
  ["вивал", "vivaldi"],
  ["шуберт", "schubert"],
  ["шубер", "schubert"],
  ["шуман", "schumann"],
  ["дебюсс", "debussy"],
  ["дебюс", "debussy"],
  ["равел", "ravel"],
  ["ліст", "liszt"],
  ["лист", "liszt"],
  ["брамс", "brahms"],
  ["брам", "brahms"],
  ["вагнер", "wagner"],
  ["вагн", "wagner"],
  ["гендел", "handel"],
  ["генд", "handel"],
  ["гайдн", "haydn"],
  ["гайд", "haydn"],
  ["дворжак", "dvorak"],
  ["дворж", "dvorak"],
  ["мендельсон", "mendelssohn"],
  ["мендел", "mendelssohn"],
  ["малер", "mahler"],
  ["малєр", "mahler"],
  ["брукнер", "bruckner"],
  ["брукн", "bruckner"],
  ["штраус", "strauss"],
  ["паганін", "paganini"],
  ["паганин", "paganini"],
  ["паган", "paganini"],
  ["верді", "verdi"],
  ["верди", "verdi"],
  ["пуччін", "puccini"],
  ["пуччин", "puccini"],
  ["пучч", "puccini"],
  ["россін", "rossini"],
  ["россин", "rossini"],
  ["боккерін", "boccherini"],
  ["боккерин", "boccherini"],
  ["боккер", "boccherini"],
  ["скарлатт", "scarlatti"],
  ["скарлат", "scarlatti"],
  ["монтеверд", "monteverdi"],
  ["палестрін", "palestrina"],
  ["палестрин", "palestrina"],
  ["берліоз", "berlioz"],
  ["берлиоз", "berlioz"],
  ["бізе", "bizet"],
  ["бизе", "bizet"],
  ["форе", "faure"],
  ["сенсанс", "saint-saens"],
  ["прокоф", "prokofiev"],
  ["шостакович", "shostakovich"],
  ["шостак", "shostakovich"],
  ["стравінськ", "stravinsky"],
  ["стравинск", "stravinsky"],
  ["страв", "stravinsky"],
  ["скрябін", "scriabin"],
  ["скрябин", "scriabin"],
  ["скряб", "scriabin"],
  ["мусоргськ", "mussorgsky"],
  ["мусоргск", "mussorgsky"],
  ["мусорг", "mussorgsky"],
  ["бородін", "borodin"],
  ["бородин", "borodin"],
  ["глінк", "glinka"],
  ["глинк", "glinka"],
  ["сібеліус", "sibelius"],
  ["сибелиус", "sibelius"],
  ["сібел", "sibelius"],
  ["сибел", "sibelius"],
  ["гріг", "grieg"],
  ["григ", "grieg"],
  ["ельгар", "elgar"],
  ["елгар", "elgar"],
  ["бріттен", "britten"],
  ["бриттен", "britten"],
  ["перселл", "purcell"],
  ["пурселл", "purcell"],
  ["персел", "purcell"],
  ["хольст", "holst"],
  ["барток", "bartok"],
  ["лігет", "ligeti"],
  ["лигет", "ligeti"],
  ["телеман", "telemann"],
  ["глюк", "gluck"],
  ["вебер", "weber"],
  ["альбеніс", "albeniz"],
  ["альбенис", "albeniz"],
  ["гранадос", "granados"],
  ["родріго", "rodrigo"],
  ["родриго", "rodrigo"],
  ["п'яццол", "piazzolla"],
  ["пяццол", "piazzolla"],
  ["гласс", "glass"],
  ["ґласс", "glass"],
  ["пярт", "part"],
  ["гершвін", "gershwin"],
  ["гершвин", "gershwin"],
  ["копленд", "copland"],
  ["бернстайн", "bernstein"],
  ["шенберг", "schoenberg"],
  ["веберн", "webern"],
  ["берг", "berg"],
  ["мессіан", "messiaen"],
  ["мессиан", "messiaen"],
  ["пуленк", "poulenc"],
  ["саті", "satie"],
  ["сати", "satie"],
  ["франк", "franck"],
  ["брух", "bruch"],
  ["кюї", "cui"],
  ["яначе", "janacek"],
  ["сметан", "smetana"],
  ["шимановськ", "szymanowski"],
  ["лютославськ", "lutoslawski"],
  ["пендерецьк", "penderecki"],

  // Ukrainian Classical Composers
  ["лятошинськ", "lyatoshynsky"],
  ["лятош", "lyatoshynsky"],
  ["лисенк", "lysenko"],
  ["косенк", "kosenko"],
  ["сільвестров", "silvestrov"],
  ["сильвестров", "silvestrov"],
  ["скорик", "skoryk"],
  ["бортнянськ", "bortniansky"],
  ["бортнян", "bortniansky"],
  ["леонтович", "leontovych"],
  ["леонтов", "leontovych"],
  ["барвінськ", "barvinsky"],
  ["барвін", "barvinsky"],
  ["березовськ", "berezovsky"],
  ["ведел", "vedel"],
  ["станкович", "stankovych"],
  ["ревуцьк", "revutsky"],
  ["стеценк", "stetsenko"],
  ["гулак", "hulak-artemovsky"],
  ["степов", "stepovy"],
  ["колодуб", "kolodub"],
  ["карабиц", "karabyts"],

  // Common First Names
  ["фредерік", "frederic"],
  ["фридерик", "frederic"],
  ["йоганн", "johann"],
  ["иоганн", "johann"],
  ["вольфганг", "wolfgang"],
  ["людвіг", "ludwig"],
  ["людвиг", "ludwig"],
  ["петро", "pyotr"],
  ["петр", "pyotr"],
  ["сергій", "sergei"],
  ["сергей", "sergei"],
  ["дмитро", "dmitri"],
  ["дмитрий", "dmitri"],
  ["антоніо", "antonio"],
  ["антонио", "antonio"],
  ["антонін", "antonin"],
  ["антонин", "antonin"],
  ["франц", "franz"],
  ["роберт", "robert"],
  ["клод", "claude"],
  ["моріс", "maurice"],
  ["морис", "maurice"],
  ["ріхард", "richard"],
  ["рихард", "richard"],
  ["густав", "gustav"],
  ["віктор", "viktor"],
  ["микола", "mykola"],
  ["борис", "borys"],

  // Musical Forms, Genres, Instruments & Famous Nicknames
  ["симфон", "symphony"],
  ["концерт", "concerto"],
  ["сонат", "sonata"],
  ["ноктюрн", "nocturne"],
  ["етюд", "etude"],
  ["этюд", "etude"],
  ["прелюд", "prelude"],
  ["фуг", "fugue"],
  ["мазурк", "mazurka"],
  ["полонез", "polonaise"],
  ["вальс", "waltz"],
  ["балад", "ballade"],
  ["скерцо", "scherzo"],
  ["квартет", "quartet"],
  ["квінтет", "quintet"],
  ["квинтет", "quintet"],
  ["тріо", "trio"],
  ["трио", "trio"],
  ["сюїт", "suite"],
  ["сюит", "suite"],
  ["партит", "partita"],
  ["увертюр", "overture"],
  ["реквієм", "requiem"],
  ["реквием", "requiem"],
  ["меса", "mass"],
  ["месса", "mass"],
  ["опер", "opera"],
  ["балет", "ballet"],
  ["кантат", "cantata"],
  ["ораторі", "oratorio"],
  ["оратори", "oratorio"],
  ["рапсод", "rhapsody"],
  ["варіац", "variations"],
  ["вариац", "variations"],
  ["серенад", "serenade"],
  ["фантазі", "fantasia"],
  ["фантази", "fantasia"],
  ["експромт", "impromptu"],
  ["баркарол", "barcarolle"],
  ["фортепіан", "piano"],
  ["фортепиан", "piano"],
  ["піаніно", "piano"],
  ["скрипк", "violin"],
  ["скрипч", "violin"],
  ["віолончел", "cello"],
  ["виолончел", "cello"],
  ["альт", "viola"],
  ["флейт", "flute"],
  ["кларнет", "clarinet"],
  ["гобо", "oboe"],
  ["фагот", "bassoon"],
  ["валторн", "horn"],
  ["орган", "organ"],
  ["гітар", "guitar"],
  ["гитар", "guitar"],
  ["арф", "harp"],
  ["оркестр", "orchestra"],
  ["хор", "choir"],
  ["мінор", "minor"],
  ["минор", "minor"],
  ["мажор", "major"],
  ["лускунчик", "nutcracker"],
  ["щелкунчик", "nutcracker"],
  ["рококо", "rococo"],
  ["героїчн", "eroica"],
  ["героическ", "eroica"],
  ["пасторальн", "pastoral"],
  ["патетичн", "pathetique"],
  ["революційн", "revolutionary"],
  ["революционн", "revolutionary"],
  ["місячн", "moonlight"],
  ["лунн", "moonlight"],
  ["оп.", "op."],
  ["тв.", "op."],
];

// Sort once longest-stem-first for deterministic matching
const SORTED_STEMS = [...STEM_ALIASES].sort((a, b) => b[0].length - a[0].length);

export function containsCyrillic(text: string): boolean {
  return CYRILLIC_RE.test(text);
}

/**
 * Translates a Cyrillic classical music search query into canonical Latin/English
 * catalog search terms (e.g. "шопен" -> "chopin", "шопен ноктюрн" -> "chopin nocturne",
 * "чайковський концерт" -> "tchaikovsky concerto", "бах сюїта" -> "bach suite").
 * Non-Cyrillic queries are returned unchanged.
 */
export function translateCyrillicSearchQuery(rawQuery: string): string {
  const trimmed = String(rawQuery || "").trim();
  if (!trimmed || !CYRILLIC_RE.test(trimmed)) return trimmed;

  // 1. Apply multi-word phrase aliases first
  let working = trimmed.toLowerCase();
  for (const [rx, replacement] of PHRASE_ALIASES) {
    working = working.replace(rx, replacement);
  }

  // 2. Translate remaining Cyrillic tokens via stem dictionary or clean transliteration
  const tokens = working.split(/\s+/).filter(Boolean);
  const translated = tokens.map((token) => {
    if (!CYRILLIC_RE.test(token)) return token;

    const clean = token.replace(/^[^\p{L}\p{N}'’ʼ-]+|[^\p{L}\p{N}'’ʼ.-]+$/gu, "");
    for (const [stem, target] of SORTED_STEMS) {
      if (clean.startsWith(stem)) {
        return target;
      }
    }

    return transliterateCyrillic(token).toLowerCase();
  });

  return translated.join(" ").replace(/\s+/g, " ").trim();
}

/**
 * Checks whether a Latin/mixed haystack string matches a user query that may be
 * written in Cyrillic (e.g. query "шопен" matches "Frédéric Chopin").
 */
export function matchesSearchQuery(haystack: string, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const hay = haystack
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  if (hay.includes(q)) return true;

  if (CYRILLIC_RE.test(q)) {
    const translated = translateCyrillicSearchQuery(q);
    if (!translated) return false;
    const words = translated.split(/\s+/).filter(Boolean);
    return words.every((w) => hay.includes(w));
  }

  return false;
}
