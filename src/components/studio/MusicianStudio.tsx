"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { User } from "@supabase/supabase-js";
import {
  Bookmark,
  Calendar,
  Check,
  Clock,
  Download,
  FileMusic,
  Loader2,
  LogOut,
  Music,
  Plus,
  Printer,
  Search,
  Sparkles,
  Star,
  Trash2,
  ArrowUp,
  ArrowDown,
  ArrowLeftRight,
  AlertCircle,
  BookOpen,
  Timer,
  Play,
  Pause,
  Square,
  Share2,
  Copy,
  ExternalLink,
  Flame,
  Globe2,
  Heart,
  Layers,
  MapPin,
  MessageSquare,
  Settings2,
  Wand2,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import {
  containsCyrillic,
  translateCyrillicSearchQuery,
} from "@/lib/cyrillic-search";
import {
  isNaturalDiscoveryQuery,
  parseNaturalQuery,
  type ParsedChip,
} from "@/lib/natural-query";
import type { CuratorWork } from "@/lib/program-curator";
import { ProgramCoPilotPanel } from "./ProgramCoPilotPanel";
import { MusicianOnboardingModal } from "./MusicianOnboardingModal";
import { MyScores } from "./MyScores";
import { listLocalVaultEntries } from "@/lib/pdf-local-vault";
import {
  getProfileInitials,
  getRoleLabel,
} from "@/lib/musician-profile";
import type {
  EnrichedReflection,
  PracticeSession,
  RecitalProgram,
  RecitalProgramItem,
  ScoreLayer,
  UserProfile,
  UserRepertoire,
  Work,
} from "@/types/database";
import {
  formatReflectionTimestamp,
  getReflectionCategoryMeta,
} from "@/lib/reflections";

const FREE_REPERTOIRE_LIMIT = 20;
const FREE_PROGRAMS_LIMIT = 1;

const STATUS_META: Record<string, { label: string; badge: string }> = {
  learning: {
    label: "Learning",
    badge:
      "bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border-amber-200 dark:border-amber-800/70",
  },
  ready: {
    label: "Performance Ready",
    badge:
      "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800/70",
  },
  performed: {
    label: "Performed",
    badge:
      "bg-sky-50 dark:bg-sky-950/60 text-sky-900 dark:text-sky-200 border-sky-200 dark:border-sky-800/70",
  },
  wishlist: {
    label: "Wish List",
    badge:
      "bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 border-stone-200 dark:border-stone-700",
  },
};

type MovementSnippet = {
  id: number;
  movement_number: number;
  label: string | null;
  title: string;
  duration_seconds: number | null;
};

function formatSecMMSS(sec: number | null | undefined): string | null {
  if (!sec || sec <= 0) return null;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

type RepertoireEntry = UserRepertoire & {
  work_movements?: MovementSnippet | null;
  works:
    | (Pick<
        Work,
        | "id"
        | "slug"
        | "title"
        | "catalog_display"
        | "genre"
        | "key_signature"
        | "duration_minutes"
        | "imslp_url"
        | "featured_instruments"
        | "instrumentation"
      > & { composers: { name: string; slug: string } | null })
    | null;
};

type PracticeSessionEntry = PracticeSession & {
  works:
    | (Pick<Work, "id" | "slug" | "title" | "catalog_display"> & {
        composers: { name: string } | null;
      })
    | null;
};

type OwnedScoreLayerEntry = ScoreLayer & {
  works:
    | (Pick<Work, "id" | "slug" | "title" | "catalog_display"> & {
        composers: { name: string } | null;
      })
    | null;
};

type ProgramItemWithWork = RecitalProgramItem & {
  work_movements?: MovementSnippet | null;
  works:
    | (Pick<
        Work,
        | "id"
        | "slug"
        | "title"
        | "catalog_display"
        | "genre"
        | "key_signature"
        | "duration_minutes"
        | "description"
      > & {
        composers: {
          name: string;
          slug: string;
          birth_year: number;
          death_year: number | null;
        } | null;
      })
    | null;
};

type CatalogSearchHit = Pick<
  Work,
  "id" | "slug" | "title" | "catalog_display" | "genre" | "duration_minutes"
> & {
  composers: { name: string } | null;
  work_movements?: MovementSnippet[];
};

function formatStopwatch(totalSeconds: number) {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  const mm = String(mins).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

function makeShareSlug(title: string) {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `${base || "recital"}-${rand}`;
}

export function MusicianStudio() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authMode, setAuthMode] = useState<"signin" | "signup" | "magic">(
    "signin"
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [activeTab, setActiveTab] = useState<
    "repertoire" | "practice" | "programs" | "scores" | "layers" | "reflections"
  >("repertoire");
  /** Saved on this device, so known without signing in */
  const [savedScores, setSavedScores] = useState(0);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tab") === "scores") setActiveTab("scores");
    void listLocalVaultEntries().then((list) => setSavedScores(list.length));
  }, []);
  const [toast, setToast] = useState<string | null>(null);

  // Musician Profile & Onboarding state (Phase 18)
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileModalMode, setProfileModalMode] = useState<
    "onboarding" | "edit" | null
  >(null);
  const [onboardingChecked, setOnboardingChecked] = useState(false);
  const [myScoreLayers, setMyScoreLayers] = useState<OwnedScoreLayerEntry[]>(
    []
  );
  const [myReflections, setMyReflections] = useState<EnrichedReflection[]>([]);

  // Repertoire state
  const [repertoire, setRepertoire] = useState<RepertoireEntry[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [repSearch, setRepSearch] = useState("");
  const [editingNotesId, setEditingNotesId] = useState<number | null>(null);
  const [notesDraft, setNotesDraft] = useState("");

  // Practice Timer & Sessions state
  const [sessions, setSessions] = useState<PracticeSessionEntry[]>([]);
  const [timerWork, setTimerWork] = useState<{
    id: number;
    title: string;
  } | null>(null);
  const [timerSeconds, setTimerSeconds] = useState(0);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerFocus, setTimerFocus] = useState("");
  const [manualWorkId, setManualWorkId] = useState<string>("");
  const [manualMinutes, setManualMinutes] = useState<number>(30);
  const [manualDate, setManualDate] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [manualNotes, setManualNotes] = useState<string>("");

  // Programs state
  const [programs, setPrograms] = useState<RecitalProgram[]>([]);
  const [selectedProgramId, setSelectedProgramId] = useState<number | null>(
    null
  );
  const [likesInstrumentFilter, setLikesInstrumentFilter] =
    useState<string>("all");
  const [likesGenreFilter, setLikesGenreFilter] = useState<string>("all");
  const [programItems, setProgramItems] = useState<ProgramItemWithWork[]>([]);
  const [showNewProgram, setShowNewProgram] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [newProgram, setNewProgram] = useState({
    title: "",
    performer_name: "",
    venue: "",
    event_date: "",
    intermission_minutes: 15,
  });

  // Catalog picker modal
  const [pickerTarget, setPickerTarget] = useState<
    null | { mode: "repertoire" } | { mode: "program"; half: 1 | 2 }
  >(null);
  const [pickerQuery, setPickerQuery] = useState("");
  const [pickerResults, setPickerResults] = useState<CatalogSearchHit[]>([]);
  const [pickerChips, setPickerChips] = useState<ParsedChip[]>([]);
  const [pickerLoading, setPickerLoading] = useState(false);

  // Program Co-Pilot state
  const [coPilotHalf, setCoPilotHalf] = useState<null | 1 | 2>(null);

  const isUnlimited =
    user?.app_metadata?.role === "admin" ||
    user?.app_metadata?.plan === "pro";

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  }, []);

  // Stopwatch tick
  useEffect(() => {
    if (!timerRunning) return;
    const interval = setInterval(() => {
      setTimerSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [timerRunning]);

  useEffect(() => {
    let mounted = true;
    supabase.auth.getUser().then(({ data }) => {
      if (mounted) {
        setUser(data.user ?? null);
        setAuthLoading(false);
      }
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_ev, session) => {
      setUser(session?.user ?? null);
    });
    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const loadWorkspace = useCallback(async () => {
    const uid = user?.id;
    const [repRes, progRes, sessRes, profRes, layersRes] = await Promise.all([
      supabase
        .from("user_repertoire")
        .select(
          "*, work_movements(id, movement_number, label, title, duration_seconds), works(id, slug, title, catalog_display, genre, key_signature, duration_minutes, imslp_url, featured_instruments, instrumentation, composers(name, slug))"
        )
        .order("updated_at", { ascending: false }),
      supabase
        .from("recital_programs")
        .select("*")
        .order("created_at", { ascending: false }),
      supabase
        .from("practice_sessions")
        .select("*, works(id, slug, title, catalog_display, composers(name))")
        .order("practiced_on", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(100),
      uid
        ? supabase
            .from("user_profiles")
            .select("*")
            .eq("user_id", uid)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      uid
        ? supabase
            .from("score_layers")
            .select(
              "*, works(id, slug, title, catalog_display, composers(name))"
            )
            .eq("owner_user_id", uid)
            .order("updated_at", { ascending: false })
            .limit(60)
        : Promise.resolve({ data: [] }),
    ]);

    const reps = (repRes.data ?? []) as RepertoireEntry[];
    setRepertoire(reps);
    setSessions((sessRes.data ?? []) as PracticeSessionEntry[]);
    setMyScoreLayers((layersRes.data ?? []) as OwnedScoreLayerEntry[]);

    // Load user's timestamped reflections (Phase 21)
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session?.access_token) return;
      try {
        const res = await fetch("/api/v1/reflections?mine=1", {
          headers: { Authorization: `Bearer ${session.access_token}` },
        });
        if (!res.ok) return;
        const data = (await res.json()) as { reflections?: EnrichedReflection[] };
        if (Array.isArray(data.reflections)) {
          setMyReflections(data.reflections);
        }
      } catch {
        // non-fatal
      }
    });

    const loadedProfile = (profRes.data ?? null) as UserProfile | null;
    setProfile(loadedProfile);
    if (!onboardingChecked && uid) {
      setOnboardingChecked(true);
      if (!loadedProfile || !loadedProfile.onboarding_completed) {
        setProfileModalMode("onboarding");
      }
    }

    if (!manualWorkId && reps[0]?.work_id) {
      setManualWorkId(String(reps[0].work_id));
    }

    const progs = progRes.data ?? [];
    setPrograms(progs);
    setSelectedProgramId((prev) =>
      prev && progs.some((p) => p.id === prev) ? prev : progs[0]?.id ?? null
    );
  }, [manualWorkId, user?.id, onboardingChecked]);

  const loadProgramItems = useCallback(async (programId: number) => {
    const { data } = await supabase
      .from("recital_program_items")
      .select(
        "*, work_movements(id, movement_number, label, title, duration_seconds), works(id, slug, title, catalog_display, genre, key_signature, duration_minutes, description, composers(name, slug, birth_year, death_year))"
      )
      .eq("program_id", programId)
      .order("half", { ascending: true })
      .order("position", { ascending: true });
    setProgramItems((data ?? []) as ProgramItemWithWork[]);
  }, []);

  useEffect(() => {
    if (user) {
      loadWorkspace();
    }
  }, [user, loadWorkspace]);

  useEffect(() => {
    if (user && selectedProgramId) {
      loadProgramItems(selectedProgramId);
    } else {
      setProgramItems([]);
    }
  }, [user, selectedProgramId, loadProgramItems]);

  // Debounced catalog picker search (uses full-text + Cyrillic + composer-aware search_catalog RPC)
  useEffect(() => {
    if (!pickerTarget) return;
    const rawQ = pickerQuery.trim();
    if (!rawQ) {
      setPickerResults([]);
      setPickerChips([]);
      return;
    }
    let cancelled = false;
    setPickerLoading(true);
    const t = setTimeout(async () => {
      const parsed = parseNaturalQuery(rawQ);
      if (isNaturalDiscoveryQuery(parsed)) {
        try {
          const res = await fetch(
            `/api/v1/repertoire/search?q=${encodeURIComponent(rawQ)}&limit=18`
          );
          const json = (await res.json()) as {
            works?: Array<{
              id: number;
              slug: string | null;
              title: string;
              catalog_display: string | null;
              genre: string;
              duration_minutes: number | null;
              composers: { name: string } | null;
            }>;
            chips?: ParsedChip[];
          };
          const smartHits = json.works ?? [];
          const mapped: CatalogSearchHit[] = smartHits.map((w) => ({
            id: w.id,
            slug: w.slug,
            title: w.title,
            catalog_display: w.catalog_display,
            genre: w.genre,
            duration_minutes: w.duration_minutes,
            composers: w.composers ? { name: w.composers.name } : null,
            work_movements: [],
          }));
          if (!cancelled) {
            setPickerChips((json.chips ?? parsed.chips) as ParsedChip[]);
            setPickerResults(mapped);
            setPickerLoading(false);
          }
          return;
        } catch {
          // fall through to standard RPC
        }
      }

      if (!cancelled) setPickerChips([]);

      const q = containsCyrillic(rawQ)
        ? translateCyrillicSearchQuery(rawQ)
        : rawQ;

      const { data: rpcHits } = await supabase.rpc("search_catalog", {
        query_text: q,
        max_results: 25,
      });

      const workIds = (rpcHits ?? [])
        .filter((r) => r.result_type === "work")
        .map((r) => r.id)
        .slice(0, 15);

      let results: CatalogSearchHit[] = [];
      if (workIds.length > 0) {
        const { data: worksData } = await supabase
          .from("works")
          .select(
            "id, slug, title, catalog_display, genre, duration_minutes, composers(name), work_movements(id, movement_number, label, title, duration_seconds)"
          )
          .in("id", workIds);

        const byId = new Map<number, CatalogSearchHit>(
          ((worksData ?? []) as CatalogSearchHit[]).map((w) => [
            w.id,
            {
              ...w,
              work_movements: [...(w.work_movements ?? [])].sort(
                (a, b) => a.movement_number - b.movement_number
              ),
            },
          ])
        );
        results = workIds
          .map((id) => byId.get(id))
          .filter((w): w is CatalogSearchHit => Boolean(w));
      } else {
        // Fallback: direct movement title search (e.g. "Sarabande", "Gavotte")
        const { data: movHits } = await supabase
          .from("work_movements")
          .select("work_id")
          .or(`title.ilike.%${q}%,tempo_marking.ilike.%${q}%`)
          .limit(15);
        const movWorkIds = Array.from(
          new Set((movHits ?? []).map((m) => m.work_id))
        );
        if (movWorkIds.length > 0) {
          const { data: worksData } = await supabase
            .from("works")
            .select(
              "id, slug, title, catalog_display, genre, duration_minutes, composers(name), work_movements(id, movement_number, label, title, duration_seconds)"
            )
            .in("id", movWorkIds);
          results = ((worksData ?? []) as CatalogSearchHit[]).map((w) => ({
            ...w,
            work_movements: [...(w.work_movements ?? [])].sort(
              (a, b) => a.movement_number - b.movement_number
            ),
          }));
        }
      }

      if (!cancelled) {
        setPickerResults(results);
        setPickerLoading(false);
      }
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [pickerTarget, pickerQuery]);

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthNotice(null);
    setAuthBusy(true);
    const redirectTo = `${window.location.origin}/studio`;

    if (authMode === "magic") {
      const { error } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: { emailRedirectTo: redirectTo },
      });
      setAuthBusy(false);
      if (error) setAuthError(error.message);
      else
        setAuthNotice(
          `Check ${email.trim()} for your one-click sign-in link.`
        );
      return;
    }

    if (authMode === "signup") {
      const { error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: { emailRedirectTo: redirectTo },
      });
      setAuthBusy(false);
      if (error) setAuthError(error.message);
      else
        setAuthNotice(
          "Account created! Check your email to confirm (or sign in now)."
        );
      return;
    }

    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setAuthBusy(false);
    if (error) setAuthError(error.message);
  }

  function startTimerForWork(workId: number, title: string) {
    setTimerWork({ id: workId, title });
    setTimerSeconds(0);
    setTimerFocus("");
    setTimerRunning(true);
  }

  async function handleFinishTimerSession() {
    if (!user || !timerWork) return;
    setTimerRunning(false);
    const mins = Math.max(1, Math.round(timerSeconds / 60));
    const today = new Date().toISOString().slice(0, 10);

    const { error } = await supabase.from("practice_sessions").insert({
      user_id: user.id,
      work_id: timerWork.id,
      duration_minutes: mins,
      practiced_on: today,
      focus_notes: timerFocus.trim() || null,
    });

    await supabase
      .from("user_repertoire")
      .update({ last_practiced_at: today, updated_at: new Date().toISOString() })
      .eq("user_id", user.id)
      .eq("work_id", timerWork.id);

    if (!error) {
      showToast(`Logged ${mins} min on "${timerWork.title}"!`);
      setTimerWork(null);
      setTimerSeconds(0);
      setTimerFocus("");
      loadWorkspace();
    }
  }

  async function handleLogManualSession(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !manualWorkId || manualMinutes <= 0) return;

    const { error } = await supabase.from("practice_sessions").insert({
      user_id: user.id,
      work_id: Number(manualWorkId),
      duration_minutes: Math.min(720, Math.max(1, Number(manualMinutes))),
      practiced_on: manualDate || new Date().toISOString().slice(0, 10),
      focus_notes: manualNotes.trim() || null,
    });

    await supabase
      .from("user_repertoire")
      .update({
        last_practiced_at: manualDate,
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", user.id)
      .eq("work_id", Number(manualWorkId));

    if (!error) {
      setManualNotes("");
      showToast(`Logged ${manualMinutes} min practice session`);
      loadWorkspace();
    }
  }

  async function handleDeleteSession(id: number) {
    await supabase.from("practice_sessions").delete().eq("id", id);
    loadWorkspace();
  }

  async function handleAddWorkToRepertoire(
    work: CatalogSearchHit,
    movement?: MovementSnippet
  ) {
    if (!user) return;
    if (!isUnlimited && repertoire.length >= FREE_REPERTOIRE_LIMIT) {
      showToast(
        `Free Starter limit (${FREE_REPERTOIRE_LIMIT} works) reached. Upgrade to Pro for unlimited repertoire.`
      );
      return;
    }
    const existingQuery = supabase
      .from("user_repertoire")
      .select("id")
      .eq("user_id", user.id)
      .eq("work_id", work.id);

    const { data: existing } = movement
      ? await existingQuery.eq("movement_id", movement.id).maybeSingle()
      : await existingQuery.is("movement_id", null).maybeSingle();

    const { error } = existing
      ? await supabase
          .from("user_repertoire")
          .update({
            status: "learning",
            updated_at: new Date().toISOString(),
          })
          .eq("id", existing.id)
      : await supabase.from("user_repertoire").insert({
          user_id: user.id,
          work_id: work.id,
          movement_id: movement ? movement.id : null,
          status: "learning",
          updated_at: new Date().toISOString(),
        });
    if (!error) {
      setPickerTarget(null);
      setPickerQuery("");
      const label = movement
        ? `${work.title} — ${movement.label ? `${movement.label} ` : ""}${movement.title}`
        : work.title;
      showToast(`Added "${label}" to Repertoire`);
      loadWorkspace();
    }
  }

  async function handleUpdateRepertoire(
    id: number,
    patch: Partial<Omit<UserRepertoire, "id">>
  ) {
    await supabase
      .from("user_repertoire")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("id", id);
    loadWorkspace();
  }

  async function handleDeleteRepertoire(id: number) {
    await supabase.from("user_repertoire").delete().eq("id", id);
    showToast("Removed from repertoire");
    loadWorkspace();
  }

  function handleExportCsv() {
    const headers = [
      "Composer",
      "Catalog",
      "Work",
      "Status",
      "Difficulty",
      "Last Practiced",
      "Duration (min)",
      "Notes",
    ];
    const escape = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = repertoire.map((r) => [
      r.works?.composers?.name ?? "",
      r.works?.catalog_display ?? "",
      r.works?.title ?? "",
      r.status,
      r.difficulty ?? "",
      r.last_practiced_at ?? "",
      r.works?.duration_minutes ?? "",
      r.notes ?? "",
    ]);
    const csv = [headers, ...rows]
      .map((row) => row.map(escape).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "opus-archive-repertoire.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleCreateProgram(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !newProgram.title.trim()) return;
    if (!isUnlimited && programs.length >= FREE_PROGRAMS_LIMIT) {
      showToast(
        `Free Starter includes ${FREE_PROGRAMS_LIMIT} recital program. Upgrade to Pro for unlimited programs.`
      );
      return;
    }
    const { data, error } = await supabase
      .from("recital_programs")
      .insert({
        user_id: user.id,
        title: newProgram.title.trim(),
        performer_name: newProgram.performer_name.trim() || null,
        venue: newProgram.venue.trim() || null,
        event_date: newProgram.event_date || null,
        intermission_minutes: Number(newProgram.intermission_minutes) || 15,
      })
      .select()
      .single();
    if (!error && data) {
      setShowNewProgram(false);
      setNewProgram({
        title: "",
        performer_name: "",
        venue: "",
        event_date: "",
        intermission_minutes: 15,
      });
      setSelectedProgramId(data.id);
      showToast(`Created program "${data.title}"`);
      loadWorkspace();
    }
  }

  async function handleToggleShareProgram(prog: RecitalProgram) {
    const nextPublic = !prog.is_public;
    const slug = prog.share_slug || makeShareSlug(prog.title);
    const { error } = await supabase
      .from("recital_programs")
      .update({
        is_public: nextPublic,
        share_slug: slug,
        updated_at: new Date().toISOString(),
      })
      .eq("id", prog.id);
    if (!error) {
      showToast(
        nextPublic
          ? "Public share link enabled!"
          : "Program is now private."
      );
      loadWorkspace();
    }
  }

  function handleCopyShareUrl(slug: string) {
    const url = `${window.location.origin}/programs/${slug}`;
    navigator.clipboard.writeText(url);
    setCopiedShare(true);
    setTimeout(() => setCopiedShare(false), 2000);
  }

  async function handleDeleteProgram(id: number) {
    if (!window.confirm("Delete this recital program?")) return;
    await supabase.from("recital_programs").delete().eq("id", id);
    showToast("Program deleted");
    loadWorkspace();
  }

  async function handleAddWorkToProgram(
    work: CatalogSearchHit,
    half: 1 | 2,
    movement?: MovementSnippet
  ) {
    if (!user || !selectedProgramId) return;
    const halfItems = programItems.filter((i) => i.half === half);
    const durSec =
      movement?.duration_seconds && movement.duration_seconds > 0
        ? movement.duration_seconds
        : null;
    const durMin = durSec
      ? Math.max(1, Math.round(durSec / 60))
      : (work.duration_minutes ?? null);

    const { error } = await supabase.from("recital_program_items").insert({
      program_id: selectedProgramId,
      user_id: user.id,
      work_id: work.id,
      movement_id: movement ? movement.id : null,
      half,
      position: halfItems.length + 1,
      custom_duration_minutes: durMin,
      custom_duration_seconds: durSec,
    });
    if (!error) {
      setPickerTarget(null);
      setPickerQuery("");
      const label = movement
        ? `${work.title} — ${movement.label ? `${movement.label} ` : ""}${movement.title}`
        : work.title;
      showToast(`Added "${label}" to Half ${half === 1 ? "I" : "II"}`);
      loadProgramItems(selectedProgramId);
    }
  }

  async function handleAddLikedEntryToProgram(
    entry: RepertoireEntry,
    half: 1 | 2
  ) {
    if (!user || !selectedProgramId || !entry.works) return;
    const halfItems = programItems.filter((i) => i.half === half);
    const mov = entry.work_movements ?? null;
    const durSec =
      mov?.duration_seconds && mov.duration_seconds > 0
        ? mov.duration_seconds
        : null;
    const durMin = durSec
      ? Math.max(1, Math.round(durSec / 60))
      : (entry.works.duration_minutes ?? null);

    const { error } = await supabase.from("recital_program_items").insert({
      program_id: selectedProgramId,
      user_id: user.id,
      work_id: entry.work_id,
      movement_id: mov ? mov.id : null,
      half,
      position: halfItems.length + 1,
      custom_duration_minutes: durMin,
      custom_duration_seconds: durSec,
    });
    if (!error) {
      const label = mov
        ? `${entry.works.title} — ${mov.label ? `${mov.label} ` : ""}${mov.title}`
        : entry.works.title;
      showToast(`Added "${label}" to Half ${half === 1 ? "I" : "II"}`);
      loadProgramItems(selectedProgramId);
    }
  }

  async function handleAddCuratorWorksToProgram(
    worksToAdd: CuratorWork[],
    half: 1 | 2
  ) {
    if (!user || !selectedProgramId || worksToAdd.length === 0) return;
    const basePos = programItems.filter((i) => i.half === half).length;
    const rows = worksToAdd.map((w, idx) => ({
      program_id: selectedProgramId,
      user_id: user.id,
      work_id: w.id,
      movement_id: null,
      half,
      position: basePos + idx + 1,
      custom_duration_minutes: w.duration_minutes ?? null,
      custom_duration_seconds: null,
    }));
    const { error } = await supabase.from("recital_program_items").insert(rows);
    if (!error) {
      showToast(
        worksToAdd.length === 1
          ? `Added "${worksToAdd[0].title}" to Half ${half === 1 ? "I" : "II"}`
          : `Added ${worksToAdd.length} suggested works to Half ${half === 1 ? "I" : "II"}`
      );
      loadProgramItems(selectedProgramId);
    }
  }

  async function handleMoveItem(item: ProgramItemWithWork, dir: -1 | 1) {
    const halfList = programItems
      .filter((i) => i.half === item.half)
      .sort((a, b) => a.position - b.position);
    const idx = halfList.findIndex((i) => i.id === item.id);
    const swapIdx = idx + dir;
    if (swapIdx < 0 || swapIdx >= halfList.length) return;
    const other = halfList[swapIdx];

    await Promise.all([
      supabase
        .from("recital_program_items")
        .update({ position: other.position })
        .eq("id", item.id),
      supabase
        .from("recital_program_items")
        .update({ position: item.position })
        .eq("id", other.id),
    ]);
    if (selectedProgramId) loadProgramItems(selectedProgramId);
  }

  async function handleSwapHalf(item: ProgramItemWithWork) {
    const nextHalf = item.half === 1 ? 2 : 1;
    const nextCount = programItems.filter((i) => i.half === nextHalf).length;
    await supabase
      .from("recital_program_items")
      .update({ half: nextHalf, position: nextCount + 1 })
      .eq("id", item.id);
    if (selectedProgramId) loadProgramItems(selectedProgramId);
  }

  async function handleRemoveProgramItem(id: number) {
    await supabase.from("recital_program_items").delete().eq("id", id);
    if (selectedProgramId) loadProgramItems(selectedProgramId);
  }

  const likedProgramSuggestions = useMemo(() => {
    const valid = repertoire.filter((r) => Boolean(r.works));
    const instruments = new Set<string>();
    const genres = new Set<string>();

    for (const r of valid) {
      const w = r.works!;
      if (w.genre) genres.add(w.genre);
      const feats = Array.isArray(w.featured_instruments)
        ? w.featured_instruments
        : [];
      for (const inst of feats) {
        if (inst && inst.trim()) instruments.add(inst.trim());
      }
      if (feats.length === 0 && w.instrumentation) {
        const lower = w.instrumentation.toLowerCase();
        for (const known of [
          "Cello",
          "Violin",
          "Viola",
          "Piano",
          "Orchestra",
          "Voice",
          "Flute",
          "Clarinet",
          "Horn",
        ]) {
          if (lower.includes(known.toLowerCase())) instruments.add(known);
        }
      }
    }

    const inProgramKeys = new Set(
      programItems.map((pi) => `${pi.work_id}:${pi.movement_id ?? "all"}`)
    );

    const filtered = valid
      .filter((r) => {
        const w = r.works!;
        if (likesGenreFilter !== "all" && w.genre !== likesGenreFilter) {
          return false;
        }
        if (likesInstrumentFilter !== "all") {
          const feats = Array.isArray(w.featured_instruments)
            ? w.featured_instruments.map((x) => x.toLowerCase())
            : [];
          const instRaw = (w.instrumentation ?? "").toLowerCase();
          const target = likesInstrumentFilter.toLowerCase();
          if (!feats.includes(target) && !instRaw.includes(target)) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => {
        const aIn = inProgramKeys.has(`${a.work_id}:${a.movement_id ?? "all"}`)
          ? 1
          : 0;
        const bIn = inProgramKeys.has(`${b.work_id}:${b.movement_id ?? "all"}`)
          ? 1
          : 0;
        return aIn - bIn;
      });

    return {
      totalCount: valid.length,
      instruments: Array.from(instruments).sort(),
      genres: Array.from(genres).sort(),
      items: filtered,
      inProgramKeys,
    };
  }, [repertoire, programItems, likesInstrumentFilter, likesGenreFilter]);

  // Practice 7-day analytics & streak
  const practiceAnalytics = useMemo(() => {
    const days: { date: string; label: string; minutes: number }[] = [];
    const byDate = new Map<string, number>();
    for (const s of sessions) {
      byDate.set(s.practiced_on, (byDate.get(s.practiced_on) ?? 0) + s.duration_minutes);
    }

    const now = new Date();
    for (let offset = 6; offset >= 0; offset--) {
      const d = new Date(now);
      d.setDate(now.getDate() - offset);
      const iso = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString("en-US", { weekday: "short" });
      days.push({ date: iso, label, minutes: byDate.get(iso) ?? 0 });
    }

    const weekMinutes = days.reduce((acc, d) => acc + d.minutes, 0);
    const totalMinutes = sessions.reduce((acc, s) => acc + s.duration_minutes, 0);

    // Consecutive active day streak (counting today or starting from yesterday if today=0)
    let streak = 0;
    for (let offset = 0; offset < 60; offset++) {
      const d = new Date(now);
      d.setDate(now.getDate() - offset);
      const iso = d.toISOString().slice(0, 10);
      if ((byDate.get(iso) ?? 0) > 0) {
        streak++;
      } else if (offset === 0) {
        continue;
      } else {
        break;
      }
    }

    const maxDay = Math.max(30, ...days.map((d) => d.minutes));
    return { days, weekMinutes, totalMinutes, streak, maxDay };
  }, [sessions]);

  const filteredRepertoire = useMemo(() => {
    const q = repSearch.trim().toLowerCase();
    return repertoire.filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (q) {
        const hay = [
          r.works?.title,
          r.works?.catalog_display,
          r.works?.composers?.name,
          r.notes,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [repertoire, statusFilter, repSearch]);

  const activeProgram = programs.find((p) => p.id === selectedProgramId) ?? null;
  const half1 = programItems.filter((i) => i.half === 1);
  const half2 = programItems.filter((i) => i.half === 2);
  const half1Mins = half1.reduce(
    (sum, i) =>
      sum + (i.custom_duration_minutes ?? i.works?.duration_minutes ?? 0),
    0
  );
  const half2Mins = half2.reduce(
    (sum, i) =>
      sum + (i.custom_duration_minutes ?? i.works?.duration_minutes ?? 0),
    0
  );
  const intermissionMins =
    half2.length > 0 ? activeProgram?.intermission_minutes ?? 15 : 0;
  const totalConcertMins = half1Mins + half2Mins + intermissionMins;

  if (authLoading) {
    return (
      <div className="max-w-md mx-auto px-4 py-24 text-center text-stone-500">
        <Loader2 className="w-6 h-6 animate-spin mx-auto mb-3" />
        Loading My Studio...
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <div className="max-w-md mx-auto px-4 py-14 sm:py-20">
        <div className="bg-white dark:bg-[#191714] rounded-3xl border border-stone-200 dark:border-stone-800 p-8 shadow-sm space-y-6">
          <div className="space-y-2 text-center">
            <div className="w-12 h-12 rounded-2xl bg-[#1a1816] dark:bg-[#d4af6a] text-[#e8d5b0] dark:text-[#11100e] flex items-center justify-center mx-auto">
              <Bookmark className="w-6 h-6" />
            </div>
            <h1 className="font-serif text-2xl font-bold text-stone-900 dark:text-[#f3efe6]">
              Opus Archive Studio
            </h1>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              Sign in to track your repertoire, run the practice timer, and
              build shareable recital programs. Free Starter includes 20 tracked
              works &amp; 1 recital program.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#f3efe8] dark:bg-[#141210] border border-stone-200 dark:border-stone-800">
            {(
              [
                ["signin", "Sign In"],
                ["signup", "Sign Up"],
                ["magic", "Email Link"],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setAuthMode(m);
                  setAuthError(null);
                  setAuthNotice(null);
                }}
                className={`py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                  authMode === m
                    ? "bg-white dark:bg-[#23201c] text-stone-900 dark:text-stone-100 shadow-xs"
                    : "text-stone-500 dark:text-stone-400"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-stone-700 dark:text-stone-300 block">
                Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="musician@example.com"
                className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-stone-900 dark:text-stone-100"
              />
            </div>

            {authMode !== "magic" && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-stone-700 dark:text-stone-300 block">
                  Password
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-stone-900 dark:text-stone-100"
                />
              </div>
            )}

            {authError && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800/70 text-xs text-red-800 dark:text-red-200 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {authError}
              </div>
            )}

            {authNotice && (
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                <Check className="w-4 h-4 shrink-0" />
                {authNotice}
              </div>
            )}

            <button
              type="submit"
              disabled={authBusy}
              className="w-full py-2.5 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-sm font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              {authBusy
                ? "Please wait..."
                : authMode === "signup"
                  ? "Create Free Account"
                  : authMode === "magic"
                    ? "Send Login Link"
                    : "Sign In"}
            </button>
          </form>
        </div>
        </div>
        {(savedScores > 0 || activeTab === "scores") && (
          <div className="mx-auto max-w-5xl px-4 pb-16 sm:px-6">
            <MyScores onCount={setSavedScores} />
          </div>
        )}
      </>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-6">
      {/* Personal Cabinet 2.0 Musician Profile Header */}
      <div className="bg-white dark:bg-[#191714] rounded-3xl border border-stone-200/90 dark:border-stone-800/90 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5 print:hidden">
        <div className="flex items-start gap-4 min-w-0">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#1a1816] to-[#30281e] dark:from-[#d4af6a] dark:to-[#9a7432] text-[#f3efe6] dark:text-[#11100e] flex items-center justify-center font-serif text-xl font-bold shrink-0 shadow-sm">
            {getProfileInitials(profile?.display_name, user.email)}
          </div>
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[#1a1816] dark:text-[#f3efe6] leading-tight">
                {profile?.display_name || "My Studio"}
              </h1>
              {profile?.handle && (
                <span className="font-mono text-xs text-stone-500 dark:text-stone-400">
                  @{profile.handle}
                </span>
              )}
              <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 text-[#9a7432] dark:text-[#e5c27b] border border-amber-200/80 dark:border-amber-800/70">
                {getRoleLabel(profile?.role)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-500 dark:text-stone-400">
              <span>{user.email}</span>
              {profile?.location && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3 h-3 text-[#9a7432] dark:text-[#d4af6a]" />
                  {profile.location}
                </span>
              )}
              <span>·</span>
              {isUnlimited ? (
                <span className="text-[#9a7432] dark:text-[#d4af6a] font-semibold">
                  Unlimited Pro Access
                </span>
              ) : (
                <span>
                  Free Starter ({repertoire.length}/{FREE_REPERTOIRE_LIMIT} saved ·{" "}
                  {programs.length}/{FREE_PROGRAMS_LIMIT} program)
                </span>
              )}
            </div>

            {((profile?.primary_instruments?.length ?? 0) > 0 ||
              (profile?.favorite_eras?.length ?? 0) > 0) && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {(profile?.primary_instruments ?? []).map((inst) => (
                  <span
                    key={inst}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/80 dark:border-stone-800 text-[11px] font-medium text-stone-700 dark:text-stone-200"
                  >
                    <Music className="w-2.5 h-2.5 text-[#9a7432] dark:text-[#d4af6a]" />
                    {inst}
                  </span>
                ))}
                {(profile?.favorite_eras ?? []).slice(0, 4).map((era) => (
                  <span
                    key={era}
                    className="px-2 py-0.5 rounded-md bg-stone-100/80 dark:bg-stone-800/70 text-[11px] text-stone-500 dark:text-stone-400"
                  >
                    {era}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {profile?.is_public && profile?.handle && (
            <Link
              href={`/musicians/${profile.handle}`}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-xs font-medium text-stone-700 dark:text-stone-200 hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-colors"
            >
              <Globe2 className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
              Public Profile
            </Link>
          )}
          <button
            type="button"
            onClick={() => setProfileModalMode("edit")}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-xs font-medium text-stone-700 dark:text-stone-200 hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-colors cursor-pointer"
          >
            <Settings2 className="w-3.5 h-3.5" />
            {profile?.onboarding_completed ? "Edit Profile" : "Setup Profile"}
          </button>
          <button
            type="button"
            onClick={() => supabase.auth.signOut()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-800 text-xs font-medium text-stone-500 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </div>

      {/* Active Practice Stopwatch Bar */}
      {timerWork && (
        <div className="bg-gradient-to-r from-[#1a1816] to-[#2b241b] text-[#f3efe6] rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-md print:hidden">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#d4af6a] text-[#11100e] flex items-center justify-center shrink-0">
              <Timer className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] uppercase tracking-wider text-[#d4af6a] font-semibold block">
                Active Practice Session
              </span>
              <p className="font-serif text-base font-semibold truncate">
                {timerWork.title}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-mono text-2xl font-bold tracking-wider px-3 py-1 rounded-xl bg-black/30 text-[#d4af6a]">
              {formatStopwatch(timerSeconds)}
            </span>

            <input
              type="text"
              value={timerFocus}
              onChange={(e) => setTimerFocus(e.target.value)}
              placeholder="Session focus (e.g. Mvt. II intonation)..."
              className="px-3 py-2 text-xs rounded-xl bg-white/10 border border-white/15 text-white placeholder:text-stone-400 w-52"
            />

            <button
              type="button"
              onClick={() => setTimerRunning((r) => !r)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-semibold cursor-pointer"
            >
              {timerRunning ? (
                <>
                  <Pause className="w-3.5 h-3.5" />
                  Pause
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  Resume
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleFinishTimerSession}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#d4af6a] text-[#11100e] text-xs font-bold hover:opacity-90 cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" />
              Save Session
            </button>

            <button
              type="button"
              onClick={() => {
                setTimerRunning(false);
                setTimerWork(null);
                setTimerSeconds(0);
              }}
              className="text-xs text-stone-400 hover:text-white px-2 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-900 dark:text-emerald-200 flex items-center gap-2 print:hidden">
          <Check className="w-4 h-4 shrink-0" />
          {toast}
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-stone-200 dark:border-stone-800 pb-3 print:hidden">
        <button
          type="button"
          onClick={() => setActiveTab("repertoire")}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
            activeTab === "repertoire"
              ? "bg-[#1a1816] dark:bg-[#f3efe6] text-white dark:text-[#11100e]"
              : "text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
          }`}
        >
          <Bookmark className="w-4 h-4" />
          Repertoire ({repertoire.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("practice")}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
            activeTab === "practice"
              ? "bg-[#1a1816] dark:bg-[#f3efe6] text-white dark:text-[#11100e]"
              : "text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
          }`}
        >
          <Timer className="w-4 h-4" />
          Practice Timer &amp; Stats ({practiceAnalytics.weekMinutes}m/wk)
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("programs")}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
            activeTab === "programs"
              ? "bg-[#1a1816] dark:bg-[#f3efe6] text-white dark:text-[#11100e]"
              : "text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
          }`}
        >
          <BookOpen className="w-4 h-4" />
          Recital Programs ({programs.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("scores")}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
            activeTab === "scores"
              ? "bg-[#1a1816] dark:bg-[#f3efe6] text-white dark:text-[#11100e]"
              : "text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
          }`}
        >
          <FileMusic className="w-4 h-4" />
          My Scores ({savedScores})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("layers")}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
            activeTab === "layers"
              ? "bg-[#1a1816] dark:bg-[#f3efe6] text-white dark:text-[#11100e]"
              : "text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
          }`}
        >
          <Layers className="w-4 h-4" />
          Score Layers ({myScoreLayers.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("reflections")}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
            activeTab === "reflections"
              ? "bg-[#1a1816] dark:bg-[#f3efe6] text-white dark:text-[#11100e]"
              : "text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
          }`}
        >
          <MessageSquare className="w-4 h-4" />
          My Reflections ({myReflections.length})
        </button>
      </div>

      {/* TAB 1: REPERTOIRE TRACKER */}
      {activeTab === "repertoire" && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {(["learning", "ready", "performed", "wishlist"] as const).map(
              (st) => {
                const count = repertoire.filter((r) => r.status === st).length;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() =>
                      setStatusFilter(statusFilter === st ? "all" : st)
                    }
                    className={`text-left p-4 rounded-2xl border transition-colors cursor-pointer ${
                      statusFilter === st
                        ? "bg-amber-50/70 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700"
                        : "bg-white dark:bg-[#191714] border-stone-200 dark:border-stone-800 hover:border-stone-400 dark:hover:border-stone-600"
                    }`}
                  >
                    <span className="text-[11px] uppercase tracking-wider font-semibold text-stone-500 dark:text-stone-400">
                      {STATUS_META[st].label}
                    </span>
                    <p className="font-serif text-2xl font-bold text-stone-900 dark:text-[#f3efe6] mt-1">
                      {count}
                    </p>
                  </button>
                );
              }
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-3 justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={repSearch}
                onChange={(e) => setRepSearch(e.target.value)}
                placeholder="Filter your repertoire..."
                className="w-full pl-10 pr-4 py-2 text-sm bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-800 rounded-xl text-stone-900 dark:text-stone-100"
              />
            </div>

            <div className="flex items-center gap-2">
              {repertoire.length > 0 && (
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191714] text-xs font-medium text-stone-700 dark:text-stone-200 hover:border-stone-400 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export CSV
                </button>
              )}
              <button
                type="button"
                onClick={() => setPickerTarget({ mode: "repertoire" })}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add Work
              </button>
            </div>
          </div>

          {filteredRepertoire.length === 0 ? (
            <div className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200 dark:border-stone-800 p-10 text-center space-y-3">
              <Music className="w-8 h-8 text-stone-400 mx-auto" />
              <p className="text-sm text-stone-600 dark:text-stone-400">
                {repertoire.length === 0
                  ? "Your repertoire library is empty. Add your first piece from the catalog!"
                  : "No pieces match your current filter."}
              </p>
              {repertoire.length === 0 && (
                <button
                  type="button"
                  onClick={() => setPickerTarget({ mode: "repertoire" })}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Add First Work
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-stone-200/70 dark:divide-stone-800/80 bg-white dark:bg-[#191714] rounded-2xl border border-stone-200 dark:border-stone-800 overflow-hidden">
              {filteredRepertoire.map((entry) => {
                const w = entry.works;
                const mov = entry.work_movements;
                const movDur = formatSecMMSS(mov?.duration_seconds);
                return (
                  <div
                    key={entry.id}
                    className="p-4 sm:p-5 space-y-3 hover:bg-[#faf8f4]/50 dark:hover:bg-[#221f1b]/50 transition-colors"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          {w?.catalog_display && (
                            <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300">
                              {w.catalog_display}
                            </span>
                          )}
                          <Link
                            href={`/works/${w?.slug || entry.work_id}`}
                            className="font-serif text-base font-semibold text-stone-900 dark:text-[#f3efe6] hover:text-[#9a7432] dark:hover:text-[#d4af6a]"
                          >
                            {w?.title ?? `Work #${entry.work_id}`}
                          </Link>
                          {mov && (
                            <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 text-[#8a6526] dark:text-[#e3c27d] border border-amber-200/80 dark:border-amber-800/70">
                              {mov.label ? `${mov.label} ` : ""}
                              {mov.title}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-stone-500 dark:text-stone-400">
                          {w?.composers?.name}
                          {movDur
                            ? ` · ${movDur}`
                            : w?.duration_minutes
                              ? ` · ~${w.duration_minutes} min`
                              : ""}
                          {entry.last_practiced_at
                            ? ` · Last practiced ${entry.last_practiced_at}`
                            : ""}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            startTimerForWork(
                              entry.work_id,
                              w?.title ?? `Work #${entry.work_id}`
                            )
                          }
                          className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold cursor-pointer"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          Practice Timer
                        </button>

                        <select
                          value={entry.status}
                          onChange={(e) =>
                            handleUpdateRepertoire(entry.id, {
                              status: e.target.value,
                            })
                          }
                          aria-label="Piece status"
                          className={`text-xs font-semibold px-2.5 py-1 rounded-full border cursor-pointer ${
                            STATUS_META[entry.status]?.badge ?? ""
                          }`}
                        >
                          {Object.entries(STATUS_META).map(([k, v]) => (
                            <option
                              key={k}
                              value={k}
                              className="bg-white dark:bg-[#191714] text-stone-900 dark:text-stone-100"
                            >
                              {v.label}
                            </option>
                          ))}
                        </select>

                        <div className="inline-flex items-center gap-0.5 px-2 py-1 rounded-lg bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800">
                          {[1, 2, 3, 4, 5].map((n) => (
                            <button
                              key={n}
                              type="button"
                              title={`Difficulty ${n}/5`}
                              onClick={() =>
                                handleUpdateRepertoire(entry.id, {
                                  difficulty: entry.difficulty === n ? null : n,
                                })
                              }
                              className="cursor-pointer"
                            >
                              <Star
                                className={`w-3.5 h-3.5 ${
                                  (entry.difficulty ?? 0) >= n
                                    ? "text-amber-500 fill-amber-500"
                                    : "text-stone-300 dark:text-stone-700"
                                }`}
                              />
                            </button>
                          ))}
                        </div>

                        {w?.imslp_url && (
                          <a
                            href={w.imslp_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/70 text-xs font-medium text-[#8a6526] dark:text-[#e3c27d]"
                          >
                            <FileMusic className="w-3 h-3" />
                            Score
                          </a>
                        )}

                        <button
                          type="button"
                          onClick={() => handleDeleteRepertoire(entry.id)}
                          title="Remove"
                          className="p-1.5 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {editingNotesId === entry.id ? (
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={notesDraft}
                          onChange={(e) => setNotesDraft(e.target.value)}
                          placeholder="Bowings, fingerings, tempo target, edition notes..."
                          className="flex-1 px-3 py-1.5 text-xs rounded-lg bg-[#faf8f4] dark:bg-[#141210] border border-stone-300 dark:border-stone-700 text-stone-900 dark:text-stone-100"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            await handleUpdateRepertoire(entry.id, {
                              notes: notesDraft.trim() || null,
                            });
                            setEditingNotesId(null);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold cursor-pointer"
                        >
                          Save
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingNotesId(entry.id);
                          setNotesDraft(entry.notes ?? "");
                        }}
                        className="text-xs text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200 cursor-pointer text-left"
                      >
                        {entry.notes ? (
                          <span>📝 {entry.notes}</span>
                        ) : (
                          <span className="italic opacity-70">
                            + Add private practice / fingering notes...
                          </span>
                        )}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: PRACTICE TIMER & WEEKLY ANALYTICS */}
      {activeTab === "practice" && (
        <div className="space-y-6">
          {/* Stats Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200 dark:border-stone-800 p-4">
              <span className="text-[11px] uppercase tracking-wider font-semibold text-stone-500">
                Last 7 Days
              </span>
              <p className="font-serif text-2xl font-bold text-stone-900 dark:text-[#f3efe6] mt-1">
                {practiceAnalytics.weekMinutes} min
              </p>
            </div>
            <div className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200 dark:border-stone-800 p-4">
              <span className="text-[11px] uppercase tracking-wider font-semibold text-stone-500 flex items-center gap-1">
                <Flame className="w-3.5 h-3.5 text-amber-500" />
                Day Streak
              </span>
              <p className="font-serif text-2xl font-bold text-stone-900 dark:text-[#f3efe6] mt-1">
                {practiceAnalytics.streak}{" "}
                {practiceAnalytics.streak === 1 ? "day" : "days"}
              </p>
            </div>
            <div className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200 dark:border-stone-800 p-4">
              <span className="text-[11px] uppercase tracking-wider font-semibold text-stone-500">
                Total Logged
              </span>
              <p className="font-serif text-2xl font-bold text-stone-900 dark:text-[#f3efe6] mt-1">
                {(practiceAnalytics.totalMinutes / 60).toFixed(1)} hrs
              </p>
            </div>
            <div className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200 dark:border-stone-800 p-4">
              <span className="text-[11px] uppercase tracking-wider font-semibold text-stone-500">
                Sessions
              </span>
              <p className="font-serif text-2xl font-bold text-stone-900 dark:text-[#f3efe6] mt-1">
                {sessions.length}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* 7-Day Bar Chart */}
            <div className="lg:col-span-2 bg-white dark:bg-[#191714] rounded-2xl border border-stone-200 dark:border-stone-800 p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-serif text-lg font-bold text-stone-900 dark:text-[#f3efe6]">
                  7-Day Practice Activity
                </h2>
                <span className="text-xs text-stone-400">Minutes / day</span>
              </div>

              <div className="h-44 flex items-end justify-between gap-3 pt-6">
                {practiceAnalytics.days.map((d) => {
                  const pct = Math.round(
                    (d.minutes / practiceAnalytics.maxDay) * 100
                  );
                  return (
                    <div
                      key={d.date}
                      className="flex-1 flex flex-col items-center gap-2 h-full justify-end"
                    >
                      <span className="font-mono text-[11px] text-stone-500 dark:text-stone-400">
                        {d.minutes > 0 ? `${d.minutes}m` : ""}
                      </span>
                      <div className="w-full max-w-12 bg-stone-100 dark:bg-[#141210] rounded-t-xl h-28 flex items-end overflow-hidden">
                        <div
                          className="w-full bg-[#9a7432] dark:bg-[#d4af6a] rounded-t-xl transition-all"
                          style={{
                            height: `${d.minutes > 0 ? Math.max(8, pct) : 0}%`,
                          }}
                        />
                      </div>
                      <span className="text-[11px] font-medium text-stone-500">
                        {d.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Log Manual Session Form */}
            <form
              onSubmit={handleLogManualSession}
              className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200 dark:border-stone-800 p-6 space-y-3.5"
            >
              <h2 className="font-serif text-lg font-bold text-stone-900 dark:text-[#f3efe6]">
                Log Practice Session
              </h2>
              {repertoire.length === 0 ? (
                <p className="text-xs text-stone-500">
                  Add a work to your Repertoire first to start timing or logging
                  sessions.
                </p>
              ) : (
                <>
                  <div className="space-y-1">
                    <label className="text-xs text-stone-500 block">Piece</label>
                    <select
                      required
                      value={manualWorkId}
                      onChange={(e) => setManualWorkId(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-stone-900 dark:text-stone-100"
                    >
                      <option value="">Select piece...</option>
                      {repertoire.map((r) => (
                        <option key={r.work_id} value={r.work_id}>
                          {r.works?.title ?? `Work #${r.work_id}`}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <label className="text-xs text-stone-500 block">
                        Minutes
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={720}
                        required
                        value={manualMinutes}
                        onChange={(e) => setManualMinutes(Number(e.target.value))}
                        className="w-full px-3 py-2 text-xs rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-stone-900 dark:text-stone-100"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs text-stone-500 block">Date</label>
                      <input
                        type="date"
                        required
                        value={manualDate}
                        onChange={(e) => setManualDate(e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-stone-900 dark:text-stone-100"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs text-stone-500 block">
                      Focus / Notes
                    </label>
                    <input
                      type="text"
                      value={manualNotes}
                      onChange={(e) => setManualNotes(e.target.value)}
                      placeholder="e.g. Coda spiccato at ♩=116"
                      className="w-full px-3 py-2 text-xs rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-stone-900 dark:text-stone-100"
                    />
                  </div>

                  <div className="flex gap-2 pt-1">
                    <button
                      type="submit"
                      className="flex-1 py-2 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold cursor-pointer"
                    >
                      Save Log
                    </button>
                    {manualWorkId && (
                      <button
                        type="button"
                        onClick={() => {
                          const found = repertoire.find(
                            (r) => String(r.work_id) === manualWorkId
                          );
                          startTimerForWork(
                            Number(manualWorkId),
                            found?.works?.title ?? "Practice"
                          );
                        }}
                        className="px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-medium cursor-pointer inline-flex items-center gap-1"
                      >
                        <Play className="w-3 h-3" />
                        Live Timer
                      </button>
                    )}
                  </div>
                </>
              )}
            </form>
          </div>

          {/* Session History */}
          {sessions.length > 0 && (
            <div className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200 dark:border-stone-800 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-stone-200 dark:border-stone-800">
                <h3 className="font-serif font-bold text-base text-stone-900 dark:text-[#f3efe6]">
                  Recent Practice Sessions
                </h3>
              </div>
              <div className="divide-y divide-stone-100 dark:divide-stone-800">
                {sessions.map((s) => (
                  <div
                    key={s.id}
                    className="px-5 py-3 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-stone-900 dark:text-stone-100 truncate">
                        {s.works?.title ?? `Work #${s.work_id}`}{" "}
                        <span className="font-normal text-stone-400">
                          · {s.works?.composers?.name}
                        </span>
                      </p>
                      {s.focus_notes && (
                        <p className="text-stone-500 dark:text-stone-400 mt-0.5">
                          {s.focus_notes}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono font-semibold text-[#9a7432] dark:text-[#d4af6a]">
                        {s.duration_minutes}m
                      </span>
                      <span className="font-mono text-stone-400">
                        {s.practiced_on}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteSession(s.id)}
                        className="text-stone-400 hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: RECITAL PROGRAM BUILDER */}
      {activeTab === "programs" && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
            <div className="flex flex-wrap items-center gap-2">
              {programs.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedProgramId(p.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                    selectedProgramId === p.id
                      ? "bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] border-transparent"
                      : "bg-white dark:bg-[#191714] border-stone-200 dark:border-stone-800 text-stone-700 dark:text-stone-200"
                  }`}
                >
                  {p.title}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setShowNewProgram((v) => !v)}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl border border-dashed border-stone-300 dark:border-stone-700 text-xs font-medium text-stone-600 dark:text-stone-300 hover:border-[#d4af6a] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                New Program
              </button>
            </div>

            {activeProgram && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleToggleShareProgram(activeProgram)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                    activeProgram.is_public
                      ? "bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200"
                      : "border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191714] text-stone-700 dark:text-stone-200"
                  }`}
                >
                  <Share2 className="w-3.5 h-3.5" />
                  {activeProgram.is_public ? "Shared Publicly" : "Share Link"}
                </button>

                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print / Export PDF
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteProgram(activeProgram.id)}
                  className="p-2 rounded-xl border border-stone-200 dark:border-stone-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 cursor-pointer"
                  title="Delete Program"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {/* Shareable Link Banner */}
          {activeProgram?.is_public && activeProgram.share_slug && (
            <div className="p-3.5 rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs print:hidden">
              <div className="min-w-0">
                <span className="font-semibold text-emerald-900 dark:text-emerald-200 block">
                  Public Recital Link Active (send to your pianist, teacher, or venue):
                </span>
                <code className="font-mono text-[11px] text-emerald-800 dark:text-emerald-300 truncate block">
                  {typeof window !== "undefined" ? window.location.origin : ""}
                  /programs/{activeProgram.share_slug}
                </code>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleCopyShareUrl(activeProgram.share_slug!)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white dark:bg-[#191714] border border-emerald-300 dark:border-emerald-700 font-semibold text-emerald-900 dark:text-emerald-200 cursor-pointer"
                >
                  {copiedShare ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy Link
                    </>
                  )}
                </button>
                <Link
                  href={`/programs/${activeProgram.share_slug}`}
                  target="_blank"
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-800 text-white font-semibold"
                >
                  Open
                  <ExternalLink className="w-3 h-3" />
                </Link>
              </div>
            </div>
          )}

          {showNewProgram && (
            <form
              onSubmit={handleCreateProgram}
              className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200 dark:border-stone-800 p-5 space-y-4 print:hidden"
            >
              <h2 className="font-serif text-lg font-bold text-stone-900 dark:text-[#f3efe6]">
                Create Recital Program
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
                <input
                  required
                  placeholder="Program Title (e.g. Spring Recital)"
                  value={newProgram.title}
                  onChange={(e) =>
                    setNewProgram({ ...newProgram, title: e.target.value })
                  }
                  className="px-3 py-2 rounded-lg bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-stone-900 dark:text-stone-100"
                />
                <input
                  placeholder="Performer(s) (e.g. Cello & Piano)"
                  value={newProgram.performer_name}
                  onChange={(e) =>
                    setNewProgram({
                      ...newProgram,
                      performer_name: e.target.value,
                    })
                  }
                  className="px-3 py-2 rounded-lg bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-stone-900 dark:text-stone-100"
                />
                <input
                  placeholder="Venue (optional)"
                  value={newProgram.venue}
                  onChange={(e) =>
                    setNewProgram({ ...newProgram, venue: e.target.value })
                  }
                  className="px-3 py-2 rounded-lg bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-stone-900 dark:text-stone-100"
                />
                <input
                  type="date"
                  value={newProgram.event_date}
                  onChange={(e) =>
                    setNewProgram({ ...newProgram, event_date: e.target.value })
                  }
                  className="px-3 py-2 rounded-lg bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-stone-900 dark:text-stone-100"
                />
                <input
                  type="number"
                  min={0}
                  max={45}
                  value={newProgram.intermission_minutes}
                  onChange={(e) =>
                    setNewProgram({
                      ...newProgram,
                      intermission_minutes: Number(e.target.value),
                    })
                  }
                  placeholder="Intermission (min)"
                  className="px-3 py-2 rounded-lg bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-stone-900 dark:text-stone-100"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewProgram(false)}
                  className="px-4 py-2 rounded-xl border border-stone-200 dark:border-stone-700 text-xs cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold cursor-pointer"
                >
                  Create Program
                </button>
              </div>
            </form>
          )}

          {!activeProgram ? (
            <div className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200 dark:border-stone-800 p-10 text-center space-y-3">
              <Sparkles className="w-8 h-8 text-stone-400 mx-auto" />
              <p className="text-sm text-stone-600 dark:text-stone-400">
                Build a concert program with Half I, Intermission, Half II,
                auto-calculated stage timing, and shareable links.
              </p>
              <button
                type="button"
                onClick={() => setShowNewProgram(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Create First Recital Program
              </button>
            </div>
          ) : (
            <div className="bg-white dark:bg-[#191714] rounded-3xl border border-stone-200 dark:border-stone-800 p-6 sm:p-10 space-y-8 print:border-0 print:p-0 print:shadow-none">
              <div className="text-center space-y-2 border-b border-stone-200 dark:border-stone-800 pb-6">
                <span className="text-[10px] uppercase tracking-[0.22em] text-[#9a7432] dark:text-[#d4af6a] font-semibold">
                  Concert Program
                </span>
                <h2 className="font-serif text-3xl font-bold text-stone-900 dark:text-[#f3efe6]">
                  {activeProgram.title}
                </h2>
                {activeProgram.performer_name && (
                  <p className="font-serif text-sm text-stone-700 dark:text-stone-200">
                    {activeProgram.performer_name}
                  </p>
                )}
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  {[activeProgram.venue, activeProgram.event_date]
                    .filter(Boolean)
                    .join(" · ") || "Opus Archive Recital Sheet"}
                </p>

                <div className="pt-3 flex flex-wrap items-center justify-center gap-3 text-xs font-mono">
                  <span className="px-3 py-1 rounded-full bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800">
                    Half I: <strong>{half1Mins}m</strong>
                  </span>
                  {intermissionMins > 0 && (
                    <span className="px-3 py-1 rounded-full bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800">
                      Intermission: <strong>{intermissionMins}m</strong>
                    </span>
                  )}
                  {half2.length > 0 && (
                    <span className="px-3 py-1 rounded-full bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800">
                      Half II: <strong>{half2Mins}m</strong>
                    </span>
                  )}
                  <span className="px-3 py-1 rounded-full bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-[#8a6526] dark:text-[#e3c27d]">
                    <Clock className="w-3 h-3 inline mr-1" />
                    Total: <strong>{totalConcertMins} min</strong>
                  </span>
                </div>
              </div>

              {([1, 2] as const).map((halfNum) => {
                const list = halfNum === 1 ? half1 : half2;
                const mins = halfNum === 1 ? half1Mins : half2Mins;
                return (
                  <div key={halfNum} className="space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <h3 className="font-serif text-lg font-bold text-stone-900 dark:text-[#f3efe6]">
                        {halfNum === 1 ? "First Half" : "Second Half"}{" "}
                        <span className="text-xs font-mono font-normal text-stone-400">
                          (~{mins} min)
                        </span>
                      </h3>
                      <div className="flex items-center gap-2 print:hidden">
                        <button
                          type="button"
                          onClick={() =>
                            setCoPilotHalf((prev) =>
                              prev === halfNum ? null : halfNum
                            )
                          }
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                            coPilotHalf === halfNum
                              ? "bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-[#8a6526] dark:text-[#e3c27d]"
                              : "border-amber-200/80 dark:border-amber-800/60 bg-amber-50/40 dark:bg-amber-950/20 text-[#8a6526] dark:text-[#e3c27d] hover:border-[#d4af6a]"
                          }`}
                        >
                          <Wand2 className="w-3.5 h-3.5" />
                          Suggest Half {halfNum === 1 ? "I" : "II"}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPickerTarget({ mode: "program", half: halfNum })
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-xs font-medium text-stone-700 dark:text-stone-200 hover:border-[#d4af6a] cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Add Work
                        </button>
                      </div>
                    </div>

                    {coPilotHalf === halfNum && (
                      <ProgramCoPilotPanel
                        half1WorkIds={half1.map((i) => i.work_id)}
                        half2WorkIds={half2.map((i) => i.work_id)}
                        half1Minutes={half1Mins}
                        half2Minutes={half2Mins}
                        performerHint={activeProgram.performer_name}
                        targetHalf={halfNum}
                        onAddSingleWork={(w, h) =>
                          handleAddCuratorWorksToProgram([w], h)
                        }
                        onAddPackage={(ws, h) =>
                          handleAddCuratorWorksToProgram(ws, h)
                        }
                        onClose={() => setCoPilotHalf(null)}
                      />
                    )}

                    {list.length === 0 ? (
                      halfNum === 2 && half1.length > 0 && coPilotHalf !== 2 ? (
                        <div className="p-4 rounded-2xl border border-dashed border-amber-300/80 dark:border-amber-800/70 bg-amber-50/40 dark:bg-amber-950/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
                          <div className="space-y-0.5">
                            <p className="text-xs font-semibold text-stone-800 dark:text-stone-100">
                              Need ideas for the Second Half?
                            </p>
                            <p className="text-xs text-stone-500 dark:text-stone-400">
                              Get 3 musicology-curated Half II options matched to
                              your First Half ensemble, era arc, and recital timing.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setCoPilotHalf(2)}
                            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 cursor-pointer shrink-0"
                          >
                            <Wand2 className="w-3.5 h-3.5" />
                            Suggest Second Half
                          </button>
                        </div>
                      ) : (
                        <p className="text-xs italic text-stone-400 py-3 print:hidden">
                          No works in {halfNum === 1 ? "First" : "Second"} Half
                          yet.
                        </p>
                      )
                    ) : (
                      <div className="space-y-2.5">
                        {list.map((item, idx) => {
                          const w = item.works;
                          const c = w?.composers;
                          const mov = item.work_movements;
                          const exactSec =
                            item.custom_duration_seconds ??
                            mov?.duration_seconds ??
                            null;
                          const exactFormatted = formatSecMMSS(exactSec);
                          const dur =
                            item.custom_duration_minutes ??
                            w?.duration_minutes ??
                            0;
                          return (
                            <div
                              key={item.id}
                              className="p-4 rounded-2xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/80 dark:border-stone-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                            >
                              <div className="space-y-0.5 min-w-0">
                                <p className="text-xs font-semibold uppercase tracking-wider text-[#9a7432] dark:text-[#d4af6a]">
                                  {c?.name}
                                  {c
                                    ? ` (${c.birth_year}–${c.death_year ?? ""})`
                                    : ""}
                                </p>
                                <Link
                                  href={`/works/${w?.slug || item.work_id}`}
                                  className="font-serif text-base font-semibold text-stone-900 dark:text-[#f3efe6] hover:underline block"
                                >
                                  {w?.title}
                                  {w?.catalog_display
                                    ? `, ${w.catalog_display}`
                                    : ""}
                                </Link>
                                {mov && (
                                  <p className="text-xs font-medium text-[#8a6526] dark:text-[#e3c27d]">
                                    {mov.label ? `${mov.label} ` : ""}
                                    {mov.title}
                                  </p>
                                )}
                                {w?.description && !mov && (
                                  <p className="text-xs text-stone-500 dark:text-stone-400 line-clamp-2 pt-0.5">
                                    {w.description}
                                  </p>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="font-mono text-xs text-stone-500 dark:text-stone-400 mr-1">
                                  {exactFormatted ?? (dur ? `~${dur} min` : "—")}
                                </span>
                                <div className="flex items-center gap-1 print:hidden">
                                  <button
                                    type="button"
                                    disabled={idx === 0}
                                    onClick={() => handleMoveItem(item, -1)}
                                    className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-700 disabled:opacity-30 cursor-pointer"
                                    title="Move up"
                                  >
                                    <ArrowUp className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === list.length - 1}
                                    onClick={() => handleMoveItem(item, 1)}
                                    className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-700 disabled:opacity-30 cursor-pointer"
                                    title="Move down"
                                  >
                                    <ArrowDown className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSwapHalf(item)}
                                    className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-700 cursor-pointer"
                                    title="Move to other half"
                                  >
                                    <ArrowLeftRight className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleRemoveProgramItem(item.id)
                                    }
                                    className="p-1.5 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 cursor-pointer"
                                    title="Remove"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {halfNum === 1 && half2.length > 0 && (
                      <div className="py-3 text-center text-xs uppercase tracking-[0.2em] text-stone-400 dark:text-stone-500 border-y border-dashed border-stone-200 dark:border-stone-800">
                        — Intermission ({activeProgram.intermission_minutes}{" "}
                        minutes) —
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* From Your Likes — Personal Cabinet Program Suggestions */}
          {activeProgram && (
            <section className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200/90 dark:border-stone-800/90 p-5 sm:p-6 space-y-4 print:hidden">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-serif text-lg font-bold text-stone-900 dark:text-[#f3efe6] flex items-center gap-2">
                    <Heart className="w-4 h-4 text-rose-500 fill-current" />
                    From Your Likes &amp; Saved Repertoire
                  </h3>
                  <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                    Works and movements you liked across Opus Archive — filter by
                    instrument or genre and add directly to Half I or Half II.
                  </p>
                </div>
                {likedProgramSuggestions.totalCount > 0 && (
                  <span className="text-xs font-mono text-stone-500 dark:text-stone-400">
                    {likedProgramSuggestions.items.length} of{" "}
                    {likedProgramSuggestions.totalCount} saved
                  </span>
                )}
              </div>

              {likedProgramSuggestions.totalCount === 0 ? (
                <div className="p-5 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-dashed border-stone-200 dark:border-stone-800 text-center space-y-1.5">
                  <p className="text-xs text-stone-600 dark:text-stone-300">
                    No liked works or movements yet.
                  </p>
                  <p className="text-[11px] text-stone-500 dark:text-stone-400">
                    Tap <strong>♡ Like</strong> on any work or movement while
                    exploring the catalog and it will appear here ready for
                    programming.
                  </p>
                </div>
              ) : (
                <>
                  {/* Instrument & Genre Filter Pills */}
                  {(likedProgramSuggestions.instruments.length > 0 ||
                    likedProgramSuggestions.genres.length > 1) && (
                    <div className="flex flex-wrap items-center gap-2">
                      {likedProgramSuggestions.instruments.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] uppercase tracking-wider font-semibold text-stone-400 mr-0.5">
                            Instrument:
                          </span>
                          <button
                            type="button"
                            onClick={() => setLikesInstrumentFilter("all")}
                            className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors cursor-pointer ${
                              likesInstrumentFilter === "all"
                                ? "bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] border-transparent"
                                : "border-stone-200 dark:border-stone-800 text-stone-600 dark:text-stone-300 hover:border-[#d4af6a]"
                            }`}
                          >
                            All
                          </button>
                          {likedProgramSuggestions.instruments
                            .slice(0, 8)
                            .map((inst) => (
                              <button
                                key={inst}
                                type="button"
                                onClick={() =>
                                  setLikesInstrumentFilter((cur) =>
                                    cur === inst ? "all" : inst
                                  )
                                }
                                className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors cursor-pointer ${
                                  likesInstrumentFilter === inst
                                    ? "bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] border-transparent"
                                    : "border-stone-200 dark:border-stone-800 text-stone-600 dark:text-stone-300 hover:border-[#d4af6a]"
                                }`}
                              >
                                {inst}
                              </button>
                            ))}
                        </div>
                      )}

                      {likedProgramSuggestions.genres.length > 1 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] uppercase tracking-wider font-semibold text-stone-400 mr-0.5">
                            Genre:
                          </span>
                          <button
                            type="button"
                            onClick={() => setLikesGenreFilter("all")}
                            className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors cursor-pointer ${
                              likesGenreFilter === "all"
                                ? "bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] border-transparent"
                                : "border-stone-200 dark:border-stone-800 text-stone-600 dark:text-stone-300 hover:border-[#d4af6a]"
                            }`}
                          >
                            All
                          </button>
                          {likedProgramSuggestions.genres
                            .slice(0, 8)
                            .map((g) => (
                              <button
                                key={g}
                                type="button"
                                onClick={() =>
                                  setLikesGenreFilter((cur) =>
                                    cur === g ? "all" : g
                                  )
                                }
                                className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors cursor-pointer ${
                                  likesGenreFilter === g
                                    ? "bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] border-transparent"
                                    : "border-stone-200 dark:border-stone-800 text-stone-600 dark:text-stone-300 hover:border-[#d4af6a]"
                                }`}
                              >
                                {g}
                              </button>
                            ))}
                        </div>
                      )}
                    </div>
                  )}

                  {likedProgramSuggestions.items.length === 0 ? (
                    <p className="text-xs italic text-stone-400 py-2">
                      No liked items match those instrument/genre filters.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {likedProgramSuggestions.items.slice(0, 12).map((entry) => {
                        const w = entry.works!;
                        const mov = entry.work_movements;
                        const alreadyIn =
                          likedProgramSuggestions.inProgramKeys.has(
                            `${entry.work_id}:${entry.movement_id ?? "all"}`
                          );
                        const movDur = formatSecMMSS(mov?.duration_seconds);
                        return (
                          <div
                            key={entry.id}
                            className="p-3.5 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/80 dark:border-stone-800 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[11px] font-semibold text-[#9a7432] dark:text-[#d4af6a] truncate">
                                  {w.composers?.name}
                                </span>
                                {w.genre && (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-white dark:bg-[#1e1b17] border border-stone-200/80 dark:border-stone-800 text-stone-500 dark:text-stone-400">
                                    {w.genre}
                                  </span>
                                )}
                                {alreadyIn && (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-medium">
                                    In program
                                  </span>
                                )}
                              </div>
                              <Link
                                href={`/works/${w.slug || w.id}`}
                                className="font-serif text-sm font-semibold text-stone-900 dark:text-[#f3efe6] hover:underline block truncate"
                              >
                                {w.title}
                                {w.catalog_display ? `, ${w.catalog_display}` : ""}
                              </Link>
                              <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
                                {mov
                                  ? `${mov.label ? `${mov.label} ` : ""}${mov.title}${
                                      movDur ? ` · ${movDur}` : ""
                                    }`
                                  : [
                                      w.key_signature,
                                      w.duration_minutes
                                        ? `~${w.duration_minutes}m`
                                        : null,
                                    ]
                                      .filter(Boolean)
                                      .join(" · ") || "Full work"}
                              </p>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  handleAddLikedEntryToProgram(entry, 1)
                                }
                                className="px-2 py-1 rounded-lg bg-white dark:bg-[#211e1a] border border-stone-200 dark:border-stone-700 text-[11px] font-semibold text-stone-700 dark:text-stone-200 hover:border-[#d4af6a] hover:text-[#9a7432] dark:hover:text-[#d4af6a] cursor-pointer transition-colors"
                              >
                                + Half I
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleAddLikedEntryToProgram(entry, 2)
                                }
                                className="px-2 py-1 rounded-lg bg-white dark:bg-[#211e1a] border border-stone-200 dark:border-stone-700 text-[11px] font-semibold text-stone-700 dark:text-stone-200 hover:border-[#d4af6a] hover:text-[#9a7432] dark:hover:text-[#d4af6a] cursor-pointer transition-colors"
                              >
                                + Half II
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </section>
          )}
        </div>
      )}

      {/* PDFs saved on this device */}
      {activeTab === "scores" && <MyScores onCount={setSavedScores} />}

      {/* TAB 4: MY SCORE OVERLAY LAYERS */}
      {activeTab === "layers" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-serif text-xl font-bold text-stone-900 dark:text-[#f3efe6]">
                My Score Overlay Layers
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Bowing, fingering, and performance layers you authored or forked
                on IMSLP editions.
              </p>
            </div>
            <Link
              href="/works"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-medium text-stone-700 dark:text-stone-200 hover:border-[#d4af6a]"
            >
              <FileMusic className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
              Browse IMSLP Scores
            </Link>
          </div>

          {myScoreLayers.length === 0 ? (
            <div className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200 dark:border-stone-800 p-10 text-center space-y-2">
              <Layers className="w-8 h-8 text-stone-400 mx-auto" />
              <p className="text-sm font-medium text-stone-800 dark:text-stone-200">
                No score overlay layers yet
              </p>
              <p className="text-xs text-stone-500 dark:text-stone-400 max-w-md mx-auto">
                Open any work with IMSLP sheet music, launch{" "}
                <strong>Preview on Local PDF</strong>, and fork or create a
                bowing/fingering layer — it will appear right here.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {myScoreLayers.map((layer) => (
                <div
                  key={layer.id}
                  className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200/90 dark:border-stone-800/90 p-4 space-y-2.5 flex flex-col justify-between"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 text-[#9a7432] dark:text-[#e5c27b] border border-amber-200/80 dark:border-amber-800/70">
                        {layer.layer_type}
                        {layer.instrument ? ` · ${layer.instrument}` : ""}
                      </span>
                      <span className="font-mono text-[11px] text-stone-400">
                        v{layer.version} · {layer.mark_count} marks
                      </span>
                    </div>
                    <h3 className="font-serif text-base font-bold text-stone-900 dark:text-[#f3efe6]">
                      {layer.title}
                    </h3>
                    {layer.works && (
                      <Link
                        href={`/works/${layer.works.slug || layer.work_id}`}
                        className="text-xs text-[#9a7432] dark:text-[#d4af6a] hover:underline block truncate"
                      >
                        {layer.works.composers?.name
                          ? `${layer.works.composers.name} — `
                          : ""}
                        {layer.works.title}
                        {layer.works.catalog_display
                          ? ` (${layer.works.catalog_display})`
                          : ""}
                      </Link>
                    )}
                    {layer.description && (
                      <p className="text-xs text-stone-500 dark:text-stone-400 line-clamp-2">
                        {layer.description}
                      </p>
                    )}
                  </div>

                  <div className="pt-2 border-t border-stone-100 dark:border-stone-800 flex items-center justify-between gap-2 text-xs">
                    <span className="text-[11px] text-stone-400 capitalize">
                      {layer.visibility}
                    </span>
                    <div className="flex items-center gap-2">
                      {layer.share_code && (
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(layer.share_code!);
                            showToast(`Copied share code: ${layer.share_code}`);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-stone-200 dark:border-stone-700 text-[11px] font-mono text-stone-600 dark:text-stone-300 hover:border-[#d4af6a] cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          {layer.share_code}
                        </button>
                      )}
                      <Link
                        href={`/works/${layer.works?.slug || layer.work_id}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-700 text-[11px] font-semibold text-stone-700 dark:text-stone-200 hover:border-[#d4af6a]"
                      >
                        Open Work
                        <ExternalLink className="w-3 h-3" />
                      </Link>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 5: MY REFLECTIONS (Phase 21) */}
      {activeTab === "reflections" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-serif text-xl font-bold text-stone-900 dark:text-[#f3efe6]">
                My Timestamped Reflections
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Listening insights, phrasing tips, and questions you&apos;ve pinned on recording timelines across Opus Archive.
              </p>
            </div>
          </div>

          {myReflections.length === 0 ? (
            <div className="p-8 rounded-2xl border border-dashed border-stone-200 dark:border-stone-800 text-center space-y-2">
              <MessageSquare className="w-7 h-7 mx-auto text-stone-400" />
              <p className="text-sm font-medium text-stone-700 dark:text-stone-200">
                No timestamped reflections yet
              </p>
              <p className="text-xs text-stone-500 dark:text-stone-400 max-w-md mx-auto">
                Play any YouTube recording on a work page and click &ldquo;Drop Note&rdquo; in the bottom player dock to pin your first musical observation.
              </p>
              <Link
                href="/works"
                className="inline-flex items-center gap-1.5 mt-2 px-4 py-2 rounded-xl bg-[#d4af6a] text-[#11100e] text-xs font-semibold"
              >
                Explore Works
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              {myReflections.map((ref) => {
                const meta = getReflectionCategoryMeta(ref.category);
                return (
                  <div
                    key={ref.id}
                    className="p-4 rounded-2xl bg-white dark:bg-[#1a1714] border border-stone-200/80 dark:border-stone-800 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="font-mono font-bold px-2 py-0.5 rounded bg-[#1a1816] dark:bg-[#d4af6a]/20 text-white dark:text-[#f3dfae]">
                          {formatReflectionTimestamp(ref.timestamp_seconds)}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${meta.badgeClass}`}
                        >
                          {meta.shortLabel}
                        </span>
                        {ref.work_summary && (
                          <Link
                            href={`/works/${ref.work_summary.slug || ref.work_id}${
                              ref.movement_summary
                                ? `?movement=${ref.movement_summary.movement_number}`
                                : ""
                            }`}
                            className="font-serif font-bold text-stone-900 dark:text-[#f3efe6] hover:text-[#9a7432] dark:hover:text-[#d4af6a]"
                          >
                            {ref.work_summary.composer_name
                              ? `${ref.work_summary.composer_name} — `
                              : ""}
                            {ref.work_summary.title}
                          </Link>
                        )}
                        {ref.movement_summary && (
                          <span className="text-[11px] text-stone-500">
                            · {ref.movement_summary.label}{" "}
                            {ref.movement_summary.title}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 text-[11px] text-stone-400">
                        <span>♥ {ref.like_count}</span>
                        <span>{new Date(ref.created_at).toLocaleDateString()}</span>
                        <button
                          type="button"
                          onClick={async () => {
                            const {
                              data: { session },
                            } = await supabase.auth.getSession();
                            if (!session?.access_token) return;
                            const res = await fetch(
                              `/api/v1/reflections?id=${ref.id}`,
                              {
                                method: "DELETE",
                                headers: {
                                  Authorization: `Bearer ${session.access_token}`,
                                },
                              }
                            );
                            if (res.ok) {
                              setMyReflections((prev) =>
                                prev.filter((x) => x.id !== ref.id)
                              );
                              showToast("Reflection deleted.");
                            }
                          }}
                          className="p-1 rounded hover:text-rose-500 cursor-pointer"
                          title="Delete reflection"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <p className="text-xs sm:text-sm text-stone-700 dark:text-stone-200 leading-relaxed whitespace-pre-wrap">
                      {ref.body}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Musician Onboarding / Edit Profile Modal */}
      {profileModalMode && user && (
        <MusicianOnboardingModal
          userId={user.id}
          userEmail={user.email}
          existingProfile={profile}
          mode={profileModalMode}
          onComplete={(saved) => {
            setProfile(saved);
            setProfileModalMode(null);
            showToast(
              profileModalMode === "onboarding"
                ? "Welcome! Your musician profile is ready."
                : "Profile updated."
            );
          }}
          onDismiss={() => setProfileModalMode(null)}
        />
      )}

      {/* Catalog Search Picker Modal */}
      {pickerTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 print:hidden">
          <div className="w-full max-w-lg bg-white dark:bg-[#191714] rounded-2xl border border-stone-200 dark:border-stone-800 shadow-2xl overflow-hidden">
            <div className="p-4 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between">
              <h3 className="font-serif font-bold text-base text-stone-900 dark:text-[#f3efe6]">
                {pickerTarget.mode === "repertoire"
                  ? "Add Work to Repertoire"
                  : `Add Work to Half ${pickerTarget.half === 1 ? "I" : "II"}`}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setPickerTarget(null);
                  setPickerQuery("");
                }}
                className="text-xs text-stone-500 hover:text-stone-900 dark:hover:text-white cursor-pointer"
              >
                Close
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  autoFocus
                  type="text"
                  value={pickerQuery}
                  onChange={(e) => setPickerQuery(e.target.value)}
                  placeholder='Search opus, composer, or describe (e.g. "romantic cello sonata 20-30 min", "fiery encore")...'
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-stone-900 dark:text-stone-100"
                />
              </div>

              {pickerChips.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="inline-flex items-center gap-1 font-semibold text-[#9a7432] dark:text-[#d4af6a]">
                    <Sparkles className="w-3 h-3" />
                    Smart Filter:
                  </span>
                  {pickerChips.map((chip) => (
                    <span
                      key={chip.key}
                      className="px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-800/60 text-[#8a6526] dark:text-[#e3c27d] font-medium"
                    >
                      {chip.label}
                    </span>
                  ))}
                </div>
              )}

              <div className="max-h-80 overflow-y-auto divide-y divide-stone-100 dark:divide-stone-800">
                {pickerLoading ? (
                  <p className="py-6 text-center text-xs text-stone-500">
                    Searching...
                  </p>
                ) : pickerResults.length === 0 ? (
                  <p className="py-6 text-center text-xs text-stone-500">
                    {pickerQuery.trim()
                      ? "No matching works found."
                      : "Type a composer, work title, opus, or movement to search."}
                  </p>
                ) : (
                  pickerResults.map((w) => {
                    const movs = w.work_movements ?? [];
                    return (
                      <div key={w.id} className="py-2.5 px-2 space-y-2">
                        <button
                          type="button"
                          onClick={() =>
                            pickerTarget.mode === "repertoire"
                              ? handleAddWorkToRepertoire(w)
                              : handleAddWorkToProgram(w, pickerTarget.half)
                          }
                          className="w-full text-left hover:bg-[#faf8f4] dark:hover:bg-[#221f1b] rounded-lg px-1.5 py-1 flex items-center justify-between gap-2 cursor-pointer transition-colors"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-stone-900 dark:text-stone-100 truncate">
                              {w.catalog_display ? `${w.catalog_display} · ` : ""}
                              {w.title}
                            </p>
                            <p className="text-xs text-stone-500 dark:text-stone-400">
                              {w.composers?.name} · {w.genre}
                              {w.duration_minutes
                                ? ` · ~${w.duration_minutes}m`
                                : ""}
                            </p>
                          </div>
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#9a7432] dark:text-[#d4af6a] shrink-0">
                            <Plus className="w-3.5 h-3.5" />
                            {movs.length > 0 ? "Full" : ""}
                          </span>
                        </button>

                        {movs.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pl-1.5">
                            {movs.map((m) => {
                              const dur = formatSecMMSS(m.duration_seconds);
                              return (
                                <button
                                  key={m.id}
                                  type="button"
                                  onClick={() =>
                                    pickerTarget.mode === "repertoire"
                                      ? handleAddWorkToRepertoire(w, m)
                                      : handleAddWorkToProgram(
                                          w,
                                          pickerTarget.half,
                                          m
                                        )
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 hover:border-[#9a7432] dark:hover:border-[#d4af6a] text-[11px] text-stone-700 dark:text-stone-200 cursor-pointer transition-colors"
                                >
                                  <Plus className="w-3 h-3 text-[#9a7432] dark:text-[#d4af6a]" />
                                  <span className="font-medium">
                                    {m.label ? `${m.label} ` : ""}
                                    {m.title}
                                  </span>
                                  {dur && (
                                    <span className="font-mono text-[10px] text-stone-400">
                                      {dur}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
