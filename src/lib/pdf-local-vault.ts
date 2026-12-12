/**
 * Zero-upload, browser-local IndexedDB PDF cache for Opus Archive.
 *
 * When a musician drops or opens a local IMSLP PDF once, we store it locally
 * in their own browser's IndexedDB keyed by `scoreFileId`, `imslpFileId`,
 * `sha256`, and normalized IMSLP filename. Future clicks on "Open Cached PDF"
 * or "Preview with Overlays" open that score immediately in 1 click — with
 * zero server uploads and full local privacy.
 */

const DB_NAME = "opus_archive_pdf_vault_v1";
const DB_VERSION = 1;
const STORE_NAME = "pdfs";
const MAX_CACHED_FILES = 25;
const MAX_FILE_BYTES = 80 * 1024 * 1024; // 80 MB cap per cached PDF

export interface LocalVaultSummary {
  id: string;
  fileName: string;
  strippedFileName: string;
  fileSize: number;
  sha256: string | null;
  workId: number | null;
  scoreFileId: number | null;
  imslpFileId: string | null;
  savedAt: number;
}

interface LocalVaultRecord extends LocalVaultSummary {
  blob: Blob;
}

function normalizePdfFilename(name: string | null | undefined): string {
  if (!name) return "";
  return name
    .trim()
    .replace(/^IMSLP\d+-/i, "")
    .replace(/_/g, " ")
    .toLowerCase();
}

function openVaultDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || typeof window.indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function readAllRecords(db: IDBDatabase): Promise<LocalVaultRecord[]> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as LocalVaultRecord[]) ?? []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function listLocalVaultEntries(): Promise<LocalVaultSummary[]> {
  const db = await openVaultDb();
  if (!db) return [];
  try {
    const all = await readAllRecords(db);
    return all
      .map((rec) => ({
        id: rec.id,
        fileName: rec.fileName,
        strippedFileName: rec.strippedFileName,
        fileSize: rec.fileSize,
        sha256: rec.sha256,
        workId: rec.workId,
        scoreFileId: rec.scoreFileId,
        imslpFileId: rec.imslpFileId,
        savedAt: rec.savedAt,
      }))
      .sort((a, b) => b.savedAt - a.savedAt);
  } finally {
    db.close();
  }
}

export async function savePdfToLocalVault(
  file: File,
  meta: {
    workId?: number | null;
    scoreFileId?: number | null;
    imslpFileId?: string | null;
    imslpFilename?: string | null;
    sha256?: string | null;
  }
): Promise<LocalVaultSummary | null> {
  if (!file || file.size === 0 || file.size > MAX_FILE_BYTES) return null;
  const db = await openVaultDb();
  if (!db) return null;

  try {
    const existing = await readAllRecords(db);
    const normImslp = meta.imslpFileId ? meta.imslpFileId.toUpperCase() : null;
    const stripped = normalizePdfFilename(meta.imslpFilename || file.name);

    // Reuse existing key if this exact PDF / score_file is already cached
    const matched = existing.find(
      (r) =>
        (meta.sha256 && r.sha256 === meta.sha256) ||
        (meta.scoreFileId && r.scoreFileId === meta.scoreFileId) ||
        (normImslp && r.imslpFileId === normImslp) ||
        (stripped && r.strippedFileName === stripped)
    );

    const id =
      matched?.id ??
      (meta.scoreFileId
        ? `sf:${meta.scoreFileId}`
        : normImslp
          ? `imslp:${normImslp}`
          : meta.sha256
            ? `sha:${meta.sha256.slice(0, 16)}`
            : `file:${stripped || file.name.toLowerCase()}`);

    const record: LocalVaultRecord = {
      id,
      fileName: file.name,
      strippedFileName: stripped || normalizePdfFilename(file.name),
      fileSize: file.size,
      sha256: meta.sha256 ?? matched?.sha256 ?? null,
      workId: meta.workId ?? matched?.workId ?? null,
      scoreFileId: meta.scoreFileId ?? matched?.scoreFileId ?? null,
      imslpFileId: normImslp ?? matched?.imslpFileId ?? null,
      savedAt: Date.now(),
      blob: file,
    };

    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        const store = tx.objectStore(STORE_NAME);
        store.put(record);

        // LRU prune oldest records beyond MAX_CACHED_FILES
        const remaining = existing
          .filter((r) => r.id !== id)
          .sort((a, b) => b.savedAt - a.savedAt);
        for (const stale of remaining.slice(MAX_CACHED_FILES - 1)) {
          store.delete(stale.id);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });

    return {
      id: record.id,
      fileName: record.fileName,
      strippedFileName: record.strippedFileName,
      fileSize: record.fileSize,
      sha256: record.sha256,
      workId: record.workId,
      scoreFileId: record.scoreFileId,
      imslpFileId: record.imslpFileId,
      savedAt: record.savedAt,
    };
  } finally {
    db.close();
  }
}

export async function findCachedPdfInLocalVault(query: {
  scoreFileId?: number | null;
  imslpFileId?: string | null;
  fileName?: string | null;
  sha256?: string | null;
}): Promise<File | null> {
  const db = await openVaultDb();
  if (!db) return null;

  try {
    const all = await readAllRecords(db);
    const normImslp = query.imslpFileId ? query.imslpFileId.toUpperCase() : null;
    const stripped = normalizePdfFilename(query.fileName);

    const hit =
      (query.scoreFileId
        ? all.find((r) => r.scoreFileId === query.scoreFileId)
        : undefined) ??
      (normImslp
        ? all.find((r) => r.imslpFileId === normImslp)
        : undefined) ??
      (query.sha256
        ? all.find((r) => r.sha256 === query.sha256)
        : undefined) ??
      (stripped
        ? all.find((r) => r.strippedFileName === stripped)
        : undefined);

    if (!hit || !hit.blob) return null;
    return new File([hit.blob], hit.fileName, {
      type: "application/pdf",
      lastModified: hit.savedAt,
    });
  } finally {
    db.close();
  }
}

export async function deleteLocalVaultEntry(id: string): Promise<void> {
  const db = await openVaultDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } finally {
    db.close();
  }
}
