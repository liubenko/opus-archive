"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Eye,
  EyeOff,
  Loader2,
  MessageSquare,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { EnrichedReflection } from "@/types/database";
import {
  formatReflectionTimestamp,
  getReflectionCategoryMeta,
} from "@/lib/reflections";

export function AdminReflectionsPanel() {
  const [items, setItems] = useState<EnrichedReflection[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [filter, setFilter] = useState<"all" | "reported" | "hidden">("all");

  const loadQueue = useCallback(async () => {
    setLoading(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.access_token) return;
      const res = await fetch("/api/v1/reflections?admin_queue=1", {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (!res.ok) return;
      const data = (await res.json()) as { reflections?: EnrichedReflection[] };
      setItems(data.reflections ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  async function toggleHidden(item: EnrichedReflection) {
    setBusyId(item.id);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.access_token) return;
      const res = await fetch("/api/v1/reflections", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ id: item.id, is_hidden: !item.is_hidden }),
      });
      if (res.ok) {
        await loadQueue();
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(id: number) {
    setBusyId(id);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.access_token) return;
      const res = await fetch(`/api/v1/reflections?id=${id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (res.ok) {
        setItems((prev) => prev.filter((x) => x.id !== id));
      }
    } finally {
      setBusyId(null);
    }
  }

  const filtered = items.filter((item) => {
    if (filter === "reported") return item.report_count > 0;
    if (filter === "hidden") return item.is_hidden;
    return true;
  });

  const reportedCount = items.filter((i) => i.report_count > 0).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-serif text-xl font-bold text-stone-900 dark:text-[#f3efe6] flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-[#9a7432] dark:text-[#d4af6a]" />
            Timestamped Reflections Moderation ({items.length})
          </h2>
          <p className="text-xs text-stone-500 dark:text-stone-400">
            Review community notes pinned on recordings, resolve reports, or hide off-topic entries.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-stone-200 dark:border-stone-800 p-0.5 bg-white dark:bg-[#161411]">
            {(
              [
                { id: "all", label: `All (${items.length})` },
                { id: "reported", label: `Reported (${reportedCount})` },
                {
                  id: "hidden",
                  label: `Hidden (${items.filter((i) => i.is_hidden).length})`,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                  filter === tab.id
                    ? "bg-[#d4af6a] text-[#11100e]"
                    : "text-stone-500 hover:text-stone-800 dark:hover:text-stone-200"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void loadQueue()}
            className="p-2 rounded-lg border border-stone-200 dark:border-stone-800 hover:border-[#d4af6a] cursor-pointer"
            title="Refresh queue"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {loading ? (
        <div className="py-12 flex items-center justify-center gap-2 text-xs text-stone-400">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading reflections...
        </div>
      ) : filtered.length === 0 ? (
        <div className="p-8 rounded-2xl border border-dashed border-stone-200 dark:border-stone-800 text-center text-xs text-stone-500">
          No reflections in this view.
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((item) => {
            const meta = getReflectionCategoryMeta(item.category);
            return (
              <div
                key={item.id}
                className={`p-4 rounded-2xl border transition ${
                  item.is_hidden
                    ? "bg-stone-100/70 dark:bg-stone-950/60 border-stone-300 dark:border-stone-800 opacity-75"
                    : item.report_count > 0
                    ? "bg-amber-50/70 dark:bg-amber-950/25 border-amber-400/60"
                    : "bg-white dark:bg-[#1a1714] border-stone-200/80 dark:border-stone-800"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="font-mono font-bold px-2 py-0.5 rounded bg-stone-900 text-[#f3dfae]">
                        {formatReflectionTimestamp(item.timestamp_seconds)}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full font-semibold border ${meta.badgeClass}`}
                      >
                        {meta.shortLabel}
                      </span>
                      {item.work_summary && (
                        <Link
                          href={`/works/${item.work_summary.slug || item.work_summary.id}`}
                          className="font-serif font-semibold text-stone-900 dark:text-[#f3efe6] hover:text-[#d4af6a]"
                        >
                          {item.work_summary.title}
                        </Link>
                      )}
                      {item.movement_summary && (
                        <span className="text-stone-500">
                          · {item.movement_summary.label} {item.movement_summary.title}
                        </span>
                      )}
                      {item.report_count > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-400 border border-rose-500/40 font-semibold">
                          <AlertTriangle className="w-3 h-3" />
                          {item.report_count} report{item.report_count === 1 ? "" : "s"}
                        </span>
                      )}
                      {item.is_hidden && (
                        <span className="px-2 py-0.5 rounded-full bg-stone-700 text-stone-200 font-semibold">
                          Hidden
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-stone-800 dark:text-stone-200 leading-relaxed">
                      {item.body}
                    </p>

                    <div className="text-[11px] text-stone-500">
                      By <strong className="text-stone-700 dark:text-stone-300">{item.author.display_name}</strong> ·{" "}
                      {new Date(item.created_at).toLocaleString()} · ♥ {item.like_count}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => void toggleHidden(item)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-xs font-medium hover:border-[#d4af6a] cursor-pointer disabled:opacity-50"
                    >
                      {item.is_hidden ? (
                        <>
                          <Eye className="w-3.5 h-3.5 text-emerald-500" />
                          Restore
                        </>
                      ) : (
                        <>
                          <EyeOff className="w-3.5 h-3.5 text-amber-500" />
                          Hide
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => void handleDelete(item.id)}
                      className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-500 hover:text-rose-500 hover:border-rose-500/50 cursor-pointer disabled:opacity-50"
                      title="Delete permanently"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
