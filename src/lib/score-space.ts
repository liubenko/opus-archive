/**
 * How much room saved scores may take on this device, and which ones go first
 * when it runs out. Pure rules, no storage: `pdf-local-vault.ts` applies them
 * and My scores shows what they would do before anything is removed.
 */

export const MB = 1024 * 1024;
export const GB = 1024 * MB;

/** The space limits on offer */
export const SPACE_LIMITS = [500 * MB, 1 * GB, 2 * GB, 5 * GB, 10 * GB] as const;
/** Days without opening a score; null: only when the space runs out */
export const IDLE_DAYS = [null, 30, 90, 180] as const;

export interface SpaceSettings {
  limitBytes: number;
  idleDays: number | null;
}

export const DEFAULT_SPACE: SpaceSettings = { limitBytes: 2 * GB, idleDays: null };

/** What the rules need to know about a saved score */
export interface SpaceEntry {
  id: string;
  fileSize: number;
  fileName: string;
  imslpFileId: string | null;
  scoreFileId: number | null;
  savedAt: number;
  openedAt: number | null;
  /** Scores saved before openings were noted: their idle days start here */
  countFrom: number | null;
  keep: boolean;
}

/** From IMSLP, so it can be downloaded again. Anything else is the reader's own file */
export const canGetAgain = (e: Pick<SpaceEntry, "imslpFileId" | "scoreFileId" | "fileName">) =>
  Boolean(e.imslpFileId || e.scoreFileId || /^(IMSLP|PMLP)\d+/i.test(e.fileName));

export const usedBytes = (entries: readonly Pick<SpaceEntry, "fileSize">[]) => entries.reduce((sum, e) => sum + e.fileSize, 0);

const lastUse = (e: SpaceEntry) => e.openedAt ?? e.savedAt;
const DAY = 86_400_000;

/** Days since it was last opened */
export const idleFor = (e: SpaceEntry, now: number) => Math.floor((now - (e.openedAt ?? e.countFrom ?? e.savedAt)) / DAY);

export interface RoomPlan<T extends SpaceEntry> {
  /** Goes without asking: from IMSLP, not marked Keep, unused the longest */
  remove: T[];
  /** The reader's own files that nobody opened for that long. Only removed when they say so */
  ask: T[];
  /** Whether it all fits afterwards */
  fits: boolean;
}

/** What has to go for `incoming` more bytes to fit. `spare` is never touched (the score being opened) */
export function planRoom<T extends SpaceEntry>(
  entries: readonly T[],
  settings: SpaceSettings,
  now: number,
  incoming = 0,
  spare: string | null = null
): RoomPlan<T> {
  const free = entries.filter((e) => !e.keep && e.id !== spare);
  const idle = settings.idleDays === null ? [] : free.filter((e) => idleFor(e, now) >= settings.idleDays!);
  const remove = idle.filter(canGetAgain);
  const ask = idle.filter((e) => !canGetAgain(e));

  let over = usedBytes(entries) - usedBytes(remove) + incoming - settings.limitBytes;
  for (const e of free.filter((e) => canGetAgain(e) && !remove.includes(e)).sort((a, b) => lastUse(a) - lastUse(b))) {
    if (over <= 0) break;
    remove.push(e);
    over -= e.fileSize;
  }
  // A file that can't fit even then pushes nothing out
  if (over > 0 && incoming > 0) return { remove: idle.filter(canGetAgain), ask, fits: false };
  return { remove, ask, fits: over <= 0 };
}

export function sizeText(bytes: number): string {
  if (bytes >= GB) return `${(bytes / GB).toFixed(bytes % GB === 0 || bytes >= 10 * GB ? 0 : 1)} GB`;
  if (bytes >= MB) return `${(bytes / MB).toFixed(bytes >= 10 * MB ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

// ---- Kept per browser, like the scores themselves ----
const STORE = "opus_score_space_v1";

export function readSpaceSettings(): SpaceSettings {
  try {
    const s = JSON.parse(window.localStorage.getItem(STORE) ?? "{}") as Partial<SpaceSettings>;
    return {
      limitBytes: SPACE_LIMITS.find((l) => l === s.limitBytes) ?? DEFAULT_SPACE.limitBytes,
      idleDays: IDLE_DAYS.find((d) => d !== null && d === s.idleDays) ?? null,
    };
  } catch {
    return DEFAULT_SPACE;
  }
}

export function writeSpaceSettings(settings: SpaceSettings): boolean {
  try {
    window.localStorage.setItem(STORE, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}
