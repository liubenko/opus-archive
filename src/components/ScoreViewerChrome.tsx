"use client";

/** The frame around the open score: the rail with its places, and the capsule that says where the music is. */

import { useState } from "react";
import { ChevronDown, Play } from "lucide-react";
import { CAPSULE, VButton, VFOCUS, VMenu, VMeter, VSegmented, VIcon } from "@/components/ScoreViewerUi";

export type ViewerPanelId = "layers" | "history" | "bars" | "view";

export interface RailItem {
  id: string;
  label: string;
  /** Tooltip: what it is for, and its key */
  hint: string;
  icon: React.ReactNode;
  active: boolean;
  onClick: () => void;
  badge?: React.ReactNode;
  disabled?: boolean;
}

/** The writing tools use the top of the same rail. Keep navigation anchored below them. */
export function ViewerRail({
  items, annotate, children,
}: {
  items: RailItem[];
  annotate: { onClick: () => void; unsaved: boolean; disabled: boolean; icon: React.ReactNode };
  children?: React.ReactNode;
}) {
  return (
    <div className="opus-score-rail relative z-40 flex shrink-0 max-sm:h-[60px] sm:mb-2 sm:ml-2 sm:mt-2 sm:w-[52px] sm:flex-col sm:gap-2">
      {children || (
        <button
          type="button"
          onClick={annotate.onClick}
          disabled={annotate.disabled}
          aria-label="Annotate"
          title="Annotate — write on the score"
          className={`opus-score-glass flex shrink-0 flex-col items-center justify-center gap-1 rounded-2xl p-1.5 cursor-pointer disabled:cursor-default disabled:opacity-50 ${VFOCUS}`}
        >
          <span className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-[#d4af6a] text-[#161411] hover:bg-[#e3c27d]">
            {annotate.icon}
            {annotate.unsaved && <span role="img" aria-label="Marks not saved yet" className="absolute right-1 top-1 size-2 rounded-full bg-[#f3efe6] ring-2 ring-[#12110f]" />}
          </span>
        </button>
      )}
      <nav
        aria-label="Score"
        className={`opus-score-glass flex min-h-0 items-center gap-0.5 overflow-auto rounded-2xl p-1.5 [scrollbar-width:none] max-sm:flex-1 sm:mt-auto sm:shrink-0 sm:max-h-[44%] sm:flex-col ${children ? "max-sm:hidden" : ""} ${process.env.NODE_ENV === "development" ? "sm:mb-12" : ""}`}
      >
        {items.map(item => (
          <button
            key={item.id}
            type="button"
            aria-label={item.label}
            aria-description={item.hint}
            title={`${item.label} — ${item.hint}`}
            onClick={item.onClick}
            disabled={item.disabled}
            aria-pressed={item.active}
            className={`relative flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-xl text-stone-300 hover:bg-white/10 aria-pressed:bg-[#d4af6a] aria-pressed:text-[#161411] disabled:cursor-default disabled:opacity-35 max-sm:flex-1 ${VFOCUS}`}
          >
            {item.icon}
            {item.badge !== undefined && (
              <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#d4af6a] px-1 text-[11px] font-semibold tabular-nums text-[#161411]">
                {item.badge}
              </span>
            )}
          </button>
        ))}
      </nav>
    </div>
  );
}

export interface JumpMark {
  id: number;
  mark: string | null;
  label: string;
  /** "p. 4", or where it isn't on the page yet */
  where: string;
  active: boolean;
}

/**
 * Says where the music is: the sounding bar and how far into the movement it
 * is while playing, the bars of the open page otherwise. Opens to go elsewhere.
 */
export function NowCapsule({
  bar,
  progress,
  estimated,
  movement,
  range,
  landmark,
  open,
  onToggle,
  movements,
  shownMovement,
  onMovement,
  hasBar,
  onGoTo,
  onPlayFrom,
  marks,
  onMark,
}: {
  /** The sounding bar */
  bar: string | null;
  /** 0–1 through the movement */
  progress: number;
  /** The timing of this recording isn't tapped, only spread out */
  estimated: boolean;
  movement: string | null;
  /** First and last bar on the open page */
  range: [string, string] | null;
  landmark: { mark: string | null; label: string } | null;
  open: boolean;
  onToggle: () => void;
  movements: { number: number; roman: string; title: string }[];
  shownMovement: number;
  onMovement: (n: number) => void;
  /** Is there a bar with this number? */
  hasBar: (n: string) => boolean;
  onGoTo: (n: string) => void;
  onPlayFrom: (n: string) => void;
  marks: JumpMark[];
  onMark: (id: number) => void;
}) {
  const [typed, setTyped] = useState("");
  const wanted = typed.trim();
  const known = wanted !== "" && hasBar(wanted);
  if (!range && !bar && !marks.length) return null;

  return (
    <>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Go to a bar or section"
        className={`opus-score-glass flex h-11 min-w-0 items-center gap-3 pl-4 pr-3 text-left transition-colors duration-150 hover:bg-[#26221c] cursor-pointer ${CAPSULE} ${VFOCUS}`}
      >
        {bar ? (
          <>
            <span
              className="flex items-baseline gap-1.5 whitespace-nowrap"
              aria-label={`${estimated ? "About bar" : "Bar"} ${bar}`}
              title={estimated ? "This recording's bars aren't synced, so the bar is worked out from the movement's length" : undefined}
            >
              <span className="text-xs text-stone-400">
                {estimated ? (
                  <>
                    About<span className="max-sm:hidden"> bar</span>
                  </>
                ) : (
                  "Bar"
                )}
              </span>
              <span className="min-w-[2ch] text-right text-[26px] font-semibold leading-none tabular-nums tracking-tight text-[#f3efe6]">
                {bar}
              </span>
            </span>
            <span className="hidden w-40 sm:block">
              <span className="mb-1 block truncate text-xs leading-tight text-stone-300">
                {landmark ? `${landmark.mark ? `${landmark.mark} · ` : ""}${landmark.label}` : movement}
              </span>
              <VMeter value={progress} />
            </span>
          </>
        ) : range ? (
          <span className="flex min-w-0 items-baseline gap-2.5">
            <span className="whitespace-nowrap text-[15px] font-semibold tabular-nums text-[#f3efe6]">
              {range[0] === range[1] ? `Bar ${range[0]}` : `Bars ${range[0]}–${range[1]}`}
            </span>
            {movement && <span className="hidden max-w-44 truncate text-xs text-stone-400 sm:inline">{movement}</span>}
          </span>
        ) : (
          <span className="max-w-40 truncate text-[13px] text-stone-200 sm:max-w-56">
            {landmark ? `${landmark.mark ? `${landmark.mark} · ` : ""}${landmark.label}` : "Go to a section"}
          </span>
        )}
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-stone-400 transition-transform duration-150 motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
          aria-hidden
        />
      </button>

      {open && (
        <VMenu
          role="dialog"
          label="Go to"
          className="left-1/2 max-h-[min(70vh,560px)] w-80 -translate-x-1/2 overflow-y-auto max-sm:fixed max-sm:inset-x-2 max-sm:top-14 max-sm:w-auto max-sm:translate-x-0"
        >
          {range && (
            <div className="space-y-3 p-2.5 pb-3">
              {movements.length > 1 && (
                <VSegmented
                  grow
                  label="Movement"
                  value={String(shownMovement)}
                  options={movements.map((m) => ({ value: String(m.number), label: m.roman, name: m.title }))}
                  onChange={(v) => onMovement(Number(v))}
                />
              )}
              <form
                className="flex items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (known) onGoTo(wanted);
                }}
              >
                <label className="flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-full bg-black/40 pl-4 pr-3 focus-within:ring-2 focus-within:ring-[#d4af6a]/80">
                  <span className="text-[13px] text-stone-400">Bar</span>
                  <input
                    autoFocus
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                    inputMode="numeric"
                    aria-label="Bar number to go to"
                    aria-invalid={wanted !== "" && !known}
                    placeholder={range[0]}
                    className={`min-w-0 flex-1 bg-transparent text-lg font-semibold tabular-nums outline-none placeholder:text-stone-500 ${
                      wanted && !known ? "text-rose-300" : "text-[#f3efe6]"
                    }`}
                  />
                </label>
                <VButton type="submit" kind="primary" disabled={!known} className="!h-11">
                  Show
                </VButton>
                <VIcon label="Play from this bar" disabled={!known} onClick={() => onPlayFrom(wanted)} className="!h-11 !w-11 bg-white/[0.07]">
                  <Play className="h-4 w-4 fill-current" aria-hidden />
                </VIcon>
              </form>
              {wanted && !known && <p className="px-4 text-xs text-rose-300">No bar {wanted} in this movement.</p>}
            </div>
          )}
          {marks.length > 0 && (
            <ul className={range ? "border-t border-white/[0.08] pt-1.5" : ""}>
              {marks.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    onClick={() => onMark(m.id)}
                    aria-current={m.active || undefined}
                    className={`flex min-h-10 w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-[13px] transition-colors duration-150 cursor-pointer ${VFOCUS} ${
                      m.active ? "bg-[#d4af6a]/15 text-[#e3c27d]" : "text-stone-200 hover:bg-white/[0.07]"
                    }`}
                  >
                    <span className="w-6 shrink-0 text-center font-semibold text-[#e3c27d]">{m.mark ?? ""}</span>
                    <span className="min-w-0 flex-1 truncate">{m.label}</span>
                    <span className="shrink-0 text-xs tabular-nums text-stone-400">{m.where}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </VMenu>
      )}
    </>
  );
}
