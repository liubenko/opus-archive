/**
 * Curated world-history & culture context for the Explore command center.
 * Hand-picked, static, and intentionally compact: the events that shaped the
 * world musicians lived in, plus the painters, writers and thinkers alive
 * alongside them. Coordinates are [lng, lat].
 */

export type HistoryKind =
  | "politics"
  | "war"
  | "science"
  | "arts"
  | "literature"
  | "ideas"
  | "music"
  | "world";

export interface HistoryEvent {
  id: string;
  year: number;
  /** Inclusive end year for spans (wars, eras of upheaval). */
  end?: number;
  title: string;
  kind: HistoryKind;
  place?: string;
  at?: [number, number];
  note?: string;
}

export const HISTORY_KIND_META: Record<
  HistoryKind,
  { label: string; hex: string }
> = {
  music: { label: "Music", hex: "#d4af6a" },
  politics: { label: "Politics", hex: "#e8a87c" },
  war: { label: "War", hex: "#d9644a" },
  science: { label: "Science", hex: "#7cc4d8" },
  arts: { label: "Art", hex: "#c79ad6" },
  literature: { label: "Literature", hex: "#a9c98a" },
  ideas: { label: "Ideas", hex: "#e6d38a" },
  world: { label: "World", hex: "#9fb3c8" },
};

const PARIS: [number, number] = [2.35, 48.86];
const LONDON: [number, number] = [-0.13, 51.51];
const VIENNA: [number, number] = [16.37, 48.21];
const BERLIN: [number, number] = [13.4, 52.52];
const NYC: [number, number] = [-74.0, 40.71];
const VENICE: [number, number] = [12.32, 45.44];
const FLORENCE: [number, number] = [11.26, 43.77];
const MOSCOW: [number, number] = [37.62, 55.76];
const STPETE: [number, number] = [30.32, 59.94];
const ROME: [number, number] = [12.48, 41.9];

