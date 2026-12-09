"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Copy,
  Plus,
  Save,
  Trash2,
  Play,
  Youtube,
  BookOpen,
  Sparkles,
  Layers,
  GraduationCap,
  Upload,
  Check,
  Loader2,
  Lock,
  Globe,
  Clock,
  Award,
  X,
  Pencil,
  Music,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import type {
  ExcerptEdition,
  MusicTerm,
  OrchestralExcerpt,
} from "@/types/database";
import type { Json } from "@/types/database";
import {
  extractYoutubeId,
  formatTimestamp,
  parseAnnotations,
  parseYoutubeClips,
  type ExcerptYoutubeClip,
  type ScoreAnnotation,
  type TermOccurrenceWithWork,
} from "@/lib/excerpts";
import {
  DEFAULT_CELLO_WEIGHTS,
  learnCelloProfileFromAnnotations,
  parseCelloWeights,
  type ExtractedScoreNote,
} from "@/lib/cello-fingering";
import { InteractiveScoreStage } from "./InteractiveScoreStage";
import { MusicTermText, TermPillBar, TermStudyPopup } from "./MusicTermText";

interface ExcerptStudioClientProps {
  excerpt: OrchestralExcerpt;
  initialEditions: ExcerptEdition[];
  allTerms: MusicTerm[];
  excerptTermRefs: {
    term: MusicTerm;
    measureRef: string | null;
    contextNote: string | null;
  }[];
  occurrencesByTermId: Record<number, TermOccurrenceWithWork[]>;
  instrumentFamily?: string | null;
  instrumentSlug?: string | null;
}

const VISIBILITY_META: Record<
  string,
  { label: string; icon: typeof Award; className: string }
> = {
  official: {
    label: "Official",
    icon: Award,
    className:
      "bg-amber-100/80 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border-amber-300/80 dark:border-amber-800/70",
  },
  public: {
    label: "Public",
    icon: Globe,
    className:
      "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 border-emerald-200/80 dark:border-emerald-800/70",
  },
  pending_review: {
    label: "Pending Review",
    icon: Clock,
    className:
      "bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-200 border-sky-200/80 dark:border-sky-800/70",
  },
  private: {
    label: "Private",
    icon: Lock,
    className:
      "bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-700",
  },
};

