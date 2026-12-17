"use client";

/**
 * The parts the score viewer is built from: rail, panels, capsules, switches.
 *
 * Two rules keep it calm. Parchment marks where you are (the open panel, the
 * chosen option); gold marks what is in your hand or what moves the music
 * (the current tool, the playing bar, the main action). Nothing has both a
 * border and a shadow: what floats over the page has a shadow, what sits in
 * the frame has neither.
 */

import { useId } from "react";
import { Check, X } from "lucide-react";

export const VFOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af6a]/80";

/** Sits in the frame around the page */
export const CAPSULE = "rounded-full bg-[#1c1915]";
/** Floats over the page */
export const FLOAT = "bg-[#1c1915] shadow-[0_16px_44px_-10px_rgba(0,0,0,0.85)]";
/** Sunken track: segmented controls, fields */
export const WELL = "bg-black/40";

const QUIET = "text-stone-300 hover:bg-white/[0.07] hover:text-stone-50";

/** Round or square icon button, 36 px (44 px under a finger) */
export function VIcon({
  label,
  hint,
  onClick,
  children,
  active = false,
  disabled = false,
  tone = "quiet",
  round = true,
  className = "",
  ...rest
}: {
  label: string;
  /** Longer explanation for the tooltip */
  hint?: string;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  children: React.ReactNode;
  active?: boolean;
  disabled?: boolean;
  tone?: "quiet" | "danger";
  round?: boolean;
  className?: string;
} & Pick<React.AriaAttributes, "aria-expanded" | "aria-haspopup" | "aria-pressed">) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={hint ?? label}
      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center transition-colors duration-150 cursor-pointer disabled:cursor-default disabled:opacity-30 disabled:hover:bg-transparent pointer-coarse:h-10 pointer-coarse:w-10 ${
        round ? "rounded-full" : "rounded-xl"
      } ${VFOCUS} ${
        active ? "bg-[#f3efe6] text-[#161411]" : tone === "danger" ? "text-rose-300 hover:bg-rose-500/15 hover:text-rose-200" : QUIET
      } ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export function VButton({
  children,
  onClick,
  kind = "quiet",
  size = "md",
  disabled = false,
  active,
  title,
  type = "button",
  className = "",
  ...rest
}: {
  children: React.ReactNode;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  kind?: "primary" | "soft" | "quiet" | "danger";
  size?: "sm" | "md" | "lg";
  disabled?: boolean;
  active?: boolean;
  title?: string;
  type?: "button" | "submit";
  className?: string;
} & Pick<React.AriaAttributes, "aria-expanded" | "aria-label" | "aria-haspopup">) {
  const tone =
    kind === "primary"
      ? "bg-[#d4af6a] font-semibold text-[#161411] hover:bg-[#e3c27d]"
      : active
        ? "bg-[#f3efe6] text-[#161411]"
        : kind === "soft"
          ? "bg-white/[0.07] text-stone-100 hover:bg-white/[0.12]"
          : kind === "danger"
            ? "text-rose-300 hover:bg-rose-500/15"
            : QUIET;
  const box = size === "sm" ? "h-8 px-3 text-xs" : size === "lg" ? "h-11 px-5 text-sm" : "h-9 px-3.5 text-[13px]";
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-pressed={active}
      className={`inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full font-medium transition-colors duration-150 cursor-pointer disabled:cursor-default disabled:opacity-40 ${box} ${tone} ${VFOCUS} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export interface VOption<T extends string> {
  value: T;
  label: React.ReactNode;
  /** Spoken and shown on hover when the label is a drawing */
  name?: string;
}

/** One of a few: the chosen one is a parchment pill in a sunken track */
export function VSegmented<T extends string>({
  value,
  options,
  onChange,
  label,
  grow = false,
  disabled = false,
  className = "",
}: {
  value: T;
  options: readonly VOption<T>[];
  onChange: (v: T) => void;
  label: string;
  grow?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={`${grow ? "flex" : "inline-flex"} shrink-0 items-center rounded-full p-[3px] ${WELL} ${className}`}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={o.name}
            title={o.name}
            disabled={disabled}
            onClick={() => onChange(o.value)}
            className={`inline-flex h-[30px] items-center justify-center whitespace-nowrap rounded-full px-3 text-xs font-medium tabular-nums transition-colors duration-150 cursor-pointer disabled:cursor-default disabled:opacity-50 pointer-coarse:h-9 ${
              grow ? "min-w-0 flex-1" : ""
            } ${VFOCUS} ${on ? "bg-[#f3efe6] text-[#161411]" : "text-stone-400 hover:text-stone-100"}`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function VSwitch({
  label,
  hint,
  checked,
  onChange,
}: {
  label: React.ReactNode;
  hint?: React.ReactNode;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="min-w-0" id={id}>
        <span className="block text-[13px] text-stone-200">{label}</span>
        {hint && <span className="mt-0.5 block text-xs leading-relaxed text-stone-400">{hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={id}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-10 shrink-0 items-center rounded-full transition-colors duration-150 cursor-pointer ${VFOCUS} ${
          checked ? "bg-[#d4af6a]" : "bg-white/15"
        }`}
      >
        <span
          className={`inline-block h-[18px] w-[18px] rounded-full transition-transform duration-150 motion-reduce:transition-none ${
            checked ? "translate-x-[19px] bg-[#161411]" : "translate-x-[3px] bg-stone-200"
          }`}
        />
      </button>
    </div>
  );
}