export const HISTORY_EVENTS: HistoryEvent[] = [
  // ── Middle Ages & Renaissance ────────────────────────────────────────────
  { id: "notre-dame", year: 1163, title: "Notre-Dame de Paris begun", kind: "arts", place: "Paris", at: PARIS, note: "Its choir school becomes the cradle of Léonin and Pérotin's polyphony." },
  { id: "dante", year: 1320, title: "Dante completes the Divine Comedy", kind: "literature", place: "Ravenna", at: [12.2, 44.42] },
  { id: "hundred-years", year: 1337, end: 1453, title: "Hundred Years' War", kind: "war", place: "France", at: [1.9, 47.9] },
  { id: "black-death", year: 1347, end: 1351, title: "The Black Death", kind: "world", place: "Europe", at: [12.0, 45.5], note: "Kills perhaps a third of Europe's population." },
  { id: "duomo", year: 1436, title: "Brunelleschi's dome consecrated", kind: "arts", place: "Florence", at: FLORENCE, note: "Dufay writes the motet Nuper rosarum flores for the ceremony." },
  { id: "gutenberg", year: 1450, title: "Gutenberg's printing press", kind: "science", place: "Mainz", at: [8.27, 49.99] },
  { id: "constantinople", year: 1453, title: "Fall of Constantinople", kind: "war", place: "Constantinople", at: [28.98, 41.01] },
  { id: "columbus", year: 1492, title: "Columbus reaches the Americas", kind: "world", place: "Caribbean", at: [-75.5, 24.0] },
  { id: "odhecaton", year: 1501, title: "Petrucci prints the first polyphonic music book", kind: "music", place: "Venice", at: VENICE, note: "Harmonice Musices Odhecaton: music becomes a printed commodity." },
  { id: "mona-lisa", year: 1503, title: "Leonardo begins the Mona Lisa", kind: "arts", place: "Florence", at: FLORENCE },
  { id: "sistine", year: 1508, end: 1512, title: "Michelangelo paints the Sistine ceiling", kind: "arts", place: "Rome", at: ROME },
  { id: "luther", year: 1517, title: "Luther posts the 95 Theses", kind: "ideas", place: "Wittenberg", at: [12.65, 51.87], note: "The Reformation puts congregational song at the heart of worship." },
  { id: "copernicus", year: 1543, title: "Copernicus: the Sun at the centre", kind: "science", place: "Nuremberg", at: [11.08, 49.45] },
  { id: "trent", year: 1545, end: 1563, title: "Council of Trent", kind: "ideas", place: "Trento", at: [11.12, 46.07], note: "Demands intelligible sacred text — the backdrop to Palestrina's style." },
  { id: "armada", year: 1588, title: "Defeat of the Spanish Armada", kind: "war", place: "English Channel", at: [-1.5, 50.2] },
  { id: "dafne", year: 1598, title: "Peri's Dafne — the first opera", kind: "music", place: "Florence", at: FLORENCE },
  { id: "hamlet", year: 1600, title: "Shakespeare writes Hamlet", kind: "literature", place: "London", at: LONDON },
  { id: "tokugawa", year: 1603, title: "Tokugawa shogunate founded", kind: "politics", place: "Edo", at: [139.69, 35.69] },
  { id: "quixote", year: 1605, title: "Cervantes publishes Don Quixote", kind: "literature", place: "Madrid", at: [-3.7, 40.42] },
  { id: "orfeo", year: 1607, title: "Monteverdi's L'Orfeo premieres", kind: "music", place: "Mantua", at: [10.79, 45.16] },
  { id: "galileo-telescope", year: 1609, title: "Galileo turns a telescope to the sky", kind: "science", place: "Padua", at: [11.88, 45.41] },
  { id: "thirty-years", year: 1618, end: 1648, title: "Thirty Years' War", kind: "war", place: "Central Europe", at: [11.5, 50.5], note: "Devastates the German lands; Schütz's chapel shrinks to a handful of singers." },
  { id: "mayflower", year: 1620, title: "The Mayflower lands at Plymouth", kind: "world", place: "Plymouth, MA", at: [-70.66, 41.96] },
  { id: "taj", year: 1632, title: "Taj Mahal begun", kind: "arts", place: "Agra", at: [78.04, 27.18] },
  { id: "san-cassiano", year: 1637, title: "First public opera house opens", kind: "music", place: "Venice", at: VENICE, note: "Teatro San Cassiano: opera leaves the court and sells tickets." },
  { id: "descartes", year: 1637, title: "Descartes' Discourse on Method", kind: "ideas", place: "Leiden", at: [4.49, 52.16] },
  { id: "night-watch", year: 1642, title: "Rembrandt's Night Watch", kind: "arts", place: "Amsterdam", at: [4.9, 52.37] },
  { id: "english-civil-war", year: 1642, end: 1651, title: "English Civil War", kind: "war", place: "England", at: [-1.9, 52.5] },
  { id: "qing", year: 1644, title: "Qing dynasty takes Beijing", kind: "politics", place: "Beijing", at: [116.4, 39.9] },
  { id: "westphalia", year: 1648, title: "Peace of Westphalia", kind: "politics", place: "Münster", at: [7.63, 51.96] },
  { id: "great-fire", year: 1666, title: "Great Fire of London", kind: "world", place: "London", at: LONDON },
  { id: "academie-opera", year: 1669, title: "Académie d'Opéra founded", kind: "music", place: "Paris", at: PARIS, note: "Soon run by Lully — the ancestor of the Paris Opéra." },
  { id: "banister", year: 1672, title: "First public paid concerts", kind: "music", place: "London", at: LONDON, note: "John Banister opens his rooms to anyone with a shilling." },
  { id: "versailles", year: 1682, title: "Louis XIV moves court to Versailles", kind: "politics", place: "Versailles", at: [2.12, 48.8] },
  { id: "principia", year: 1687, title: "Newton's Principia", kind: "science", place: "Cambridge", at: [0.12, 52.21] },

  // ── Baroque → Enlightenment ──────────────────────────────────────────────
  { id: "piano", year: 1700, title: "Cristofori builds the first piano", kind: "music", place: "Florence", at: FLORENCE, note: "The gravicembalo col piano e forte — soft and loud." },
  { id: "st-petersburg", year: 1703, title: "Peter the Great founds St Petersburg", kind: "politics", place: "St Petersburg", at: STPETE },
  { id: "rameau-traite", year: 1722, title: "Rameau's Treatise on Harmony", kind: "music", place: "Paris", at: PARIS },
  { id: "concert-spirituel", year: 1725, title: "Concert Spirituel founded", kind: "music", place: "Paris", at: PARIS },
  { id: "gulliver", year: 1726, title: "Swift's Gulliver's Travels", kind: "literature", place: "London", at: LONDON },
  { id: "austrian-succession", year: 1740, end: 1748, title: "War of the Austrian Succession", kind: "war", place: "Silesia", at: [17.0, 51.1] },
  { id: "messiah-dublin", year: 1742, title: "Messiah premieres in Dublin", kind: "music", place: "Dublin", at: [-6.26, 53.35] },
  { id: "encyclopedie", year: 1751, title: "Diderot's Encyclopédie begins", kind: "ideas", place: "Paris", at: PARIS },
  { id: "franklin", year: 1752, title: "Franklin's kite experiment", kind: "science", place: "Philadelphia", at: [-75.17, 39.95] },
  { id: "lisbon-quake", year: 1755, title: "Lisbon earthquake", kind: "world", place: "Lisbon", at: [-9.14, 38.72] },
  { id: "seven-years", year: 1756, end: 1763, title: "Seven Years' War", kind: "war", place: "Europe & colonies", at: [13.0, 51.5] },
  { id: "candide", year: 1759, title: "Voltaire's Candide", kind: "literature", place: "Geneva", at: [6.14, 46.2] },
  { id: "social-contract", year: 1762, title: "Rousseau's Social Contract", kind: "ideas", place: "Paris", at: PARIS },
  { id: "watt", year: 1769, title: "Watt patents his steam engine", kind: "science", place: "Glasgow", at: [-4.25, 55.86] },
  { id: "industrial", year: 1760, end: 1840, title: "Industrial Revolution", kind: "world", place: "Britain", at: [-2.24, 53.48] },
  { id: "independence", year: 1776, title: "American Declaration of Independence", kind: "politics", place: "Philadelphia", at: [-75.17, 39.95] },
  { id: "la-scala", year: 1778, title: "La Scala opens", kind: "music", place: "Milan", at: [9.19, 45.47] },
  { id: "kant", year: 1781, title: "Kant's Critique of Pure Reason", kind: "ideas", place: "Königsberg", at: [20.51, 54.71] },
  { id: "gewandhaus", year: 1781, title: "Gewandhaus concerts begin", kind: "music", place: "Leipzig", at: [12.37, 51.34] },
  { id: "montgolfier", year: 1783, title: "First manned balloon flight", kind: "science", place: "Paris", at: PARIS },
  { id: "french-revolution", year: 1789, end: 1799, title: "French Revolution", kind: "politics", place: "Paris", at: PARIS },
  { id: "bastille", year: 1789, title: "Storming of the Bastille", kind: "politics", place: "Paris", at: PARIS },
  { id: "conservatoire", year: 1795, title: "Paris Conservatoire founded", kind: "music", place: "Paris", at: PARIS, note: "The first great state music school — a model for Europe." },
  { id: "jenner", year: 1796, title: "Jenner's smallpox vaccine", kind: "science", place: "Berkeley", at: [-2.46, 51.69] },
  { id: "volta", year: 1800, title: "Volta invents the battery", kind: "science", place: "Como", at: [9.09, 45.81] },

  // ── Revolutions & Romanticism ────────────────────────────────────────────
  { id: "napoleonic", year: 1803, end: 1815, title: "Napoleonic Wars", kind: "war", place: "Europe", at: [8.0, 49.0] },
  { id: "napoleon-crowned", year: 1804, title: "Napoleon crowns himself emperor", kind: "politics", place: "Paris", at: PARIS, note: "Beethoven tears up the Eroica's dedication." },
  { id: "austerlitz", year: 1805, title: "Battle of Austerlitz", kind: "war", place: "Austerlitz", at: [16.76, 49.13] },
  { id: "faust", year: 1808, title: "Goethe's Faust, Part One", kind: "literature", place: "Weimar", at: [11.33, 50.98] },
  { id: "vienna-bombarded", year: 1809, title: "Napoleon bombards Vienna", kind: "war", place: "Vienna", at: VIENNA, note: "Haydn dies weeks later; Beethoven shelters in a cellar." },
  { id: "latam-independence", year: 1810, end: 1825, title: "Latin American wars of independence", kind: "politics", place: "Caracas", at: [-66.9, 10.5] },
  { id: "moscow-retreat", year: 1812, title: "Napoleon's retreat from Moscow", kind: "war", place: "Moscow", at: MOSCOW },
  { id: "grimm", year: 1812, title: "Grimms' Fairy Tales", kind: "literature", place: "Kassel", at: [9.48, 51.31] },
  { id: "pride", year: 1813, title: "Austen's Pride and Prejudice", kind: "literature", place: "London", at: LONDON },
  { id: "congress-vienna", year: 1814, end: 1815, title: "Congress of Vienna", kind: "politics", place: "Vienna", at: VIENNA },
  { id: "waterloo", year: 1815, title: "Battle of Waterloo", kind: "war", place: "Waterloo", at: [4.41, 50.68] },
  { id: "metronome", year: 1815, title: "Maelzel patents the metronome", kind: "music", place: "Paris", at: PARIS, note: "Beethoven is among the first to add metronome marks." },
  { id: "frankenstein", year: 1818, title: "Mary Shelley's Frankenstein", kind: "literature", place: "London", at: LONDON },
  { id: "medusa", year: 1819, title: "Géricault's Raft of the Medusa", kind: "arts", place: "Paris", at: PARIS },
  { id: "greek-independence", year: 1821, end: 1829, title: "Greek War of Independence", kind: "war", place: "Greece", at: [22.0, 38.5] },
  { id: "railway", year: 1825, title: "First public steam railway", kind: "science", place: "Stockton", at: [-1.32, 54.57] },
  { id: "photograph", year: 1826, title: "Niépce takes the first photograph", kind: "science", place: "Burgundy", at: [4.86, 46.72] },
  { id: "matthew-revival", year: 1829, title: "Mendelssohn revives the St Matthew Passion", kind: "music", place: "Berlin", at: BERLIN, note: "Bach returns from near-oblivion, a century after its premiere." },
  { id: "july-revolution", year: 1830, title: "July Revolution", kind: "politics", place: "Paris", at: PARIS },
  { id: "faraday", year: 1831, title: "Faraday discovers induction", kind: "science", place: "London", at: LONDON },
  { id: "daguerre", year: 1839, title: "The daguerreotype is announced", kind: "science", place: "Paris", at: PARIS },
  { id: "vienna-phil", year: 1842, title: "Vienna Philharmonic founded", kind: "music", place: "Vienna", at: VIENNA },
  { id: "ny-phil", year: 1842, title: "New York Philharmonic founded", kind: "music", place: "New York", at: NYC },
  { id: "morse", year: 1844, title: "Morse sends the first telegraph message", kind: "science", place: "Washington", at: [-77.04, 38.9] },
  { id: "revolutions-1848", year: 1848, end: 1849, title: "Revolutions of 1848", kind: "politics", place: "Europe", at: [14.0, 49.5], note: "Wagner mans the Dresden barricades and flees into exile." },
  { id: "manifesto", year: 1848, title: "The Communist Manifesto", kind: "ideas", place: "London", at: LONDON },
  { id: "crystal-palace", year: 1851, title: "The Great Exhibition", kind: "world", place: "London", at: LONDON },
  { id: "crimean", year: 1853, end: 1856, title: "Crimean War", kind: "war", place: "Crimea", at: [33.5, 44.6] },
  { id: "fleurs", year: 1857, title: "Baudelaire's Les Fleurs du mal", kind: "literature", place: "Paris", at: PARIS },
  { id: "darwin", year: 1859, title: "Darwin's On the Origin of Species", kind: "science", place: "London", at: LONDON },
  { id: "italy-unified", year: 1861, title: "Kingdom of Italy proclaimed", kind: "politics", place: "Turin", at: [7.69, 45.07], note: "\"Viva VERDI\" had been a coded cry for Vittorio Emanuele, Re d'Italia." },
  { id: "serfs", year: 1861, title: "Russia emancipates the serfs", kind: "politics", place: "St Petersburg", at: STPETE },
  { id: "us-civil-war", year: 1861, end: 1865, title: "American Civil War", kind: "war", place: "United States", at: [-77.4, 37.5] },
  { id: "spb-conservatory", year: 1862, title: "St Petersburg Conservatory founded", kind: "music", place: "St Petersburg", at: STPETE },
  { id: "war-and-peace", year: 1865, end: 1869, title: "Tolstoy's War and Peace", kind: "literature", place: "Moscow", at: MOSCOW },
  { id: "meiji", year: 1868, title: "Meiji Restoration", kind: "politics", place: "Tokyo", at: [139.69, 35.69] },
  { id: "suez", year: 1869, title: "Suez Canal opens", kind: "world", place: "Suez", at: [32.55, 29.97], note: "Cairo's new opera house will commission Verdi's Aida." },
  { id: "franco-prussian", year: 1870, end: 1871, title: "Franco-Prussian War", kind: "war", place: "Sedan", at: [4.94, 49.7] },
  { id: "german-empire", year: 1871, title: "German Empire proclaimed", kind: "politics", place: "Versailles", at: [2.12, 48.8] },
  { id: "impressionists", year: 1874, title: "First Impressionist exhibition", kind: "arts", place: "Paris", at: PARIS },
  { id: "bayreuth", year: 1876, title: "Bayreuth opens with the Ring", kind: "music", place: "Bayreuth", at: [11.58, 49.95] },
  { id: "telephone", year: 1876, title: "Bell patents the telephone", kind: "science", place: "Boston", at: [-71.06, 42.36] },
  { id: "phonograph", year: 1877, title: "Edison's phonograph", kind: "science", place: "Menlo Park", at: [-74.33, 40.56], note: "For the first time, sound can be kept." },
  { id: "berlin-phil", year: 1882, title: "Berlin Philharmonic founded", kind: "music", place: "Berlin", at: BERLIN },
  { id: "met", year: 1883, title: "Metropolitan Opera opens", kind: "music", place: "New York", at: NYC },
  { id: "benz", year: 1885, title: "Benz builds the motor car", kind: "science", place: "Mannheim", at: [8.47, 49.49] },
  { id: "concertgebouw", year: 1888, title: "Concertgebouw opens", kind: "music", place: "Amsterdam", at: [4.88, 52.36] },
  { id: "brazil-abolition", year: 1888, title: "Brazil abolishes slavery", kind: "politics", place: "Rio de Janeiro", at: [-43.17, -22.91] },
  { id: "expo-1889", year: 1889, title: "Exposition Universelle & Eiffel Tower", kind: "music", place: "Paris", at: PARIS, note: "Debussy hears a Javanese gamelan — and never forgets it." },
  { id: "carnegie", year: 1891, title: "Carnegie Hall opens", kind: "music", place: "New York", at: NYC, note: "Tchaikovsky conducts on opening night." },
  { id: "cinema", year: 1895, title: "Lumière brothers' first film screening", kind: "arts", place: "Paris", at: PARIS },
  { id: "xrays", year: 1895, title: "Röntgen discovers X-rays", kind: "science", place: "Würzburg", at: [9.93, 49.79] },
  { id: "secession", year: 1897, title: "Vienna Secession founded", kind: "arts", place: "Vienna", at: VIENNA },
  { id: "dreams", year: 1899, title: "Freud's Interpretation of Dreams", kind: "ideas", place: "Vienna", at: VIENNA },

  // ── Modernity ─────────────────────────────────────────────────────────────
  { id: "flight", year: 1903, title: "Wright brothers' first flight", kind: "science", place: "Kitty Hawk", at: [-75.67, 36.02] },
  { id: "einstein-1905", year: 1905, title: "Einstein's miracle year", kind: "science", place: "Bern", at: [7.45, 46.95] },
  { id: "russia-1905", year: 1905, title: "First Russian Revolution", kind: "politics", place: "St Petersburg", at: STPETE },
  { id: "demoiselles", year: 1907, title: "Picasso's Les Demoiselles d'Avignon", kind: "arts", place: "Paris", at: PARIS },
  { id: "ballets-russes", year: 1909, title: "Ballets Russes' first Paris season", kind: "music", place: "Paris", at: PARIS },
  { id: "titanic", year: 1912, title: "The Titanic sinks", kind: "world", place: "North Atlantic", at: [-49.95, 41.73] },
  { id: "rite-riot", year: 1913, title: "The Rite of Spring causes a riot", kind: "music", place: "Paris", at: PARIS },
  { id: "sarajevo", year: 1914, title: "Assassination in Sarajevo", kind: "politics", place: "Sarajevo", at: [18.41, 43.86] },
  { id: "ww1", year: 1914, end: 1918, title: "First World War", kind: "war", place: "Western Front", at: [3.2, 50.0], note: "Ravel drives an ambulance; Butterworth is killed on the Somme." },
  { id: "october", year: 1917, title: "Russian Revolution", kind: "politics", place: "Petrograd", at: STPETE, note: "Rachmaninoff and Prokofiev soon leave Russia." },
  { id: "flu", year: 1918, end: 1920, title: "Influenza pandemic", kind: "world", place: "Worldwide", at: [-30.0, 40.0] },
  { id: "bauhaus", year: 1919, title: "Bauhaus founded", kind: "arts", place: "Weimar", at: [11.33, 50.98] },
  { id: "radio", year: 1920, title: "First commercial radio broadcast", kind: "science", place: "Pittsburgh", at: [-79.99, 40.44] },
  { id: "ulysses", year: 1922, title: "Joyce's Ulysses & Eliot's The Waste Land", kind: "literature", place: "Paris", at: PARIS },
  { id: "twelve-tone", year: 1923, title: "Schoenberg unveils the twelve-tone method", kind: "music", place: "Vienna", at: VIENNA },
  { id: "rhapsody", year: 1924, title: "Rhapsody in Blue at Aeolian Hall", kind: "music", place: "New York", at: NYC },
  { id: "talkie", year: 1927, title: "The Jazz Singer — the first talkie", kind: "arts", place: "Hollywood", at: [-118.33, 34.1] },
  { id: "crash", year: 1929, title: "Wall Street Crash", kind: "world", place: "New York", at: NYC },
  { id: "nazis", year: 1933, title: "Nazis seize power in Germany", kind: "politics", place: "Berlin", at: BERLIN, note: "Schoenberg, Weill, Hindemith and hundreds more go into exile." },
  { id: "lady-macbeth", year: 1936, title: "Pravda denounces Shostakovich", kind: "music", place: "Moscow", at: MOSCOW, note: "\"Muddle instead of music\" — Stalin walks out of Lady Macbeth." },
  { id: "spanish-civil", year: 1936, end: 1939, title: "Spanish Civil War", kind: "war", place: "Spain", at: [-3.7, 40.42] },
  { id: "ww2", year: 1939, end: 1945, title: "Second World War", kind: "war", place: "Europe & Pacific", at: [15.0, 51.0] },
  { id: "quartet-end-time", year: 1941, title: "Quartet for the End of Time premieres in a POW camp", kind: "music", place: "Görlitz", at: [14.99, 51.15] },
  { id: "leningrad", year: 1942, title: "Leningrad Symphony played under siege", kind: "music", place: "Leningrad", at: STPETE },
  { id: "hiroshima", year: 1945, title: "Atomic bombing of Hiroshima", kind: "war", place: "Hiroshima", at: [132.46, 34.39] },
  { id: "darmstadt", year: 1946, title: "Darmstadt Summer Courses founded", kind: "music", place: "Darmstadt", at: [8.65, 49.87] },
  { id: "india", year: 1947, title: "Indian independence", kind: "politics", place: "Delhi", at: [77.21, 28.61] },
  { id: "cold-war", year: 1947, end: 1991, title: "Cold War", kind: "politics", place: "Berlin", at: BERLIN },
  { id: "zhdanov", year: 1948, title: "Zhdanov decree on \"formalism\"", kind: "music", place: "Moscow", at: MOSCOW },
  { id: "musique-concrete", year: 1948, title: "Schaeffer invents musique concrète", kind: "music", place: "Paris", at: PARIS },
  { id: "lp", year: 1948, title: "The long-playing record", kind: "science", place: "New York", at: NYC },
  { id: "prc", year: 1949, title: "People's Republic of China founded", kind: "politics", place: "Beijing", at: [116.4, 39.9] },
  { id: "433", year: 1952, title: "Cage's 4′33″ premieres", kind: "music", place: "Woodstock, NY", at: [-74.12, 42.04] },
  { id: "dna", year: 1953, title: "Structure of DNA", kind: "science", place: "Cambridge", at: [0.12, 52.21] },
  { id: "sputnik", year: 1957, title: "Sputnik launched", kind: "science", place: "Baikonur", at: [63.31, 45.92] },
  { id: "philips-pavilion", year: 1958, title: "Philips Pavilion: Poème électronique", kind: "music", place: "Brussels", at: [4.35, 50.85] },
  { id: "berlin-wall", year: 1961, title: "Berlin Wall built", kind: "politics", place: "Berlin", at: BERLIN },
  { id: "in-c", year: 1964, title: "Riley's In C — minimalism is born", kind: "music", place: "San Francisco", at: [-122.42, 37.77] },
  { id: "moon", year: 1969, title: "Apollo 11 lands on the Moon", kind: "science", place: "Cape Canaveral", at: [-80.6, 28.39] },
  { id: "ircam", year: 1977, title: "IRCAM opens under Boulez", kind: "music", place: "Paris", at: PARIS },
  { id: "cd", year: 1982, title: "The compact disc", kind: "science", place: "Tokyo", at: [139.69, 35.69] },
  { id: "wall-falls", year: 1989, title: "Fall of the Berlin Wall", kind: "politics", place: "Berlin", at: BERLIN, note: "Bernstein conducts Beethoven's Ninth with \"Freiheit\" for \"Freude\"." },
  { id: "www", year: 1991, title: "The World Wide Web goes public", kind: "science", place: "Geneva", at: [6.05, 46.23] },
  { id: "ussr", year: 1991, title: "Dissolution of the Soviet Union", kind: "politics", place: "Moscow", at: MOSCOW },
  { id: "9-11", year: 2001, title: "September 11 attacks", kind: "world", place: "New York", at: NYC },
  { id: "disney-hall", year: 2003, title: "Walt Disney Concert Hall opens", kind: "music", place: "Los Angeles", at: [-118.25, 34.06] },
  { id: "streaming", year: 2008, title: "Streaming arrives: Spotify launches", kind: "science", place: "Stockholm", at: [18.07, 59.33] },
  { id: "elphi", year: 2017, title: "Elbphilharmonie opens", kind: "music", place: "Hamburg", at: [9.98, 53.54] },
  { id: "covid", year: 2020, end: 2021, title: "COVID-19 silences concert halls", kind: "world", place: "Worldwide", at: [10.0, 45.0] },
];

