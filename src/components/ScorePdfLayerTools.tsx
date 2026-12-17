"use client";

import { Pipette } from "lucide-react";
import { VButton, VFloatBar, VFOCUS, VSegmented } from "@/components/ScoreViewerUi";
import { stampTime, type LayerSigns, type PhotoVersion } from "@/lib/pencil-history";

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

export function InkPicker({ value, onChange, label }: { value: string | null; onChange: (c: string | null) => void; label: string }) {
  const own = value !== null && !LAYER_INKS.some((i) => i.color === value);
  const ring = (on: boolean) =>
    on ? "shadow-[0_0_0_2px_#1c1915,0_0_0_4px_#f3efe6]" : "shadow-[0_0_0_1.5px_rgba(255,255,255,0.28)] hover:shadow-[0_0_0_2px_rgba(255,255,255,0.6)]";
  const cell = `inline-flex h-8 w-[25px] items-center justify-center rounded-full cursor-pointer pointer-coarse:h-9 pointer-coarse:w-[30px] ${VFOCUS}`;
  return (
    <div role="group" aria-label={label} className="-ml-2.5 flex flex-wrap items-center">
      <button
        type="button"
        aria-pressed={value === null}
        onClick={() => onChange(null)}
        className={`mr-0.5 h-7 rounded-full px-2.5 text-xs font-medium transition-colors duration-150 cursor-pointer ${VFOCUS} ${
          value === null ? "bg-white/[0.12] text-[#f3efe6]" : "text-stone-400 hover:text-stone-100"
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
          className={cell}
        >
          <span className={`h-[18px] w-[18px] rounded-full transition-shadow duration-150 ${ring(value === i.color)}`} style={{ backgroundColor: i.color }} />
        </button>
      ))}
      <label title="Another colour" className={`${cell} relative focus-within:ring-2 focus-within:ring-[#d4af6a]/80`}>
        <span
          className={`inline-flex h-[18px] w-[18px] items-center justify-center rounded-full ${ring(own)}`}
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

/** Recognised bowings and slurs as they were written, or as printed signs. The same switch wherever pencil is listed */
export function SignSwitch({
  as,
  label,
  disabled,
  onChange,
}: {
  as: LayerSigns["as"];
  label: string;
  disabled?: boolean;
  onChange: (print: boolean) => void;
}) {
  return (
    <VSegmented<LayerSigns["as"]>
      label={label}
      value={as}
      disabled={disabled}
      options={[
        { value: "pencil", label: "Pencil" },
        { value: "printed", label: "Printed signs" },
      ]}
      onChange={(v) => v !== as && onChange(v === "printed")}
    />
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
      {label && <div className="text-xs text-stone-400">{label}</div>}
      <ul className="-mx-3 mt-0.5 max-h-60 overflow-y-auto">
        {versions.map((v) => (
          <li key={v.stamp}>
            <button
              type="button"
              aria-pressed={open === v.stamp}
              onClick={() => onOpen(open === v.stamp ? null : v)}
              className={`flex min-h-10 w-full flex-wrap items-center justify-between gap-x-3 rounded-xl px-3 py-2 text-left text-xs transition-colors duration-150 cursor-pointer ${VFOCUS} ${
                open === v.stamp ? "bg-white/[0.12] text-[#f3efe6]" : "text-stone-300 hover:bg-white/[0.06]"
              }`}
            >
              <span className="text-[13px] font-medium">{shortDate(v.stamp)}</span>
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
    <VFloatBar label="Photo version" className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
      <span role="status" className="inline-flex flex-wrap items-center gap-x-3 pl-3.5">
        <span className="font-medium text-stone-100">
          {latest ? `Changes on ${shortDate(version.stamp)}` : `The page on ${shortDate(version.stamp)}`}
        </span>
        {here.first ? <span className="text-stone-400">First photo</span> : <ChangeCount added={here.added} erased={here.erased} />}
      </span>
      <VButton size="sm" kind="soft" onClick={onClose}>
        {latest ? "Hide changes" : "Back to now"}
      </VButton>
    </VFloatBar>
  );
}