export function VSlider({
  label,
  min,
  max,
  step,
  value,
  display,
  onChange,
}: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  display: string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between text-[13px] text-stone-300">
        {label}
        <span className="tabular-nums text-stone-100">{display}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="opus-range mt-1 w-full"
        style={{ ["--fill" as string]: `${((value - min) / (max - min)) * 100}%` }}
      />
    </label>
  );
}

/** − value + */
export function VStepper({
  label,
  value,
  onDown,
  onUp,
  downLabel,
  upLabel,
  downDisabled = false,
  width = "w-9",
}: {
  label?: React.ReactNode;
  value: React.ReactNode;
  onDown: () => void;
  onUp: () => void;
  downLabel: string;
  upLabel: string;
  downDisabled?: boolean;
  width?: string;
}) {
  const btn = `inline-flex h-[30px] w-[30px] items-center justify-center rounded-full text-base leading-none text-stone-300 hover:bg-white/10 hover:text-stone-50 cursor-pointer disabled:cursor-default disabled:opacity-30 disabled:hover:bg-transparent pointer-coarse:h-9 pointer-coarse:w-9 ${VFOCUS}`;
  return (
    <span className="inline-flex shrink-0 items-center gap-2">
      {label && <span className="text-xs text-stone-400">{label}</span>}
      <span className={`inline-flex items-center rounded-full p-[3px] ${WELL}`}>
        <button type="button" aria-label={downLabel} title={downLabel} disabled={downDisabled} onClick={onDown} className={btn}>
          −
        </button>
        <span className={`${width} text-center text-xs font-medium tabular-nums text-stone-100`}>{value}</span>
        <button type="button" aria-label={upLabel} title={upLabel} onClick={onUp} className={btn}>
          +
        </button>
      </span>
    </span>
  );
}

/** A row of fine ticks that fills up, like the scale on an instrument */
export function VMeter({ value, className = "", label }: { value: number; className?: string; label?: string }) {
  const ticks = "repeating-linear-gradient(to right, #000 0 2px, transparent 2px 5px)";
  return (
    <span
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={`relative block h-[7px] overflow-hidden ${className}`}
      style={{ WebkitMaskImage: ticks, maskImage: ticks }}
    >
      <span className="absolute inset-0 bg-white/20" />
      <span
        className="absolute inset-y-0 left-0 bg-[#d4af6a]"
        style={{ width: `${Math.min(1, Math.max(0, value)) * 100}%` }}
      />
    </span>
  );
}

