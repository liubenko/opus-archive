"use client";

import { Pipette } from "lucide-react";
import { VFOCUS, VSegmented } from "@/components/ScoreViewerUi";
import { stampTime, type LayerSigns } from "@/lib/pencil-history";

/** One colour for a whole layer, pencil or print for its signs, and the words and colours of a change. */

/** The trace of something that is gone */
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

/** The colours of a change off the page: new is green, gone is a red outline, changed is both */
export function ChangeDot({ kind }: { kind: "added" | "erased" | "changed" }) {
  return (
    <span
      className={`h-2 w-2 shrink-0 rounded-full ${kind === "erased" ? "border border-dashed border-[#f87171]" : "bg-[#4ade80]"} ${
        kind === "changed" ? "shadow-[0_0_0_1.5px_#1c1915,0_0_0_2.5px_#f87171]" : ""
      }`}
      aria-hidden
    />
  );
}

/** "6 new, 2 changed, 1 gone", with the colours they have on the page */
export function ChangeCount({ added, erased, changed = 0 }: { added: number; erased: number; changed?: number }) {
  if (added + erased + changed === 0) return <span>No changes</span>;
  return (
    <span className="inline-flex items-center gap-2.5 tabular-nums">
      {(
        [
          ["added", added, "new"],
          ["changed", changed, "changed"],
          ["erased", erased, "gone"],
        ] as const
      ).map(([kind, n, word]) =>
        n > 0 ? (
          <span key={kind} className="inline-flex items-center gap-1.5">
            <ChangeDot kind={kind} />
            {n} {word}
          </span>
        ) : null
      )}
    </span>
  );
}
