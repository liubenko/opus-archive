/**
 * The scores saved on this device, in the browser's own IndexedDB. Nothing is
 * uploaded: a PDF that was opened once opens again in one click.
 *
 * `meta` says what is saved (read often, small), `pdfs` holds the files. Every
 * score remembers when it was last opened, so the ones nobody uses make room
 * first (`score-space.ts`). My scores in My Studio shows and changes all of it.
 */

import { normalizePdfName } from "./score-names";
import { planRoom, readSpaceSettings, type SpaceEntry, type SpaceSettings } from "./score-space";

const DB_NAME = "opus_archive_pdf_vault_v1";
const DB_VERSION = 2;
const FILES = "pdfs";
const META = "meta";
/** The Scores folder (`score-folder.ts`) */
export const SMALL_THINGS = "things";

export interface LocalVaultSummary extends SpaceEntry {
  strippedFileName: string;
  sha256: string | null;
  workId: number | null;
  /** Name of the part, when it was opened as one */
  label: string | null;
}

export type SaveResult =
  | { saved: true; entry: LocalVaultSummary; removed: LocalVaultSummary[] }
  /** full: what is kept leaves no room. disk: the browser or the disk has none. blocked: no storage at all */
  | { saved: false; reason: "full" | "disk" | "blocked" | "empty" };