/** Where a panel lives: beside the rail, or a sheet above the tab bar on phones */
export function VPanel({
  title,
  meta,
  onClose,
  children,
  flush = false,
}: {
  title: string;
  meta?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  /** The content brings its own side padding */
  flush?: boolean;
}) {
  return (
    <>
      <button
        type="button"
        tabIndex={-1}
        aria-label={`Close ${title}`}
        onClick={onClose}
        className="absolute inset-0 z-[34] cursor-default bg-black/55 sm:hidden"
      />
      <aside
        aria-label={title}
        className="opus-viewer-panel z-[35] flex shrink-0 flex-col overflow-hidden bg-[#1c1915] text-stone-300 max-sm:absolute max-sm:inset-x-0 max-sm:bottom-0 max-sm:max-h-[72%] max-sm:rounded-t-3xl sm:mb-3 sm:w-[320px] sm:rounded-3xl sm:max-lg:absolute sm:max-lg:inset-y-0 sm:max-lg:left-0 sm:max-lg:shadow-[0_16px_44px_-10px_rgba(0,0,0,0.85)]"
      >
        <header className="flex shrink-0 items-center gap-3 pb-2 pl-5 pr-3 pt-3">
          <h2 className="min-w-0 flex-1 truncate font-serif text-xl text-[#f3efe6]">{title}</h2>
          {meta && <span className="shrink-0 text-xs tabular-nums text-stone-400">{meta}</span>}
          <VIcon label={`Close ${title}`} onClick={onClose}>
            <X className="h-4 w-4" aria-hidden />
          </VIcon>
        </header>
        <div className={`min-h-0 flex-1 overflow-y-auto pb-5 ${flush ? "" : "px-5"}`}>{children}</div>
      </aside>
    </>
  );
}

/** Small drop-down surface for menus */
export function VMenu({
  children,
  className = "",
  role = "menu",
  label,
}: {
  children: React.ReactNode;
  className?: string;
  role?: "menu" | "dialog";
  label?: string;
}) {
  return (
    <div
      role={role}
      aria-label={label}
      className={`opus-viewer-menu absolute top-full z-50 mt-2 max-w-[calc(100vw-16px)] rounded-2xl p-1.5 text-left ${FLOAT} ${className}`}
    >
      {children}
    </div>
  );
}

export function VMenuRow({
  children,
  onClick,
  icon,
  hint,
  checked,
  className = "",
}: {
  children: React.ReactNode;
  onClick: () => void;
  icon?: React.ReactNode;
  hint?: React.ReactNode;
  /** Set for rows that are one of a choice or switch something on */
  checked?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      role={checked === undefined ? "menuitem" : "menuitemcheckbox"}
      aria-checked={checked}
      onClick={onClick}
      className={`flex h-10 w-full items-center gap-3 rounded-xl px-3 text-left text-[13px] text-stone-200 transition-colors duration-150 hover:bg-white/[0.07] hover:text-stone-50 cursor-pointer ${VFOCUS} ${className}`}
    >
      {icon && <span className="flex w-4 shrink-0 justify-center text-stone-400">{icon}</span>}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {hint && <span className="shrink-0 text-xs tabular-nums text-stone-400">{hint}</span>}
      {checked && <Check className="h-4 w-4 shrink-0 text-[#d4af6a]" aria-hidden />}
    </button>
  );
}

export const VRule = () => <div className="mx-3 my-1.5 h-px bg-white/[0.08]" role="separator" />;
export const VSep = () => <span className="mx-1 h-5 w-px shrink-0 bg-white/10" aria-hidden />;

export function VKey({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="mx-px inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[5px] bg-white/10 px-1 font-sans text-[11px] text-stone-200">
      {children}
    </kbd>
  );
}

/** Working bar over the bottom of the page: options of the tool in hand, or a task in progress */
export function VFloatBar({
  children,
  label,
  className = "",
}: {
  children: React.ReactNode;
  label: string;
  className?: string;
}) {
  return (
    <div
      role="toolbar"
      aria-label={label}
      className={`opus-viewer-bar pointer-events-auto max-w-full rounded-[22px] p-1.5 text-[13px] text-stone-300 ${FLOAT} ${className}`}
    >
      {children}
    </div>
  );
}