export type CultureField = "painting" | "letters" | "thought";

export interface CultureFigure {
  name: string;
  born: number;
  died: number | null;
  field: CultureField;
  /** One-word role shown on chips. */
  role: string;
}

export const CULTURE_FIELD_META: Record<CultureField, { label: string; hex: string }> = {
  painting: { label: "Painters", hex: "#c79ad6" },
  letters: { label: "Writers", hex: "#a9c98a" },
  thought: { label: "Thinkers & scientists", hex: "#7cc4d8" },
};

export const CULTURE_FIGURES: CultureFigure[] = [
  // Painters & sculptors
  { name: "Giotto", born: 1267, died: 1337, field: "painting", role: "painter" },
  { name: "Jan van Eyck", born: 1390, died: 1441, field: "painting", role: "painter" },
  { name: "Botticelli", born: 1445, died: 1510, field: "painting", role: "painter" },
  { name: "Leonardo da Vinci", born: 1452, died: 1519, field: "painting", role: "polymath" },
  { name: "Albrecht Dürer", born: 1471, died: 1528, field: "painting", role: "painter" },
  { name: "Michelangelo", born: 1475, died: 1564, field: "painting", role: "sculptor" },
  { name: "Raphael", born: 1483, died: 1520, field: "painting", role: "painter" },
  { name: "Titian", born: 1488, died: 1576, field: "painting", role: "painter" },
  { name: "Pieter Bruegel", born: 1525, died: 1569, field: "painting", role: "painter" },
  { name: "El Greco", born: 1541, died: 1614, field: "painting", role: "painter" },
  { name: "Caravaggio", born: 1571, died: 1610, field: "painting", role: "painter" },
  { name: "Rubens", born: 1577, died: 1640, field: "painting", role: "painter" },
  { name: "Velázquez", born: 1599, died: 1660, field: "painting", role: "painter" },
  { name: "Rembrandt", born: 1606, died: 1669, field: "painting", role: "painter" },
  { name: "Vermeer", born: 1632, died: 1675, field: "painting", role: "painter" },
  { name: "Watteau", born: 1684, died: 1721, field: "painting", role: "painter" },
  { name: "Canaletto", born: 1697, died: 1768, field: "painting", role: "painter" },
  { name: "Hogarth", born: 1697, died: 1764, field: "painting", role: "painter" },
  { name: "Goya", born: 1746, died: 1828, field: "painting", role: "painter" },
  { name: "Jacques-Louis David", born: 1748, died: 1825, field: "painting", role: "painter" },
  { name: "Caspar David Friedrich", born: 1774, died: 1840, field: "painting", role: "painter" },
  { name: "J. M. W. Turner", born: 1775, died: 1851, field: "painting", role: "painter" },
  { name: "Delacroix", born: 1798, died: 1863, field: "painting", role: "painter" },
  { name: "Courbet", born: 1819, died: 1877, field: "painting", role: "painter" },
  { name: "Manet", born: 1832, died: 1883, field: "painting", role: "painter" },
  { name: "Degas", born: 1834, died: 1917, field: "painting", role: "painter" },
  { name: "Cézanne", born: 1839, died: 1906, field: "painting", role: "painter" },
  { name: "Rodin", born: 1840, died: 1917, field: "painting", role: "sculptor" },
  { name: "Monet", born: 1840, died: 1926, field: "painting", role: "painter" },
  { name: "Renoir", born: 1841, died: 1919, field: "painting", role: "painter" },
  { name: "Van Gogh", born: 1853, died: 1890, field: "painting", role: "painter" },
  { name: "Klimt", born: 1862, died: 1918, field: "painting", role: "painter" },
  { name: "Munch", born: 1863, died: 1944, field: "painting", role: "painter" },
  { name: "Kandinsky", born: 1866, died: 1944, field: "painting", role: "painter" },
  { name: "Matisse", born: 1869, died: 1954, field: "painting", role: "painter" },
  { name: "Picasso", born: 1881, died: 1973, field: "painting", role: "painter" },
  { name: "Chagall", born: 1887, died: 1985, field: "painting", role: "painter" },
  { name: "Mark Rothko", born: 1903, died: 1970, field: "painting", role: "painter" },
  { name: "Salvador Dalí", born: 1904, died: 1989, field: "painting", role: "painter" },
  { name: "Frida Kahlo", born: 1907, died: 1954, field: "painting", role: "painter" },
  { name: "Jackson Pollock", born: 1912, died: 1956, field: "painting", role: "painter" },
  { name: "Andy Warhol", born: 1928, died: 1987, field: "painting", role: "artist" },
  { name: "Gerhard Richter", born: 1932, died: null, field: "painting", role: "painter" },

  // Writers & poets
  { name: "Dante", born: 1265, died: 1321, field: "letters", role: "poet" },
  { name: "Petrarch", born: 1304, died: 1374, field: "letters", role: "poet" },
  { name: "Chaucer", born: 1343, died: 1400, field: "letters", role: "poet" },
  { name: "Cervantes", born: 1547, died: 1616, field: "letters", role: "novelist" },
  { name: "Shakespeare", born: 1564, died: 1616, field: "letters", role: "playwright" },
  { name: "John Milton", born: 1608, died: 1674, field: "letters", role: "poet" },
  { name: "Molière", born: 1622, died: 1673, field: "letters", role: "playwright" },
  { name: "Racine", born: 1639, died: 1699, field: "letters", role: "playwright" },
  { name: "Jonathan Swift", born: 1667, died: 1745, field: "letters", role: "satirist" },
  { name: "Voltaire", born: 1694, died: 1778, field: "letters", role: "writer" },
  { name: "Goethe", born: 1749, died: 1832, field: "letters", role: "poet" },
  { name: "Schiller", born: 1759, died: 1805, field: "letters", role: "poet" },
  { name: "Jane Austen", born: 1775, died: 1817, field: "letters", role: "novelist" },
  { name: "E. T. A. Hoffmann", born: 1776, died: 1822, field: "letters", role: "writer" },
  { name: "Lord Byron", born: 1788, died: 1824, field: "letters", role: "poet" },
  { name: "Heinrich Heine", born: 1797, died: 1856, field: "letters", role: "poet" },
  { name: "Pushkin", born: 1799, died: 1837, field: "letters", role: "poet" },
  { name: "Balzac", born: 1799, died: 1850, field: "letters", role: "novelist" },
  { name: "Victor Hugo", born: 1802, died: 1885, field: "letters", role: "novelist" },
  { name: "Charles Dickens", born: 1812, died: 1870, field: "letters", role: "novelist" },
  { name: "Baudelaire", born: 1821, died: 1867, field: "letters", role: "poet" },
  { name: "Dostoevsky", born: 1821, died: 1881, field: "letters", role: "novelist" },
  { name: "Tolstoy", born: 1828, died: 1910, field: "letters", role: "novelist" },
  { name: "Henrik Ibsen", born: 1828, died: 1906, field: "letters", role: "playwright" },
  { name: "Mallarmé", born: 1842, died: 1898, field: "letters", role: "poet" },
  { name: "Verlaine", born: 1844, died: 1896, field: "letters", role: "poet" },
  { name: "Oscar Wilde", born: 1854, died: 1900, field: "letters", role: "playwright" },
  { name: "Chekhov", born: 1860, died: 1904, field: "letters", role: "playwright" },
  { name: "Marcel Proust", born: 1871, died: 1922, field: "letters", role: "novelist" },
  { name: "Rilke", born: 1875, died: 1926, field: "letters", role: "poet" },
  { name: "James Joyce", born: 1882, died: 1941, field: "letters", role: "novelist" },
  { name: "Virginia Woolf", born: 1882, died: 1941, field: "letters", role: "novelist" },
  { name: "Franz Kafka", born: 1883, died: 1924, field: "letters", role: "writer" },
  { name: "T. S. Eliot", born: 1888, died: 1965, field: "letters", role: "poet" },
  { name: "Anna Akhmatova", born: 1889, died: 1966, field: "letters", role: "poet" },
  { name: "Lorca", born: 1898, died: 1936, field: "letters", role: "poet" },
  { name: "Borges", born: 1899, died: 1986, field: "letters", role: "writer" },
  { name: "Samuel Beckett", born: 1906, died: 1989, field: "letters", role: "playwright" },
  { name: "García Márquez", born: 1927, died: 2014, field: "letters", role: "novelist" },
  { name: "Toni Morrison", born: 1931, died: 2019, field: "letters", role: "novelist" },

  // Thinkers & scientists
  { name: "Copernicus", born: 1473, died: 1543, field: "thought", role: "astronomer" },
  { name: "Galileo", born: 1564, died: 1642, field: "thought", role: "astronomer" },
  { name: "Kepler", born: 1571, died: 1630, field: "thought", role: "astronomer" },
  { name: "Descartes", born: 1596, died: 1650, field: "thought", role: "philosopher" },
  { name: "Isaac Newton", born: 1643, died: 1727, field: "thought", role: "physicist" },
  { name: "Leibniz", born: 1646, died: 1716, field: "thought", role: "philosopher" },
  { name: "Rousseau", born: 1712, died: 1778, field: "thought", role: "philosopher" },
  { name: "Immanuel Kant", born: 1724, died: 1804, field: "thought", role: "philosopher" },
  { name: "Hegel", born: 1770, died: 1831, field: "thought", role: "philosopher" },
  { name: "Schopenhauer", born: 1788, died: 1860, field: "thought", role: "philosopher" },
  { name: "Michael Faraday", born: 1791, died: 1867, field: "thought", role: "physicist" },
  { name: "Charles Darwin", born: 1809, died: 1882, field: "thought", role: "naturalist" },
  { name: "Ada Lovelace", born: 1815, died: 1852, field: "thought", role: "mathematician" },
  { name: "Karl Marx", born: 1818, died: 1883, field: "thought", role: "philosopher" },
  { name: "Hermann von Helmholtz", born: 1821, died: 1894, field: "thought", role: "acoustician" },
  { name: "Nietzsche", born: 1844, died: 1900, field: "thought", role: "philosopher" },
  { name: "Sigmund Freud", born: 1856, died: 1939, field: "thought", role: "psychoanalyst" },
  { name: "Nikola Tesla", born: 1856, died: 1943, field: "thought", role: "inventor" },
  { name: "Marie Curie", born: 1867, died: 1934, field: "thought", role: "physicist" },
  { name: "Albert Einstein", born: 1879, died: 1955, field: "thought", role: "physicist" },
  { name: "Wittgenstein", born: 1889, died: 1951, field: "thought", role: "philosopher" },
  { name: "Alan Turing", born: 1912, died: 1954, field: "thought", role: "mathematician" },
];

/** Broad musical periods used for the river's era bands and the year header. */
export const MUSIC_PERIODS: Array<{ name: string; start: number; end: number; hex: string }> = [
  { name: "Medieval", start: 1100, end: 1400, hex: "#b5aa98" },
  { name: "Renaissance", start: 1400, end: 1600, hex: "#86c3a0" },
  { name: "Baroque", start: 1600, end: 1750, hex: "#e6b15e" },
  { name: "Classical", start: 1750, end: 1820, hex: "#8ec3e6" },
  { name: "Romantic", start: 1820, end: 1900, hex: "#e0806b" },
  { name: "Modern", start: 1900, end: 1975, hex: "#9aa3f0" },
  { name: "Contemporary", start: 1975, end: 2030, hex: "#6fd0e2" },
];

export function periodAt(year: number) {
  return (
    MUSIC_PERIODS.find((p) => year >= p.start && year < p.end) ??
    MUSIC_PERIODS[MUSIC_PERIODS.length - 1]
  );
}