export function openVaultDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || typeof window.indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = req.result;
        if (!db.objectStoreNames.contains(FILES)) db.createObjectStore(FILES, { keyPath: "id" });
        if (!db.objectStoreNames.contains(SMALL_THINGS)) db.createObjectStore(SMALL_THINGS);
        if (!db.objectStoreNames.contains(META)) {
          const meta = db.createObjectStore(META, { keyPath: "id" });
          // Version 1 kept everything in one record and noted no openings
          if (e.oldVersion === 1) {
            const now = Date.now();
            const walk = req.transaction!.objectStore(FILES).openCursor();
            walk.onsuccess = () => {
              const at = walk.result;
              if (!at) return;
              const { blob, ...old } = at.value as Partial<LocalVaultSummary> & { id: string; blob?: Blob };
              if (blob) {
                meta.put({
                  id: old.id,
                  fileName: old.fileName ?? "Score.pdf",
                  strippedFileName: normalizePdfName(old.strippedFileName || old.fileName),
                  fileSize: old.fileSize ?? blob.size,
                  sha256: old.sha256 ?? null,
                  workId: old.workId ?? null,
                  scoreFileId: old.scoreFileId ?? null,
                  imslpFileId: old.imslpFileId ?? null,
                  label: null,
                  savedAt: old.savedAt ?? now,
                  openedAt: null,
                  countFrom: now,
                  keep: false,
                } satisfies LocalVaultSummary);
              }
              at.continue();
            };
          }
        }
      };
      req.onsuccess = () => {
        // A newer version of the app in another tab may need to change the store
        req.result.onversionchange = () => req.result.close();
        resolve(req.result);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/** Runs `work` in one transaction; null when it didn't go through */
async function inVault<T>(
  stores: string[],
  mode: IDBTransactionMode,
  work: (tx: IDBTransaction, done: (value: T) => void) => void
): Promise<{ ok: true; value: T | undefined } | { ok: false; error: DOMException | null }> {
  const db = await openVaultDb();
  if (!db) return { ok: false, error: null };
  try {
    return await new Promise((resolve) => {
      let value: T | undefined;
      const tx = db.transaction(stores, mode);
      tx.oncomplete = () => resolve({ ok: true, value });
      tx.onabort = () => resolve({ ok: false, error: tx.error });
      work(tx, (v) => {
        value = v;
      });
    });
  } catch (e) {
    return { ok: false, error: e instanceof DOMException ? e : null };
  } finally {
    db.close();
  }
}

/** Null when this browser doesn't let the site keep anything */
export async function readVault(): Promise<LocalVaultSummary[] | null> {
  const res = await inVault<LocalVaultSummary[]>([META], "readonly", (tx, done) => {
    const req = tx.objectStore(META).getAll();
    req.onsuccess = () => done(req.result as LocalVaultSummary[]);
  });
  if (!res.ok) return null;
  return (res.value ?? []).sort((a, b) => (b.openedAt ?? b.savedAt) - (a.openedAt ?? a.savedAt));
}

export const listLocalVaultEntries = async (): Promise<LocalVaultSummary[]> => (await readVault()) ?? [];

export interface VaultQuery {
  scoreFileId?: number | null;
  imslpFileId?: string | null;
  fileName?: string | null;
  sha256?: string | null;
  workId?: number | null;
}

/** The surest sign first. A name alone only counts within the same work: many parts are called Violin_I.pdf */
export function matchVaultEntry<T extends LocalVaultSummary>(entries: readonly T[], q: VaultQuery): T | undefined {
  const imslp = q.imslpFileId?.toUpperCase();
  const name = normalizePdfName(q.fileName);
  return (
    (q.scoreFileId ? entries.find((r) => r.scoreFileId === q.scoreFileId) : undefined) ??
    (imslp ? entries.find((r) => r.imslpFileId === imslp) : undefined) ??
    (q.sha256 ? entries.find((r) => r.sha256 === q.sha256) : undefined) ??
    (name ? entries.find((r) => r.strippedFileName === name && (!q.workId || !r.workId || r.workId === q.workId)) : undefined)
  );
}

export async function savePdfToLocalVault(
  file: File,
  meta: {
    workId?: number | null;
    scoreFileId?: number | null;
    imslpFileId?: string | null;
    imslpFilename?: string | null;
    sha256?: string | null;
    label?: string | null;
  }
): Promise<SaveResult> {
  if (!file || file.size === 0) return { saved: false, reason: "empty" };
  const settings = readSpaceSettings();
  const imslpFileId = meta.imslpFileId?.toUpperCase() ?? null;
  const name = normalizePdfName(meta.imslpFilename || file.name);
  const now = Date.now();

  /** `extra`: more room than the limit asks for, when the disk itself is short */
  const attempt = (extra: number) =>
    inVault<SaveResult>([META, FILES], "readwrite", (tx, done) => {
      const metas = tx.objectStore(META);
      const files = tx.objectStore(FILES);
      const req = metas.getAll();
      req.onsuccess = () => {
        const all = req.result as LocalVaultSummary[];
        // The same file, or another copy of the same part. A shared name is not enough: the files differ
        const same =
          (meta.sha256 && all.find((r) => r.sha256 === meta.sha256)) ||
          matchVaultEntry(all, { scoreFileId: meta.scoreFileId, imslpFileId }) ||
          all.find(
            (r) =>
              r.strippedFileName === name &&
              r.workId === (meta.workId ?? null) &&
              (r.fileSize === file.size || !meta.sha256 || !r.sha256)
          ) ||
          null;
        const base = meta.scoreFileId
          ? `sf:${meta.scoreFileId}`
          : imslpFileId
            ? `imslp:${imslpFileId}`
            : meta.sha256
              ? `sha:${meta.sha256.slice(0, 16)}`
              : `file:${meta.workId ?? ""}:${name}`;
        const id = same?.id ?? (all.some((r) => r.id === base) ? `${base}:${now.toString(36)}` : base);
        const others = all.filter((r) => r.id !== id);
        const plan = planRoom(others, { ...settings, limitBytes: settings.limitBytes - extra }, now, file.size);
        if (!plan.fits) {
          done({ saved: false, reason: extra ? "disk" : "full" });
          return;
        }
        for (const r of plan.remove) {
          metas.delete(r.id);
          files.delete(r.id);
        }
        const entry: LocalVaultSummary = {
          id,
          fileName: file.name,
          strippedFileName: name || normalizePdfName(file.name),
          fileSize: file.size,
          sha256: meta.sha256 ?? same?.sha256 ?? null,
          workId: meta.workId ?? same?.workId ?? null,
          scoreFileId: meta.scoreFileId ?? same?.scoreFileId ?? null,
          imslpFileId: imslpFileId ?? same?.imslpFileId ?? null,
          label: meta.label ?? same?.label ?? null,
          savedAt: same?.savedAt ?? now,
          openedAt: now,
          countFrom: null,
          keep: same?.keep ?? false,
        };
        metas.put(entry);
        // Opening a saved score again doesn't write the whole file again
        if (!same || same.fileSize !== file.size || !meta.sha256 || same.sha256 !== meta.sha256) files.put({ id, blob: file });
        done({ saved: true, entry, removed: plan.remove });
      };
    });

  let res = await attempt(0);
  if (!res.ok && res.error?.name === "QuotaExceededError") {
    // The disk is fuller than the limit assumes: what is in use now has to shrink by this file
    const used = ((await readVault()) ?? []).reduce((n, r) => n + r.fileSize, 0);
    res = await attempt(Math.max(1, settings.limitBytes - used));
  }
  if (!res.ok) return { saved: false, reason: res.error?.name === "QuotaExceededError" ? "disk" : "blocked" };
  const result = res.value ?? ({ saved: false, reason: "blocked" } as const);
  if (result.saved) void askToStay();
  return result;
}

/** The saved PDF, and a note that it was opened just now */
export async function findCachedPdfInLocalVault(query: VaultQuery): Promise<File | null> {
  return pdfFrom((all) => matchVaultEntry(all, query));
}

export async function openVaultEntry(id: string): Promise<File | null> {
  return pdfFrom((all) => all.find((r) => r.id === id));
}

async function pdfFrom(pick: (all: LocalVaultSummary[]) => LocalVaultSummary | undefined): Promise<File | null> {
  const res = await inVault<{ entry: LocalVaultSummary; blob: Blob }>([META, FILES], "readwrite", (tx, done) => {
    const metas = tx.objectStore(META);
    const req = metas.getAll();
    req.onsuccess = () => {
      const entry = pick(req.result as LocalVaultSummary[]);
      if (!entry) return;
      const get = tx.objectStore(FILES).get(entry.id);
      get.onsuccess = () => {
        const blob = (get.result as { blob?: Blob } | undefined)?.blob;
        // Listed, but the browser has lost the file
        if (!blob) {
          metas.delete(entry.id);
          return;
        }
        metas.put({ ...entry, openedAt: Date.now() });
        done({ entry, blob });
      };
    };
  });
  if (!res.ok || !res.value) return null;
  const { entry, blob } = res.value;
  return new File([blob], entry.fileName, { type: "application/pdf", lastModified: entry.savedAt });
}

export async function deleteLocalVaultEntries(ids: readonly string[]): Promise<boolean> {
  const res = await inVault<void>([META, FILES], "readwrite", (tx) => {
    for (const id of ids) {
      tx.objectStore(META).delete(id);
      tx.objectStore(FILES).delete(id);
    }
  });
  return res.ok;
}

export const deleteLocalVaultEntry = (id: string) => deleteLocalVaultEntries([id]);

export async function keepVaultEntries(ids: readonly string[], keep: boolean): Promise<boolean> {
  const res = await inVault<void>([META], "readwrite", (tx) => {
    const metas = tx.objectStore(META);
    for (const id of ids) {
      const get = metas.get(id);
      get.onsuccess = () => {
        if (get.result) metas.put({ ...(get.result as LocalVaultSummary), keep });
      };
    }
  });
  return res.ok;
}

/** Applies the reader's own rules now; returns what was removed */
export async function tidyVault(settings: SpaceSettings = readSpaceSettings()): Promise<LocalVaultSummary[]> {
  const res = await inVault<LocalVaultSummary[]>([META, FILES], "readwrite", (tx, done) => {
    const metas = tx.objectStore(META);
    const req = metas.getAll();
    req.onsuccess = () => {
      const { remove } = planRoom(req.result as LocalVaultSummary[], settings, Date.now());
      for (const r of remove) {
        metas.delete(r.id);
        tx.objectStore(FILES).delete(r.id);
      }
      done(remove);
    };
  });
  return (res.ok && res.value) || [];
}

// ---- Whether the browser may clear the scores by itself ----

/** null: this browser has no say in it */
export async function scoresStay(): Promise<boolean | null> {
  try {
    return navigator.storage?.persisted ? await navigator.storage.persisted() : null;
  } catch {
    return null;
  }
}

/** Firefox asks the reader, so there only a click may ask. The others decide quietly */
export async function askToStay(clicked = false): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false;
    if (await navigator.storage.persisted()) return true;
    if (!clicked && /firefox/i.test(navigator.userAgent)) return false;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

/** The most this site may store here, if the browser tells */
export async function browserAllows(): Promise<number | null> {
  try {
    return (await navigator.storage?.estimate?.())?.quota ?? null;
  } catch {
    return null;
  }
}
