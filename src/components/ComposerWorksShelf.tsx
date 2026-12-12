"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Drama,
  Mic2,
  Music4,
  Piano,
  Users,
  type LucideIcon,
} from "lucide-react";

type ShelfWork = {
  id: number;
  slug: string | null;
  title: string;
  nickname: string | null;
  catalog_display: string | null;
  genre: string;
  year_composed: number | null;
};

function genreIcon(genre: string): LucideIcon {
  const g = genre.toLowerCase();
  if (g.includes("opera") || g.includes("stage") || g.includes("ballet")) return Drama;
  if (g.includes("vocal") || g.includes("song") || g.includes("choral") || g.includes("lied")) return Mic2;
  if (g.includes("chamber") || g.includes("quartet") || g.includes("trio")) return Users;
  if (g.includes("keyboard") || g.includes("piano") || g.includes("solo")) return Piano;
  return Music4;
}

function relativeYears(year: number | null, anchor: number | null) {
  if (!year || !anchor) return null;
  const d = year - anchor;
  if (d === 0) return "Same year";
  const n = Math.abs(d);
  return `${n} yr${n === 1 ? "" : "s"} ${d < 0 ? "earlier" : "later"}`;
}

/**
 * "More by this composer" as a life timeline plus a scrollable shelf. Hovering
 * a card lights its point on the timeline (and vice versa), so the reader can
 * see where this work sits in the composer's life.
 */
