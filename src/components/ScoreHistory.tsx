"use client";

/**
 * The history of the parts: a line of dates to go back along, a map of where things changed, a way from
 * one change to the next, and the list of them bar by bar. The same strip works for the open part at the
 * foot of its page and for all parts under Compare. What changed is lit on the music itself (`LitMark`).
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, Check, ChevronLeft, ChevronRight, Copy, List, PenLine, Rows3, X } from "lucide-react";
import { ChangeCount, ChangeDot, shortDate, SignSwitch } from "@/components/ScorePdfLayerTools";
import { FLOAT, VButton, VFOCUS, VIcon, VSegmented } from "@/components/ScoreViewerUi";
import { describe, tally, type MarkChange } from "@/lib/mark-history";
import { stampTime, type LayerSigns } from "@/lib/pencil-history";

/** A change, with the bar it is in */
export interface PlacedChange extends MarkChange {
  key: string;
  fileId: number;
  part: string;
  movement: number | null;
  /** The bar as it is numbered; null where this part has no mapped bars */
  bar: string | null;
  /** Its place on the map: the bar, or the page */
  at: number;
}

export interface HistoryStop {
  stamp: string;
  photo: boolean;
  app: boolean;
  added: number;
  erased: number;
  changed: number;
  /** "page 1" when this is the first photo of something */
  first: string | null;
}

