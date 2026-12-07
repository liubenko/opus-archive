"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Cake,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Flame,
  LayoutGrid,
  List,
  Search,
  Shuffle,
  Sparkles,
  X,
} from "lucide-react";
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

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function parseIso(iso: string | null): { y: number; m: number; d: number } | null {
  if (!iso) return null;
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
}

function getDaysInMonth(year: number, month1Based: number): number {
  return new Date(year, month1Based, 0).getDate();
}

/** Returns 0 for Monday .. 6 for Sunday */
function getFirstWeekdayMondayBased(year: number, month1Based: number): number {
  const jsDay = new Date(year, month1Based - 1, 1).getDay(); // 0=Sun..6=Sat
  return (jsDay + 6) % 7;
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

  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [selectedMonth, setSelectedMonth] = useState<number>(todayMonth);
  const [selectedDay, setSelectedDay] = useState<number>(todayDay);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [kindFilter, setKindFilter] = useState<"all" | "birth" | "death">("all");
  const [anniversariesOnly, setAnniversariesOnly] = useState(false);
  const [eraFilter, setEraFilter] = useState<string>("All");
  const [search, setSearch] = useState("");

  const yearOptions = useMemo(
    () => Array.from({ length: 11 }, (_, i) => currentYear + i),
    [currentYear]
  );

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

  // Apply kind + era + round anniversary (multiple of 25 yrs) filters across all 12 months
  const scopedEvents = useMemo(() => {
    return allEvents.filter((e) => {
      if (kindFilter !== "all" && e.kind !== kindFilter) return false;
      if (eraFilter !== "All" && e.composer.era !== eraFilter) return false;
      if (anniversariesOnly) {
        const diff = selectedYear - e.year;
        if (diff <= 0 || diff % 25 !== 0) return false;
      }
      return true;
    });
  }, [allEvents, kindFilter, eraFilter, anniversariesOnly, selectedYear]);

  const totalAnniversariesCount = useMemo(() => {
    return allEvents.filter((e) => {
      if (kindFilter !== "all" && e.kind !== kindFilter) return false;
      if (eraFilter !== "All" && e.composer.era !== eraFilter) return false;
      const diff = selectedYear - e.year;
      return diff > 0 && diff % 25 === 0;
    }).length;
  }, [allEvents, kindFilter, eraFilter, selectedYear]);

  // Map "MM-DD" -> sorted events
  const eventsByDayKey = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const e of scopedEvents) {
      const k = `${e.month}-${e.day}`;
      const list = map.get(k);
      if (list) list.push(e);
      else map.set(k, [e]);
    }
    for (const list of map.values()) {
      list.sort((a, b) =>
        a.kind !== b.kind ? (a.kind === "birth" ? -1 : 1) : a.year - b.year
      );
    }
    return map;
  }, [scopedEvents]);

  // Search results across all 12 months
  const q = search.trim().toLowerCase();
  const searchMatches = useMemo(() => {
    if (!q) return [];
    return scopedEvents
      .filter((e) => {
        const hay = `${e.composer.name} ${e.composer.nationality} ${e.year} ${MONTHS[e.month - 1].long} ${e.day}`.toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => a.month - b.month || a.day - b.day || a.year - b.year);
  }, [scopedEvents, q]);

  const daysInMonth = getDaysInMonth(selectedYear, selectedMonth);
  const firstWeekday = getFirstWeekdayMondayBased(selectedYear, selectedMonth);
  const clampedSelectedDay = Math.min(selectedDay, daysInMonth);
  const selectedDayEvents =
    eventsByDayKey.get(`${selectedMonth}-${clampedSelectedDay}`) ?? [];

  const monthEventsList = useMemo(() => {
    const days: { day: number; items: CalendarEvent[] }[] = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const items = eventsByDayKey.get(`${selectedMonth}-${d}`);
      if (items && items.length > 0) days.push({ day: d, items });
    }
    return days;
  }, [eventsByDayKey, selectedMonth, daysInMonth]);

  const monthTotalCount = monthEventsList.reduce(
    (sum, g) => sum + g.items.length,
    0
  );

  function goToMonth(nextMonth: number, dayToPick = 1) {
    let m = nextMonth;
    if (m < 1) m = 12;
    if (m > 12) m = 1;
    setSelectedMonth(m);
    const maxD = getDaysInMonth(selectedYear, m);
    setSelectedDay(Math.min(dayToPick, maxD));
  }

  function stepDay(delta: -1 | 1) {
    const dt = new Date(selectedYear, selectedMonth - 1, clampedSelectedDay + delta);
    setSelectedMonth(dt.getMonth() + 1);
    setSelectedDay(dt.getDate());
  }

  function jumpToToday() {
    setSelectedYear(currentYear);
    setSelectedMonth(todayMonth);
    setSelectedDay(todayDay);
    setSearch("");
  }

  function jumpToNextEvent() {
    for (let offset = 1; offset <= 366; offset++) {
      const dt = new Date(
        selectedYear,
        selectedMonth - 1,
        clampedSelectedDay + offset
      );
      const m = dt.getMonth() + 1;
      const d = dt.getDate();
      if ((eventsByDayKey.get(`${m}-${d}`)?.length ?? 0) > 0) {
        setSelectedMonth(m);
        setSelectedDay(d);
        return;
      }
    }
  }

  function jumpToRandomDay() {
    const populatedKeys = Array.from(eventsByDayKey.keys());
    if (populatedKeys.length === 0) return;
    const pick =
      populatedKeys[Math.floor(Math.random() * populatedKeys.length)];
    const [m, d] = pick.split("-").map(Number);
    setSelectedMonth(m);
    setSelectedDay(d);
    setSearch("");
  }

  const isViewingToday =
    selectedYear === currentYear &&
    selectedMonth === todayMonth &&
    clampedSelectedDay === todayDay;
  const monthObj = MONTHS[selectedMonth - 1];

  return (
    <div className="space-y-6">
      {/* Top Interactive Controls Bar */}
      <div className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200/90 dark:border-stone-800/90 p-3.5 sm:p-4 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 shadow-xs">
        {/* Search */}
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Find any composer's birthday or memorial date (e.g. Schubert, Bach, 1770)..."
            className="w-full pl-10 pr-8 py-2 text-sm rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-stone-900 dark:text-stone-100 focus:outline-none focus:border-[#9a7432] dark:focus:border-[#d4af6a]"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Filters & Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-stone-200 dark:border-stone-800 bg-[#faf8f4] dark:bg-[#141210] p-0.5 text-xs">
            {(
              [
                { id: "all", label: "All" },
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

          <div className="inline-flex items-center rounded-xl border border-stone-200 dark:border-stone-800 bg-[#faf8f4] dark:bg-[#141210] overflow-hidden">
            <button
              type="button"
              onClick={() => setAnniversariesOnly((v) => !v)}
              title={`Show only ${selectedYear} round milestone anniversaries (multiples of 25 years)`}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                anniversariesOnly
                  ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200"
                  : "text-stone-700 dark:text-stone-200 hover:text-[#9a7432] dark:hover:text-[#d4af6a]"
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>
                {selectedYear} Anniversaries
                <span className="ml-1 font-mono opacity-75">
                  ({totalAnniversariesCount})
                </span>
              </span>
            </button>
            <select
              value={selectedYear}
              onChange={(e) => {
                setSelectedYear(Number(e.target.value));
                setAnniversariesOnly(true);
              }}
              aria-label="Select anniversary year"
              title="Browse upcoming anniversary years"
              className="px-2 py-2 border-l border-stone-200 dark:border-stone-800 bg-transparent text-xs font-mono font-semibold text-stone-700 dark:text-stone-200 focus:outline-none cursor-pointer"
            >
              {yearOptions.map((yr) => (
                <option
                  key={yr}
                  value={yr}
                  className="bg-white dark:bg-[#191714] text-stone-900 dark:text-stone-100"
                >
                  {yr}
                </option>
              ))}
            </select>
          </div>

          <select
            value={eraFilter}
            onChange={(e) => setEraFilter(e.target.value)}
            aria-label="Filter by era"
            className="px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-xs font-medium text-stone-700 dark:text-stone-200 cursor-pointer"
          >
            <option value="All">All Eras</option>
            {ERA_ORDER.map((era) => (
              <option key={era} value={era}>
                {era}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={jumpToRandomDay}
            title="Jump to a random day in classical music history"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-800 bg-[#faf8f4] dark:bg-[#141210] text-xs font-medium text-stone-700 dark:text-stone-200 hover:border-[#9a7432] dark:hover:border-[#d4af6a] cursor-pointer transition-colors"
          >
            <Shuffle className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
            <span className="hidden sm:inline">Surprise Day</span>
          </button>

          <div className="inline-flex rounded-xl border border-stone-200 dark:border-stone-800 bg-[#faf8f4] dark:bg-[#141210] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              title="Visual Calendar Grid"
              className={`p-1.5 rounded-lg cursor-pointer transition-colors ${
                viewMode === "grid"
                  ? "bg-white dark:bg-[#23201c] text-stone-900 dark:text-[#f3efe6] shadow-xs"
                  : "text-stone-400 hover:text-stone-700"
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              title="Chronological List"
              className={`p-1.5 rounded-lg cursor-pointer transition-colors ${
                viewMode === "list"
                  ? "bg-white dark:bg-[#23201c] text-stone-900 dark:text-[#f3efe6] shadow-xs"
                  : "text-stone-400 hover:text-stone-700"
              }`}
            >
              <List className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Live Search Results Mode */}
      {q ? (
        <div className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200/90 dark:border-stone-800/90 overflow-hidden shadow-xs">
          <div className="px-5 py-3.5 border-b border-stone-100 dark:border-stone-800 flex items-center justify-between gap-2">
            <span className="text-sm font-serif font-bold text-stone-900 dark:text-[#f3efe6]">
              Matching Dates for &ldquo;{search.trim()}&rdquo; ({searchMatches.length})
            </span>
            <button
              type="button"
              onClick={() => setSearch("")}
              className="text-xs text-[#9a7432] dark:text-[#d4af6a] hover:underline cursor-pointer"
            >
              Back to Calendar
            </button>
          </div>
          {searchMatches.length === 0 ? (
            <p className="p-8 text-center text-sm text-stone-500">
              No composer dates match &ldquo;{search.trim()}&rdquo;.
            </p>
          ) : (
            <div className="divide-y divide-stone-100 dark:divide-stone-800/80">
              {searchMatches.slice(0, 40).map((ev) => (
                <div
                  key={ev.key}
                  className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-[#faf8f4] dark:hover:bg-[#221f1b] transition-colors"
                >
                  <Link
                    href={`/composers/${ev.composer.slug}`}
                    className="flex items-center gap-3 min-w-0 flex-1 group"
                  >
                    <ComposerAvatar
                      name={ev.composer.name}
                      avatarUrl={ev.composer.avatar_url}
                      era={ev.composer.era}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <p className="font-serif font-semibold text-sm text-stone-900 dark:text-[#f3efe6] group-hover:text-[#9a7432] dark:group-hover:text-[#d4af6a] truncate">
                        {ev.composer.name}
                      </p>
                      <p className="text-xs text-stone-500 dark:text-stone-400">
                        {ev.kind === "birth" ? "Born" : "Died"}{" "}
                        {MONTHS[ev.month - 1].long} {ev.day}, {ev.year} ·{" "}
                        {ev.composer.era}
                      </p>
                    </div>
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedMonth(ev.month);
                      setSelectedDay(ev.day);
                      setSearch("");
                    }}
                    className="px-2.5 py-1 rounded-lg border border-stone-200 dark:border-stone-700 text-[11px] font-medium text-stone-600 dark:text-stone-300 hover:border-[#9a7432] dark:hover:border-[#d4af6a] cursor-pointer shrink-0"
                  >
                    Show on Calendar
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* Main Interactive Calendar + Sticky Day Inspector */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT: Visual Calendar Card (8 cols) */}
          <div className="lg:col-span-8 bg-white dark:bg-[#191714] rounded-3xl border border-stone-200/90 dark:border-stone-800/90 overflow-hidden shadow-xs">
            {/* Month Header & Quick Navigation */}
            <div className="p-4 sm:p-5 border-b border-stone-200/80 dark:border-stone-800/80 space-y-3.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => goToMonth(selectedMonth - 1)}
                    aria-label="Previous month"
                    className="p-2 rounded-xl border border-stone-200 dark:border-stone-800 hover:border-[#9a7432] dark:hover:border-[#d4af6a] text-stone-600 dark:text-stone-300 cursor-pointer transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <div className="px-1">
                    <h2 className="font-serif text-xl sm:text-2xl font-bold text-stone-900 dark:text-[#f3efe6] leading-tight">
                      {monthObj.long} {selectedYear}
                    </h2>
                    <p className="text-[11px] text-stone-500 dark:text-stone-400">
                      {monthTotalCount} composer{" "}
                      {monthTotalCount === 1 ? "milestone" : "milestones"} across{" "}
                      {monthEventsList.length} days
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => goToMonth(selectedMonth + 1)}
                    aria-label="Next month"
                    className="p-2 rounded-xl border border-stone-200 dark:border-stone-800 hover:border-[#9a7432] dark:hover:border-[#d4af6a] text-stone-600 dark:text-stone-300 cursor-pointer transition-colors"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                {!isViewingToday && (
                  <button
                    type="button"
                    onClick={jumpToToday}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300/80 dark:border-amber-800/70 text-xs font-semibold text-[#8a6526] dark:text-[#e3c27d] hover:bg-amber-100/80 cursor-pointer transition-colors"
                  >
                    <CalendarIcon className="w-3.5 h-3.5" />
                    Today
                  </button>
                )}
              </div>

              {/* Clean Compact Month Scrubber */}
              <div className="flex items-center gap-1 overflow-x-auto pb-0.5 no-scrollbar">
                {MONTHS.map((m) => {
                  const active = m.num === selectedMonth;
                  const isCurrent = m.num === todayMonth;
                  const hasMonthEvents = scopedEvents.some(
                    (e) => e.month === m.num
                  );
                  return (
                    <button
                      key={m.num}
                      type="button"
                      onClick={() =>
                        goToMonth(m.num, m.num === todayMonth ? todayDay : 1)
                      }
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                        active
                          ? "bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] font-semibold shadow-xs"
                          : anniversariesOnly && !hasMonthEvents
                            ? "text-stone-400/50 dark:text-stone-600 hover:text-stone-600 dark:hover:text-stone-400"
                            : "text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-100 dark:hover:bg-stone-800/70"
                      }`}
                    >
                      {m.short}
                      {anniversariesOnly && hasMonthEvents && !active ? (
                        <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500 ml-1 align-middle" />
                      ) : isCurrent && !active ? (
                        <span className="inline-block w-1 h-1 rounded-full bg-[#9a7432] dark:bg-[#d4af6a] ml-1 align-middle" />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            {viewMode === "grid" ? (
              <div className="p-3 sm:p-4">
                {/* Weekday Header */}
                <div className="grid grid-cols-7 gap-1.5 mb-2">
                  {WEEKDAYS.map((wd) => (
                    <div
                      key={wd}
                      className="text-center text-[10px] font-semibold uppercase tracking-wider text-stone-400 dark:text-stone-500 py-1"
                    >
                      {wd}
                    </div>
                  ))}
                </div>

                {/* Calendar Day Cells */}
                <div className="grid grid-cols-7 gap-1.5">
                  {Array.from({ length: firstWeekday }).map((_, idx) => (
                    <div
                      key={`pad-${idx}`}
                      className="min-h-[68px] sm:min-h-[82px] rounded-xl bg-stone-50/40 dark:bg-[#141210]/40"
                    />
                  ))}

                  {Array.from({ length: daysInMonth }, (_, i) => i + 1).map(
                    (day) => {
                      const items =
                        eventsByDayKey.get(`${selectedMonth}-${day}`) ?? [];
                      const isToday =
                        selectedMonth === todayMonth && day === todayDay;
                      const isSelected = day === clampedSelectedDay;
                      const hasBirth = items.some((x) => x.kind === "birth");
                      const hasDeath = items.some((x) => x.kind === "death");

                      return (
                        <button
                          key={day}
                          type="button"
                          onClick={() => setSelectedDay(day)}
                          className={`min-h-[68px] sm:min-h-[82px] p-1.5 sm:p-2 rounded-xl border text-left flex flex-col justify-between transition-all cursor-pointer relative group ${
                            isSelected
                              ? "bg-amber-50/90 dark:bg-amber-950/45 border-[#9a7432] dark:border-[#d4af6a] ring-1 ring-[#9a7432]/40 dark:ring-[#d4af6a]/40 shadow-xs"
                              : isToday
                                ? "bg-amber-50/40 dark:bg-amber-950/20 border-amber-300/80 dark:border-amber-800/70 hover:border-[#9a7432]"
                                : items.length > 0
                                  ? "bg-[#faf8f4] dark:bg-[#141210] border-stone-200/80 dark:border-stone-800/80 hover:border-[#9a7432]/70 dark:hover:border-[#d4af6a]/70"
                                  : "bg-white dark:bg-[#191714] border-stone-100 dark:border-stone-800/50 opacity-55 hover:opacity-100"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 w-full">
                            <span
                              className={`text-xs font-mono font-semibold leading-none ${
                                isToday
                                  ? "px-1.5 py-0.5 rounded-md bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e]"
                                  : isSelected
                                    ? "text-[#8a6526] dark:text-[#e3c27d]"
                                    : "text-stone-700 dark:text-stone-300"
                              }`}
                            >
                              {day}
                            </span>

                            {items.length > 0 && (
                              <span className="flex items-center gap-0.5">
                                {hasBirth && (
                                  <span
                                    className="w-1.5 h-1.5 rounded-full bg-[#9a7432] dark:bg-[#d4af6a]"
                                    title="Birthday"
                                  />
                                )}
                                {hasDeath && (
                                  <span
                                    className="w-1.5 h-1.5 rounded-full bg-stone-400 dark:bg-stone-500"
                                    title="Memorial date"
                                  />
                                )}
                              </span>
                            )}
                          </div>

                          {/* Miniature Composer Portrait Stack */}
                          {items.length > 0 && (
                            <div className="flex items-center -space-x-1.5 mt-1 overflow-hidden">
                              {items.slice(0, 3).map((ev) => (
                                <div
                                  key={ev.key}
                                  className="w-5 h-5 sm:w-6 sm:h-6 rounded-full ring-1 ring-white dark:ring-[#191714] overflow-hidden shrink-0 bg-stone-200 dark:bg-stone-800 flex items-center justify-center text-[8px] font-serif font-bold text-stone-700 dark:text-stone-200"
                                  title={`${ev.composer.name} (${ev.kind === "birth" ? "Born" : "Died"} ${ev.year})`}
                                >
                                  {ev.composer.avatar_url ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                      src={ev.composer.avatar_url}
                                      alt={ev.composer.name}
                                      className="w-full h-full object-cover"
                                      loading="lazy"
                                    />
                                  ) : (
                                    ev.composer.name
                                      .split(" ")
                                      .map((p) => p[0])
                                      .slice(0, 2)
                                      .join("")
                                  )}
                                </div>
                              ))}
                              {items.length > 3 && (
                                <span className="pl-2 text-[9px] font-mono font-semibold text-stone-500 dark:text-stone-400">
                                  +{items.length - 3}
                                </span>
                              )}
                            </div>
                          )}
                        </button>
                      );
                    }
                  )}
                </div>

                {/* Legend */}
                <div className="mt-3 pt-3 border-t border-stone-100 dark:border-stone-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-500 dark:text-stone-400">
                  <div className="flex items-center gap-4">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-[#9a7432] dark:bg-[#d4af6a]" />
                      Birthday
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-stone-400 dark:bg-stone-500" />
                      Memorial Date
                    </span>
                  </div>
                  <span>Click any day to inspect composers</span>
                </div>
              </div>
            ) : (
              /* List View for Selected Month */
              <div className="divide-y divide-stone-100 dark:divide-stone-800/80 max-h-[620px] overflow-y-auto">
                {monthEventsList.length === 0 ? (
                  <p className="p-8 text-center text-sm text-stone-500">
                    No matching composer dates in {monthObj.long}.
                  </p>
                ) : (
                  monthEventsList.map(({ day, items }) => {
                    const isToday =
                      selectedMonth === todayMonth && day === todayDay;
                    const isSelected = day === clampedSelectedDay;
                    return (
                      <div
                        key={day}
                        onClick={() => setSelectedDay(day)}
                        className={`p-4 cursor-pointer transition-colors ${
                          isSelected
                            ? "bg-amber-50/50 dark:bg-amber-950/25"
                            : "hover:bg-[#faf8f4] dark:hover:bg-[#221f1b]/60"
                        }`}
                      >
                        <div className="flex items-center gap-2 mb-2">
                          <span className="font-serif font-bold text-sm text-stone-900 dark:text-[#f3efe6]">
                            {monthObj.short} {day}
                          </span>
                          {isToday && (
                            <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e]">
                              Today
                            </span>
                          )}
                        </div>
                        <div className="space-y-2">
                          {items.map((ev) => (
                            <Link
                              key={ev.key}
                              href={`/composers/${ev.composer.slug}`}
                              className="flex items-center justify-between gap-2 group"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <ComposerAvatar
                                  name={ev.composer.name}
                                  avatarUrl={ev.composer.avatar_url}
                                  era={ev.composer.era}
                                  size="sm"
                                />
                                <span className="font-serif font-semibold text-sm text-stone-900 dark:text-[#f3efe6] group-hover:text-[#9a7432] dark:group-hover:text-[#d4af6a] truncate">
                                  {ev.composer.name}
                                </span>
                              </div>
                              <span className="text-xs font-mono text-stone-500 dark:text-stone-400 shrink-0">
                                {ev.kind === "birth" ? "Born" : "Died"} {ev.year}
                              </span>
                            </Link>
                          ))}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>

          {/* RIGHT: Sticky Interactive Day Inspector (4 cols) */}
          <aside className="lg:col-span-4 lg:sticky lg:top-20 bg-white dark:bg-[#191714] rounded-3xl border border-stone-200/90 dark:border-stone-800/90 p-5 sm:p-6 space-y-5 shadow-xs">
            <div className="flex items-center justify-between gap-2 border-b border-stone-100 dark:border-stone-800 pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-widest text-[#9a7432] dark:text-[#d4af6a]">
                    {isViewingToday ? "Today in History" : "Selected Date"}
                  </span>
                  {isViewingToday && (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950 text-[#8a6526] dark:text-[#e3c27d]">
                      <Sparkles className="w-2.5 h-2.5" />
                      Live
                    </span>
                  )}
                </div>
                <h3 className="font-serif text-2xl font-bold text-stone-900 dark:text-[#f3efe6] mt-0.5">
                  {monthObj.long} {clampedSelectedDay}
                </h3>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => stepDay(-1)}
                  title="Previous day"
                  className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-800 text-stone-500 hover:border-[#9a7432] dark:hover:border-[#d4af6a] hover:text-stone-900 dark:hover:text-white cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => stepDay(1)}
                  title="Next day"
                  className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-800 text-stone-500 hover:border-[#9a7432] dark:hover:border-[#d4af6a] hover:text-stone-900 dark:hover:text-white cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {selectedDayEvents.length === 0 ? (
              <div className="py-8 text-center space-y-3">
                <p className="text-sm text-stone-500 dark:text-stone-400">
                  No cataloged composer birthdays or memorial dates on{" "}
                  <strong className="text-stone-800 dark:text-stone-200">
                    {monthObj.long} {clampedSelectedDay}
                  </strong>
                  .
                </p>
                <button
                  type="button"
                  onClick={jumpToNextEvent}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 cursor-pointer"
                >
                  Jump to Next Milestone
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {selectedDayEvents.map((ev) => {
                  const yearsAgo = selectedYear - ev.year;
                  const isRound = yearsAgo > 0 && yearsAgo % 25 === 0;
                  const eraStyle = getEraStyle(ev.composer.era);
                  return (
                    <Link
                      key={ev.key}
                      href={`/composers/${ev.composer.slug}`}
                      className={`block p-4 rounded-2xl border transition-all group space-y-2.5 ${
                        ev.kind === "birth"
                          ? "bg-gradient-to-br from-amber-50/70 to-[#faf8f4] dark:from-amber-950/30 dark:to-[#141210] border-amber-200/80 dark:border-amber-900/60 hover:border-[#9a7432] dark:hover:border-[#d4af6a]"
                          : "bg-[#faf8f4] dark:bg-[#141210] border-stone-200/80 dark:border-stone-800 hover:border-stone-400 dark:hover:border-stone-600"
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <ComposerAvatar
                          name={ev.composer.name}
                          avatarUrl={ev.composer.avatar_url}
                          era={ev.composer.era}
                          size="md"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                                ev.kind === "birth"
                                  ? "bg-amber-100/80 dark:bg-amber-950/80 border-amber-300/80 dark:border-amber-800 text-[#8a6526] dark:text-[#e3c27d]"
                                  : "bg-stone-200/70 dark:bg-stone-800 border-stone-300/70 dark:border-stone-700 text-stone-600 dark:text-stone-300"
                              }`}
                            >
                              {ev.kind === "birth" ? (
                                <Cake className="w-2.5 h-2.5" />
                              ) : (
                                <Flame className="w-2.5 h-2.5" />
                              )}
                              {ev.kind === "birth" ? "Born" : "Died"} {ev.year}
                            </span>
                            {isRound && (
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                {yearsAgo}th
                              </span>
                            )}
                          </div>

                          <p className="font-serif font-bold text-base text-stone-900 dark:text-[#f3efe6] group-hover:text-[#9a7432] dark:group-hover:text-[#d4af6a] transition-colors leading-snug">
                            {ev.composer.name}
                          </p>
                          <p className="text-xs text-stone-500 dark:text-stone-400 flex items-center gap-1.5">
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${eraStyle.color}`}
                            />
                            {ev.composer.era} · {ev.composer.nationality}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-stone-200/60 dark:border-stone-800/70 text-[11px]">
                        <span className="font-mono text-stone-500 dark:text-stone-400">
                          {selectedYear === currentYear
                            ? yearsAgo > 0
                              ? `${yearsAgo} years ago`
                              : "This year"
                            : `${yearsAgo}th in ${selectedYear}`}
                        </span>
                        <span className="inline-flex items-center gap-1 font-semibold text-stone-700 dark:text-stone-200 group-hover:text-[#9a7432] dark:group-hover:text-[#d4af6a]">
                          Explore Works
                          <ArrowRight className="w-3 h-3" />
                        </span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
