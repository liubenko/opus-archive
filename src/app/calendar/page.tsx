import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft, Calendar } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { ComposerCalendarClient } from "@/components/ComposerCalendarClient";
import type { CalendarComposerEntry } from "@/components/TodayInClassicalCard";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Composer Birthdays & Memorial Calendar | Opus Archive",
  description:
    "Explore classical composers' birthdays and memorial dates across every day of the year — from Medieval polyphony to contemporary masters.",
};

export default async function ComposerCalendarPage() {
  const { data } = await supabase
    .from("composers")
    .select(
      "id, slug, name, era, nationality, avatar_url, birth_year, death_year, birth_date, death_date"
    )
    .order("birth_year", { ascending: true });

  const composers = (data ?? []) as CalendarComposerEntry[];
  const datedBirths = composers.filter((c) => Boolean(c.birth_date)).length;
  const datedDeaths = composers.filter((c) => Boolean(c.death_date)).length;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
      <div className="space-y-3">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Home
        </Link>

        <div className="space-y-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-[#9a7432] dark:text-[#d4af6a]">
            <Calendar className="w-3.5 h-3.5" />
            Historical Almanac
          </span>
          <h1 className="font-serif text-3xl sm:text-4xl font-bold text-[#1a1816] dark:text-[#f3efe6]">
            Classical Composers Calendar
          </h1>
          <p className="text-sm text-stone-600 dark:text-stone-400 max-w-2xl">
            Every cataloged composer birthday ({datedBirths}) and memorial date (
            {datedDeaths}) arranged day-by-day across all 12 months.
          </p>
        </div>
      </div>

      <ComposerCalendarClient composers={composers} />
    </div>
  );
}
