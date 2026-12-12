export type MusicianRole =
  | "performer"
  | "student"
  | "conductor"
  | "composer"
  | "teacher"
  | "listener";

export const MUSICIAN_ROLES: {
  id: MusicianRole;
  label: string;
  desc: string;
}[] = [
  {
    id: "performer",
    label: "Performer",
    desc: "Orchestral, chamber, or solo musician",
  },
  {
    id: "student",
    label: "Conservatory Student",
    desc: "Preparing auditions, juries, and recitals",
  },
  {
    id: "conductor",
    label: "Conductor",
    desc: "Score study, programming, and rehearsal prep",
  },
  {
    id: "teacher",
    label: "Teacher / Professor",
    desc: "Curating pedagogical repertoire & editions",
  },
  {
    id: "composer",
    label: "Composer / Arranger",
    desc: "Studying orchestration, form, and scores",
  },
  {
    id: "listener",
    label: "Classical Listener",
    desc: "Exploring recordings, form, and concert halls",
  },
];

export const INSTRUMENT_GROUPS: { group: string; items: string[] }[] = [
  {
    group: "Strings",
    items: ["Violin", "Viola", "Cello", "Double Bass", "Harp", "Guitar"],
  },
  {
    group: "Keyboard",
    items: ["Piano", "Organ", "Harpsichord"],
  },
  {
    group: "Woodwinds & Brass",
    items: [
      "Flute",
      "Oboe",
      "Clarinet",
      "Bassoon",
      "Horn",
      "Trumpet",
      "Trombone",
      "Tuba",
    ],
  },
  {
    group: "Voice & Ensemble",
    items: [
      "Soprano",
      "Mezzo-Soprano",
      "Tenor",
      "Baritone",
      "Bass",
      "Percussion",
      "Conducting",
      "Chamber Music",
    ],
  },
];

export const MUSICIAN_ERAS: string[] = [
  "Early / Renaissance",
  "Baroque",
  "Classical",
  "Romantic",
  "Late Romantic",
  "20th Century",
  "Contemporary",
];

export function normalizeHandle(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^@+/, "")
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30);
}

export function isValidHandle(handle: string): boolean {
  return /^[a-z0-9][a-z0-9_-]{1,28}[a-z0-9]$/.test(handle);
}

export function suggestHandleFromEmailOrName(
  name?: string | null,
  email?: string | null
): string {
  const source = (name && name.trim()) || (email ? email.split("@")[0] : "");
  const clean = normalizeHandle(source);
  return clean.length >= 3 ? clean : "";
}

export function getProfileInitials(
  displayName?: string | null,
  email?: string | null
): string {
  const name = (displayName ?? "").trim();
  if (name) {
    const parts = name.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  }
  const em = (email ?? "").trim();
  return em ? em.slice(0, 2).toUpperCase() : "OA";
}

export function getRoleLabel(role?: string | null): string {
  return (
    MUSICIAN_ROLES.find((r) => r.id === role)?.label ?? "Musician"
  );
}
