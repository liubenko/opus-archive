"use client";

/**
 * On the empty page: waits for the part to land in the reader's Scores folder
 * and opens it. Says what it is doing, and offers the folder to who has none.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { FolderOpen } from "lucide-react";
import { VButton } from "@/components/ScoreViewerUi";
import {
  chooseScoreFolder,
  folderSupported,
  listFolder,
  readFolderPdf,
  readScoreFolder,
  reopenScoreFolder,
  type ScoreFolder,
  type WantedScore,
} from "@/lib/score-folder";
import { isWantedPdf } from "@/lib/score-names";

/** Files already opened from here: one that can't be read is not tried for ever */
const tried = new Set<string>();

export function ScoreFolderWait({ want, onOpen }: { want: WantedScore; onOpen: (file: File) => void }) {
  const [folder, setFolder] = useState<ScoreFolder | null>(null);
  const [ready, setReady] = useState(false);
  const [lost, setLost] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** New in the folder, under a name that doesn't say which part it is */
  const [arrived, setArrived] = useState<File | null>(null);
  const openRef = useRef(onOpen);
  openRef.current = onOpen;

  useEffect(() => {
    let off = false;
    void readScoreFolder().then((f) => {
      if (off) return;
      setFolder(f);
      setReady(true);
    });
    return () => {
      off = true;
    };
  }, []);

  const { imslpFileId, imslpFilename } = want;
  useEffect(() => {
    if (!folder?.open) return;
    let off = false;
    let timer = 0;
    /** What was there before; null until the first look */
    let before: Set<string> | null = null;
    const look = async () => {
      const started = performance.now();
      try {
        const pdfs = await listFolder(folder);
        if (off) return;
        setLost(false);
        const wanted = pdfs.filter((p) => isWantedPdf(p.handle.name, { imslpFileId, imslpFilename }));
        const fresh = before ? pdfs.filter((p) => !before!.has(p.path) && !wanted.includes(p)) : [];
        for (const pdf of [...wanted, ...fresh]) {
          const file = await readFolderPdf(pdf);
          if (off) return;
          const key = file && `${pdf.path}:${file.size}:${file.lastModified}`;
          if (!file || !key || tried.has(key)) continue;
          if (wanted.includes(pdf)) {
            tried.add(key);
            openRef.current(file);
            return;
          }
          setArrived(file);
        }
        before ??= new Set(pdfs.map((p) => p.path));
      } catch {
        if (off) return;
        setLost(true);
      }
      // A big folder is looked through less often
      if (!off) timer = window.setTimeout(() => void look(), Math.max(1500, (performance.now() - started) * 12));
    };
    void look();
    return () => {
      off = true;
      window.clearTimeout(timer);
    };
  }, [folder, imslpFileId, imslpFilename]);

  const choose = useCallback(async () => {
    setProblem(null);
    try {
      const f = await chooseScoreFolder();
      if (!f) return;
      setLost(false);
      setArrived(null);
      setFolder(f);
    } catch {
      setProblem("The browser didn't give access to that folder. Try another one.");
    }
  }, []);

  if (!ready || !folderSupported()) return null;

  return (
    <div className="mt-6 text-[13px] leading-relaxed text-stone-400">
      {!folder ? (
        <>
          <p>
            Choose a folder once, and parts you download into it open here by themselves. It can&rsquo;t be Downloads itself, but a
            folder inside it works.
          </p>
          <VButton size="sm" kind="soft" className="mt-2.5" onClick={() => void choose()}>
            <FolderOpen className="h-4 w-4" aria-hidden />
            Choose a Scores folder
          </VButton>
        </>
      ) : lost ? (
        <>
          <p role="status">Your folder &ldquo;{folder.name}&rdquo; can&rsquo;t be found. It may have been moved or renamed.</p>
          <VButton size="sm" kind="soft" className="mt-2.5" onClick={() => void choose()}>
            Choose it again
          </VButton>
        </>
      ) : !folder.open ? (
        <>
          <p>The browser needs your OK to look in &ldquo;{folder.name}&rdquo; again.</p>
          <VButton
            size="sm"
            kind="soft"
            className="mt-2.5"
            onClick={() =>
              void reopenScoreFolder(folder).then((f) => {
                setFolder(f);
                setProblem(f.open ? null : "Without it, drop the PDF here or choose it yourself.");
              })
            }
          >
            <FolderOpen className="h-4 w-4" aria-hidden />
            Allow
          </VButton>
        </>
      ) : arrived ? (
        <div role="status">
          <p className="break-words">
            &ldquo;{arrived.name}&rdquo; just arrived in &ldquo;{folder.name}&rdquo;. Its name doesn&rsquo;t say which part it is.
          </p>
          <VButton size="sm" kind="soft" className="mt-2.5" onClick={() => onOpen(arrived)}>
            Open it here
          </VButton>
        </div>
      ) : (
        <p role="status" className="flex items-start gap-2 max-md:justify-center">
          <FolderOpen className="mt-0.5 h-4 w-4 shrink-0 text-stone-300" aria-hidden />
          <span>
            Save the download in &ldquo;{folder.name}&rdquo; and it opens here by itself.{" "}
            <button
              type="button"
              onClick={() => void choose()}
              className="rounded-sm text-stone-200 underline decoration-stone-500 underline-offset-2 hover:decoration-stone-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af6a]/80"
            >
              Change folder
            </button>
          </span>
        </p>
      )}
      {problem && (
        <p role="alert" className="mt-2 text-amber-200">
          {problem}
        </p>
      )}
    </div>
  );
}