/** The date, with the time where one day has several */
export function stopName(stops: { stamp: string }[], stamp: string): string {
  const day = shortDate(stamp);
  if (stops.filter((s) => shortDate(s.stamp) === day).length < 2) return day;
  return `${day}, ${new Date(stampTime(stamp)).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const placeOf = (c: PlacedChange) => (c.bar !== null ? `Bar ${c.bar}` : `Page ${c.page}`);

// ---- On the music ----

/** The light behind a new sign, shared by every picture of a page. Once in the viewer */
export function LitDefs() {
  return (
    <svg width={0} height={0} className="absolute" aria-hidden>
      <defs>
        <radialGradient id="opus-lit">
          <stop offset="0" stopColor="#22c55e" stopOpacity={0.5} />
          <stop offset="0.55" stopColor="#22c55e" stopOpacity={0.3} />
          <stop offset="1" stopColor="#22c55e" stopOpacity={0} />
        </radialGradient>
      </defs>
    </svg>
  );
}

/** A changed mark on the page. `box` is what it takes up there, in the page's drawing units */
export function LitMark({
  id,
  kind,
  sign,
  box,
  edge,
  current,
  ink,
  was,
}: {
  id: string;
  kind: MarkChange["kind"];
  sign: string;
  box: { x0: number; y0: number; x1: number; y1: number };
  /** Where the picture ends on the right */
  edge: number;
  /** The one the reader stepped to */
  current: boolean;
  /** The mark as it is, or as it was before it went */
  ink: React.ReactNode;
  /** What it replaced, or the trace of what is gone */
  was?: React.ReactNode;
}) {
  const cx = (box.x0 + box.x1) / 2;
  const cy = (box.y0 + box.y1) / 2;
  const rx = (box.x1 - box.x0) / 2;
  const ry = (box.y1 - box.y0) / 2;
  // What it was sits at its shoulder, on the side where there is paper
  const wasX = box.x1 + 19 > edge ? box.x0 - 9 : box.x1 + 9;
  const ring = current && (
    <rect
      x={box.x0 - 7}
      y={box.y0 - 7}
      width={2 * rx + 14}
      height={2 * ry + 14}
      rx={9}
      fill="none"
      stroke="#9a7432"
      strokeWidth={1.8}
      className="opus-change-ring pointer-events-none"
    />
  );
  if (kind === "erased")
    return (
      <g data-change="erased" data-change-id={id} className="pointer-events-none">
        <g data-ghost="">{was}</g>
        <g data-old="" opacity={0}>
          {ink}
        </g>
        {ring}
      </g>
    );
  return (
    <g data-change={kind} data-change-id={id} data-sign={sign}>
      <ellipse data-halo="" cx={cx} cy={cy} rx={rx + 13} ry={ry + 13} fill="url(#opus-lit)" className="pointer-events-none" />
      <g data-ink="">{ink}</g>
      {was && (
        <g data-was="" className="pointer-events-none">
          <circle cx={wasX} cy={box.y0 - 5} r={10} fill="#ffffff" fillOpacity={0.88} />
          <g transform={`translate(${wasX} ${box.y0 - 5}) scale(0.72) translate(${-cx} ${-cy})`}>{was}</g>
        </g>
      )}
      {ring}
    </g>
  );
}

// ---- The strip ----

/** The dates, oldest on the left. Drag along it, click a date, or use the arrow keys */
function DateLine({
  stops,
  at,
  since,
  onStop,
}: {
  stops: HistoryStop[];
  at: string;
  /** The news begin after this one */
  since: number | null;
  onStop: (stamp: string) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  const dragging = useRef(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const n = stops.length;
  const i = Math.max(0, stops.findIndex((s) => s.stamp === at));
  const share = (k: number) => (n < 2 ? 1 : k / (n - 1));
  const pick = (clientX: number) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const k = Math.round(Math.max(0, Math.min(1, (clientX - r.left) / Math.max(1, r.width))) * (n - 1));
    const stop = stops[n < 2 ? 0 : k];
    if (stop && (stop.stamp !== at || n < 2)) onStop(stop.stamp);
  };
  // As many dates in words as there is room for, and always the one in hand
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(width / 84))));
  const worded = (k: number) => k === i || ((n - 1 - k) % every === 0 && Math.abs(k - i) * (width / Math.max(1, n - 1)) > 76);
  return (
    <div className="px-5">
      <div
        ref={ref}
        role="slider"
        tabIndex={0}
        aria-label="Date"
        aria-valuemin={1}
        aria-valuemax={n}
        aria-valuenow={i + 1}
        aria-valuetext={stopName(stops, stops[i]?.stamp ?? at)}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          dragging.current = true;
          pick(e.clientX);
        }}
        onPointerMove={(e) => dragging.current && pick(e.clientX)}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
        onKeyDown={(e) => {
          const to = { ArrowLeft: i - 1, ArrowDown: i - 1, ArrowRight: i + 1, ArrowUp: i + 1, Home: 0, End: n - 1 }[e.key];
          if (to === undefined) return;
          e.preventDefault();
          e.stopPropagation();
          const stop = stops[Math.max(0, Math.min(n - 1, to))];
          if (stop && stop.stamp !== at) onStop(stop.stamp);
        }}
        className="group relative h-11 cursor-pointer touch-none focus-visible:outline-none"
      >
        <span className="absolute inset-x-0 top-3 h-0.5 rounded-full bg-white/15" aria-hidden />
        <span className="absolute left-0 top-3 h-0.5 rounded-full bg-[#f3efe6]/60" style={{ width: `${share(i) * 100}%` }} aria-hidden />
        {since !== null && since < i && (
          <span
            className="absolute top-[11px] h-1 rounded-full bg-[#4ade80]/80"
            style={{ left: `${share(Math.max(0, since)) * 100}%`, width: `${(share(i) - share(Math.max(0, since))) * 100}%` }}
            aria-hidden
          />
        )}
        {stops.map((s, k) => (
          <span key={s.stamp} className="absolute top-0" style={{ left: `${share(k) * 100}%` }} title={stopName(stops, s.stamp)} aria-hidden>
            <span
              className={`absolute left-0 top-[13px] -translate-x-1/2 -translate-y-1/2 rounded-full transition-[width,height,background-color] duration-150 ${
                k === i
                  ? "h-4 w-4 bg-[#f3efe6] shadow-[0_0_0_4px_#1c1915] group-focus-visible:shadow-[0_0_0_3px_#1c1915,0_0_0_5px_#d4af6a] group-active:h-5 group-active:w-5"
                  : s.photo
                    ? `h-2.5 w-2.5 shadow-[0_0_0_3px_#1c1915] ${k < i ? "bg-[#cfc9bd]" : "bg-stone-500"}`
                    : `h-2 w-2 shadow-[0_0_0_3px_#1c1915] ${k < i ? "bg-[#1c1915] ring-2 ring-[#cfc9bd]" : "bg-[#1c1915] ring-2 ring-stone-500"}`
              }`}
            />
            {worded(k) && (
              <span
                className={`absolute top-[25px] whitespace-nowrap text-[11px] leading-none tabular-nums ${
                  k === 0 && n > 1 ? "-translate-x-2" : k === n - 1 ? "-translate-x-full pl-2 [margin-left:8px]" : "-translate-x-1/2"
                } ${k === i ? "font-medium text-[#f3efe6]" : "text-stone-400"}`}
              >
                {stopName(stops, s.stamp)}
              </span>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}

export interface HistoryMap {
  /** One line for each part */
  tracks: { fileId: number; label: string; changes: PlacedChange[] }[];
  /** Bars (or pages) from one end to the other, and how they are numbered */
  length: number;
  nameOf: (at: number) => string;
  /** From the first to the last change on any date, so the map holds still while moving through them */
  reach: [number, number] | null;
  /** What is on show now: first place and how many */
  window: [number, number] | null;
  onGo: (at: number) => void;
}

/** The stretch worth drawing: all of it, or the part with the changes where they are close together */
function stretchOf({ reach, length, window }: HistoryMap): [number, number] {
  if (length < 60 || !reach) return [0, Math.max(1, length)];
  const from = Math.min(reach[0], window ? window[0] : Infinity);
  const to = Math.max(reach[1], window ? window[0] + window[1] : 0);
  const room = Math.max(40, (to - from) * 1.15);
  if (room > length * 0.6) return [0, length];
  const start = Math.max(0, Math.min(length - room, Math.floor((from - (room - (to - from)) / 2) / 10) * 10));
  return [start, Math.min(length, Math.ceil(start + room))];
}

/** The bars of the movement on one line, with a tick where something changed */
function ChangeMap({ map, current, onStep }: { map: HistoryMap; current: string | null; onStep: (key: string) => void }) {
  const [from, to] = stretchOf(map);
  const n = to - from;
  const many = map.tracks.length > 1;
  const gutter = many ? "w-[4.5rem] shrink-0" : "w-2 shrink-0";
  const end = many ? "w-6 shrink-0" : "w-2 shrink-0";
  const share = (at: number) => ((at + 0.5 - from) / n) * 100;
  // Bar numbers at round places
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500].find((k) => n / k <= 8) ?? 1000;
  const numbers = Array.from({ length: n }, (_, k) => from + k).filter((at) => {
    const name = Number(map.nameOf(at));
    return at === from || (name % step === 0 && at - from > step * 0.4);
  });
  return (
    <div className="px-3 text-[11px] tabular-nums text-stone-400">
      {map.tracks.map((t) => {
        const at = new Map<number, PlacedChange[]>();
        for (const c of t.changes) at.set(c.at, [...(at.get(c.at) ?? []), c]);
        const go = (e: React.MouseEvent<HTMLDivElement>) => {
          const r = e.currentTarget.getBoundingClientRect();
          const x = e.clientX - r.left;
          const off = (k: number) => Math.abs((share(k) / 100) * r.width - x);
          // A tick is thin: take the nearest one within a finger's width
          const near = [...at.keys()].sort((a, b) => off(a) - off(b))[0];
          const hit = near !== undefined && off(near) < 9 ? (at.get(near) as PlacedChange[]) : null;
          if (hit) onStep(hit[(hit.findIndex((c) => c.key === current) + 1) % hit.length].key);
          else map.onGo(from + Math.floor((x / Math.max(1, r.width)) * n));
        };
        return (
          <div key={t.fileId} className="flex items-center gap-2">
            <span className={`${gutter} truncate text-stone-300`}>{many ? t.label : ""}</span>
            <div
              role="img"
              aria-label={`${t.label}: ${t.changes.length} change${t.changes.length === 1 ? "" : "s"}${
                at.size ? `, at ${[...new Set(t.changes.map((c) => placeOf(c).toLowerCase()))].slice(0, 12).join(", ")}` : ""
              }`}
              onClick={go}
              className="relative h-5 min-w-0 flex-1 cursor-pointer"
            >
              {map.window && (
                <span
                  className="absolute inset-y-0 rounded-[5px] bg-white/[0.11] transition-[left,width] duration-200 ease-out motion-reduce:transition-none"
                  style={{ left: `${((map.window[0] - from) / n) * 100}%`, width: `max(8px, ${(map.window[1] / n) * 100}%)` }}
                />
              )}
              <span className="absolute inset-x-0 bottom-[2px] h-px bg-white/20" />
              {[...at].map(([k, list]) => {
                const gone = list.filter((c) => c.kind === "erased").length;
                const on = list.some((c) => c.key === current);
                return (
                  <span
                    key={k}
                    className={`absolute bottom-[2px] flex w-[5px] -translate-x-1/2 flex-col overflow-hidden rounded-t-[2px] ${on ? "shadow-[0_0_0_2px_#f3efe6]" : ""}`}
                    style={{ left: `${share(k)}%`, height: Math.min(16, 5 + 3 * list.length) }}
                  >
                    {gone > 0 && <span className="w-full bg-[#f87171]" style={{ flex: gone }} />}
                    {list.length > gone && <span className="w-full bg-[#4ade80]" style={{ flex: list.length - gone }} />}
                  </span>
                );
              })}
            </div>
            <span className={`${end} text-right`}>{many ? t.changes.length || "" : ""}</span>
          </div>
        );
      })}
      <div className="flex gap-2" aria-hidden>
        <span className={gutter} />
        <span className="relative h-3.5 min-w-0 flex-1">
          {numbers.map((at) => (
            <span key={at} className={`absolute top-0.5 leading-none ${at === from ? "" : "-translate-x-1/2"}`} style={{ left: at === from ? 0 : `${share(at)}%` }}>
              {map.nameOf(at)}
            </span>
          ))}
        </span>
        <span className={end} />
      </div>
    </div>
  );
}

export function HistoryStrip({
  stops,
  at,
  since,
  changes,
  current,
  parts,
  map,
  movements,
  movement,
  listOpen,
  onStop,
  onStep,
  onMovement,
  onList,
  onClose,
}: {
  stops: HistoryStop[];
  /** The date on show */
  at: string;
  /** Set while everything since the last look is lit */
  since: string | null;
  changes: PlacedChange[];
  current: string | null;
  /** Name the part in each change */
  parts: boolean;
  map: HistoryMap;
  /** Movements with changes, when there are several */
  movements: { n: number; label: string; count: number }[];
  movement: number;
  listOpen: boolean;
  onStop: (stamp: string) => void;
  onStep: (key: string) => void;
  onMovement: (n: number) => void;
  onList: () => void;
  onClose: () => void;
}) {
  const i = changes.findIndex((c) => c.key === current);
  const now = changes[i];
  const stop = stops.find((s) => s.stamp === at);
  const n = tally(changes);
  const step = (by: number) => {
    const to = changes[i < 0 ? (by > 0 ? 0 : changes.length - 1) : (i + by + changes.length) % changes.length];
    if (to) onStep(to.key);
  };
  const before = since ? stops.filter((s) => stampTime(s.stamp) <= stampTime(since)).length - 1 : null;
  return (
    <div role="group" aria-label="History" className="min-w-0 text-[13px] text-stone-300">
      <div className="flex items-center gap-1 pl-3.5 pr-1">
        <p role="status" className="min-w-0 flex-1 truncate leading-9 max-sm:py-1 max-sm:leading-tight max-sm:[&>*]:block max-sm:[&>*]:truncate max-sm:[&>*:last-child]:text-xs">
          {now ? (
            <>
              <span className="font-medium tabular-nums text-[#f3efe6]">
                {placeOf(now)}
                {parts ? `, ${now.part}` : ""}
              </span>
              <span className="sm:pl-2.5">{sentence(describe(now))}</span>
            </>
          ) : (
            <>
              <span className="font-medium tabular-nums text-[#f3efe6]">{since ? `Since ${shortDate(since)}` : stopName(stops, at)}</span>
              <span className="sm:pl-2.5">
                {changes.length ? <ChangeCount {...n} /> : <span className="text-stone-400">{stop?.first ? `First photo of ${stop.first}` : "No changes"}</span>}
              </span>
            </>
          )}
        </p>
        {changes.length > 0 && (
          <div className="flex shrink-0 items-center">
            <VIcon label="Previous change" onClick={() => step(-1)}>
              <ChevronLeft className="h-4 w-4" aria-hidden />
            </VIcon>
            <span className="min-w-11 text-center text-xs tabular-nums text-stone-400 max-sm:hidden">{now ? `${i + 1} of ${changes.length}` : changes.length}</span>
            <VIcon label="Next change" onClick={() => step(1)}>
              <ChevronRight className="h-4 w-4" aria-hidden />
            </VIcon>
          </div>
        )}
        <VIcon label={listOpen ? "Close the list" : "List of changes"} active={listOpen} aria-pressed={listOpen} onClick={onList}>
          <List className="h-4 w-4" aria-hidden />
        </VIcon>
        <VIcon label="Close history" hint="Back to the page as it is now" onClick={onClose}>
          <X className="h-4 w-4" aria-hidden />
        </VIcon>
      </div>
      {movements.length > 1 && (
        <div className="overflow-x-auto px-3 pb-1.5">
          <VSegmented
            label="Movement"
            value={String(movement)}
            options={movements.map((m) => ({ value: String(m.n), label: m.count ? `${m.label}  ${m.count}` : m.label, name: `Movement ${m.label}, ${m.count} changes` }))}
            onChange={(v) => onMovement(Number(v))}
          />
        </div>
      )}
      <ChangeMap map={map} current={current} onStep={onStep} />
      {stops.length > 0 && (
        <div className="pt-1.5">
          <DateLine stops={stops} at={at} since={before} onStop={onStop} />
        </div>
      )}
    </div>
  );
}

// ---- The list ----

export function ChangeList({
  changes,
  current,
  parts,
  heading,
  onStep,
}: {
  changes: PlacedChange[];
  current: string | null;
  parts: boolean;
  /** First line of the copied text */
  heading: string;
  onStep: (key: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(t);
  }, [copied]);
  const groups = useMemo(() => {
    const out: { part: string; list: PlacedChange[] }[] = [];
    for (const c of changes) {
      const g = out.find((x) => x.part === c.part);
      if (g) g.list.push(c);
      else out.push({ part: c.part, list: [c] });
    }
    return out;
  }, [changes]);
  const several = new Set(changes.map((c) => c.movement)).size > 1;
  const copy = async () => {
    const lines = groups.flatMap((g) => [
      ...(parts ? ["", g.part] : []),
      ...g.list.map((c) => `${several && c.bar !== null ? `Movement ${c.movement}, bar ${c.bar}` : placeOf(c)}: ${describe(c)}`),
    ]);
    try {
      await navigator.clipboard.writeText([heading, ...lines].join("\n"));
      setCopied(true);
    } catch {
      /* the browser doesn't let us: nothing to undo */
    }
  };
  if (!changes.length) return null;
  return (
    <div>
      {groups.map((g) => (
        <div key={g.part}>
          {parts && <h4 className="pb-0.5 pt-2 text-xs font-medium text-stone-200">{g.part}</h4>}
          <ul className="-mx-3">
            {g.list.map((c) => (
              <li key={c.key}>
                <button
                  type="button"
                  aria-current={c.key === current || undefined}
                  onClick={() => onStep(c.key)}
                  className={`flex min-h-8 w-full items-center gap-2.5 rounded-lg px-3 py-1 text-left text-[13px] transition-colors duration-150 cursor-pointer pointer-coarse:min-h-10 ${VFOCUS} ${
                    c.key === current ? "bg-white/[0.12] text-[#f3efe6]" : "text-stone-300 hover:bg-white/[0.06]"
                  }`}
                >
                  <ChangeDot kind={c.kind} />
                  <span className="w-[3.75rem] shrink-0 tabular-nums text-stone-400">{placeOf(c)}</span>
                  <span className="min-w-0 flex-1">{sentence(describe(c))}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <VButton size="sm" kind="soft" className="mt-2" onClick={() => void copy()}>
        {copied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
        {copied ? "Copied" : "Copy this list"}
      </VButton>
    </div>
  );
}

// ---- The panel ----

export interface PencilLayer {
  layerId: number;
  title: string;
  /** What was recognised in it, if this reader can change how it is shown */
  signs: LayerSigns | null;
}
export interface PhotoPart {
  fileId: number;
  label: string;
  /** Date of its last photo */
  last: string;
}

export function HistoryPanel({
  stops,
  at,
  news,
  since,
  list,
  layers,
  others,
  signedIn,
  saving,
  comparing,
  onStop,
  onNews,
  onPrintSigns,
  onAdd,
  onOpenPart,
  onCompare,
}: {
  stops: HistoryStop[];
  /** The date on show, if any */
  at: string | null;
  /** How much has changed since the last look */
  news: { added: number; erased: number; changed: number } | null;
  since: string | null;
  /** The changes on show */
  list: React.ReactNode;
  /** Pencil layers of the open part */
  layers: PencilLayer[];
  others: PhotoPart[];
  signedIn: boolean;
  saving: boolean;
  comparing: boolean;
  onStop: (stamp: string | null) => void;
  onNews: () => void;
  onPrintSigns: (layerId: number, print: boolean) => void;
  onAdd: () => void;
  onOpenPart: (fileId: number) => void;
  onCompare: () => void;
}) {
  const row = (on: boolean) =>
    `flex min-h-10 w-full flex-wrap items-center justify-between gap-x-3 rounded-xl px-3 py-2 text-left text-xs transition-colors duration-150 cursor-pointer ${VFOCUS} ${
      on ? "bg-white/[0.12] text-[#f3efe6]" : "text-stone-300 hover:bg-white/[0.06]"
    }`;
  return (
    <div className="space-y-6">
      {stops.length === 0 ? (
        <p className="text-[13px] leading-relaxed text-stone-400">
          Photograph a marked page of this part, or write on it here. Every change is kept under its date, so you can always see what is new and go back.
        </p>
      ) : (
        <ul className="-mx-3">
          {news && (
            <li>
              <button type="button" aria-pressed={since !== null} onClick={onNews} className={row(since !== null)}>
                <span className="text-[13px] font-medium">Since you last looked</span>
                <ChangeCount {...news} />
              </button>
              {since !== null && <div className="px-3 pb-3 pt-1">{list}</div>}
            </li>
          )}
          {[...stops].reverse().map((s) => {
            const on = since === null && at === s.stamp;
            return (
              <li key={s.stamp}>
                <button type="button" aria-pressed={on} onClick={() => onStop(on ? null : s.stamp)} className={row(on)}>
                  <span className="inline-flex items-center gap-2 text-[13px] font-medium tabular-nums">
                    {stopName(stops, s.stamp)}
                    <span className="inline-flex items-center gap-1 text-stone-400">
                      {s.photo && <Camera className="h-3.5 w-3.5" aria-label="From a photo" />}
                      {s.app && <PenLine className="h-3.5 w-3.5" aria-label="Written in the app" />}
                    </span>
                  </span>
                  {s.added + s.erased + s.changed > 0 ? (
                    <ChangeCount added={s.added} erased={s.erased} changed={s.changed} />
                  ) : (
                    <span className="text-stone-400">{s.first ? `First photo of ${s.first}` : "No changes"}</span>
                  )}
                </button>
                {on && <div className="px-3 pb-3 pt-1">{list}</div>}
              </li>
            );
          })}
        </ul>
      )}

      {layers.some((l) => l.signs) && (
        <div className="space-y-4">
          {layers.map(
            (l) =>
              l.signs && (
                <div key={l.layerId} className="space-y-1.5">
                  {layers.length > 1 && <div className="text-xs text-stone-400">{l.title}</div>}
                  <SignSwitch label={`Signs of ${l.title}`} as={l.signs.as} disabled={saving} onChange={(print) => onPrintSigns(l.layerId, print)} />
                  <p className="text-xs leading-relaxed text-stone-400">{l.signs.found} found. To correct one, press Annotate and select it.</p>
                </div>
              )
          )}
        </div>
      )}

      <div>
        <VButton kind="primary" size="lg" className="w-full" onClick={onAdd}>
          <Camera className="h-4 w-4" aria-hidden />
          Add a photo
        </VButton>
        <p className="mt-2.5 text-xs leading-relaxed text-stone-400">
          {signedIn
            ? "The marks go to your account, and only you see them unless you share the layer. The photo itself isn't kept."
            : "Sign in before adding a photo, or its marks are lost when you close the score."}
        </p>
      </div>

      {(others.length > 0 || !comparing) && (
        <section>
          {others.length > 0 && (
            <>
              <h3 className="text-[13px] font-medium text-stone-200">Other parts</h3>
              <ul className="-mx-3 mt-1">
                {others.map((p) => (
                  <li key={p.fileId}>
                    <button
                      type="button"
                      onClick={() => onOpenPart(p.fileId)}
                      className={`flex h-10 w-full items-center gap-3 rounded-xl px-3 text-left text-[13px] text-stone-200 transition-colors duration-150 hover:bg-white/[0.07] cursor-pointer ${VFOCUS}`}
                    >
                      <span className="min-w-0 flex-1 truncate">{p.label}</span>
                      <span className="shrink-0 text-xs tabular-nums text-stone-400">{shortDate(p.last)}</span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-stone-400" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {!comparing && (
            <VButton kind="soft" className="mt-2 w-full" onClick={onCompare}>
              <Rows3 className="h-4 w-4" aria-hidden />
              Compare parts bar by bar
            </VButton>
          )}
        </section>
      )}
    </div>
  );
}

// ---- The same photo twice ----

export interface KnownPhoto {
  stamp: string;
  fileId: number;
  part: string;
  pages: number[];
  /** A newer photo of the same page has been added since */
  outdated: boolean;
}

export function SamePhotoAsk({
  known,
  fresh,
  here,
  onOpen,
  onAgain,
  onFresh,
  onCancel,
}: {
  known: KnownPhoto[];
  /** Photos in the same choice that are new */
  fresh: number;
  /** They belong to the open part */
  here: boolean;
  onOpen: () => void;
  /** Null where they can't be read again */
  onAgain: (() => void) | null;
  onFresh: () => void;
  onCancel: () => void;
}) {
  const first = known[0];
  const one = known.length === 1 && fresh === 0;
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => ref.current?.querySelector<HTMLButtonElement>("[data-choices] button")?.focus(), []);
  const when = new Date(stampTime(first.stamp));
  const pages = [...new Set(known.flatMap((k) => k.pages))].sort((a, b) => a - b);
  return (
    <div
      className="opus-viewer-fade absolute inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        onCancel();
      }}
    >
      <div
        ref={ref}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="same-title"
        aria-describedby="same-text"
        className={`relative w-full max-w-md rounded-3xl p-6 text-sm text-stone-300 ${FLOAT}`}
      >
        <VIcon label="Cancel" onClick={onCancel} className="absolute right-3 top-3">
          <X className="h-4 w-4" aria-hidden />
        </VIcon>
        <h2 id="same-title" className="pr-10 font-serif text-xl leading-tight text-[#f3efe6]">
          {one ? "You already added this photo" : fresh ? `You already added ${known.length} of these ${known.length + fresh} photos` : "You already added these photos"}
        </h2>
        <p id="same-text" className="mt-2 leading-relaxed">
          {one
            ? `It was taken on ${shortDate(first.stamp)} at ${when.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })} and is in ${first.part}, page ${pages.join(", ")}.`
            : `${known.length === 1 ? "It is" : "They are"} in ${[...new Set(known.map((k) => k.part))].join(" and ")}, page${pages.length > 1 ? "s" : ""} ${pages.join(", ")}.`}
          {here && onAgain && ` Reading ${known.length === 1 ? "it" : "them"} again replaces the marks ${known.length === 1 ? "it" : "they"} brought, and your corrections to those are lost.`}
          {here && !onAgain && " A newer photo of the same page has been added since, so reading it again isn't possible."}
        </p>
        <div data-choices="" className="mt-6 flex flex-wrap items-center gap-2">
          {fresh > 0 && (
            <VButton kind="primary" onClick={onFresh}>
              Add only the new {fresh === 1 ? "one" : `${fresh}`}
            </VButton>
          )}
          <VButton kind="soft" onClick={onOpen}>
            {here ? "Open the existing version" : `Open ${first.part}`}
          </VButton>
          {onAgain && (
            <VButton kind="soft" onClick={onAgain}>
              Read {known.length === 1 ? "it" : "them"} again
            </VButton>
          )}
        </div>
      </div>
    </div>
  );
}
