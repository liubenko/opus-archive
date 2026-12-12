"use client";

import { ArrowDown } from "lucide-react";

type RibbonMovement = {
  id: number;
  movement_number: number;
  label: string | null;
  title: string;
  duration_seconds: number | null;
  key_signature: string | null;
};

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];

function fmt(sec: number) {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * Hero "structure ribbon": the work's movements as proportional, clickable
 * segments. A compact invitation into the Movements & Sections section.
 */
export function WorkMovementRibbon({ movements }: { movements: RibbonMovement[] }) {
  const top = movements
    .filter((m) => m.title)
    .sort((a, b) => a.movement_number - b.movement_number);
  if (top.length < 2) return null;

  const timed = top.every((m) => (m.duration_seconds ?? 0) > 0);
  const total = timed ? top.reduce((sum, m) => sum + (m.duration_seconds ?? 0), 0) : 0;

  const jump = (id: number) => {
    const row = document.getElementById(`movement-row-${id}`);
    const target = row ?? document.getElementById("movements");
    if (!target) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: row ? "center" : "start" });
    if (row) {
      row.classList.remove("opus-row-flash");
      void row.offsetWidth;
      row.classList.add("opus-row-flash");
      window.setTimeout(() => row.classList.remove("opus-row-flash"), 1700);
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <p className="min-w-0 truncate text-[10px] font-semibold uppercase tracking-[0.12em] text-stone-400 dark:text-stone-500">
          Structure
          <span className="ml-2 normal-case tracking-normal font-medium text-stone-500 dark:text-stone-400">
            {top.length} movements{total > 0 ? ` · ${fmt(total)}` : ""}
          </span>
        </p>
        <a
          href="#movements"
          className="group inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-medium text-[#9a7432] dark:text-[#d4af6a]"
        >
          Explore<span className="hidden sm:inline">&nbsp;movements</span>
          <ArrowDown className="w-3 h-3 transition-transform duration-300 group-hover:translate-y-0.5" />
        </a>
      </div>

      <ol className="flex gap-1.5">
        {top.map((m, i) => {
          const numeral = m.label?.replace(/\.$/, "") || ROMAN[m.movement_number - 1] || String(m.movement_number);
          const grow = timed ? (m.duration_seconds ?? 0) / total : 1 / top.length;
          return (
            <li
              key={m.id}
              style={{ flexGrow: grow, flexBasis: 0, animationDelay: `${120 + i * 90}ms` }}
              className="opus-ribbon-seg min-w-[3.25rem]"
            >
              <button
                type="button"
                onClick={() => jump(m.id)}
                title={`${numeral}. ${m.title}${m.duration_seconds ? ` · ${fmt(m.duration_seconds)}` : ""}`}
                className="group relative w-full h-14 rounded-xl overflow-hidden text-left border border-[#d4af6a]/25 bg-gradient-to-b from-[#d4af6a]/[0.16] to-[#d4af6a]/[0.05] hover:from-[#d4af6a]/[0.28] hover:to-[#d4af6a]/[0.10] hover:border-[#d4af6a]/60 transition-colors duration-300 cursor-pointer"
              >
                <span className="absolute inset-x-0 bottom-0 h-0.5 bg-[#d4af6a]/0 group-hover:bg-[#d4af6a]/80 transition-colors duration-300" />
                <span className="flex h-full flex-col justify-center px-3 min-w-0">
                  <span className="flex items-baseline gap-2 min-w-0">
                    <span className="font-serif text-sm font-bold text-[#9a7432] dark:text-[#d4af6a] shrink-0">
                      {numeral}
                    </span>
                    <span className="hidden sm:block truncate text-[13px] font-medium text-stone-800 dark:text-stone-100">
                      {m.title}
                    </span>
                  </span>
                  <span className="mt-0.5 font-mono text-[10.5px] text-stone-500 dark:text-stone-400 truncate">
                    {m.duration_seconds ? fmt(m.duration_seconds) : m.key_signature ?? ""}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
