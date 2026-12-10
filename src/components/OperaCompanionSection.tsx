"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Feather,
  Globe2,
  Landmark,
  Languages,
  ListPlus,
  Loader2,
  MapPin,
  Mic2,
  Music2,
  ScrollText,
  Sparkles,
  Theater,
  Users,
} from "lucide-react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import type {
  ActSynopsisItem,
  OperaDetails,
  OperaNumber,
  OperaRole,
  RecitalProgram,
} from "@/types/database";

const VOICE_BADGE_STYLES: Record<string, string> = {
  Soprano:
    "bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-200 border-rose-200/80 dark:border-rose-800/70",
  "Mezzo-Soprano":
    "bg-fuchsia-50 dark:bg-fuchsia-950/50 text-fuchsia-800 dark:text-fuchsia-200 border-fuchsia-200/80 dark:border-fuchsia-800/70",
  Contralto:
    "bg-purple-50 dark:bg-purple-950/50 text-purple-800 dark:text-purple-200 border-purple-200/80 dark:border-purple-800/70",
  Countertenor:
    "bg-violet-50 dark:bg-violet-950/50 text-violet-800 dark:text-violet-200 border-violet-200/80 dark:border-violet-800/70",
  Tenor:
    "bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 border-amber-200/80 dark:border-amber-800/70",
  Baritone:
    "bg-sky-50 dark:bg-sky-950/50 text-sky-900 dark:text-sky-200 border-sky-200/80 dark:border-sky-800/70",
  "Bass-Baritone":
    "bg-indigo-50 dark:bg-indigo-950/50 text-indigo-900 dark:text-indigo-200 border-indigo-200/80 dark:border-indigo-800/70",
  Bass:
    "bg-slate-100 dark:bg-slate-900/70 text-slate-800 dark:text-slate-200 border-slate-300/80 dark:border-slate-700/80",
  Spoken:
    "bg-stone-100 dark:bg-stone-800/70 text-stone-700 dark:text-stone-300 border-stone-200/80 dark:border-stone-700/80",
};

const NUMBER_TYPE_LABELS: Record<string, string> = {
  aria: "Aria",
  duet: "Duet",
  ensemble: "Ensemble",
  chorus: "Chorus",
  overture: "Overture",
  orchestral: "Orchestral",
  scene: "Scene & Monologue",
  recitative: "Recitative",
};

const REPERTOIRE_STATUS_OPTIONS = [
  { value: "wishlist", label: "Wish List" },
  { value: "learning", label: "Learning" },
  { value: "ready", label: "Performance Ready" },
  { value: "performed", label: "Performed" },
] as const;

