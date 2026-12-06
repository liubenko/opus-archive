"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Cake, Calendar, Flame, Search, Sparkles } from "lucide-react";
import { ComposerAvatar } from "@/components/ComposerAvatar";
import { ERA_ORDER, getEraStyle } from "@/lib/constants";
import type { CalendarComposerEntry } from "./TodayInClassicalCard";

interface CalendarEvent {
  key: string;
  composer: CalendarComposerEntry;
  kind: "birth" | "death";
  month: number; // 1-12
  day: number; // 1-31
  year: number;
}

const MONTHS = [
  { num: 1, short: "Jan", long: "January" },
  { num: 2, short: "Feb", long: "February" },
  { num: 3, short: "Mar", long: "March" },
  { num: 4, short: "Apr", long: "April" },
  { num: 5, short: "May", long: "May" },
  { num: 6, short: "Jun", long: "June" },
  { num: 7, short: "Jul", long: "July" },
  { num: 8, short: "Aug", long: "August" },
  { num: 9, short: "Sep", long: "September" },
  { num: 10, short: "Oct", long: "October" },
  { num: 11, short: "Nov", long: "November" },
  { num: 12, short: "Dec", long: "December" },
];

function parseIso(iso: string | null): { y: number; m: number; d: number } | null {
  if (!iso) return null;
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
}