export function ComposerWorksShelf({
  composer,
  currentTitle,
  currentYear,
  works,
}: {
  composer: { name: string; slug: string; birth_year: number | null; death_year: number | null };
  currentTitle: string;
  currentYear: number | null;
  works: ShelfWork[];
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const [edges, setEdges] = useState({ start: true, end: false });
  const onTrackScroll = () => {
    const t = trackRef.current;
    if (!t) return;
    setEdges({
      start: t.scrollLeft < 8,
      end: t.scrollLeft + t.clientWidth >= t.scrollWidth - 8,
    });
  };
  useEffect(() => {
    onTrackScroll();
    window.addEventListener("resize", onTrackScroll);
    return () => window.removeEventListener("resize", onTrackScroll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const trackRef = useRef<HTMLDivElement>(null);

  const sorted = [...works].sort(
    (a, b) => (a.year_composed ?? 9999) - (b.year_composed ?? 9999)
  );
  const years = [currentYear, ...sorted.map((w) => w.year_composed)].filter(
    (y): y is number => typeof y === "number"
  );
  const start = composer.birth_year ?? (years.length ? Math.min(...years) - 5 : null);
  const end = composer.death_year ?? (years.length ? Math.max(...years) + 5 : null);
  const span = start !== null && end !== null && end > start ? end - start : null;
  const pos = (y: number | null) =>
    y !== null && span && start !== null ? Math.min(100, Math.max(0, ((y - start) / span) * 100)) : null;

  const scrollBy = (dir: 1 | -1) =>
    trackRef.current?.scrollBy({ left: dir * trackRef.current.clientWidth * 0.8, behavior: "smooth" });

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#9a7432] dark:text-[#d4af6a]">
            In {composer.name.split(" ").slice(-1)[0]}&rsquo;s life
          </p>
          <h2 className="mt-1 font-serif text-xl font-bold text-stone-900 dark:text-[#f3efe6]">
            More works by {composer.name}
          </h2>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => scrollBy(-1)}
            aria-label="Scroll left"
            className="hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-full border border-stone-200 dark:border-stone-800 text-stone-500 hover:text-stone-900 dark:hover:text-stone-100 hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => scrollBy(1)}
            aria-label="Scroll right"
            className="hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-full border border-stone-200 dark:border-stone-800 text-stone-500 hover:text-stone-900 dark:hover:text-stone-100 hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-colors cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <Link
            href={`/composers/${composer.slug}`}
            className="group inline-flex items-center gap-1 text-xs font-medium text-[#9a7432] dark:text-[#d4af6a] pl-1"
          >
            Full catalog
            <ArrowRight className="w-3 h-3 transition-transform duration-300 group-hover:translate-x-0.5" />
          </Link>
        </div>
      </div>

      {/* Life timeline */}
      {span && start !== null && end !== null && (
        <div className="relative px-1 pt-7 pb-6">
          <div className="relative h-px bg-gradient-to-r from-stone-300/40 via-stone-300 to-stone-300/40 dark:from-stone-700/30 dark:via-stone-700 dark:to-stone-700/30">
            {sorted.map((w) => {
              const left = pos(w.year_composed);
              if (left === null) return null;
              const active = hovered === w.id;
              return (
                <span
                  key={w.id}
                  onMouseEnter={() => setHovered(w.id)}
                  onMouseLeave={() => setHovered(null)}
                  className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2"
                  style={{ left: `${left}%` }}
                >
                  <span
                    className={`block rounded-full transition-all duration-300 ${
                      active
                        ? "h-3 w-3 bg-[#d4af6a] ring-4 ring-[#d4af6a]/20"
                        : "h-2 w-2 bg-stone-400 dark:bg-stone-500"
                    }`}
                  />
                  <span
                    className={`absolute left-1/2 -translate-x-1/2 top-4 whitespace-nowrap font-mono text-[10px] transition-opacity duration-200 ${
                      active ? "opacity-100 text-[#9a7432] dark:text-[#d4af6a]" : "opacity-0"
                    }`}
                  >
                    {w.year_composed}
                  </span>
                </span>
              );
            })}
            {pos(currentYear) !== null && (
              <span
                className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${pos(currentYear)}%` }}
                title={currentTitle}
              >
                <span className="absolute left-1/2 -translate-x-1/2 -top-6 whitespace-nowrap rounded-full bg-[#d4af6a] px-2 py-0.5 text-[10px] font-semibold text-[#11100e]">
                  This work · {currentYear}
                </span>
                <span className="block h-3.5 w-3.5 rounded-full border-2 border-[#d4af6a] bg-white dark:bg-[#11100e]" />
              </span>
            )}
          </div>
          <div className="mt-3 flex justify-between font-mono text-[10px] text-stone-400 dark:text-stone-500">
            <span>{start}</span>
            <span>{end}</span>
          </div>
        </div>
      )}

      {/* Shelf */}
      <div className="relative -mx-4 sm:mx-0">
        <div
          ref={trackRef}
          onScroll={onTrackScroll}
          style={{
            // soft fade on whichever side has more cards, instead of a hard cut
            WebkitMaskImage: `linear-gradient(to right, ${edges.start ? "#000" : "transparent"} 0, #000 ${
              edges.start ? "0" : "6%"
            }, #000 ${edges.end ? "100%" : "88%"}, ${edges.end ? "#000" : "transparent"} 100%)`,
            maskImage: `linear-gradient(to right, ${edges.start ? "#000" : "transparent"} 0, #000 ${
              edges.start ? "0" : "6%"
            }, #000 ${edges.end ? "100%" : "88%"}, ${edges.end ? "#000" : "transparent"} 100%)`,
          }}
          className="flex gap-3.5 overflow-x-auto snap-x snap-mandatory scroll-px-4 px-4 sm:px-0 sm:scroll-px-0 pt-1.5 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {sorted.map((w) => {
            const Icon = genreIcon(w.genre);
            const rel = relativeYears(w.year_composed, currentYear);
            const active = hovered === w.id;
            return (
              <Link
                key={w.id}
                href={`/works/${w.slug || w.id}`}
                onMouseEnter={() => setHovered(w.id)}
                onMouseLeave={() => setHovered(null)}
                onFocus={() => setHovered(w.id)}
                onBlur={() => setHovered(null)}
                className={`opus-lift group snap-start shrink-0 w-[15.5rem] flex flex-col rounded-2xl border bg-white dark:bg-[#191714] p-4 transition-colors ${
                  active
                    ? "border-[#9a7432]/70 dark:border-[#d4af6a]/60"
                    : "border-stone-200/90 dark:border-stone-800/90"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/80 dark:border-stone-800 px-2 py-0.5 text-[10.5px] font-medium text-stone-600 dark:text-stone-300">
                    <Icon className="w-3 h-3 text-[#9a7432] dark:text-[#d4af6a]" />
                    {w.genre}
                  </span>
                  {w.year_composed && (
                    <span className="font-mono text-[11px] text-stone-400 dark:text-stone-500">
                      {w.year_composed}
                    </span>
                  )}
                </div>
                <h3 className="mt-3 font-serif text-[15px] font-semibold leading-snug text-stone-900 dark:text-[#f3efe6] group-hover:text-[#9a7432] dark:group-hover:text-[#d4af6a] transition-colors line-clamp-2">
                  {w.title}
                </h3>
                {w.nickname && (
                  <p className="mt-0.5 text-xs italic text-[#9a7432] dark:text-[#d4af6a] truncate">
                    &ldquo;{w.nickname}&rdquo;
                  </p>
                )}
                <div className="mt-auto pt-4 flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-mono text-stone-500 dark:text-stone-400 truncate">
                    {w.catalog_display ?? ""}
                  </span>
                  {rel && (
                    <span className="shrink-0 text-stone-400 dark:text-stone-500">{rel}</span>
                  )}
                </div>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}