function formatSeconds(sec: number | null): string | null {
  if (!sec || sec <= 0) return null;
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${mins}:${rem.toString().padStart(2, "0")}`;
}

interface OperaCompanionSectionProps {
  workId: number;
  workTitle: string;
  details: OperaDetails | null;
  roles: OperaRole[];
  numbers: OperaNumber[];
}

export function OperaCompanionSection({
  workId,
  details,
  roles,
  numbers,
}: OperaCompanionSectionProps) {
  const actSynopses = useMemo<ActSynopsisItem[]>(() => {
    if (!details || !Array.isArray(details.act_synopses)) return [];
    return (details.act_synopses as unknown as ActSynopsisItem[]).filter(
      (a) => a && typeof a.act_label === "string" && typeof a.summary === "string"
    );
  }, [details]);

  const [selectedVoice, setSelectedVoice] = useState<string>("All");
  const [openActs, setOpenActs] = useState<Record<number, boolean>>({ 0: true });
  const [openLibrettoIds, setOpenLibrettoIds] = useState<Record<number, boolean>>(
    () => (numbers[0] ? { [numbers[0].id]: true } : {})
  );

  // Studio auth + per-aria tracking & program insertion
  const [user, setUser] = useState<User | null>(null);
  const [programs, setPrograms] = useState<RecitalProgram[]>([]);
  const [trackedByMovementId, setTrackedByMovementId] = useState<
    Record<number, string>
  >({});
  const [openProgramMenuId, setOpenProgramMenuId] = useState<number | null>(
    null
  );
  const [busyNumberId, setBusyNumberId] = useState<number | null>(null);
  const [feedbackByNumberId, setFeedbackByNumberId] = useState<
    Record<number, string>
  >({});

  useEffect(() => {
    let mounted = true;
    supabase.auth.getUser().then(async ({ data }) => {
      if (!mounted) return;
      const u = data.user ?? null;
      setUser(u);
      if (!u) return;

      const [repRes, progRes] = await Promise.all([
        supabase
          .from("user_repertoire")
          .select("movement_id, status")
          .eq("work_id", workId)
          .not("movement_id", "is", null),
        supabase
          .from("recital_programs")
          .select("*")
          .order("created_at", { ascending: false }),
      ]);

      if (!mounted) return;
      const map: Record<number, string> = {};
      for (const row of repRes.data ?? []) {
        if (row.movement_id) map[row.movement_id] = row.status;
      }
      setTrackedByMovementId(map);
      setPrograms(progRes.data ?? []);
    });
    return () => {
      mounted = false;
    };
  }, [workId]);

  const voiceTypesPresent = useMemo(() => {
    const order = [
      "Soprano",
      "Mezzo-Soprano",
      "Contralto",
      "Countertenor",
      "Tenor",
      "Baritone",
      "Bass-Baritone",
      "Bass",
      "Spoken",
    ];
    const set = new Set(roles.map((r) => r.voice_type));
    return [
      "All",
      ...order.filter((v) => set.has(v)),
      ...Array.from(set).filter((v) => !order.includes(v)),
    ];
  }, [roles]);

  const filteredRoles = useMemo(() => {
    if (selectedVoice === "All") return roles;
    return roles.filter((r) => r.voice_type === selectedVoice);
  }, [roles, selectedVoice]);

  const hasContent =
    Boolean(details) || roles.length > 0 || numbers.length > 0;
  if (!hasContent) return null;

  function flashFeedback(numberId: number, msg: string) {
    setFeedbackByNumberId((prev) => ({ ...prev, [numberId]: msg }));
    setTimeout(() => {
      setFeedbackByNumberId((prev) => {
        const next = { ...prev };
        delete next[numberId];
        return next;
      });
    }, 2800);
  }

  async function handleTrackNumber(num: OperaNumber, newStatus: string) {
    if (!user) return;
    setBusyNumberId(num.id);
    const movId = num.linked_movement_id ?? null;

    const existingQuery = supabase
      .from("user_repertoire")
      .select("id")
      .eq("user_id", user.id)
      .eq("work_id", workId);

    const { data: existing } = movId
      ? await existingQuery.eq("movement_id", movId).maybeSingle()
      : await existingQuery.is("movement_id", null).maybeSingle();

    const { error } = existing
      ? await supabase
          .from("user_repertoire")
          .update({
            status: newStatus,
            updated_at: new Date().toISOString(),
          })
          .eq("id", existing.id)
      : await supabase.from("user_repertoire").insert({
          user_id: user.id,
          work_id: workId,
          movement_id: movId,
          status: newStatus,
          notes: movId ? null : `${num.act_label ? `${num.act_label}: ` : ""}${num.title}`,
          updated_at: new Date().toISOString(),
        });

    setBusyNumberId(null);
    if (!error) {
      if (movId) {
        setTrackedByMovementId((prev) => ({ ...prev, [movId]: newStatus }));
      }
      flashFeedback(num.id, "Saved aria to My Studio");
    }
  }

  async function handleAddNumberToProgram(
    num: OperaNumber,
    programId: number,
    half: 1 | 2
  ) {
    if (!user) return;
    setBusyNumberId(num.id);
    const { count } = await supabase
      .from("recital_program_items")
      .select("*", { count: "exact", head: true })
      .eq("program_id", programId)
      .eq("half", half);

    const durationMinutes = num.duration_seconds
      ? Math.max(1, Math.round(num.duration_seconds / 60))
      : 5;

    const { error } = await supabase.from("recital_program_items").insert({
      program_id: programId,
      user_id: user.id,
      work_id: workId,
      movement_id: num.linked_movement_id ?? null,
      half,
      position: (count ?? 0) + 1,
      custom_duration_minutes: durationMinutes,
      notes: `${num.title}${
        num.character_names?.length > 0
          ? ` (${num.character_names.join(", ")})`
          : ""
      }`,
    });

    setBusyNumberId(null);
    setOpenProgramMenuId(null);
    if (!error) {
      flashFeedback(num.id, `Added to Half ${half === 1 ? "I" : "II"}`);
    }
  }

  const allActsOpen =
    actSynopses.length > 0 && actSynopses.every((_, idx) => Boolean(openActs[idx]));

  function toggleAllActs() {
    if (allActsOpen) {
      setOpenActs({});
    } else {
      const next: Record<number, boolean> = {};
      actSynopses.forEach((_, idx) => {
        next[idx] = true;
      });
      setOpenActs(next);
    }
  }

  const originalLang = details?.original_language || null;

  return (
    <section
      id="opera-companion"
      className="bg-white dark:bg-[#191714] rounded-3xl border border-stone-200/90 dark:border-stone-800/90 p-6 sm:p-8 space-y-8 shadow-xs"
    >
      {/* Header & Dramatic Profile */}
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-widest px-2.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/50 text-[#9a7432] dark:text-[#d4af6a] border border-amber-200/80 dark:border-amber-800/70">
                <Theater className="w-3 h-3" />
                Opera Companion
              </span>
              {originalLang && (
                <Link
                  href={`/works?q=${encodeURIComponent(`${originalLang} opera`)}`}
                  className="inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 hover:border-[#9a7432] border border-transparent transition-colors"
                >
                  <Languages className="w-3 h-3 text-[#9a7432] dark:text-[#d4af6a]" />
                  {originalLang}
                </Link>
              )}
              {details?.acts_count && (
                <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300">
                  {details.acts_count} {details.acts_count === 1 ? "Act" : "Acts"}
                </span>
              )}
              {details?.cycle_name && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-indigo-50/80 dark:bg-indigo-950/40 text-indigo-800 dark:text-indigo-200 border border-indigo-200/70 dark:border-indigo-900/60">
                  <Sparkles className="w-3 h-3" />
                  {details.cycle_name}
                </span>
              )}
            </div>
            <h2 className="font-serif text-2xl sm:text-3xl font-bold text-stone-900 dark:text-[#f3efe6]">
              Dramatic Profile, Cast &amp; Libretto Guide
            </h2>
          </div>

          {details?.full_libretto_url && (
            <a
              href={details.full_libretto_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-amber-300/80 dark:border-amber-800/80 bg-amber-50/70 dark:bg-amber-950/40 text-[#8a6526] dark:text-[#e3c27d] text-xs font-semibold hover:bg-amber-100/80 dark:hover:bg-amber-900/40 transition-colors whitespace-nowrap shrink-0 self-start"
            >
              <ScrollText className="w-3.5 h-3.5 shrink-0" />
              Full Public-Domain Libretto
              <ExternalLink className="w-3 h-3 opacity-80 shrink-0" />
            </a>
          )}
        </div>

        {/* Dramatic Facts Grid */}
        {details &&
          (details.librettist ||
            details.literary_source ||
            details.setting_place ||
            details.setting_time ||
            details.premiere_venue) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {details.librettist && (
                <div className="p-3.5 rounded-2xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/70 dark:border-stone-800/70">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-400 dark:text-stone-500 flex items-center gap-1">
                    <Feather className="w-3 h-3" />
                    Librettist
                  </span>
                  <p className="mt-1 text-sm font-medium text-stone-900 dark:text-stone-100 leading-snug">
                    {details.librettist}
                  </p>
                </div>
              )}

              {details.literary_source && (
                <div className="p-3.5 rounded-2xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/70 dark:border-stone-800/70">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-400 dark:text-stone-500 flex items-center gap-1">
                    <BookOpen className="w-3 h-3" />
                    Literary Source
                  </span>
                  <p className="mt-1 text-sm font-medium text-stone-900 dark:text-stone-100 leading-snug">
                    {details.literary_source}
                  </p>
                </div>
              )}

              {(details.setting_place || details.setting_time) && (
                <div className="p-3.5 rounded-2xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/70 dark:border-stone-800/70">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-400 dark:text-stone-500 flex items-center gap-1">
                    <MapPin className="w-3 h-3" />
                    Setting
                  </span>
                  <p className="mt-1 text-sm font-medium text-stone-900 dark:text-stone-100 leading-snug">
                    {[details.setting_place, details.setting_time]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
              )}

              {details.premiere_venue && (
                <div className="p-3.5 rounded-2xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/70 dark:border-stone-800/70">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-400 dark:text-stone-500 flex items-center gap-1">
                    <Landmark className="w-3 h-3" />
                    Premiere House
                  </span>
                  <p className="mt-1 text-sm font-medium text-stone-900 dark:text-stone-100 leading-snug">
                    {details.premiere_venue}
                  </p>
                </div>
              )}
            </div>
          )}
      </div>

      {/* Cast & Roles (Dramatis Personae) */}
      {roles.length > 0 && (
        <div className="space-y-4 pt-6 border-t border-stone-100 dark:border-stone-800/80">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-serif text-xl font-bold text-stone-900 dark:text-[#f3efe6] flex items-center gap-2">
                <Users className="w-4 h-4 text-[#9a7432] dark:text-[#d4af6a]" />
                Cast &amp; Roles ({roles.length})
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                Click any voice type badge to explore matching opera roles across Opus Archive.
              </p>
            </div>

            {voiceTypesPresent.length > 2 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {voiceTypesPresent.map((vt) => {
                  const active = selectedVoice === vt;
                  return (
                    <button
                      key={vt}
                      type="button"
                      onClick={() => setSelectedVoice(vt)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer border ${
                        active
                          ? "bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] border-transparent"
                          : "bg-[#faf8f4] dark:bg-[#141210] text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-800 hover:border-[#9a7432] dark:hover:border-[#d4af6a]"
                      }`}
                    >
                      {vt}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredRoles.map((role) => {
              const badgeStyle =
                VOICE_BADGE_STYLES[role.voice_type] ||
                VOICE_BADGE_STYLES.Spoken;
              const searchQuery = [
                (role.fach || role.voice_type).toLowerCase(),
                originalLang ? originalLang.toLowerCase() : null,
                "opera",
              ]
                .filter(Boolean)
                .join(" ");

              return (
                <div
                  key={role.id}
                  className="p-4 rounded-2xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/70 dark:border-stone-800/70 flex flex-col justify-between gap-2.5"
                >
                  <div className="space-y-2">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-serif font-bold text-base text-stone-900 dark:text-[#f3efe6] leading-snug">
                          {role.role_name}
                        </span>
                        {role.is_lead && (
                          <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-100/80 dark:bg-amber-950/60 text-[#8a6526] dark:text-[#d4af6a] shrink-0">
                            Principal
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <Link
                          href={`/works?q=${encodeURIComponent(searchQuery)}`}
                          title={`Search ${role.fach || role.voice_type} roles`}
                          className={`inline-flex items-center text-[11px] font-semibold px-2.5 py-0.5 rounded-full border leading-snug hover:opacity-85 transition-opacity ${badgeStyle}`}
                        >
                          {role.fach || role.voice_type}
                        </Link>
                      </div>
                    </div>

                    {role.description && (
                      <p className="text-xs sm:text-[13px] text-stone-600 dark:text-stone-300 leading-relaxed">
                        {role.description}
                      </p>
                    )}
                  </div>

                  {role.premiere_singer && (
                    <p className="text-[11px] text-stone-400 dark:text-stone-500 pt-1 border-t border-stone-200/50 dark:border-stone-800/60">
                      Premiere cast:{" "}
                      <span className="text-stone-600 dark:text-stone-300 font-medium">
                        {role.premiere_singer}
                      </span>
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Act-by-Act Synopsis */}
      {actSynopses.length > 0 && (
        <div className="space-y-3.5 pt-6 border-t border-stone-100 dark:border-stone-800/80">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-serif text-xl font-bold text-stone-900 dark:text-[#f3efe6] flex items-center gap-2">
              <Globe2 className="w-4 h-4 text-[#9a7432] dark:text-[#d4af6a]" />
              Act-by-Act Synopsis
            </h3>
            <button
              type="button"
              onClick={toggleAllActs}
              className="text-xs font-medium text-[#9a7432] dark:text-[#d4af6a] hover:underline cursor-pointer"
            >
              {allActsOpen ? "Collapse All" : "Expand All Acts"}
            </button>
          </div>

          <div className="space-y-2.5">
            {actSynopses.map((act, idx) => {
              const isOpen = Boolean(openActs[idx]);
              return (
                <div
                  key={`${act.act_label}-${idx}`}
                  className="rounded-2xl border border-stone-200/80 dark:border-stone-800/80 bg-[#faf8f4] dark:bg-[#141210] overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setOpenActs((prev) => ({ ...prev, [idx]: !prev[idx] }))
                    }
                    className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-stone-100/70 dark:hover:bg-[#1c1916] transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold uppercase tracking-wider text-[#9a7432] dark:text-[#d4af6a]">
                          {act.act_label}
                        </span>
                        {act.title && (
                          <span className="font-serif font-semibold text-sm sm:text-base text-stone-900 dark:text-[#f3efe6]">
                            {act.title}
                          </span>
                        )}
                      </div>
                      {act.setting && (
                        <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5 truncate">
                          {act.setting}
                        </p>
                      )}
                    </div>
                    {isOpen ? (
                      <ChevronUp className="w-4 h-4 text-stone-400 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-stone-400 shrink-0" />
                    )}
                  </button>

                  {isOpen && (
                    <div className="px-4 sm:px-5 pb-4 pt-1 border-t border-stone-200/60 dark:border-stone-800/60">
                      <p className="text-sm text-stone-700 dark:text-stone-300 leading-relaxed">
                        {act.summary}
                      </p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Signature Arias, Duets & Highlights */}
      {numbers.length > 0 && (
        <div className="space-y-4 pt-6 border-t border-stone-100 dark:border-stone-800/80">
          <div>
            <h3 className="font-serif text-xl font-bold text-stone-900 dark:text-[#f3efe6] flex items-center gap-2">
              <Mic2 className="w-4 h-4 text-[#9a7432] dark:text-[#d4af6a]" />
              Signature Arias, Duets &amp; Highlights ({numbers.length})
            </h3>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
              Public-domain side-by-side libretto excerpts with one-click tracking for My Studio &amp; Recital Programs.
            </p>
          </div>

          <div className="space-y-4">
            {numbers.map((num) => {
              const librettoOpen = Boolean(openLibrettoIds[num.id]);
              const hasLibretto = Boolean(
                num.libretto_original || num.libretto_translation
              );
              const dur = formatSeconds(num.duration_seconds);
              const trackedStatus = num.linked_movement_id
                ? trackedByMovementId[num.linked_movement_id] ?? null
                : null;
              const isBusy = busyNumberId === num.id;
              const feedback = feedbackByNumberId[num.id];
              const primaryVoice = num.voice_types?.[0] ?? null;
              const characterDisplay =
                num.character_names && num.character_names.length > 0
                  ? num.character_names.join(" & ")
                  : null;
              const badgeStyle = primaryVoice
                ? VOICE_BADGE_STYLES[primaryVoice] || VOICE_BADGE_STYLES.Spoken
                : VOICE_BADGE_STYLES.Spoken;

              return (
                <div
                  key={num.id}
                  className="rounded-2xl border border-stone-200/80 dark:border-stone-800/80 bg-[#faf8f4] dark:bg-[#141210] p-4 sm:p-5 space-y-3.5"
                >
                  {/* Top metadata + title */}
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        {num.act_label && (
                          <span className="font-mono font-semibold text-[#9a7432] dark:text-[#d4af6a]">
                            {num.act_label}
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded-full bg-stone-200/70 dark:bg-stone-800 text-stone-700 dark:text-stone-300 font-medium">
                          {NUMBER_TYPE_LABELS[num.number_type] || num.number_type}
                        </span>
                        {num.key_signature && (
                          <span className="inline-flex items-center gap-1 text-stone-500 dark:text-stone-400">
                            <Music2 className="w-3 h-3" />
                            {num.key_signature}
                          </span>
                        )}
                        {dur && (
                          <span className="inline-flex items-center gap-1 font-mono text-stone-500 dark:text-stone-400">
                            <Clock className="w-3 h-3" />
                            {dur}
                          </span>
                        )}
                      </div>

                      <h4 className="font-serif text-lg font-bold text-stone-900 dark:text-[#f3efe6] leading-snug">
                        {num.title}
                      </h4>

                      {(characterDisplay || (num.voice_types && num.voice_types.length > 0)) && (
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          {characterDisplay && (
                            <span className="text-xs font-medium text-stone-700 dark:text-stone-200">
                              {characterDisplay}
                            </span>
                          )}
                          {num.fach ? (
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${badgeStyle}`}
                            >
                              {num.fach}
                            </span>
                          ) : (
                            (num.voice_types ?? []).map((vt) => (
                              <span
                                key={vt}
                                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                                  VOICE_BADGE_STYLES[vt] || VOICE_BADGE_STYLES.Spoken
                                }`}
                              >
                                {vt}
                              </span>
                            ))
                          )}
                        </div>
                      )}
                    </div>

                    {/* Studio & Program Actions */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {user ? (
                        <>
                          {trackedStatus ? (
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-50/90 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200 text-xs font-medium">
                              <BookmarkCheck className="w-3.5 h-3.5 shrink-0" />
                              <select
                                value={trackedStatus}
                                disabled={isBusy}
                                onChange={(e) =>
                                  handleTrackNumber(num, e.target.value)
                                }
                                aria-label={`Repertoire status for ${num.title}`}
                                className="bg-transparent focus:outline-none cursor-pointer font-semibold"
                              >
                                {REPERTOIRE_STATUS_OPTIONS.map((opt) => (
                                  <option
                                    key={opt.value}
                                    value={opt.value}
                                    className="bg-white dark:bg-[#191714] text-stone-900 dark:text-stone-100"
                                  >
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleTrackNumber(num, "learning")}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#1d1a16] hover:border-[#9a7432] dark:hover:border-[#d4af6a] text-xs font-medium text-stone-800 dark:text-stone-200 cursor-pointer transition-colors whitespace-nowrap"
                            >
                              {isBusy ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                              ) : (
                                <BookmarkPlus className="w-3.5 h-3.5 shrink-0" />
                              )}
                              Track Aria
                            </button>
                          )}

                          <div className="relative">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                setOpenProgramMenuId((cur) =>
                                  cur === num.id ? null : num.id
                                )
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#1d1a16] hover:border-[#9a7432] dark:hover:border-[#d4af6a] text-xs font-medium text-stone-800 dark:text-stone-200 cursor-pointer transition-colors whitespace-nowrap"
                            >
                              <ListPlus className="w-3.5 h-3.5 shrink-0" />
                              Add to Program
                            </button>

                            {openProgramMenuId === num.id && (
                              <div className="absolute right-0 mt-1.5 w-64 bg-white dark:bg-[#1f1c18] rounded-xl border border-stone-200 dark:border-stone-700 shadow-xl z-40 p-2 space-y-1.5">
                                {programs.length === 0 ? (
                                  <div className="p-2 text-xs text-stone-500 dark:text-stone-400 space-y-2">
                                    <p>No recital programs yet.</p>
                                    <Link
                                      href="/studio"
                                      className="inline-block font-semibold text-[#9a7432] dark:text-[#d4af6a] hover:underline"
                                    >
                                      Create one in My Studio →
                                    </Link>
                                  </div>
                                ) : (
                                  programs.map((prog) => (
                                    <div
                                      key={prog.id}
                                      className="p-2 rounded-lg bg-[#faf8f4] dark:bg-[#141210] space-y-1.5"
                                    >
                                      <p className="text-xs font-semibold text-stone-900 dark:text-stone-100 truncate">
                                        {prog.title}
                                      </p>
                                      <div className="flex gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleAddNumberToProgram(
                                              num,
                                              prog.id,
                                              1
                                            )
                                          }
                                          className="flex-1 py-1 text-[11px] font-medium rounded-md bg-white dark:bg-[#23201c] border border-stone-200 dark:border-stone-700 hover:border-[#d4af6a] cursor-pointer"
                                        >
                                          + Half I
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleAddNumberToProgram(
                                              num,
                                              prog.id,
                                              2
                                            )
                                          }
                                          className="flex-1 py-1 text-[11px] font-medium rounded-md bg-white dark:bg-[#23201c] border border-stone-200 dark:border-stone-700 hover:border-[#d4af6a] cursor-pointer"
                                        >
                                          + Half II
                                        </button>
                                      </div>
                                    </div>
                                  ))
                                )}
                              </div>
                            )}
                          </div>
                        </>
                      ) : (
                        <Link
                          href="/studio"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-stone-200 dark:border-stone-800 text-xs font-medium text-stone-600 dark:text-stone-300 hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-colors whitespace-nowrap"
                        >
                          <BookmarkPlus className="w-3.5 h-3.5" />
                          Track in Studio
                        </Link>
                      )}
                    </div>
                  </div>

                  {num.dramatic_context && (
                    <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-300 leading-relaxed">
                      {num.dramatic_context}
                    </p>
                  )}

                  {feedback && (
                    <p className="text-[11px] text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1 font-medium">
                      <Check className="w-3 h-3" />
                      {feedback}
                    </p>
                  )}

                  {/* Expandable Side-by-Side Libretto Excerpt */}
                  {hasLibretto && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          setOpenLibrettoIds((prev) => ({
                            ...prev,
                            [num.id]: !prev[num.id],
                          }))
                        }
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#9a7432] dark:text-[#d4af6a] hover:underline cursor-pointer"
                      >
                        <ScrollText className="w-3.5 h-3.5" />
                        {librettoOpen
                          ? "Hide Libretto Excerpt"
                          : "Read Side-by-Side Libretto Excerpt"}
                        {librettoOpen ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>

                      {librettoOpen && (
                        <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-xl bg-white dark:bg-[#191714] border border-stone-200/80 dark:border-stone-800/80">
                          {num.libretto_original && (
                            <div className="space-y-1.5">
                              <span className="text-[10px] font-semibold uppercase tracking-widest text-stone-400 dark:text-stone-500 block">
                                Original{originalLang ? ` (${originalLang})` : ""}
                              </span>
                              <p className="font-serif italic text-sm text-stone-800 dark:text-stone-200 whitespace-pre-line leading-relaxed">
                                {num.libretto_original}
                              </p>
                            </div>
                          )}

                          {num.libretto_translation && (
                            <div className="space-y-1.5 md:border-l md:border-stone-200/70 md:dark:border-stone-800/70 md:pl-4">
                              <span className="text-[10px] font-semibold uppercase tracking-widest text-stone-400 dark:text-stone-500 block">
                                English Translation
                              </span>
                              <p className="text-sm text-stone-700 dark:text-stone-300 whitespace-pre-line leading-relaxed">
                                {num.libretto_translation}
                              </p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
