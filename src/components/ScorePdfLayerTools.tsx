"use client";

import { Pipette } from "lucide-react";
import { stampTime, type PhotoVersion } from "@/lib/pencil-history";

/** One colour for a whole layer, and the photo history of a pencilled one. */

/** Changes since the last photo. Kept out of the layer colours below so they can't be mistaken for one. */
export const ADDED = "#15803d";
export const ERASED = "#dc2626";

export const LAYER_INKS: { color: string; name: string }[] = [
  { color: "#1c1917", name: "Black" },
  { color: "#1d4ed8", name: "Blue" },
  { color: "#6d28d9", name: "Violet" },
  { color: "#0e7490", name: "Teal" },
  { color: "#be185d", name: "Magenta" },
  { color: "#b45f06", name: "Ochre" },
];

export const isInk = (c: unknown): c is string => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c);

const STORE = "opus_layer_inks_v1";

/** Colours picked on this device for layers that belong to someone else */
export function loadOwnInks(): Record<string, string> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(STORE) ?? "{}") as Record<string, unknown>;
    return Object.fromEntries(Object.entries(raw).filter((e): e is [string, string] => isInk(e[1])));
  } catch {
    return {};
  }
}
export function storeOwnInks(inks: Record<string, string>) {
  try {
    window.localStorage.setItem(STORE, JSON.stringify(inks));
  } catch {
    /* storage full or blocked: the colour still applies for this visit */
  }
}

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af6a]/70";

export function InkPicker({ value, onChange, label }: { value: string | null; onChange: (c: string | null) => void; label: string }) {
  const own = value !== null && !LAYER_INKS.some((i) => i.color === value);
  const ring = (on: boolean) => (on ? "ring-2 ring-[#d4af6a]" : "ring-1 ring-stone-600 hover:ring-stone-400");
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center">
      <button
        type="button"
        aria-pressed={value === null}
        onClick={() => onChange(null)}
        className={`h-7 rounded-md px-1 mr-0.5 text-[11px] cursor-pointer ${FOCUS} ${
          value === null ? "bg-[#d4af6a]/20 text-[#e3c27d]" : "text-stone-400 hover:text-stone-100"
        }`}
      >
        As written
      </button>
      {LAYER_INKS.map((i) => (
        <button
          key={i.color}
          type="button"
          aria-label={i.name}
          aria-pressed={value === i.color}
          title={i.name}
          onClick={() => onChange(i.color)}
          className={`h-8 w-8 sm:h-7 sm:w-[26px] inline-flex items-center justify-center rounded-md cursor-pointer ${FOCUS}`}
        >
          <span className={`h-4 w-4 rounded-full ${ring(value === i.color)}`} style={{ backgroundColor: i.color }} />
        </button>
      ))}
      <label title="Another colour" className="relative h-8 w-8 sm:h-7 sm:w-[26px] inline-flex items-center justify-center rounded-md cursor-pointer focus-within:ring-2 focus-within:ring-[#d4af6a]/70">
        <span
          className={`h-4 w-4 inline-flex items-center justify-center rounded-full ${ring(own)}`}
          style={own ? { backgroundColor: value } : undefined}
        >
          {!own && <Pipette className="h-2.5 w-2.5 text-stone-300" aria-hidden />}
        </span>
        <input
          type="color"
          aria-label="Another colour"
          value={value ?? "#1d4ed8"}
          onChange={(e) => onChange(e.target.value)}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </label>
    </div>
  );
}

export const shortDate = (stamp: string) => {
  const d = new Date(stampTime(stamp));
  return d.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }),
  });
};

const pageList = (p: number[]) => `page${p.length > 1 ? "s" : ""} ${[...p].sort((a, b) => a - b).join(", ")}`;

/** "6 added, 2 erased", with the colours they have on the page */
export function ChangeCount({ added, erased }: { added: number; erased: number }) {
  if (added + erased === 0) return <span>No changes</span>;
  return (
    <span className="inline-flex items-center gap-2.5 tabular-nums">
      {added > 0 && (
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: "#4ade80" }} aria-hidden />
          {added} added
        </span>
      )}
      {erased > 0 && (
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full border border-dashed border-[#f87171]" aria-hidden />
          {erased} erased
        </span>
      )}
    </span>
  );
}

export function PhotoHistory({
  label = "Photos",
  versions,
  open,
  onOpen,
}: {
  label?: string | null;
  /** Newest first */
  versions: PhotoVersion[];
  /** Stamp of the version on the page */
  open: string | null;
  onOpen: (version: PhotoVersion | null) => void;
}) {
  return (
    <div>
      {label && <div className="text-[11px] text-stone-400">{label}</div>}
      <ul className="-mx-1.5 mt-0.5 max-h-40 overflow-y-auto">
        {versions.map((v) => (
          <li key={v.stamp}>
            <button
              type="button"
              aria-pressed={open === v.stamp}
              onClick={() => onOpen(open === v.stamp ? null : v)}
              className={`flex w-full flex-wrap items-baseline justify-between gap-x-3 rounded-md px-1.5 py-1.5 text-left text-[11px] cursor-pointer ${FOCUS} ${
                open === v.stamp ? "bg-[#d4af6a]/20 text-[#e3c27d]" : "text-stone-300 hover:bg-white/[0.06]"
              }`}
            >
              <span className="font-medium">{shortDate(v.stamp)}</span>
              {v.changedPages.length > 0 ? (
                <ChangeCount added={v.added} erased={v.erased} />
              ) : (
                <span className="text-stone-400">First photo of {pageList(v.firstPages)}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Over the score while a photo version is on it */
export function VersionPill({
  version,
  latest,
  here,
  onClose,
}: {
  version: PhotoVersion;
  latest: boolean;
  /** What changed on the open page */
  here: { added: number; erased: number; first: boolean };
  onClose: () => void;
}) {
  return (
    <div
      role="status"
      className="pointer-events-auto inline-flex max-w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-full border border-stone-700 bg-[#1c1915]/95 py-1 pl-3.5 pr-1 text-xs text-stone-200 shadow-xl"
    >
      <span>{latest ? `Changes on ${shortDate(version.stamp)}` : `The page on ${shortDate(version.stamp)}`}</span>
      {here.first ? (
        <span className="text-stone-400">First photo</span>
      ) : (
        <ChangeCount added={here.added} erased={here.erased} />
      )}
      <button
        type="button"
        onClick={onClose}
        className={`h-8 sm:h-7 rounded-full px-3 text-[#e3c27d] hover:bg-white/[0.06] cursor-pointer ${FOCUS}`}
      >
        {latest ? "Hide changes" : "Back to now"}
      </button>
    </div>
  );
}