export function ExcerptStudioClient({
  excerpt,
  initialEditions,
  allTerms,
  excerptTermRefs,
  occurrencesByTermId,
  instrumentFamily,
  instrumentSlug,
}: ExcerptStudioClientProps) {
  const [userId, setUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);

  const [editions, setEditions] = useState<ExcerptEdition[]>(initialEditions);
  const defaultEdition = useMemo(() => {
    // Prefer audition bowing edition first so visitors immediately see bowings + comments in action!
    const audition = initialEditions.find(
      (e) => e.edition_type === "bowing_fingering"
    );
    return audition ?? initialEditions[0] ?? null;
  }, [initialEditions]);

  const [activeEditionId, setActiveEditionId] = useState<number | null>(
    defaultEdition?.id ?? null
  );

  // Editable draft state for the active edition
  const [draftAnnotations, setDraftAnnotations] = useState<ScoreAnnotation[]>(
    defaultEdition ? parseAnnotations(defaultEdition.annotations) : []
  );
  const [draftTitle, setDraftTitle] = useState(defaultEdition?.title ?? "");
  const [draftNotes, setDraftNotes] = useState(defaultEdition?.notes ?? "");
  const [draftVisibility, setDraftVisibility] = useState(
    defaultEdition?.visibility ?? "private"
  );
  const [draftCustomXml, setDraftCustomXml] = useState<string>(
    defaultEdition?.custom_musicxml ?? ""
  );
  const [draftCustomImage, setDraftCustomImage] = useState<string>(
    defaultEdition?.custom_score_image_url ?? ""
  );
  const [isEditingMeta, setIsEditingMeta] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [savingEdition, setSavingEdition] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // New Edition / Reduction modal
  const [showNewModal, setShowNewModal] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newEditionType, setNewEditionType] = useState("bowing_fingering");
  const [newNotes, setNewNotes] = useState("");
  const [newVisibility, setNewVisibility] = useState("private");
  const [newCustomXml, setNewCustomXml] = useState("");
  const [newCustomImageUrl, setNewCustomImageUrl] = useState("");
  const [creatingEdition, setCreatingEdition] = useState(false);

  // YouTube Clips state
  const [clips, setClips] = useState<ExcerptYoutubeClip[]>(() =>
    parseYoutubeClips(excerpt.youtube_clips)
  );
  const [activeClipIndex, setActiveClipIndex] = useState<number>(0);
  const [playingClip, setPlayingClip] = useState<boolean>(false);
  const [showAddClip, setShowAddClip] = useState(false);
  const [clipTitle, setClipTitle] = useState("");
  const [clipUrl, setClipUrl] = useState("");
  const [clipPerformer, setClipPerformer] = useState("");
  const [clipKind, setClipKind] = useState<"reference" | "masterclass">(
    "masterclass"
  );
  const [clipStartSec, setClipStartSec] = useState("");
  const [clipEndSec, setClipEndSec] = useState("");
  const [clipNotes, setClipNotes] = useState("");
  const [savingClip, setSavingClip] = useState(false);

  // Shared term popup for analysis prose
  const [popupTerm, setPopupTerm] = useState<MusicTerm | null>(null);
  const [extractedScoreNotes, setExtractedScoreNotes] = useState<
    ExtractedScoreNote[]
  >([]);

  // Fetch session & also load user's private editions from Supabase
  useEffect(() => {
    let active = true;
    async function syncSession() {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!active) return;
      const uid = session?.user?.id ?? null;
      const admin = session?.user?.app_metadata?.role === "admin";
      setUserId(uid);
      setUserEmail(session?.user?.email ?? null);
      setIsAdmin(admin);

      if (uid) {
        const { data } = await supabase
          .from("excerpt_editions")
          .select("*")
          .eq("excerpt_id", excerpt.id)
          .order("created_at", { ascending: true });
        if (active && data) {
          setEditions(data as ExcerptEdition[]);
        }
      }
    }
    syncSession();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(() => {
      syncSession();
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [excerpt.id]);

  const activeEdition = useMemo(
    () => editions.find((e) => e.id === activeEditionId) ?? editions[0] ?? null,
    [editions, activeEditionId]
  );

  // Sync draft state when switching active edition
  useEffect(() => {
    if (!activeEdition) return;
    setDraftAnnotations(parseAnnotations(activeEdition.annotations));
    setDraftTitle(activeEdition.title);
    setDraftNotes(activeEdition.notes ?? "");
    setDraftVisibility(activeEdition.visibility);
    setDraftCustomXml(activeEdition.custom_musicxml ?? "");
    setDraftCustomImage(activeEdition.custom_score_image_url ?? "");
    setDirty(false);
    setIsEditingMeta(false);
  }, [activeEdition]);

  const canEditActiveEdition = Boolean(
    activeEdition &&
      (isAdmin || (userId && activeEdition.user_id === userId))
  );

  const effectiveMusicXml =
    draftCustomXml.trim() || excerpt.musicxml_content || null;
  const effectiveScoreImage =
    draftCustomImage.trim() || excerpt.score_image_url || null;

  // Merge explicitly linked excerpt terms + auto-detected terms from prose
  const studyTermPills = useMemo(() => {
    const byId = new Map<
      number,
      { term: MusicTerm; measureRef: string | null; contextNote: string | null }
    >();
    for (const item of excerptTermRefs) {
      byId.set(item.term.id, item);
    }
    const combinedText = [
      excerpt.title,
      excerpt.movement_label,
      excerpt.musical_context,
      excerpt.audition_tips,
      excerpt.form_analysis,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    for (const term of allTerms) {
      if (byId.has(term.id)) continue;
      const names = [term.term, ...(term.synonyms ?? [])].filter(
        (n) => n.trim().length >= 4
      );
      if (names.some((n) => combinedText.includes(n.toLowerCase()))) {
        byId.set(term.id, { term, measureRef: null, contextNote: null });
      }
    }
    return Array.from(byId.values());
  }, [excerptTermRefs, allTerms, excerpt]);

  async function handleSaveEdition() {
    if (!activeEdition || !canEditActiveEdition) return;
    setSavingEdition(true);
    setStatusMessage(null);
    try {
      const { data, error } = await supabase
        .from("excerpt_editions")
        .update({
          title: draftTitle.trim() || activeEdition.title,
          notes: draftNotes.trim() || null,
          visibility: draftVisibility,
          annotations: draftAnnotations as unknown as Json,
          custom_musicxml: draftCustomXml.trim() || null,
          custom_score_image_url: draftCustomImage.trim() || null,
        })
        .eq("id", activeEdition.id)
        .select("*")
        .single();

      if (error) throw error;
      if (data) {
        setEditions((prev) =>
          prev.map((ed) =>
            ed.id === activeEdition.id ? (data as ExcerptEdition) : ed
          )
        );
      }
      setDirty(false);
      setIsEditingMeta(false);

      // Silently adapt user's personal Cello fingering profile from any note-bound fingerings saved
      if (userId && extractedScoreNotes.length > 0) {
        try {
          const { data: prof } = await supabase
            .from("user_fingering_profiles")
            .select("weights, samples_count")
            .eq("user_id", userId)
            .eq("instrument_slug", "cello")
            .maybeSingle();
          const curW = prof
            ? parseCelloWeights(prof.weights)
            : DEFAULT_CELLO_WEIGHTS;
          const curSamples = prof?.samples_count ?? 0;
          const learned = learnCelloProfileFromAnnotations(
            extractedScoreNotes,
            draftAnnotations,
            curW,
            curSamples
          );
          if (learned.learnedNotesDelta > 0) {
            await supabase.from("user_fingering_profiles").upsert(
              {
                user_id: userId,
                instrument_slug: "cello",
                weights: learned.weights as unknown as Json,
                samples_count: learned.samplesCount,
                updated_at: new Date().toISOString(),
              },
              { onConflict: "user_id,instrument_slug" }
            );
          }
        } catch {
          // Non-fatal
        }
      }

      setStatusMessage("Edition saved.");
      setTimeout(() => setStatusMessage(null), 3000);
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? err.message : "Failed to save edition."
      );
    } finally {
      setSavingEdition(false);
    }
  }

  async function handleForkEdition() {
    if (!userId) {
      setStatusMessage("Sign in via My Studio to fork & save your own edition.");
      return;
    }
    setSavingEdition(true);
    setStatusMessage(null);
    try {
      const baseTitle = activeEdition
        ? `${activeEdition.title} (My Copy)`
        : "My Personal Edition";
      const editorLabel = userEmail?.split("@")[0] || "Musician";

      const { data, error } = await supabase
        .from("excerpt_editions")
        .insert({
          excerpt_id: excerpt.id,
          user_id: userId,
          title: baseTitle,
          editor_name: editorLabel,
          edition_type: activeEdition?.edition_type || "bowing_fingering",
          visibility: "private",
          notes: activeEdition?.notes || null,
          annotations: draftAnnotations as unknown as Json,
          custom_musicxml: activeEdition?.custom_musicxml || null,
          custom_score_image_url: activeEdition?.custom_score_image_url || null,
        })
        .select("*")
        .single();

      if (error) throw error;
      if (data) {
        const created = data as ExcerptEdition;
        setEditions((prev) => [...prev, created]);
        setActiveEditionId(created.id);
        setStatusMessage("Forked into your editable private edition!");
        setTimeout(() => setStatusMessage(null), 3500);
      }
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? err.message : "Could not fork edition."
      );
    } finally {
      setSavingEdition(false);
    }
  }

  async function handleCreateEdition(e: React.FormEvent) {
    e.preventDefault();
    if (!userId) return;
    setCreatingEdition(true);
    setStatusMessage(null);
    try {
      const editorLabel = isAdmin
        ? "Opus Archive Editorial"
        : userEmail?.split("@")[0] || "Musician";

      const { data, error } = await supabase
        .from("excerpt_editions")
        .insert({
          excerpt_id: excerpt.id,
          user_id: userId,
          title: newTitle.trim() || "Custom Edition",
          editor_name: editorLabel,
          edition_type: newEditionType,
          visibility: isAdmin ? newVisibility : newVisibility === "pending_review" ? "pending_review" : "private",
          notes: newNotes.trim() || null,
          annotations: [] as unknown as Json,
          custom_musicxml: newCustomXml.trim() || null,
          custom_score_image_url: newCustomImageUrl.trim() || null,
        })
        .select("*")
        .single();

      if (error) throw error;
      if (data) {
        const created = data as ExcerptEdition;
        setEditions((prev) => [...prev, created]);
        setActiveEditionId(created.id);
        setShowNewModal(false);
        setNewTitle("");
        setNewNotes("");
        setNewCustomXml("");
        setNewCustomImageUrl("");
      }
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? err.message : "Could not create edition."
      );
    } finally {
      setCreatingEdition(false);
    }
  }

  async function handleDeleteEdition() {
    if (!activeEdition || !canEditActiveEdition) return;
    if (!window.confirm(`Delete edition "${activeEdition.title}"?`)) return;
    const { error } = await supabase
      .from("excerpt_editions")
      .delete()
      .eq("id", activeEdition.id);
    if (!error) {
      const remaining = editions.filter((e) => e.id !== activeEdition.id);
      setEditions(remaining);
      setActiveEditionId(remaining[0]?.id ?? null);
    }
  }

  function handleXmlFileUpload(
    file: File | undefined,
    setter: (xml: string) => void
  ) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setter(reader.result);
      }
    };
    reader.readAsText(file);
  }

  async function handleAddClip(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdmin || !clipTitle.trim() || !clipUrl.trim()) return;
    setSavingClip(true);
    try {
      const nextClip: ExcerptYoutubeClip = {
        title: clipTitle.trim(),
        url: clipUrl.trim(),
        performer: clipPerformer.trim() || undefined,
        kind: clipKind,
        start_sec: clipStartSec ? Number(clipStartSec) : undefined,
        end_sec: clipEndSec ? Number(clipEndSec) : undefined,
        notes: clipNotes.trim() || undefined,
      };
      const updated = [...clips, nextClip];
      const { error } = await supabase
        .from("orchestral_excerpts")
        .update({ youtube_clips: updated as unknown as Json })
        .eq("id", excerpt.id);

      if (error) throw error;
      setClips(updated);
      setActiveClipIndex(updated.length - 1);
      setShowAddClip(false);
      setClipTitle("");
      setClipUrl("");
      setClipPerformer("");
      setClipStartSec("");
      setClipEndSec("");
      setClipNotes("");
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? err.message : "Failed to save clip."
      );
    } finally {
      setSavingClip(false);
    }
  }

  const activeClip = clips[activeClipIndex] ?? null;
  const activeYoutubeId = activeClip ? extractYoutubeId(activeClip.url) : null;
  const youtubeEmbedSrc = activeYoutubeId
    ? `https://www.youtube-nocookie.com/embed/${activeYoutubeId}?rel=0${
        activeClip?.start_sec ? `&start=${Math.floor(activeClip.start_sec)}` : ""
      }${
        activeClip?.end_sec ? `&end=${Math.floor(activeClip.end_sec)}` : ""
      }${playingClip ? "&autoplay=1" : ""}`
    : null;

  return (
    <div className="space-y-8">
      {/* Interactive Score & Editions Card */}
      <section className="bg-white dark:bg-[#191714] rounded-3xl border border-stone-200/90 dark:border-stone-800/90 p-5 sm:p-7 shadow-xs space-y-5">
        {/* Editions Bar */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-stone-100 dark:border-stone-800/80">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#9a7432] dark:text-[#d4af6a]" />
              <h2 className="font-serif text-lg sm:text-xl font-bold text-[#1a1816] dark:text-[#f3efe6]">
                Score Editions &amp; Bowings
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {editions.map((ed) => {
                const isActive = ed.id === activeEdition?.id;
                const vis = VISIBILITY_META[ed.visibility] ?? VISIBILITY_META.private;
                const VisIcon = vis.icon;
                const count = parseAnnotations(ed.annotations).length;
                return (
                  <button
                    key={ed.id}
                    type="button"
                    onClick={() => setActiveEditionId(ed.id)}
                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                      isActive
                        ? "bg-[#1a1816] dark:bg-[#f3efe6] text-[#faf8f4] dark:text-[#11100e] border-transparent shadow-xs"
                        : "bg-[#faf8f4] dark:bg-[#141210] text-stone-700 dark:text-stone-300 border-stone-200 dark:border-stone-800 hover:border-[#9a7432] dark:hover:border-[#d4af6a]"
                    }`}
                  >
                    <span>{ed.title}</span>
                    {count > 0 && (
                      <span
                        className={`font-mono text-[10px] px-1.5 py-0.2 rounded-full ${
                          isActive
                            ? "bg-white/20 dark:bg-black/15"
                            : "bg-stone-200/80 dark:bg-stone-800 text-stone-600 dark:text-stone-400"
                        }`}
                      >
                        {count}
                      </span>
                    )}
                    <VisIcon className="w-3 h-3 opacity-75" />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Edition Actions */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canEditActiveEdition && (
              <>
                <button
                  type="button"
                  onClick={() => setIsEditingMeta((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-800 bg-[#faf8f4] dark:bg-[#141210] text-xs font-medium text-stone-700 dark:text-stone-300 hover:border-[#9a7432] cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  Edition / Reduction
                </button>
                <button
                  type="button"
                  onClick={handleSaveEdition}
                  disabled={savingEdition}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    dirty
                      ? "bg-[#9a7432] dark:bg-[#d4af6a] text-white dark:text-[#11100e] shadow-sm"
                      : "bg-[#1a1816] dark:bg-[#f3efe6] text-white dark:text-[#11100e]"
                  }`}
                >
                  {savingEdition ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  {dirty ? "Save Changes*" : "Saved"}
                </button>
              </>
            )}

            {userId ? (
              <>
                <button
                  type="button"
                  onClick={handleForkEdition}
                  disabled={savingEdition}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191714] text-xs font-semibold text-stone-700 dark:text-stone-200 hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-colors cursor-pointer"
                  title="Clone this edition into your own editable bowing & fingering copy"
                >
                  <Copy className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
                  Fork to My Edition
                </button>
                <button
                  type="button"
                  onClick={() => setShowNewModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-amber-300/80 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/40 text-xs font-semibold text-[#8a6526] dark:text-[#e3c27d] hover:bg-amber-100/70 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  New Edition / Reduction
                </button>
              </>
            ) : (
              <Link
                href="/studio"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-300/80 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/40 text-xs font-semibold text-[#8a6526] dark:text-[#e3c27d] hover:bg-amber-100/70 transition-colors"
              >
                <Copy className="w-3.5 h-3.5" />
                Sign in to Fork &amp; Edit Bowings
              </Link>
            )}
          </div>
        </div>

        {/* Status Toast */}
        {statusMessage && (
          <div className="px-3.5 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-medium text-amber-900 dark:text-amber-200 flex items-center justify-between">
            <span>{statusMessage}</span>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              className="text-amber-700 dark:text-amber-300 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Active Edition Meta / Notes / Custom Reduction Editor */}
        {activeEdition && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500 dark:text-stone-400">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                  (VISIBILITY_META[activeEdition.visibility] ?? VISIBILITY_META.private)
                    .className
                }`}
              >
                {(VISIBILITY_META[activeEdition.visibility] ?? VISIBILITY_META.private).label}
              </span>
              <span>
                Editor:{" "}
                <strong className="text-stone-700 dark:text-stone-200">
                  {activeEdition.editor_name}
                </strong>
              </span>
              {activeEdition.notes && (
                <span className="text-stone-600 dark:text-stone-300">
                  · {activeEdition.notes}
                </span>
              )}
            </div>
            {!canEditActiveEdition && (
              <span className="text-[11px] text-stone-400">
                Read-only edition — click &ldquo;Fork to My Edition&rdquo; to
                customize bowings &amp; fingerings.
              </span>
            )}
          </div>
        )}

        {canEditActiveEdition && isEditingMeta && (
          <div className="p-4 rounded-2xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 block mb-1">
                  Edition Title
                </label>
                <input
                  type="text"
                  value={draftTitle}
                  onChange={(e) => {
                    setDraftTitle(e.target.value);
                    setDirty(true);
                  }}
                  className="w-full px-3 py-1.5 rounded-xl bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 block mb-1">
                  Visibility
                </label>
                <select
                  value={draftVisibility}
                  onChange={(e) => {
                    setDraftVisibility(e.target.value);
                    setDirty(true);
                  }}
                  className="w-full px-3 py-1.5 rounded-xl bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs"
                >
                  <option value="private">Private (Only Me)</option>
                  <option value="pending_review">Submit for Public Review</option>
                  {isAdmin && <option value="public">Public Community</option>}
                  {isAdmin && <option value="official">Official Curated</option>}
                </select>
              </div>
            </div>
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 block mb-1">
                Editorial Notes / Bowing Philosophy
              </label>
              <input
                type="text"
                value={draftNotes}
                onChange={(e) => {
                  setDraftNotes(e.target.value);
                  setDirty(true);
                }}
                placeholder="e.g. Modern symphonic audition bowings, half-position fingering..."
                className="w-full px-3 py-1.5 rounded-xl bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 block mb-1">
                  Alternate Reduction MusicXML (.musicxml / .xml)
                </label>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191714] text-xs font-medium cursor-pointer hover:border-[#9a7432]">
                  <Upload className="w-3.5 h-3.5" />
                  {draftCustomXml ? "Replace Custom MusicXML" : "Upload Custom MusicXML"}
                  <input
                    type="file"
                    accept=".xml,.musicxml"
                    className="hidden"
                    onChange={(e) => {
                      handleXmlFileUpload(e.target.files?.[0], (xml) => {
                        setDraftCustomXml(xml);
                        setDirty(true);
                      });
                    }}
                  />
                </label>
              </div>
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 block mb-1">
                  Alternate Score Scan Image / PDF URL
                </label>
                <input
                  type="url"
                  value={draftCustomImage}
                  onChange={(e) => {
                    setDraftCustomImage(e.target.value);
                    setDirty(true);
                  }}
                  placeholder="https://... (PNG, JPG, or PDF scan)"
                  className="w-full px-3 py-1.5 rounded-xl bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs"
                />
              </div>
            </div>
            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={handleDeleteEdition}
                className="inline-flex items-center gap-1 text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete This Edition
              </button>
              <button
                type="button"
                onClick={handleSaveEdition}
                disabled={savingEdition}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                Save Edition
              </button>
            </div>
          </div>
        )}

        {/* Interactive Score Viewer + Annotation Layer */}
        <InteractiveScoreStage
          musicxml={effectiveMusicXml}
          scoreImageUrl={effectiveScoreImage}
          annotations={draftAnnotations}
          canEdit={canEditActiveEdition}
          onChangeAnnotations={(next) => {
            setDraftAnnotations(next);
            if (canEditActiveEdition) setDirty(true);
          }}
          onRequestFork={handleForkEdition}
          allTerms={allTerms}
          occurrencesByTermId={occurrencesByTermId}
          workId={excerpt.work_id}
          excerptSlug={excerpt.slug}
          instrumentFamily={instrumentFamily}
          instrumentSlug={instrumentSlug}
          userId={userId}
          onExtractedNotesChange={setExtractedScoreNotes}
          onOpenFullTermPopup={(term) => setPopupTerm(term)}
        />

        {/* Contextual Music Terms Study Strip */}
        {studyTermPills.length > 0 && (
          <div className="pt-4 border-t border-stone-100 dark:border-stone-800/80 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
                Terms in This Score — Click Any Term to Study &amp; Compare Across Works
              </span>
              <Link
                href="/dictionary"
                className="text-xs font-medium text-[#9a7432] dark:text-[#d4af6a] hover:underline shrink-0"
              >
                Full Dictionary →
              </Link>
            </div>
            <TermPillBar
              terms={studyTermPills}
              occurrencesByTermId={occurrencesByTermId}
              currentWorkId={excerpt.work_id}
            />
          </div>
        )}
      </section>

      {/* Timestamped Reference Performances & Masterclass Clips */}
      <section className="bg-white dark:bg-[#191714] rounded-3xl border border-stone-200/90 dark:border-stone-800/90 p-5 sm:p-7 shadow-xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-serif text-xl sm:text-2xl font-bold text-[#1a1816] dark:text-[#f3efe6] flex items-center gap-2">
              <GraduationCap className="w-5 h-5 text-[#9a7432] dark:text-[#d4af6a]" />
              Masterclasses &amp; Reference Clips ({clips.length})
            </h2>
            <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-400 mt-0.5">
              Timestamped audio/video excerpts synced directly to this passage
              for score-following and audition preparation.
            </p>
          </div>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowAddClip((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-stone-200 dark:border-stone-800 bg-[#faf8f4] dark:bg-[#141210] text-xs font-semibold text-stone-700 dark:text-stone-200 hover:border-[#9a7432] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Timestamped Clip
            </button>
          )}
        </div>

        {/* Admin Add Clip Form */}
        {isAdmin && showAddClip && (
          <form
            onSubmit={handleAddClip}
            className="p-4 rounded-2xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                value={clipTitle}
                onChange={(e) => setClipTitle(e.target.value)}
                placeholder="Clip title (e.g. Masterclass on Dotted Rhythm)"
                className="px-3 py-2 rounded-xl bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs"
              />
              <input
                type="url"
                required
                value={clipUrl}
                onChange={(e) => setClipUrl(e.target.value)}
                placeholder="YouTube URL (https://www.youtube.com/watch?v=...)"
                className="px-3 py-2 rounded-xl bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <input
                type="text"
                value={clipPerformer}
                onChange={(e) => setClipPerformer(e.target.value)}
                placeholder="Performer / Teacher"
                className="sm:col-span-2 px-3 py-2 rounded-xl bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs"
              />
              <select
                value={clipKind}
                onChange={(e) =>
                  setClipKind(e.target.value as "reference" | "masterclass")
                }
                className="px-3 py-2 rounded-xl bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs"
              >
                <option value="reference">Reference Recording</option>
                <option value="masterclass">Masterclass / Breakdown</option>
              </select>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  value={clipStartSec}
                  onChange={(e) => setClipStartSec(e.target.value)}
                  placeholder="Start (s)"
                  className="w-full px-2 py-2 rounded-xl bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs font-mono"
                />
                <input
                  type="number"
                  value={clipEndSec}
                  onChange={(e) => setClipEndSec(e.target.value)}
                  placeholder="End (s)"
                  className="w-full px-2 py-2 rounded-xl bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs font-mono"
                />
              </div>
            </div>
            <input
              type="text"
              value={clipNotes}
              onChange={(e) => setClipNotes(e.target.value)}
              placeholder="Listening focus / pedagogical note for this clip..."
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddClip(false)}
                className="px-3 py-1.5 rounded-xl text-xs text-stone-500 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingClip}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold cursor-pointer"
              >
                {savingClip ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                Save Clip
              </button>
            </div>
          </form>
        )}

        {clips.length === 0 ? (
          <div className="p-8 rounded-2xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/70 dark:border-stone-800 text-center space-y-1.5">
            <Youtube className="w-7 h-7 mx-auto text-stone-400" />
            <p className="text-sm font-medium text-stone-700 dark:text-stone-300">
              No timestamped reference clips added yet.
            </p>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              Admins can attach YouTube masterclasses and orchestra reference
              timestamps directly to this excerpt.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Embedded Player */}
            <div className="lg:col-span-7 space-y-2.5">
              {youtubeEmbedSrc ? (
                <div className="aspect-video w-full rounded-2xl overflow-hidden bg-black border border-stone-200 dark:border-stone-800 shadow-sm">
                  <iframe
                    key={`${activeClipIndex}-${playingClip ? "play" : "idle"}`}
                    src={youtubeEmbedSrc}
                    title={activeClip?.title || "Reference performance clip"}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                    className="w-full h-full border-0"
                  />
                </div>
              ) : (
                <div className="aspect-video rounded-2xl bg-stone-100 dark:bg-stone-900 flex items-center justify-center text-xs text-stone-500">
                  Unable to parse YouTube video URL.
                </div>
              )}

              {activeClip?.notes && (
                <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/50 text-xs sm:text-sm text-amber-950/90 dark:text-amber-100/90 leading-relaxed">
                  <strong className="font-semibold mr-1.5">
                    Listening Focus:
                  </strong>
                  <MusicTermText
                    text={activeClip.notes}
                    terms={allTerms}
                    onSelectTerm={setPopupTerm}
                  />
                </div>
              )}
            </div>

            {/* Clip Selector Cards */}
            <div className="lg:col-span-5 space-y-2.5">
              {clips.map((clip, idx) => {
                const isSelected = idx === activeClipIndex;
                const isMasterclass = clip.kind === "masterclass";
                return (
                  <button
                    key={`${clip.url}-${idx}`}
                    type="button"
                    onClick={() => {
                      setActiveClipIndex(idx);
                      setPlayingClip(true);
                    }}
                    className={`w-full text-left p-4 rounded-2xl border transition-all cursor-pointer space-y-2 ${
                      isSelected
                        ? "bg-amber-50/70 dark:bg-amber-950/30 border-[#9a7432] dark:border-[#d4af6a] shadow-xs"
                        : "bg-[#faf8f4] dark:bg-[#141210] border-stone-200/80 dark:border-stone-800 hover:border-[#9a7432]/60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                          isMasterclass
                            ? "bg-violet-100 dark:bg-violet-950/60 text-violet-800 dark:text-violet-200"
                            : "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200"
                        }`}
                      >
                        {isMasterclass ? (
                          <GraduationCap className="w-3 h-3" />
                        ) : (
                          <Music className="w-3 h-3" />
                        )}
                        {isMasterclass ? "Masterclass" : "Reference"}
                      </span>
                      {(clip.start_sec != null || clip.end_sec != null) && (
                        <span className="font-mono text-[11px] font-semibold text-[#9a7432] dark:text-[#d4af6a]">
                          {formatTimestamp(clip.start_sec)}
                          {clip.end_sec != null
                            ? ` – ${formatTimestamp(clip.end_sec)}`
                            : ""}
                        </span>
                      )}
                    </div>

                    <div className="flex items-start gap-2.5">
                      <div
                        className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                          isSelected
                            ? "bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e]"
                            : "bg-stone-200/80 dark:bg-stone-800 text-stone-700 dark:text-stone-300"
                        }`}
                      >
                        <Play className="w-3.5 h-3.5 ml-0.5" />
                      </div>
                      <div className="min-w-0">
                        <p className="font-serif font-bold text-sm text-stone-900 dark:text-[#f3efe6] leading-snug">
                          {clip.title}
                        </p>
                        {clip.performer && (
                          <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                            {clip.performer}
                          </p>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Deep Musical Context, Audition Tips & Form Analysis (All Term-Linked!) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {excerpt.musical_context && (
          <section className="bg-white dark:bg-[#191714] rounded-3xl border border-stone-200/90 dark:border-stone-800/90 p-6 shadow-xs space-y-3">
            <h2 className="font-serif text-lg font-bold text-[#1a1816] dark:text-[#f3efe6] flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#9a7432] dark:text-[#d4af6a]" />
              Musical Context
            </h2>
            <p className="text-sm text-stone-700 dark:text-stone-300 leading-relaxed">
              <MusicTermText
                text={excerpt.musical_context}
                terms={allTerms}
                onSelectTerm={setPopupTerm}
              />
            </p>
          </section>
        )}

        {excerpt.audition_tips && (
          <section className="bg-white dark:bg-[#191714] rounded-3xl border border-amber-200/80 dark:border-amber-900/60 p-6 shadow-xs space-y-3">
            <h2 className="font-serif text-lg font-bold text-[#1a1816] dark:text-[#f3efe6] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#9a7432] dark:text-[#d4af6a]" />
              Audition Tips &amp; Pitfalls
            </h2>
            <p className="text-sm text-stone-700 dark:text-stone-300 leading-relaxed">
              <MusicTermText
                text={excerpt.audition_tips}
                terms={allTerms}
                onSelectTerm={setPopupTerm}
              />
            </p>
          </section>
        )}

        {excerpt.form_analysis && (
          <section className="bg-white dark:bg-[#191714] rounded-3xl border border-stone-200/90 dark:border-stone-800/90 p-6 shadow-xs space-y-3">
            <h2 className="font-serif text-lg font-bold text-[#1a1816] dark:text-[#f3efe6] flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#9a7432] dark:text-[#d4af6a]" />
              Form &amp; Structural Analysis
            </h2>
            <p className="text-sm text-stone-700 dark:text-stone-300 leading-relaxed">
              <MusicTermText
                text={excerpt.form_analysis}
                terms={allTerms}
                onSelectTerm={setPopupTerm}
              />
            </p>
          </section>
        )}
      </div>

      {/* Shared Term Study Pop-up for prose terms */}
      <TermStudyPopup
        term={popupTerm}
        occurrences={popupTerm ? occurrencesByTermId[popupTerm.id] ?? [] : []}
        currentWorkId={excerpt.work_id}
        onClose={() => setPopupTerm(null)}
      />

      {/* New Edition / Alternate Reduction Modal */}
      {showNewModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
          onClick={() => setShowNewModal(false)}
        >
          <form
            onSubmit={handleCreateEdition}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white dark:bg-[#191714] rounded-3xl border border-stone-200 dark:border-stone-800 p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-xl font-bold text-stone-900 dark:text-[#f3efe6]">
                Create New Edition or Reduction
              </h3>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 block mb-1">
                Edition Title *
              </label>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g. Vienna Philharmonic Bowings, or Piano Reduction"
                className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 block mb-1">
                  Edition Type
                </label>
                <select
                  value={newEditionType}
                  onChange={(e) => setNewEditionType(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-sm"
                >
                  <option value="bowing_fingering">Bowings &amp; Fingerings</option>
                  <option value="reduction">Alternate Reduction / Score</option>
                  <option value="pedagogical">Pedagogical / Masterclass</option>
                  <option value="urtext">Urtext / Clean</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 block mb-1">
                  Visibility
                </label>
                <select
                  value={newVisibility}
                  onChange={(e) => setNewVisibility(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-sm"
                >
                  <option value="private">Private (Only Me)</option>
                  <option value="pending_review">Submit for Public Review</option>
                  {isAdmin && <option value="public">Public Community</option>}
                  {isAdmin && <option value="official">Official Curated</option>}
                </select>
              </div>
            </div>

            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 block mb-1">
                Notes
              </label>
              <textarea
                rows={2}
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                placeholder="Describe bowing approach, fingering system, or reduction arrangement..."
                className="w-full px-3 py-2 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200 dark:border-stone-800 text-sm"
              />
            </div>

            <div className="p-3.5 rounded-2xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/80 dark:border-stone-800 space-y-3">
              <p className="text-xs font-semibold text-stone-700 dark:text-stone-300">
                Optional: Attach an Alternate MusicXML or Score Scan
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#191714] text-xs font-medium cursor-pointer hover:border-[#9a7432]">
                  <Upload className="w-3.5 h-3.5" />
                  {newCustomXml ? "MusicXML Loaded ✓" : "Upload .musicxml / .xml"}
                  <input
                    type="file"
                    accept=".xml,.musicxml"
                    className="hidden"
                    onChange={(e) =>
                      handleXmlFileUpload(e.target.files?.[0], setNewCustomXml)
                    }
                  />
                </label>
              </div>
              <input
                type="url"
                value={newCustomImageUrl}
                onChange={(e) => setNewCustomImageUrl(e.target.value)}
                placeholder="Or paste alternate score image / PDF URL (https://...)"
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-700 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-medium text-stone-500 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingEdition}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold cursor-pointer"
              >
                {creatingEdition ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                Create Edition
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
