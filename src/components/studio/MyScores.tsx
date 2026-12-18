"use client";

/**
 * My scores: the PDFs saved on this device, how much room they may take, and
 * which ones make room when it runs out. Nothing here goes to a server: the
 * list, the limits and the Scores folder all belong to this browser.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { FileMusic, FolderOpen, Loader2, Pin, ShieldCheck, Trash2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import {
  askToStay,
  browserAllows,
  deleteLocalVaultEntries,
  keepVaultEntries,
  readVault,
  scoresStay,
  tidyVault,
  type LocalVaultSummary,
} from "@/lib/pdf-local-vault";
import {
  canGetAgain,
  DEFAULT_SPACE,
  IDLE_DAYS,
  planRoom,
  readSpaceSettings,
  sizeText,
  SPACE_LIMITS,
  usedBytes,
  writeSpaceSettings,
  type SpaceSettings,
} from "@/lib/score-space";
import { partLabel } from "@/lib/score-parts";
import {
  chooseScoreFolder,
  folderSupported,
  forgetScoreFolder,
  listFolder,
  readScoreFolder,
  reopenScoreFolder,
  type ScoreFolder,
} from "@/lib/score-folder";

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9a7432] dark:focus-visible:ring-[#d4af6a]";
const QUIET_BUTTON = `inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-stone-300 px-3.5 text-[13px] font-medium text-stone-700 transition-colors duration-150 hover:border-stone-500 cursor-pointer disabled:cursor-default disabled:opacity-50 dark:border-stone-700 dark:text-stone-200 dark:hover:border-stone-500 pointer-coarse:h-11 ${FOCUS}`;
const MAIN_BUTTON = `inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#1a1816] px-3.5 text-[13px] font-semibold text-white transition-colors duration-150 hover:bg-black cursor-pointer dark:bg-[#d4af6a] dark:text-[#161411] dark:hover:bg-[#e3c27d] pointer-coarse:h-11 ${FOCUS}`;
const SOFT_TEXT = "text-[13px] leading-relaxed text-stone-600 dark:text-stone-400";

interface Named {
  title: string;
  work: string | null;
  href: string | null;
}

const scores = (n: number) => `${n} score${n === 1 ? "" : "s"}`;
const bareName = (e: LocalVaultSummary) => e.fileName.replace(/\.pdf$/i, "").replace(/_/g, " ");

function opened(e: LocalVaultSummary, now: number): string {
  const at = e.openedAt ?? e.savedAt;
  const verb = e.openedAt ? "Opened" : "Added";
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  if (at >= midnight) return `${verb} today`;
  if (at >= midnight - 86_400_000) return `${verb} yesterday`;
  const days = Math.ceil((midnight - at) / 86_400_000);
  if (days < 14) return `${verb} ${days} days ago`;
  const year = new Date(at).getFullYear() === new Date(now).getFullYear() ? undefined : "numeric";
  return `${verb} ${new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short", year })}`;
}

/** One of a few, in the studio's own look */
function Choice<T>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; off?: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium text-stone-900 dark:text-stone-100">{label}</legend>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {options.map((o) => {
          const on = o.value === value;
          return (
            <button
              key={o.label}
              type="button"
              aria-pressed={on}
              disabled={Boolean(o.off)}
              title={o.off}
              onClick={() => onChange(o.value)}
              className={`h-9 rounded-xl px-3 text-[13px] font-medium tabular-nums transition-colors duration-150 cursor-pointer disabled:cursor-default disabled:opacity-40 pointer-coarse:h-11 ${FOCUS} ${
                on
                  ? "bg-[#1a1816] text-white dark:bg-[#f3efe6] dark:text-[#161411]"
                  : "bg-stone-100 text-stone-700 hover:bg-stone-200 dark:bg-stone-800/70 dark:text-stone-300 dark:hover:bg-stone-800"
              }`}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export function MyScores({ onCount }: { onCount?: (n: number) => void }) {
  const [entries, setEntries] = useState<LocalVaultSummary[] | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [settings, setSettings] = useState<SpaceSettings>(DEFAULT_SPACE);
  /** Chosen, but it would remove something: waits for a yes */
  const [wanted, setWanted] = useState<SpaceSettings | null>(null);
  const [stays, setStays] = useState<boolean | null>(null);
  const [refused, setRefused] = useState(false);
  const [quota, setQuota] = useState<number | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [works, setWorks] = useState<Record<number, { title: string; by: string | null; href: string }>>({});
  const [parts, setParts] = useState<Record<number, string>>({});
  const now = Date.now();

  const countRef = useRef(onCount);
  countRef.current = onCount;
  const refresh = useCallback(async () => {
    const list = await readVault();
    setBlocked(list === null);
    setEntries(list ?? []);
    countRef.current?.(list?.length ?? 0);
    return list ?? [];
  }, []);

  useEffect(() => {
    setSettings(readSpaceSettings());
    void (async () => {
      const gone = await tidyVault();
      if (gone.length) setNote(`Removed ${scores(gone.length)} you hadn't opened for a while.`);
      await refresh();
      setStays(await scoresStay());
      setQuota(await browserAllows());
    })();
    // Scores opened in another tab
    const back = () => void refresh();
    window.addEventListener("focus", back);
    return () => window.removeEventListener("focus", back);
  }, [refresh]);

  // ---- What the files are ----
  const workIds = [...new Set((entries ?? []).flatMap((e) => (e.workId ? [e.workId] : [])))].sort().join(",");
  const partIds = [...new Set((entries ?? []).flatMap((e) => (e.scoreFileId ? [e.scoreFileId] : [])))].sort().join(",");
  useEffect(() => {
    if (!workIds) return;
    let off = false;
    void supabase
      .from("works")
      .select("id, slug, title, composers(name)")
      .in("id", workIds.split(",").map(Number))
      .then(({ data }) => {
        if (off || !data) return;
        setWorks(
          Object.fromEntries(
            data.map((w) => {
              const by = w.composers as unknown as { name: string } | { name: string }[] | null;
              return [w.id, { title: w.title, by: (Array.isArray(by) ? by[0]?.name : by?.name) ?? null, href: `/works/${w.slug || w.id}` }];
            })
          )
        );
      });
    return () => {
      off = true;
    };
  }, [workIds]);
  useEffect(() => {
    if (!partIds) return;
    let off = false;
    void supabase
      .from("score_files")
      .select("id, part_name, imslp_filename")
      .in("id", partIds.split(",").map(Number))
      .then(({ data }) => {
        if (!off && data) setParts(Object.fromEntries(data.map((f) => [f.id, partLabel(f)])));
      });
    return () => {
      off = true;
    };
  }, [partIds]);
  const named = (e: LocalVaultSummary): Named => {
    const work = e.workId ? works[e.workId] : undefined;
    return {
      title: (e.scoreFileId && parts[e.scoreFileId]) || e.label || bareName(e),
      work: work ? [work.by, work.title].filter(Boolean).join(", ") : null,
      href: work ? `${work.href}?score=${encodeURIComponent(e.id)}` : null,
    };
  };

  // ---- Room ----
  const used = usedBytes(entries ?? []);
  const plan = useMemo(() => (wanted ? planRoom(entries ?? [], wanted, Date.now()) : null), [wanted, entries]);
  const own = useMemo(() => planRoom(entries ?? [], settings, Date.now()).ask, [entries, settings]);
  const apply = async (next: SpaceSettings) => {
    setWanted(null);
    if (!writeSpaceSettings(next)) {
      setNote("This browser didn't let the setting be saved.");
      return;
    }
    setSettings(next);
    const gone = await tidyVault(next);
    setNote(gone.length ? `Removed ${scores(gone.length)}, ${sizeText(usedBytes(gone))} freed.` : null);
    await refresh();
  };
  const change = (next: SpaceSettings) => {
    setNote(null);
    if (planRoom(entries ?? [], next, Date.now()).remove.length) setWanted(next);
    else void apply(next);
  };
  const remove = async (ids: string[]) => {
    const size = usedBytes((entries ?? []).filter((e) => ids.includes(e.id)));
    setRemoving(null);
    const ok = await deleteLocalVaultEntries(ids);
    setNote(ok ? `Removed ${scores(ids.length)}, ${sizeText(size)} freed.` : "Couldn't remove it. Try again.");
    await refresh();
  };
  const keep = async (ids: string[], on: boolean) => {
    if (!(await keepVaultEntries(ids, on))) setNote("Couldn't change that. Try again.");
    await refresh();
  };

  if (entries === null) {
    return (
      <p role="status" className="flex items-center gap-2 py-8 text-sm text-stone-600 dark:text-stone-400">
        <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />
        Looking up your scores
      </p>
    );
  }

  const shown = wanted ?? settings;
  const full = used > settings.limitBytes;

  return (
    <section aria-label="My scores" className="space-y-8">
      <header>
        <h2 className="font-serif text-xl font-bold text-stone-900 dark:text-[#f3efe6]">My scores</h2>
        <p className={`mt-1 max-w-[65ch] ${SOFT_TEXT}`}>
          The PDFs you opened, saved in this browser on this device and nowhere else. Your saved marks and bar maps are in your account,
          so removing a PDF never touches them.
        </p>
      </header>

      {blocked ? (
        <p role="alert" className="max-w-[65ch] text-sm text-stone-800 dark:text-stone-200">
          This browser doesn&rsquo;t let the site keep files, perhaps because the window is private. Open Opus Archive in an ordinary
          window to save scores.
        </p>
      ) : (
        <>
          <div className="space-y-6 rounded-2xl bg-white p-5 dark:bg-[#1c1915] sm:p-6">
            <div>
              <p className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <span className="text-base font-semibold tabular-nums text-stone-900 dark:text-[#f3efe6]">
                  {used ? sizeText(used) : "Nothing"} of {sizeText(settings.limitBytes)} used
                </span>
                <span className="text-[13px] tabular-nums text-stone-600 dark:text-stone-400">{scores(entries.length)}</span>
              </p>
              <div
                role="progressbar"
                aria-label="Space used by scores"
                aria-valuenow={Math.min(100, Math.round((used / settings.limitBytes) * 100))}
                aria-valuemin={0}
                aria-valuemax={100}
                className="mt-2.5 h-2 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800"
              >
                <div
                  className="h-full origin-left rounded-full bg-[#9a7432] transition-transform duration-200 ease-out motion-reduce:transition-none dark:bg-[#d4af6a]"
                  style={{ transform: `scaleX(${used ? Math.min(1, Math.max(0.006, used / settings.limitBytes)) : 0})` }}
                />
              </div>
              {full && (
                <p className={`mt-2 ${SOFT_TEXT}`}>
                  Scores marked Keep and your own files take more than the limit. New scores are saved again once there is room.
                </p>
              )}
            </div>

            <div className="grid gap-6 md:grid-cols-2">
              <Choice
                label="Space for scores"
                value={shown.limitBytes}
                onChange={(limitBytes) => change({ ...settings, limitBytes })}
                options={SPACE_LIMITS.map((l) => ({
                  value: l as number,
                  label: sizeText(l),
                  off: quota !== null && l > quota ? `This browser allows ${sizeText(quota)} at most` : undefined,
                }))}
              />
              <Choice
                label="Remove scores you don't open"
                value={shown.idleDays}
                onChange={(idleDays) => change({ ...settings, idleDays })}
                options={IDLE_DAYS.map((d) => ({ value: d as number | null, label: d === null ? "Only when full" : d === 30 ? "After 30 days" : `${d} days` }))}
              />
            </div>

            {wanted && plan && (
              <div role="alertdialog" aria-label="Scores that would be removed" className="rounded-xl bg-[#faf6ec] p-4 dark:bg-[#12110f]">
                <p className="text-sm text-stone-900 dark:text-stone-100">
                  This removes {scores(plan.remove.length)} now and frees {sizeText(usedBytes(plan.remove))}:{" "}
                  {plan.remove
                    .slice(0, 4)
                    .map((e) => named(e).title)
                    .join(", ")}
                  {plan.remove.length > 4 && ` and ${plan.remove.length - 4} more`}. You can download {plan.remove.length === 1 ? "it" : "them"} again from IMSLP.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className={MAIN_BUTTON} onClick={() => void apply(wanted)}>
                    Remove {scores(plan.remove.length)}
                  </button>
                  <button type="button" className={QUIET_BUTTON} onClick={() => setWanted(null)}>
                    Leave it as it was
                  </button>
                </div>
              </div>
            )}

            <p className={`max-w-[75ch] ${SOFT_TEXT}`}>
              The score you opened longest ago goes first. Scores marked Keep stay, and PDFs that aren&rsquo;t from IMSLP are never removed
              without asking you.
            </p>

            {stays !== null && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className={`flex max-w-[65ch] items-start gap-2 ${SOFT_TEXT}`}>
                  <ShieldCheck
                    className={`mt-0.5 h-4 w-4 shrink-0 ${stays ? "text-[#9a7432] dark:text-[#d4af6a]" : "text-stone-500"}`}
                    aria-hidden
                  />
                  <span>
                    {stays
                      ? "This browser agreed not to clear your scores by itself."
                      : refused
                        ? "The browser said no for now. Browsers often agree once you use the site regularly, so try again later."
                        : "This browser may clear your scores when the disk fills up, and Safari also when you don't visit for a week."}
                  </span>
                </p>
                {!stays && (
                  <button
                    type="button"
                    className={QUIET_BUTTON}
                    onClick={() =>
                      void askToStay(true).then((ok) => {
                        setStays(ok);
                        setRefused(!ok);
                      })
                    }
                  >
                    Ask it to keep them
                  </button>
                )}
              </div>
            )}
          </div>

          {own.length > 0 && !wanted && (
            <div className="rounded-2xl bg-[#faf6ec] p-5 dark:bg-[#1c1915]">
              <p className="max-w-[75ch] text-sm text-stone-900 dark:text-stone-100">
                You haven&rsquo;t opened {own.length === 1 ? named(own[0]).title : `${own.length} of your own files`} for{" "}
                {settings.idleDays} days. {own.length === 1 ? "It isn't" : "They aren't"} from IMSLP, so removing{" "}
                {own.length === 1 ? "it" : "them"} only makes sense if you have another copy.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={QUIET_BUTTON} onClick={() => void keep(own.map((e) => e.id), true)}>
                  Keep {own.length === 1 ? "it" : "them"}
                </button>
                <button type="button" className={QUIET_BUTTON} onClick={() => void remove(own.map((e) => e.id))}>
                  Remove, {sizeText(usedBytes(own))}
                </button>
              </div>
            </div>
          )}

          <p role="status" className={note ? "text-sm text-stone-800 dark:text-stone-200" : "sr-only"}>
            {note}
          </p>

          {entries.length === 0 ? (
            <div className="max-w-[60ch] space-y-3">
              <p className="text-sm leading-relaxed text-stone-700 dark:text-stone-300">
                No scores saved yet. Open a work, choose a score or a part, and drop its PDF on the empty page. It is saved here by itself.
              </p>
              <Link href="/works" className={QUIET_BUTTON}>
                <FileMusic className="h-4 w-4" aria-hidden />
                Browse works
              </Link>
            </div>
          ) : (
            <ul className="divide-y divide-stone-200 dark:divide-stone-800">
              {entries.map((e) => {
                const n = named(e);
                return (
                  <li key={e.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5">
                    <div className="min-w-0 flex-1 basis-64">
                      <p className="truncate font-serif text-base font-semibold text-stone-900 dark:text-[#f3efe6]" title={e.fileName}>
                        {n.title}
                      </p>
                      <p className="truncate text-[13px] text-stone-600 dark:text-stone-400">
                        {canGetAgain(e)
                          ? (n.work ?? (n.title === bareName(e) ? "From IMSLP" : e.fileName))
                          : ["Your own file", n.work].filter(Boolean).join(", ")}
                      </p>
                    </div>
                    {removing === e.id ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13px] text-stone-700 dark:text-stone-300">
                          {canGetAgain(e) ? "Remove from this device?" : "Not from IMSLP. Remove this copy?"}
                        </span>
                        <button type="button" autoFocus className={MAIN_BUTTON} onClick={() => void remove([e.id])}>
                          Remove
                        </button>
                        <button type="button" className={QUIET_BUTTON} onClick={() => setRemoving(null)}>
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 max-sm:w-full">
                        <span className="text-right text-[13px] tabular-nums text-stone-600 dark:text-stone-400 max-sm:mr-auto max-sm:text-left sm:whitespace-nowrap">
                          {opened(e, now)}, {sizeText(e.fileSize)}
                        </span>
                        {n.href && (
                          <Link href={n.href} className={QUIET_BUTTON} aria-label={`Open ${n.title}`}>
                            Open
                          </Link>
                        )}
                        <button
                          type="button"
                          aria-pressed={e.keep}
                          aria-label={`Keep ${n.title}`}
                          title={e.keep ? "Kept: never removed to make room" : "Never remove this one to make room"}
                          onClick={() => void keep([e.id], !e.keep)}
                          className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-[13px] font-medium transition-colors duration-150 cursor-pointer pointer-coarse:h-11 ${FOCUS} ${
                            e.keep
                              ? "bg-[#1a1816] text-white dark:bg-[#f3efe6] dark:text-[#161411]"
                              : "text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800"
                          }`}
                        >
                          <Pin className="h-3.5 w-3.5" aria-hidden />
                          Keep
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove ${n.title} from this device`}
                          title="Remove from this device"
                          onClick={() => setRemoving(e.id)}
                          className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-stone-500 transition-colors duration-150 hover:bg-stone-100 hover:text-rose-700 cursor-pointer dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-rose-300 pointer-coarse:h-11 pointer-coarse:w-11 ${FOCUS}`}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden />
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          <FolderSettings />
        </>
      )}
    </section>
  );
}

function FolderSettings() {
  const [folder, setFolder] = useState<ScoreFolder | null>(null);
  const [count, setCount] = useState<number | "lost" | null>(null);
  const [ready, setReady] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const take = useCallback(async (f: ScoreFolder | null) => {
    setFolder(f);
    setCount(f?.open ? await listFolder(f).then((l) => l.length).catch(() => "lost" as const) : null);
    setReady(true);
  }, []);
  useEffect(() => {
    void readScoreFolder().then(take);
  }, [take]);
  const choose = async () => {
    setProblem(null);
    try {
      const f = await chooseScoreFolder();
      if (f) await take(f);
    } catch {
      setProblem("The browser didn't give access to that folder. Try another one.");
    }
  };

  if (!ready) return null;
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0 max-w-[65ch]">
        <h3 className="font-serif text-lg font-semibold text-stone-900 dark:text-[#f3efe6]">Scores folder</h3>
        <p className={`mt-1 ${SOFT_TEXT}`}>
          {!folderSupported()
            ? "In Chrome or Edge on a computer, parts you download into a folder of your choice open by themselves. This browser can't do that, so drop the PDF on the empty page instead."
            : !folder
              ? "Choose a folder once. Parts you download into it from IMSLP are recognised by name and open by themselves. The app only reads the folder. Browsers don't share Downloads itself, so make a folder inside it."
              : !folder.open
                ? `The browser needs your OK to look in “${folder.name}” again.`
                : count === "lost"
                  ? `“${folder.name}” can't be found. It may have been moved or renamed.`
                  : `Reading “${folder.name}”, ${count === 1 ? "1 PDF" : `${count ?? 0} PDFs`} in it. Files stay there when a score is removed above.`}
        </p>
        {problem && (
          <p role="alert" className="mt-1 text-[13px] text-rose-700 dark:text-rose-300">
            {problem}
          </p>
        )}
      </div>
      {folderSupported() && (
        <div className="flex flex-wrap gap-2">
          {folder && !folder.open && (
            <button type="button" className={MAIN_BUTTON} onClick={() => void reopenScoreFolder(folder).then(take)}>
              Allow
            </button>
          )}
          <button type="button" className={QUIET_BUTTON} onClick={() => void choose()}>
            <FolderOpen className="h-4 w-4" aria-hidden />
            {folder ? "Change folder" : "Choose a folder"}
          </button>
          {folder && (
            <button type="button" className={QUIET_BUTTON} onClick={() => void forgetScoreFolder().then(() => take(null))}>
              Stop using it
            </button>
          )}
        </div>
      )}
    </div>
  );
}
