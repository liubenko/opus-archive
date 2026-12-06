"use client";

import Link from "next/link";
import { ArrowRight, Cake, Calendar, Flame } from "lucide-react";
import { ComposerAvatar } from "@/components/ComposerAvatar";

export interface CalendarComposerEntry {
  id: number;
  slug: string;
  name: string;
  era: string;
  nationality: string;
  avatar_url: string | null;
  birth_year: number;
  death_year: number | null;
  birth_date: string | null;
  death_date: string | null;
}

interface DayEvent {
  key: string;
  composer: CalendarComposerEntry;
  kind: "birth" | "death";
  month: number;
  day: number;
  year: number;
  daysAhead: number;
}

const MONTH_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

const MONTH_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function parseMonthDayYear(iso: string | null): { y: number; m: number; d: number } | null {
  if (!iso) return null;
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

function dayOfYear(month: number, day: number): number {
  const daysBefore = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  return (daysBefore[month - 1] ?? 0) + day;
}

export function TodayInClassicalCard({
  composers,
}: {
  composers: CalendarComposerEntry[];
}) {
  const now = new Date();
  const todayMonth = now.getMonth() + 1;
  const todayDay = now.getDate();
  const currentYear = now.getFullYear();
  const todayDoy = dayOfYear(todayMonth, todayDay);

  const allEvents: DayEvent[] = [];
  for (const c of composers) {
    const b = parseMonthDayYear(c.birth_date);
    if (b) {
      let diff = dayOfYear(b.m, b.d) - todayDoy;
      if (diff < 0) diff += 365;
      allEvents.push({
        key: `b-${c.id}`,
        composer: c,
        kind: "birth",
        month: b.m,
        day: b.d,
        year: b.y,
        daysAhead: diff,
      });
    }
    const d = parseMonthDayYear(c.death_date);
    if (d) {
      let diff = dayOfYear(d.m, d.d) - todayDoy;
      if (diff < 0) diff += 365;
      allEvents.push({
        key: `d-${c.id}`,
        composer: c,
        kind: "death",
        month: d.m,
        day: d.d,
        year: d.y,
        daysAhead: diff,
      });
    }
  }

  // Prioritize today's birthdays first, then today's memorial dates, then nearest upcoming birthdays/memorials
  allEvents.sort((a, b) => {
    if (a.daysAhead !== b.daysAhead) return a.daysAhead - b.daysAhead;
    if (a.kind !== b.kind) return a.kind === "birth" ? -1 : 1;
    return a.composer.birth_year - b.composer.birth_year;
  });

  const todayEvents = allEvents.filter((e) => e.daysAhead === 0);
  const displayEvents = (
    todayEvents.length >= 3
      ? todayEvents.slice(0, 4)
      : [...todayEvents, ...allEvents.filter((e) => e.daysAhead > 0).slice(0, 3 - todayEvents.length)]
  );

  const todayLabel = `${MONTH_LONG[todayMonth - 1]} ${todayDay}`;

  return (
    <div className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200/90 dark:border-stone-800/90 p-6 flex flex-col justify-between gap-4 shadow-xs">
      <div className="space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#9a7432] dark:text-[#d4af6a]">
            <Calendar className="w-3.5 h-3.5" />
            On This Day · {todayLabel}
          </div>
          {todayEvents.length > 0 && (
            <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 text-[#8a6526] dark:text-[#e3c27d] border border-amber-200/80 dark:border-amber-800/70">
              {todayEvents.length} today
            </span>
          )}
        </div>

        {displayEvents.length === 0 ? (
          <p className="text-xs text-stone-500 dark:text-stone-400">
            Browse all composer birthdays and memorial dates in the calendar.
          </p>
        ) : (
          <div className="space-y-3">
            {displayEvents.map((ev) => {
              const yearsAgo = currentYear - ev.year;
              const isToday = ev.daysAhead === 0;
              const dateTag = isToday
                ? "Today"
                : ev.daysAhead === 1
                  ? "Tomorrow"
                  : `${MONTH_SHORT[ev.month - 1]} ${ev.day}`;
              return (
                <Link
                  key={ev.key}
                  href={`/composers/${ev.composer.slug}`}
                  className="flex items-center gap-3 group"
                >
                  <ComposerAvatar
                    name={ev.composer.name}
                    avatarUrl={ev.composer.avatar_url}
                    era={ev.composer.era}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-serif font-semibold text-sm text-stone-900 dark:text-[#f3efe6] group-hover:text-[#9a7432] dark:group-hover:text-[#d4af6a] transition-colors truncate">
                        {ev.composer.name}
                      </span>
                    </div>
                    <p className="text-xs text-stone-500 dark:text-stone-400 flex items-center gap-1 truncate">
                      {ev.kind === "birth" ? (
                        <Cake className="w-3 h-3 text-[#9a7432] dark:text-[#d4af6a] shrink-0" />
                      ) : (
                        <Flame className="w-3 h-3 text-stone-400 shrink-0" />
                      )}
                      <span>
                        {isToday ? "" : `${dateTag} · `}
                        {ev.kind === "birth" ? "Born" : "Died"} {ev.year}
                        {yearsAgo > 0 ? ` (${yearsAgo} yrs)` : ""}
                      </span>
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>

      <div className="pt-3 border-t border-stone-100 dark:border-stone-800 flex items-center justify-between gap-2">
        <span className="text-[11px] text-stone-400 dark:text-stone-500">
          Birthdays &amp; Memorial Dates
        </span>
        <Link
          href="/calendar"
          className="inline-flex items-center gap-1 text-xs font-semibold text-stone-900 dark:text-[#f3efe6] hover:text-[#9a7432] dark:hover:text-[#d4af6a] transition-colors"
        >
          Full Calendar
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>
    </div>
  );
}
