"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  CornerDownRight,
  Flag,
  Heart,
  Loader2,
  MessageSquare,
  Play,
  Send,
  Trash2,
} from "lucide-react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { useGlobalPlayer } from "@/components/GlobalPlayerContext";
import type { EnrichedReflection, ReflectionCategory } from "@/types/database";
import {
  dispatchReflectionsChanged,
  formatReflectionTimestamp,
  getReflectionCategoryMeta,
  REFLECTION_CATEGORIES,
} from "@/lib/reflections";

interface MovementReflectionsPanelProps {
  workId: number;
  movementId: number;
  movementLabel: string;
  user: User | null;
  isAdmin: boolean;
  onListenMovement: () => void;
}

export function MovementReflectionsPanel({
  workId,
  movementId,
  movementLabel,
  user,
  isAdmin,
  onListenMovement,
}: MovementReflectionsPanelProps) {
  const globalPlayer = useGlobalPlayer();
  const [reflections, setReflections] = useState<EnrichedReflection[]>([]);
  const [loading, setLoading] = useState(true);
  const [accessToken, setAccessToken] = useState<string | null>(null);

  // Composer state
  const [category, setCategory] = useState<ReflectionCategory>("listening");
  const [instrumentTag, setInstrumentTag] = useState("");
  const [timestampInput, setTimestampInput] = useState("");
  const [body, setBody] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Reply state
  const [replyingToId, setReplyingToId] = useState<number | null>(null);
  const [replyBody, setReplyBody] = useState("");
  const [replySaving, setReplySaving] = useState(false);
  const [reportedIds, setReportedIds] = useState<Set<number>>(new Set());

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setAccessToken(session?.access_token ?? null);
    });
  }, [user]);

  const loadReflections = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/reflections?movement_id=${movementId}`, {
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
      });
      if (!res.ok) return;
      const data = (await res.json()) as { reflections?: EnrichedReflection[] };
      setReflections(data.reflections ?? []);
    } finally {
      setLoading(false);
    }
  }, [movementId, accessToken]);

  useEffect(() => {
    void loadReflections();
  }, [loadReflections]);

  useEffect(() => {
    const onChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<{ workId?: number }>).detail;
      if (!detail?.workId || detail.workId === workId) {
        void loadReflections();
      }
    };
    window.addEventListener("opus:reflections-changed", onChanged);
    return () => window.removeEventListener("opus:reflections-changed", onChanged);
  }, [workId, loadReflections]);

  function parseTimestampInput(raw: string): number {
    const clean = raw.trim();
    if (!clean) {
      if (globalPlayer.track?.workId === workId) {
        return Math.max(0, Math.floor(globalPlayer.currentTimeSeconds));
      }
      return 0;
    }
    const parts = clean.split(":").map((p) => Number(p));
    if (parts.some((n) => Number.isNaN(n) || n < 0)) return 0;
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return parts[0] ?? 0;
  }

  function handleJumpToMoment(ref: EnrichedReflection) {
    if (
      globalPlayer.track?.workId === workId &&
      (!ref.recording_id || globalPlayer.track.recordingId === ref.recording_id)
    ) {
      globalPlayer.seekTo(ref.timestamp_seconds, true);
      return;
    }
    // Start the work's player via existing movement listener then seek shortly after
    onListenMovement();
    setTimeout(() => {
      globalPlayer.seekTo(ref.timestamp_seconds, true);
    }, 650);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!accessToken || body.trim().length < 2) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const ts = parseTimestampInput(timestampInput);
      const activeRecordingId =
        globalPlayer.track?.workId === workId
          ? (globalPlayer.track.recordingId ?? null)
          : null;
      const res = await fetch("/api/v1/reflections", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          work_id: workId,
          recording_id: activeRecordingId,
          movement_id: movementId,
          timestamp_seconds: ts,
          category,
          instrument_tag: instrumentTag.trim() || null,
          body: body.trim(),
        }),
      });
      const data = (await res.json()) as {
        reflection?: EnrichedReflection;
        error?: string;
      };
      if (!res.ok || !data.reflection) {
        setErrorMsg(data.error || "Could not post reflection.");
        return;
      }
      setBody("");
      setTimestampInput("");
      await loadReflections();
      dispatchReflectionsChanged(workId);
    } catch {
      setErrorMsg("Network error posting reflection.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReply(parent: EnrichedReflection) {
    if (!accessToken || replyBody.trim().length < 2) return;
    setReplySaving(true);
    try {
      const res = await fetch("/api/v1/reflections", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          work_id: workId,
          recording_id: parent.recording_id,
          movement_id: movementId,
          timestamp_seconds: parent.timestamp_seconds,
          category: parent.category,
          body: replyBody.trim(),
          parent_id: parent.id,
        }),
      });
      if (res.ok) {
        setReplyBody("");
        setReplyingToId(null);
        await loadReflections();
        dispatchReflectionsChanged(workId);
      }
    } finally {
      setReplySaving(false);
    }
  }

  async function handleLike(reflectionId: number) {
    if (!accessToken) return;
    const res = await fetch(`/api/v1/reflections/${reflectionId}/like`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return;
    const data = (await res.json()) as { liked: boolean; likeCount: number };
    const updateNode = (item: EnrichedReflection): EnrichedReflection => ({
      ...item,
      ...(item.id === reflectionId
        ? { liked_by_me: data.liked, like_count: data.likeCount }
        : {}),
      replies: item.replies?.map(updateNode),
    });
    setReflections((prev) => prev.map(updateNode));
    dispatchReflectionsChanged(workId);
  }

  async function handleDelete(reflectionId: number) {
    if (!accessToken) return;
    const res = await fetch(`/api/v1/reflections?id=${reflectionId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (res.ok) {
      await loadReflections();
      dispatchReflectionsChanged(workId);
    }
  }

  async function handleReport(reflectionId: number) {
    if (!accessToken || reportedIds.has(reflectionId)) return;
    const res = await fetch("/api/v1/reflections", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ id: reflectionId, report: true }),
    });
    if (res.ok) {
      setReportedIds((prev) => new Set(prev).add(reflectionId));
    }
  }

  const isPlayingThisWork = globalPlayer.track?.workId === workId;

  return (
    <div className="space-y-5">
      {/* Composer */}
      <div className="p-4 rounded-2xl bg-stone-50 dark:bg-[#1a1714] border border-stone-200/80 dark:border-stone-800 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-stone-700 dark:text-stone-200 flex items-center gap-1.5">
            <MessageSquare className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
            Share a Reflection on {movementLabel}
          </h3>
          {isPlayingThisWork && (
            <button
              type="button"
              onClick={() =>
                setTimestampInput(
                  formatReflectionTimestamp(globalPlayer.currentTimeSeconds)
                )
              }
              className="text-[11px] font-mono text-[#9a7432] dark:text-[#e5c27b] hover:underline cursor-pointer"
            >
              Use live {formatReflectionTimestamp(globalPlayer.currentTimeSeconds)}
            </button>
          )}
        </div>

        {!user ? (
          <div className="flex items-center justify-between gap-3 text-xs text-stone-500 dark:text-stone-400">
            <span>Sign in to pin timestamped reflections and reply to musicians.</span>
            <Link
              href="/studio"
              className="px-3 py-1.5 rounded-lg bg-[#d4af6a] text-[#11100e] font-semibold shrink-0"
            >
              Sign In
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {REFLECTION_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategory(cat.id)}
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border cursor-pointer transition ${
                    category === cat.id
                      ? cat.badgeClass
                      : "border-stone-200 dark:border-stone-700 text-stone-500 dark:text-stone-400"
                  }`}
                >
                  {cat.shortLabel}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={timestampInput}
                onChange={(e) => setTimestampInput(e.target.value)}
                placeholder={
                  isPlayingThisWork
                    ? `Time (live ${formatReflectionTimestamp(
                        globalPlayer.currentTimeSeconds
                      )})`
                    : "Timestamp (e.g. 7:34)"
                }
                className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#141210] border border-stone-200 dark:border-stone-700 text-xs font-mono text-stone-900 dark:text-stone-100"
              />
              <input
                type="text"
                value={instrumentTag}
                onChange={(e) => setInstrumentTag(e.target.value)}
                placeholder="Instrument tag (e.g. Violin, Cello)"
                className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#141210] border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100"
              />
            </div>

            <textarea
              rows={3}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Write a phrasing note, harmonic observation, audition tip, or question for fellow musicians..."
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#141210] border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100 resize-none focus:outline-none focus:border-[#d4af6a]"
            />

            {errorMsg && (
              <p className="text-xs text-rose-500 dark:text-rose-400">{errorMsg}</p>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting || body.trim().length < 2}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 disabled:opacity-45 cursor-pointer"
              >
                {submitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                Post Reflection
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Reflections Feed */}
      {loading ? (
        <div className="py-8 flex items-center justify-center text-xs text-stone-400 gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading community reflections...
        </div>
      ) : reflections.length === 0 ? (
        <div className="py-8 text-center text-xs text-stone-500 dark:text-stone-400 border border-dashed border-stone-200 dark:border-stone-800 rounded-2xl">
          No community reflections on this movement yet. Be the first to pin a listening note or performance insight!
        </div>
      ) : (
        <div className="space-y-3">
          {reflections.map((ref) => {
            const meta = getReflectionCategoryMeta(ref.category);
            const canDelete = Boolean(user && (user.id === ref.user_id || isAdmin));
            const recLabel = ref.recording_summary
              ? [
                  ref.recording_summary.conductor ||
                    ref.recording_summary.performers_text.split("·")[0]?.trim(),
                  ref.recording_summary.recording_year,
                ]
                  .filter(Boolean)
                  .join(" ")
              : null;

            return (
              <div
                key={ref.id}
                className="p-4 rounded-2xl bg-white dark:bg-[#1a1714] border border-stone-200/80 dark:border-stone-800 space-y-2.5"
              >
                {/* Header row: Timestamp Jump Pill + Category + Author */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleJumpToMoment(ref)}
                      title="Jump playback directly to this timestamp"
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#1a1816] dark:bg-[#d4af6a]/20 border border-[#9a7432]/40 dark:border-[#d4af6a]/50 text-[11px] font-mono font-semibold text-white dark:text-[#f3dfae] hover:opacity-90 cursor-pointer"
                    >
                      <Play className="w-2.5 h-2.5 fill-current" />
                      {formatReflectionTimestamp(ref.timestamp_seconds)}
                      {recLabel && (
                        <span className="font-sans font-normal opacity-80 max-w-[140px] truncate">
                          · {recLabel}
                        </span>
                      )}
                    </button>

                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${meta.badgeClass}`}
                    >
                      {meta.shortLabel}
                    </span>

                    {ref.instrument_tag && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] bg-stone-100 dark:bg-stone-900 text-stone-600 dark:text-stone-400 border border-stone-200 dark:border-stone-800">
                        {ref.instrument_tag}
                      </span>
                    )}
                  </div>

                  <span className="text-[10.5px] text-stone-400">
                    {new Date(ref.created_at).toLocaleDateString()}
                  </span>
                </div>

                <p className="text-xs sm:text-[13px] text-stone-800 dark:text-stone-200 leading-relaxed whitespace-pre-wrap">
                  {ref.body}
                </p>

                {/* Footer Actions */}
                <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-stone-500 dark:text-stone-400">
                  <div className="flex items-center gap-1.5">
                    {ref.author.handle ? (
                      <Link
                        href={`/musicians/${ref.author.handle}`}
                        className="font-semibold text-stone-800 dark:text-stone-200 hover:text-[#9a7432] dark:hover:text-[#d4af6a]"
                      >
                        {ref.author.display_name}
                      </Link>
                    ) : (
                      <span className="font-semibold text-stone-800 dark:text-stone-200">
                        {ref.author.display_name}
                      </span>
                    )}
                    {ref.author.role && (
                      <span className="capitalize text-[10px] opacity-75">
                        · {ref.author.role}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!user}
                      onClick={() => void handleLike(ref.id)}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border transition cursor-pointer disabled:opacity-50 ${
                        ref.liked_by_me
                          ? "bg-rose-500/15 border-rose-400/50 text-rose-500 dark:text-rose-300"
                          : "border-stone-200 dark:border-stone-700 hover:border-stone-400"
                      }`}
                    >
                      <Heart
                        className={`w-3 h-3 ${ref.liked_by_me ? "fill-current" : ""}`}
                      />
                      <span>{ref.like_count}</span>
                    </button>

                    {user && (
                      <button
                        type="button"
                        onClick={() =>
                          setReplyingToId((cur) => (cur === ref.id ? null : ref.id))
                        }
                        className="hover:text-stone-900 dark:hover:text-stone-100 cursor-pointer"
                      >
                        Reply
                      </button>
                    )}

                    {user && user.id !== ref.user_id && (
                      <button
                        type="button"
                        onClick={() => void handleReport(ref.id)}
                        disabled={reportedIds.has(ref.id)}
                        title="Report note to moderators"
                        className="hover:text-amber-500 disabled:opacity-50 cursor-pointer"
                      >
                        <Flag className="w-3 h-3" />
                      </button>
                    )}

                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => void handleDelete(ref.id)}
                        title="Delete reflection"
                        className="hover:text-rose-500 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Inline Reply Form */}
                {replyingToId === ref.id && (
                  <div className="pt-2 pl-3 border-l-2 border-[#d4af6a]/40 flex gap-2">
                    <input
                      type="text"
                      value={replyBody}
                      onChange={(e) => setReplyBody(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          void handleReply(ref);
                        }
                      }}
                      placeholder="Write a reply..."
                      className="flex-1 px-2.5 py-1.5 rounded-lg bg-stone-50 dark:bg-[#141210] border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100"
                    />
                    <button
                      type="button"
                      disabled={replySaving || replyBody.trim().length < 2}
                      onClick={() => void handleReply(ref)}
                      className="px-3 py-1.5 rounded-lg bg-[#d4af6a] text-[#11100e] text-xs font-semibold disabled:opacity-45 cursor-pointer"
                    >
                      Reply
                    </button>
                  </div>
                )}

                {/* Threaded Replies */}
                {ref.replies && ref.replies.length > 0 && (
                  <div className="pt-2 pl-4 border-l-2 border-stone-200 dark:border-stone-800 space-y-2">
                    {ref.replies.map((rep) => (
                      <div key={rep.id} className="space-y-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 font-semibold text-stone-800 dark:text-stone-200">
                            <CornerDownRight className="w-3 h-3 text-stone-400" />
                            {rep.author.display_name}
                          </span>
                          <div className="flex items-center gap-2 text-[10.5px] text-stone-400">
                            <span>{new Date(rep.created_at).toLocaleDateString()}</span>
                            {user && (user.id === rep.user_id || isAdmin) && (
                              <button
                                type="button"
                                onClick={() => void handleDelete(rep.id)}
                                className="hover:text-rose-500 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                        <p className="text-stone-600 dark:text-stone-300 pl-4 leading-relaxed">
                          {rep.body}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