export function ComposerCalendarClient({
  composers,
}: {
  composers: CalendarComposerEntry[];
}) {
  const now = new Date();
  const todayMonth = now.getMonth() + 1;
  const todayDay = now.getDate();
  const currentYear = now.getFullYear();

  const [selectedMonth, setSelectedMonth] = useState<number>(todayMonth);
  const [kindFilter, setKindFilter] = useState<"all" | "birth" | "death">("all");
  const [eraFilter, setEraFilter] = useState<string>("All");
  const [search, setSearch] = useState("");

  const allEvents = useMemo<CalendarEvent[]>(() => {
    const out: CalendarEvent[] = [];
    for (const c of composers) {
      const b = parseIso(c.birth_date);
      if (b) {
        out.push({
          key: `b-${c.id}`,
          composer: c,
          kind: "birth",
          month: b.m,
          day: b.d,
          year: b.y,
        });
      }
      const d = parseIso(c.death_date);
      if (d) {
        out.push({
          key: `d-${c.id}`,
          composer: c,
          kind: "death",
          month: d.m,
          day: d.d,
          year: d.y,
        });
      }
    }
    return out;
  }, [composers]);

  const todayEvents = useMemo(
    () =>
      allEvents
        .filter((e) => e.month === todayMonth && e.day === todayDay)
        .sort((a, b) =>
          a.kind !== b.kind
            ? a.kind === "birth"
              ? -1
              : 1
            : a.year - b.year
        ),
    [allEvents, todayMonth, todayDay]
  );

  // Filter events (if user typed a search query, search across ALL 12 months!)
  const q = search.trim().toLowerCase();
  const filteredEvents = useMemo(() => {
    return allEvents.filter((e) => {
      if (kindFilter !== "all" && e.kind !== kindFilter) return false;
      if (eraFilter !== "All" && e.composer.era !== eraFilter) return false;
      if (q) {
        const hay = `${e.composer.name} ${e.composer.nationality} ${e.year}`.toLowerCase();
        return hay.includes(q);
      }
      return e.month === selectedMonth;
    });
  }, [allEvents, kindFilter, eraFilter, q, selectedMonth]);

  // Month counts respecting kind + era filters
  const monthCounts = useMemo(() => {
    const counts: Record<number, number> = {};
    for (const e of allEvents) {
      if (kindFilter !== "all" && e.kind !== kindFilter) continue;
      if (eraFilter !== "All" && e.composer.era !== eraFilter) continue;
      counts[e.month] = (counts[e.month] ?? 0) + 1;
    }
    return counts;
  }, [allEvents, kindFilter, eraFilter]);

  // Group filtered events by (month, day)
  const groupedDays = useMemo(() => {
    const map = new Map<string, { month: number; day: number; items: CalendarEvent[] }>();
    for (const e of filteredEvents) {
      const k = `${String(e.month).padStart(2, "0")}-${String(e.day).padStart(2, "0")}`;
      const existing = map.get(k);
      if (existing) existing.items.push(e);
      else map.set(k, { month: e.month, day: e.day, items: [e] });
    }
    const sorted = Array.from(map.values()).sort(
      (a, b) => a.month - b.month || a.day - b.day
    );
    for (const g of sorted) {
      g.items.sort((a, b) =>
        a.kind !== b.kind ? (a.kind === "birth" ? -1 : 1) : a.year - b.year
      );
    }
    return sorted;
  }, [filteredEvents]);

  const monthObj = MONTHS[selectedMonth - 1];
  const todayMonthLong = MONTHS[todayMonth - 1].long;

  return (
    <div className="space-y-8">
      {/* Today Spotlight Banner */}
      <section className="rounded-3xl bg-gradient-to-br from-amber-50/90 via-[#fdfbf7] to-white dark:from-[#221c12] dark:via-[#191714] dark:to-[#171512] border border-amber-200/80 dark:border-amber-900/60 p-6 sm:p-8 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-[#9a7432] dark:text-[#d4af6a]">
              <Sparkles className="w-3.5 h-3.5" />
              Today in Classical History · {todayMonthLong} {todayDay}
            </span>
            <h2 className="font-serif text-xl sm:text-2xl font-bold text-stone-900 dark:text-[#f3efe6]">
              {todayEvents.length > 0
                ? `${todayEvents.length} Composer ${todayEvents.length === 1 ? "Milestone" : "Milestones"} Today`
                : `No exact composer dates recorded for ${todayMonthLong} ${todayDay}`}
            </h2>
          </div>

          {selectedMonth !== todayMonth && (
            <button
              type="button"
              onClick={() => {
                setSelectedMonth(todayMonth);
                setSearch("");
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 cursor-pointer"
            >
              <Calendar className="w-3.5 h-3.5" />
              Jump to Today
            </button>
          )}
        </div>

        {todayEvents.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {todayEvents.map((ev) => {
              const yearsAgo = currentYear - ev.year;
              const eraStyle = getEraStyle(ev.composer.era);
              return (
                <Link
                  key={ev.key}
                  href={`/composers/${ev.composer.slug}`}
                  className="p-4 rounded-2xl bg-white dark:bg-[#191714] border border-stone-200/90 dark:border-stone-800 hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-colors flex items-center gap-3.5 group"
                >
                  <ComposerAvatar
                    name={ev.composer.name}
                    avatarUrl={ev.composer.avatar_url}
                    era={ev.composer.era}
                    size="md"
                  />
                  <div className="min-w-0 space-y-1">
                    <span
                      className={`inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                        ev.kind === "birth"
                          ? "bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800/70 text-[#8a6526] dark:text-[#e3c27d]"
                          : "bg-stone-100 dark:bg-stone-800 border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300"
                      }`}
                    >
                      {ev.kind === "birth" ? (
                        <Cake className="w-2.5 h-2.5" />
                      ) : (
                        <Flame className="w-2.5 h-2.5" />
                      )}
                      {ev.kind === "birth" ? "Birthday" : "Memorial"} · {ev.year}
                    </span>
                    <p className="font-serif font-bold text-sm text-stone-900 dark:text-[#f3efe6] group-hover:text-[#9a7432] dark:group-hover:text-[#d4af6a] truncate">
                      {ev.composer.name}
                    </p>
                    <p className="text-[11px] text-stone-500 dark:text-stone-400 flex items-center gap-1.5">
                      <span className={`w-1.5 h-1.5 rounded-full ${eraStyle.color}`} />
                      {ev.composer.era} · {yearsAgo} years ago
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {/* 12-Month Tabs */}
      <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-12 gap-1.5">
        {MONTHS.map((m) => {
          const isSelected = !q && selectedMonth === m.num;
          const isCurrentMonth = m.num === todayMonth;
          return (
            <button
              key={m.num}
              type="button"
              onClick={() => {
                setSelectedMonth(m.num);
                setSearch("");
              }}
              className={`px-2 py-2.5 rounded-xl border text-center transition-colors cursor-pointer ${
                isSelected
                  ? "bg-[#1a1816] dark:bg-[#d4af6a] border-[#1a1816] dark:border-[#d4af6a] text-white dark:text-[#11100e]"
                  : "bg-white dark:bg-[#191714] border-stone-200/90 dark:border-stone-800 text-stone-700 dark:text-stone-300 hover:border-[#9a7432] dark:hover:border-[#d4af6a]"
              }`}
            >
              <span className="text-xs font-semibold block">
                {m.short}
                {isCurrentMonth && !isSelected && (
                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#9a7432] dark:bg-[#d4af6a] ml-1 align-middle" />
                )}
              </span>
              <span
                className={`font-mono text-[10px] ${
                  isSelected
                    ? "text-stone-300 dark:text-[#11100e]/75"
                    : "text-stone-400 dark:text-stone-500"
                }`}
              >
                {monthCounts[m.num] ?? 0}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filter Bar */}
      <div className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200/90 dark:border-stone-800/90 p-4 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search composer across all 12 months (e.g. Schubert, Bach, 1756)..."
            className="w-full pl-10 pr-4 py-2 text-sm rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-stone-900 dark:text-stone-100 focus:outline-none focus:border-[#9a7432] dark:focus:border-[#d4af6a]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-stone-200 dark:border-stone-800 bg-[#faf8f4] dark:bg-[#141210] p-0.5 text-xs">
            {(
              [
                { id: "all", label: "All Dates" },
                { id: "birth", label: "Birthdays" },
                { id: "death", label: "Memorials" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setKindFilter(opt.id)}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                  kindFilter === opt.id
                    ? "bg-white dark:bg-[#23201c] text-stone-900 dark:text-[#f3efe6] shadow-xs"
                    : "text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            value={eraFilter}
            onChange={(e) => setEraFilter(e.target.value)}
            aria-label="Filter by era"
            className="px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-xs font-medium text-stone-700 dark:text-stone-200"
          >
            <option value="All">All Eras</option>
            {ERA_ORDER.map((era) => (
              <option key={era} value={era}>
                {era}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Day-by-Day Chronological Feed */}
      <div className="space-y-4">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-serif text-2xl font-bold text-stone-900 dark:text-[#f3efe6]">
            {q ? `Search Results for "${search.trim()}"` : monthObj.long}
          </h2>
          <span className="text-xs font-mono text-stone-500 dark:text-stone-400">
            {filteredEvents.length} {filteredEvents.length === 1 ? "date" : "dates"}
          </span>
        </div>

        {groupedDays.length === 0 ? (
          <div className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200 dark:border-stone-800 p-10 text-center text-sm text-stone-500 dark:text-stone-400">
            No composer birthdays or memorial dates match your current filter.
          </div>
        ) : (
          <div className="space-y-3">
            {groupedDays.map(({ month, day, items }) => {
              const isToday = month === todayMonth && day === todayDay;
              const mName = MONTHS[month - 1].long;
              return (
                <div
                  key={`${month}-${day}`}
                  className={`rounded-2xl border overflow-hidden ${
                    isToday
                      ? "bg-amber-50/40 dark:bg-amber-950/20 border-amber-300 dark:border-amber-700/80"
                      : "bg-white dark:bg-[#191714] border-stone-200/90 dark:border-stone-800/90"
                  }`}
                >
                  <div className="px-5 py-2.5 border-b border-stone-100 dark:border-stone-800/80 flex items-center justify-between gap-2 bg-[#faf8f4]/70 dark:bg-[#141210]/70">
                    <span className="font-serif font-bold text-sm text-stone-900 dark:text-[#f3efe6]">
                      {mName} {day}
                    </span>
                    {isToday && (
                      <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e]">
                        Today
                      </span>
                    )}
                  </div>

                  <div className="divide-y divide-stone-100 dark:divide-stone-800/80">
                    {items.map((ev) => {
                      const yearsAgo = currentYear - ev.year;
                      const isRoundMilestone =
                        yearsAgo > 0 && yearsAgo % 25 === 0;
                      const eraStyle = getEraStyle(ev.composer.era);
                      return (
                        <Link
                          key={ev.key}
                          href={`/composers/${ev.composer.slug}`}
                          className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#faf8f4]/70 dark:hover:bg-[#221f1b]/60 transition-colors group"
                        >
                          <div className="flex items-center gap-3.5 min-w-0">
                            <ComposerAvatar
                              name={ev.composer.name}
                              avatarUrl={ev.composer.avatar_url}
                              era={ev.composer.era}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-serif font-semibold text-base text-stone-900 dark:text-[#f3efe6] group-hover:text-[#9a7432] dark:group-hover:text-[#d4af6a] transition-colors">
                                  {ev.composer.name}
                                </span>
                                <span
                                  className={`inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                                    ev.kind === "birth"
                                      ? "bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800/70 text-[#8a6526] dark:text-[#e3c27d]"
                                      : "bg-stone-100 dark:bg-stone-800 border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300"
                                  }`}
                                >
                                  {ev.kind === "birth" ? (
                                    <Cake className="w-2.5 h-2.5" />
                                  ) : (
                                    <Flame className="w-2.5 h-2.5" />
                                  )}
                                  {ev.kind === "birth" ? "Born" : "Died"} {ev.year}
                                </span>
                                {isRoundMilestone && (
                                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70">
                                    {yearsAgo}th Anniversary
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-stone-500 dark:text-stone-400 flex items-center gap-1.5 mt-0.5">
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${eraStyle.color}`}
                                />
                                {ev.composer.era} · {ev.composer.nationality}
                              </p>
                            </div>
                          </div>

                          <div className="text-xs font-mono text-stone-400 dark:text-stone-500 shrink-0 pl-12 sm:pl-0">
                            {MONTHS[month - 1].short} {day}, {ev.year}
                            {yearsAgo > 0 ? ` · ${yearsAgo} yrs ago` : ""}
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
