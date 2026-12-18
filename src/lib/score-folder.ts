/**
 * The Scores folder: a folder on this computer the reader picks once. PDFs
 * they download into it are recognised by name and opened. The app only reads
 * it, never writes there, and nothing leaves the computer. Chrome and Edge
 * have this; elsewhere `folderSupported` is false and nothing is offered.
 */

import { openVaultDb, SMALL_THINGS } from "./pdf-local-vault";
import { isWantedPdf } from "./score-names";

type ReadState = "granted" | "denied" | "prompt";
/** Not in TypeScript's DOM types yet */
type Folder = FileSystemDirectoryHandle & {
  queryPermission?: (d: { mode: "read" }) => Promise<ReadState>;
  requestPermission?: (d: { mode: "read" }) => Promise<ReadState>;
  values(): AsyncIterableIterator<FileSystemHandle>;
};
type Picker = (o: { id: string; mode: "read"; startIn: string }) => Promise<Folder>;

export interface ScoreFolder {
  name: string;
  /** False: the browser wants the reader's OK again */
  open: boolean;
  handle: Folder;
}

const KEY = "folder";
/** Deep enough for Composer/Work/part.pdf, and an end to it if somebody picks their whole disk */
const DEPTH = 3;
const MOST_FILES = 5000;

const picker = () => (typeof window === "undefined" ? undefined : (window as unknown as { showDirectoryPicker?: Picker }).showDirectoryPicker);
export const folderSupported = () => Boolean(picker());

async function thing<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest): Promise<T | null> {
  const db = await openVaultDb();
  if (!db) return null;
  try {
    return await new Promise((resolve) => {
      const tx = db.transaction(SMALL_THINGS, mode);
      const req = work(tx.objectStore(SMALL_THINGS));
      tx.oncomplete = () => resolve((req.result as T) ?? null);
      tx.onabort = () => resolve(null);
    });
  } catch {
    return null;
  } finally {
    db.close();
  }
}

const described = async (handle: Folder): Promise<ScoreFolder> => ({
  name: handle.name,
  handle,
  open: ((await handle.queryPermission?.({ mode: "read" })) ?? "granted") === "granted",
});

export async function readScoreFolder(): Promise<ScoreFolder | null> {
  if (!folderSupported()) return null;
  const handle = await thing<Folder>("readonly", (s) => s.get(KEY));
  return handle ? described(handle).catch(() => null) : null;
}

/** Opens the browser's own folder window; null when it was closed. Needs a click */
export async function chooseScoreFolder(): Promise<ScoreFolder | null> {
  const pick = picker();
  if (!pick) return null;
  let handle: Folder;
  try {
    handle = await pick.call(window, { id: "opus-scores", mode: "read", startIn: "downloads" });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") return null;
    throw e;
  }
  await thing("readwrite", (s) => s.put(handle, KEY));
  return described(handle);
}

/** After a restart the browser may ask once more. Needs a click */
export async function reopenScoreFolder(folder: ScoreFolder): Promise<ScoreFolder> {
  const answer = await folder.handle.requestPermission?.({ mode: "read" }).catch(() => "denied" as const);
  return { ...folder, open: answer === undefined || answer === "granted" };
}

export const forgetScoreFolder = () => thing("readwrite", (s) => s.delete(KEY));

export interface FolderPdf {
  /** Path inside the folder */
  path: string;
  handle: FileSystemFileHandle;
}

/** The PDFs in the folder. Throws when it was moved, deleted or closed to us */
export async function listFolder(folder: ScoreFolder): Promise<FolderPdf[]> {
  const found: FolderPdf[] = [];
  let seen = 0;
  const walk = async (dir: Folder, at: string, depth: number) => {
    for await (const item of dir.values()) {
      if (++seen > MOST_FILES) return;
      if (item.name.startsWith(".")) continue;
      if (item.kind === "file") {
        if (/\.pdf$/i.test(item.name)) found.push({ path: at + item.name, handle: item as FileSystemFileHandle });
      } else if (depth > 1) await walk(item as Folder, `${at}${item.name}/`, depth - 1);
    }
  };
  await walk(folder.handle, "", DEPTH);
  return found;
}

/** The file, once it is a whole PDF. Null while it is still being written */
export async function readFolderPdf(pdf: FolderPdf): Promise<File | null> {
  try {
    const file = await pdf.handle.getFile();
    if (file.size < 100) return null;
    const head = await file.slice(0, 1024).text();
    // The end mark comes last, so a half-written download doesn't have it
    const tail = await file.slice(-2048).text();
    if (!head.includes("%PDF-")) return null;
    // Some old PDFs end differently: those count once nobody has touched them for a while
    return tail.includes("%%EOF") || Date.now() - file.lastModified > 15_000 ? file : null;
  } catch {
    return null;
  }
}

export interface WantedScore {
  imslpFileId?: string | null;
  imslpFilename?: string | null;
}

/** The wanted part, if the folder has it and may be read without asking */
export async function findInScoreFolder(want: WantedScore): Promise<File | null> {
  if (!want.imslpFileId && !want.imslpFilename) return null;
  const folder = await readScoreFolder();
  if (!folder?.open) return null;
  try {
    for (const pdf of await listFolder(folder)) {
      if (!isWantedPdf(pdf.handle.name, want)) continue;
      const file = await readFolderPdf(pdf);
      if (file) return file;
    }
  } catch {
    /* moved or deleted: the empty page says so */
  }
  return null;
}
