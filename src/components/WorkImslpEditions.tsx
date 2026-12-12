"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  FileMusic,
  ExternalLink,
  Loader2,
  BookMarked,
  Heart,
  Layers,
  ChevronDown,
  ChevronRight,
  GitFork,
  Share2,
  Check,
  FileSearch,
  Plus,
  Database,
  Lock,
  Sparkles,
  ThumbsUp,
  Eye,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { ScoreFile, ScoreLayer } from "@/types/database";
import { ScorePdfPreviewModal } from "@/components/ScorePdfPreviewModal";

interface ParsedImslpFile {
  blockIndex: number;
  fileIndex: number;
  scoreKind: string;
  sectionHeading: string;
  partName: string;
  instrumentGroup: string;
  fileName: string;
  imslpFileId: string | null;
  imslpPageUrl: string;
  publisher: string | null;
  editor: string | null;
  plateNumber: string | null;
  editionYear: number | null;
  copyright: string | null;
}

interface ImslpEdition {
  description: string;
  scoreKind?: string;
  sectionHeading?: string;
  publisher: string | null;
  editor: string | null;
  plateNumber?: string | null;
  editionYear?: number | null;
  copyright: string | null;
  fileName: string | null;
  imslpId: string | null;
  url: string;
  partCount?: number;
  files?: ParsedImslpFile[];
}

interface ScoreFileWithCount extends ScoreFile {
  public_layer_count?: number;
}

interface ScoreLayerWithFile extends ScoreLayer {
  score_files?: Pick<
    ScoreFile,
    | "id"
    | "imslp_file_id"
    | "imslp_filename"
    | "imslp_page_url"
    | "score_kind"
    | "part_name"
    | "instrument_group"
    | "publisher"
    | "editor"
    | "plate_number"
    | "edition_year"
    | "page_count"
  > | null;
}

interface ScoreEditionBundle {
  id: number;
  title: string;
  description: string | null;
  author_name: string;
  instrument: string | null;
  upvotes: number;
  score_files?: {
    imslp_file_id: string | null;
    part_name: string | null;
    publisher: string | null;
  } | null;
  score_edition_layers?: Array<{
    display_order: number;
    default_visible: boolean;
    score_layers?: {
      id: number;
      title: string;
      layer_type: string;
      author_name: string;
      mark_count: number;
    } | null;
  }>;
}

interface LocalMatchSummary {
  fileName: string;
  sha256: string;
  matched: boolean;
  tier?: string;
  confidence?: number;
  matchedFile?: ScoreFile;
  layerCount: number;
}

interface WorkImslpEditionsProps {
  workId: number;
  workTitle?: string | null;
  imslpUrl: string;
  workKeySignature?: string | null;
}

const LAYER_TYPE_META: Record<
  string,
  { label: string; badgeClass: string }
> = {
  bowings: {
    label: "Bowings",
    badgeClass:
      "bg-rose-50 dark:bg-rose-950/50 border-rose-200/80 dark:border-rose-900/70 text-rose-700 dark:text-rose-300",
  },
  fingerings: {
    label: "Fingerings",
    badgeClass:
      "bg-sky-50 dark:bg-sky-950/50 border-sky-200/80 dark:border-sky-900/70 text-sky-700 dark:text-sky-300",
  },
  dynamics: {
    label: "Dynamics",
    badgeClass:
      "bg-violet-50 dark:bg-violet-950/50 border-violet-200/80 dark:border-violet-900/70 text-violet-700 dark:text-violet-300",
  },
  cuts: {
    label: "Cuts & Form",
    badgeClass:
      "bg-amber-50 dark:bg-amber-950/50 border-amber-200/80 dark:border-amber-900/70 text-amber-800 dark:text-amber-300",
  },
  analysis: {
    label: "Analysis",
    badgeClass:
      "bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200/80 dark:border-emerald-900/70 text-emerald-700 dark:text-emerald-300",
  },
  freehand: {
    label: "Freehand Ink",
    badgeClass:
      "bg-stone-100 dark:bg-stone-800/80 border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300",
  },
  mixed: {
    label: "Full Edition",
    badgeClass:
      "bg-amber-50 dark:bg-amber-950/50 border-amber-200/80 dark:border-amber-900/70 text-[#8a6526] dark:text-[#e3c27d]",
  },
};

async function computeFileSha256Hex(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const hashBuf = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function WorkImslpEditions({
  workId,
  workTitle,
  imslpUrl,
  workKeySignature,
}: WorkImslpEditionsProps) {
  const [editions, setEditions] = useState<ImslpEdition[]>([]);
  const [scoreFiles, setScoreFiles] = useState<ScoreFileWithCount[]>([]);
  const [layers, setLayers] = useState<ScoreLayerWithFile[]>([]);
  const [bundles, setBundles] = useState<ScoreEditionBundle[]>([]);
  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState<string | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [voteCounts, setVoteCounts] = useState<Record<string, number>>({});
  const [myVotes, setMyVotes] = useState<Set<string>>(new Set());

  const [activeTab, setActiveTab] = useState<"layers" | "imslp">("imslp");
  const [kindFilter, setKindFilter] = useState<"all" | "full_score" | "part" | "other">("all");
  const [expandedBlocks, setExpandedBlocks] = useState<Set<number>>(new Set());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [indexingParts, setIndexingParts] = useState(false);

  // Client-side local PDF matcher & live overlay preview modal
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [matchingPdf, setMatchingPdf] = useState(false);
  const [localMatch, setLocalMatch] = useState<LocalMatchSummary | null>(null);
  const [selectedLocalPdf, setSelectedLocalPdf] = useState<File | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  // Quick "Create Layer" inline form
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newScoreFileId, setNewScoreFileId] = useState<string>("");
  const [newTitle, setNewTitle] = useState("");
  const [newLayerType, setNewLayerType] = useState("bowings");
  const [newVisibility, setNewVisibility] = useState("public");
  const [newTradition, setNewTradition] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [creatingLayer, setCreatingLayer] = useState(false);

  async function refreshBackboneData(token?: string | null) {
    const headers: Record<string, string> = token
      ? { Authorization: `Bearer ${token}` }
      : {};
    const [filesRes, layersRes, bundlesRes] = await Promise.all([
      fetch(`/api/v1/scores/files?work_id=${workId}&limit=100`).then((r) =>
        r.ok ? (r.json() as Promise<{ files?: ScoreFileWithCount[] }>) : { files: [] }
      ),
      fetch(`/api/v1/scores/layers?work_id=${workId}&limit=50`, { headers }).then((r) =>
        r.ok ? (r.json() as Promise<{ layers?: ScoreLayerWithFile[] }>) : { layers: [] }
      ),
      fetch(`/api/v1/scores/editions?work_id=${workId}&limit=20`, { headers }).then((r) =>
        r.ok ? (r.json() as Promise<{ editions?: ScoreEditionBundle[] }>) : { editions: [] }
      ),
    ]);
    const nextFiles = filesRes.files ?? [];
    const nextLayers = layersRes.layers ?? [];
    const nextBundles = bundlesRes.editions ?? [];
    setScoreFiles(nextFiles);
    setLayers(nextLayers);
    setBundles(nextBundles);
    if (nextFiles.length > 0 && !newScoreFileId) {
      setNewScoreFileId(String(nextFiles[0].id));
    }
    return { files: nextFiles, layers: nextLayers };
  }

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch(`/api/v1/imslp/editions?url=${encodeURIComponent(imslpUrl)}`).then(
        (res) =>
          res.ok
            ? (res.json() as Promise<{ editions?: ImslpEdition[] }>)
            : { editions: [] }
      ),
      supabase.auth.getSession(),
      supabase
        .from("work_edition_votes")
        .select("item_key, user_id")
        .eq("work_id", workId)
        .eq("item_type", "edition"),
    ])
      .then(async ([edData, sessionRes, votesRes]) => {
        if (cancelled) return;
        setEditions(edData.editions ?? []);
        const session = sessionRes.data.session;
        const uid = session?.user?.id ?? null;
        const tok = session?.access_token ?? null;
        setUserId(uid);
        setAccessToken(tok);
        setIsAdmin(session?.user?.app_metadata?.role === "admin");

        const counts: Record<string, number> = {};
        const mine = new Set<string>();
        for (const v of votesRes.data ?? []) {
          counts[v.item_key] = (counts[v.item_key] ?? 0) + 1;
          if (uid && v.user_id === uid) mine.add(v.item_key);
        }
        setVoteCounts(counts);
        setMyVotes(mine);

        const bb = await refreshBackboneData(tok);
        if (!cancelled) {
          if (bb.layers.length > 0) {
            setActiveTab("layers");
          }
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workId, imslpUrl]);

  // Map registered score_files by lower(imslp_filename) and upper(imslp_file_id) for instant "Overlay Ready" pills
  const registeredByFilename = useMemo(() => {
    const map = new Map<string, ScoreFileWithCount>();
    for (const sf of scoreFiles) {
      if (sf.imslp_filename) map.set(sf.imslp_filename.toLowerCase(), sf);
    }
    return map;
  }, [scoreFiles]);

  const registeredByImslpId = useMemo(() => {
    const map = new Map<string, ScoreFileWithCount>();
    for (const sf of scoreFiles) {
      if (sf.imslp_file_id) map.set(sf.imslp_file_id.toUpperCase(), sf);
    }
    return map;
  }, [scoreFiles]);

  const filteredEditions = useMemo(() => {
    if (kindFilter === "all") return editions;
    return editions.filter((ed) => {
      const k = ed.scoreKind || "other";
      if (kindFilter === "full_score") return k === "full_score" || k === "study_score";
      if (kindFilter === "part") return k === "part";
      return k !== "full_score" && k !== "study_score" && k !== "part";
    });
  }, [editions, kindFilter]);

  async function toggleVote(key: string) {
    if (!userId) {
      window.location.href = "/studio";
      return;
    }
    const already = myVotes.has(key);
    if (already) {
      await supabase
        .from("work_edition_votes")
        .delete()
        .eq("work_id", workId)
        .eq("user_id", userId)
        .eq("item_type", "edition")
        .eq("item_key", key);
      setMyVotes((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
      setVoteCounts((prev) => ({
        ...prev,
        [key]: Math.max(0, (prev[key] ?? 1) - 1),
      }));
    } else {
      await supabase.from("work_edition_votes").insert({
        work_id: workId,
        user_id: userId,
        item_type: "edition",
        item_key: key,
      });
      setMyVotes((prev) => new Set(prev).add(key));
      setVoteCounts((prev) => ({
        ...prev,
        [key]: (prev[key] ?? 0) + 1,
      }));
    }
  }

  async function handleIndexImslpParts() {
    if (!accessToken) {
      window.location.href = "/studio";
      return;
    }
    setIndexingParts(true);
    setActionMsg(null);
    try {
      const res = await fetch("/api/v1/scores/files", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ work_id: workId, sync_imslp: true, imslp_url: imslpUrl }),
      });
      const data = (await res.json()) as { indexed?: number; total_for_work?: number; error?: string };
      if (!res.ok) {
        setActionMsg(data.error || "Could not index IMSLP files.");
      } else {
        setActionMsg(
          `Indexed ${data.indexed ?? 0} new IMSLP PDFs (${data.total_for_work ?? 0} canonical parts registered for overlay matching).`
        );
        await refreshBackboneData(accessToken);
      }
    } catch {
      setActionMsg("Network error while indexing IMSLP parts.");
    } finally {
      setIndexingParts(false);
    }
  }

  async function handleLocalPdfSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setMatchingPdf(true);
    setLocalMatch(null);
    setSelectedLocalPdf(file);
    try {
      const sha256 = await computeFileSha256Hex(file);
      const imslpMatch = file.name.match(/IMSLP\d{4,}/i);
      const payload: Record<string, unknown> = {
        work_id: workId,
        file_sha256: sha256,
        imslp_filename: file.name,
      };
      if (imslpMatch) payload.imslp_file_id = imslpMatch[0].toUpperCase();

      const res = await fetch("/api/v1/scores/match", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        matched?: boolean;
        best_match?: {
          tier: string;
          confidence: number;
          score_file: ScoreFile;
        } | null;
        available_layers?: unknown[];
      };

      setLocalMatch({
        fileName: file.name,
        sha256,
        matched: Boolean(data.matched && data.best_match),
        tier: data.best_match?.tier,
        confidence: data.best_match?.confidence,
        matchedFile: data.best_match?.score_file,
        layerCount: data.available_layers?.length ?? 0,
      });
    } catch {
      setActionMsg("Could not hash local PDF.");
    } finally {
      setMatchingPdf(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleLayerVote(layerId: number) {
    if (!accessToken) {
      window.location.href = "/studio";
      return;
    }
    const res = await fetch(`/api/v1/scores/layers/${layerId}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ action: "vote" }),
    });
    if (res.ok) {
      const data = (await res.json()) as { upvotes?: number };
      if (typeof data.upvotes === "number") {
        setLayers((prev) =>
          prev.map((l) => (l.id === layerId ? { ...l, upvotes: data.upvotes! } : l))
        );
      }
    }
  }

  async function handleForkLayer(layer: ScoreLayerWithFile) {
    if (!accessToken) {
      window.location.href = "/studio";
      return;
    }
    const res = await fetch(`/api/v1/scores/layers/${layer.id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        action: "fork",
        title: `${layer.title} (My Fork)`,
        visibility: "private",
      }),
    });
    if (res.ok) {
      setActionMsg(`Forked "${layer.title}" into your personal private layers.`);
      await refreshBackboneData(accessToken);
    } else {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      setActionMsg(err.error || "Could not fork layer.");
    }
  }

  async function handleCreateLayer(e: React.FormEvent) {
    e.preventDefault();
    if (!accessToken) {
      window.location.href = "/studio";
      return;
    }
    const sfId = Number(newScoreFileId);
    if (!sfId || !newTitle.trim()) return;
    setCreatingLayer(true);
    setActionMsg(null);
    try {
      const res = await fetch("/api/v1/scores/layers", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          score_file_id: sfId,
          title: newTitle.trim(),
          layer_type: newLayerType,
          visibility: newVisibility,
          tradition_tag: newTradition.trim() || undefined,
          description: newDescription.trim() || undefined,
        }),
      });
      const data = (await res.json()) as { layer?: ScoreLayer; error?: string };
      if (!res.ok) {
        setActionMsg(data.error || "Could not create layer.");
      } else {
        setNewTitle("");
        setNewTradition("");
        setNewDescription("");
        setShowCreateForm(false);
        setActionMsg("Overlay layer created and bound to the exact IMSLP score file.");
        await refreshBackboneData(accessToken);
        setActiveTab("layers");
      }
    } finally {
      setCreatingLayer(false);
    }
  }

  function copyShareLink(layer: ScoreLayerWithFile) {
    if (!layer.share_code) return;
    const url = `${window.location.origin}/api/v1/scores/share/${layer.share_code}`;
    navigator.clipboard.writeText(url);
    setCopiedId(`share-${layer.id}`);
    setTimeout(() => setCopiedId(null), 2000);
  }

  function toggleExpandBlock(idx: number) {
    setExpandedBlocks((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  }

  return (
    <section className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200/90 dark:border-stone-800/90 overflow-hidden">
      {/* Header */}
      <div className="px-6 py-4 border-b border-stone-200/80 dark:border-stone-800/80 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-serif text-xl font-bold text-stone-900 dark:text-[#f3efe6] flex items-center gap-2">
            <BookMarked className="w-4 h-4 text-[#9a7432] dark:text-[#d4af6a]" />
            Scores, Parts & Shared Overlay Layers
          </h2>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
            Match local IMSLP PDFs by fingerprint to sync bowings, fingerings, cuts & freehand ink.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={handleLocalPdfSelect}
          />
          <button
            type="button"
            onClick={() => setPreviewOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#9a7432] hover:bg-[#826026] text-xs font-medium text-white transition-colors cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            Preview on Local PDF
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={matchingPdf}
            title="Hashes your local PDF in-browser (zero upload) to find matching bowing/fingering overlays"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-900/70 text-xs font-medium text-stone-700 dark:text-stone-200 hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-colors cursor-pointer"
          >
            {matchingPdf ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileSearch className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
            )}
            Match Local PDF
          </button>

          <a
            href={imslpUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-[#9a7432] dark:text-[#d4af6a] hover:underline px-1.5"
          >
            All files on IMSLP
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>

      {/* Mode Switcher Tabs */}
      <div className="px-6 py-2.5 bg-[#faf8f4]/70 dark:bg-[#141210] border-b border-stone-200/70 dark:border-stone-800/70 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1 p-0.5 rounded-xl bg-stone-200/70 dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800">
          <button
            type="button"
            onClick={() => setActiveTab("layers")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              activeTab === "layers"
                ? "bg-white dark:bg-[#24201b] text-stone-900 dark:text-[#f3efe6] shadow-xs"
                : "text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200"
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
            Shared Overlays
            <span className="font-mono text-[10px] px-1.5 py-0.2 rounded-full bg-amber-100/80 dark:bg-amber-950/70 text-[#8a6526] dark:text-[#e3c27d]">
              {layers.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("imslp")}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              activeTab === "imslp"
                ? "bg-white dark:bg-[#24201b] text-stone-900 dark:text-[#f3efe6] shadow-xs"
                : "text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200"
            }`}
          >
            <FileMusic className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
            IMSLP Scores & Parts
            <span className="font-mono text-[10px] px-1.5 py-0.2 rounded-full bg-stone-200/80 dark:bg-stone-800 text-stone-600 dark:text-stone-300">
              {editions.length}
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {scoreFiles.length > 0 && (
            <span className="text-[11px] text-stone-500 dark:text-stone-400 inline-flex items-center gap-1">
              <Database className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
              {scoreFiles.length} canonical {scoreFiles.length === 1 ? "PDF" : "PDFs"} indexed
            </span>
          )}
          <button
            type="button"
            onClick={handleIndexImslpParts}
            disabled={indexingParts}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-stone-200 dark:border-stone-800 text-[11px] font-medium text-stone-600 dark:text-stone-300 hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-colors cursor-pointer"
          >
            {indexingParts ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Sparkles className="w-3 h-3 text-[#9a7432] dark:text-[#d4af6a]" />
            )}
            Index IMSLP Parts
          </button>
          <button
            type="button"
            onClick={() => {
              if (!userId) {
                window.location.href = "/studio";
                return;
              }
              setActiveTab("layers");
              setShowCreateForm((v) => !v);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-200/80 dark:border-amber-800/70 text-[11px] font-medium text-[#8a6526] dark:text-[#e3c27d] hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            New Layer
          </button>
        </div>
      </div>

      {/* Feedback Banner / Local PDF Match Result */}
      {actionMsg && (
        <div className="px-6 py-2.5 bg-amber-50/70 dark:bg-amber-950/30 border-b border-amber-200/60 dark:border-amber-900/50 text-xs text-[#7c5a1f] dark:text-[#e3c27d] flex items-center justify-between gap-2">
          <span>{actionMsg}</span>
          <button
            type="button"
            onClick={() => setActionMsg(null)}
            className="text-[11px] opacity-70 hover:opacity-100 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {localMatch && (
        <div className="px-6 py-3 bg-emerald-50/60 dark:bg-emerald-950/25 border-b border-emerald-200/70 dark:border-emerald-900/60 text-xs space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-stone-900 dark:text-stone-100">
              Local PDF Fingerprint Check: <span className="font-mono text-[11px]">{localMatch.fileName}</span>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPreviewOpen(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] font-medium cursor-pointer"
              >
                <Eye className="w-3 h-3" />
                Open Live Overlay Preview
              </button>
              <button
                type="button"
                onClick={() => setLocalMatch(null)}
                className="text-[11px] text-stone-500 hover:text-stone-800 dark:hover:text-stone-200 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
          {localMatch.matched && localMatch.matchedFile ? (
            <p className="text-emerald-800 dark:text-emerald-300">
              Matched <strong>{localMatch.matchedFile.part_name || "Score"}</strong>{" "}
              ({localMatch.matchedFile.imslp_file_id || localMatch.matchedFile.imslp_filename}) via{" "}
              <code className="px-1 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/60 font-mono text-[10px]">
                {localMatch.tier}
              </code>{" "}
              ({Math.round((localMatch.confidence ?? 1) * 100)}% confidence) —{" "}
              <strong>{localMatch.layerCount}</strong> compatible overlay{" "}
              {localMatch.layerCount === 1 ? "layer" : "layers"} ready.
            </p>
          ) : (
            <p className="text-stone-600 dark:text-stone-400">
              No exact canonical match yet (SHA-256{" "}
              <code className="font-mono text-[10px]">{localMatch.sha256.slice(0, 12)}…</code>). Index
              IMSLP parts above or register this PDF via <code className="font-mono text-[10px]">POST /api/v1/scores/files</code> to anchor shared overlays.
            </p>
          )}
        </div>
      )}

      {loading ? (
        <div className="px-6 py-8 text-center text-xs text-stone-500 dark:text-stone-400 flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading IMSLP editions and shared overlay layers...
        </div>
      ) : activeTab === "layers" ? (
        <div className="divide-y divide-stone-100 dark:divide-stone-800/80">
          {/* Quick Create Layer Form */}
          {showCreateForm && (
            <form
              onSubmit={handleCreateLayer}
              className="px-6 py-4 bg-[#faf8f4] dark:bg-[#1f1c18] space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-700 dark:text-stone-300">
                  Create Shared Overlay Layer
                </h3>
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="text-xs text-stone-500 hover:text-stone-800 dark:hover:text-stone-200 cursor-pointer"
                >
                  Cancel
                </button>
              </div>

              {scoreFiles.length === 0 ? (
                <div className="text-xs text-stone-600 dark:text-stone-400 flex flex-wrap items-center gap-2">
                  <span>Index this work&apos;s IMSLP PDFs first so your layer binds to an exact score file.</span>
                  <button
                    type="button"
                    onClick={handleIndexImslpParts}
                    disabled={indexingParts}
                    className="px-2.5 py-1 rounded-lg bg-[#9a7432] text-white text-xs font-medium cursor-pointer"
                  >
                    Index IMSLP Parts Now
                  </button>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-[11px] font-medium text-stone-600 dark:text-stone-400">
                        Target IMSLP Score / Part PDF
                      </span>
                      <select
                        value={newScoreFileId}
                        onChange={(e) => setNewScoreFileId(e.target.value)}
                        required
                        className="w-full px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#141210] text-xs text-stone-900 dark:text-stone-100"
                      >
                        {scoreFiles.map((sf) => (
                          <option key={sf.id} value={sf.id}>
                            {sf.part_name || sf.imslp_filename || `File #${sf.id}`}
                            {sf.publisher ? ` — ${sf.publisher}` : ""}
                            {sf.imslp_file_id ? ` (${sf.imslp_file_id})` : ""}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block space-y-1">
                      <span className="text-[11px] font-medium text-stone-600 dark:text-stone-400">
                        Layer Title
                      </span>
                      <input
                        type="text"
                        required
                        value={newTitle}
                        onChange={(e) => setNewTitle(e.target.value)}
                        placeholder="e.g., Principal Cello Bowings (2026 Season)"
                        className="w-full px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#141210] text-xs text-stone-900 dark:text-stone-100"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <label className="block space-y-1">
                      <span className="text-[11px] font-medium text-stone-600 dark:text-stone-400">
                        Layer Type
                      </span>
                      <select
                        value={newLayerType}
                        onChange={(e) => setNewLayerType(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#141210] text-xs text-stone-900 dark:text-stone-100"
                      >
                        <option value="bowings">Bowings</option>
                        <option value="fingerings">Fingerings</option>
                        <option value="dynamics">Dynamics</option>
                        <option value="cuts">Cuts & Form</option>
                        <option value="analysis">Analysis</option>
                        <option value="freehand">Freehand Ink</option>
                        <option value="mixed">Full Edition (Mixed)</option>
                      </select>
                    </label>

                    <label className="block space-y-1">
                      <span className="text-[11px] font-medium text-stone-600 dark:text-stone-400">
                        Visibility
                      </span>
                      <select
                        value={newVisibility}
                        onChange={(e) => setNewVisibility(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#141210] text-xs text-stone-900 dark:text-stone-100"
                      >
                        <option value="public">Public (Community)</option>
                        <option value="unlisted">Unlisted (Share Code / QR)</option>
                        <option value="private">Private (Only Me)</option>
                      </select>
                    </label>

                    <label className="block space-y-1">
                      <span className="text-[11px] font-medium text-stone-600 dark:text-stone-400">
                        Tradition / Context (optional)
                      </span>
                      <input
                        type="text"
                        value={newTradition}
                        onChange={(e) => setNewTradition(e.target.value)}
                        placeholder="e.g., HIP Baroque, Audition Standard"
                        className="w-full px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#141210] text-xs text-stone-900 dark:text-stone-100"
                      />
                    </label>
                  </div>

                  <label className="block space-y-1">
                    <span className="text-[11px] font-medium text-stone-600 dark:text-stone-400">
                      Editorial Notes (optional)
                    </span>
                    <textarea
                      rows={2}
                      value={newDescription}
                      onChange={(e) => setNewDescription(e.target.value)}
                      placeholder="Describe bowing philosophy, phrasing approach, or rehearsal cuts..."
                      className="w-full px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#141210] text-xs text-stone-900 dark:text-stone-100"
                    />
                  </label>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={creatingLayer}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#9a7432] hover:bg-[#826026] text-white text-xs font-medium transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {creatingLayer && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      Save Layer to Registry
                    </button>
                  </div>
                </>
              )}
            </form>
          )}

          {/* Curated Multi-Layer Edition Bundles */}
          {bundles.length > 0 && (
            <div className="px-6 py-4 bg-amber-50/35 dark:bg-amber-950/15 space-y-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8a6526] dark:text-[#e3c27d]">
                Curated Multi-Layer Edition Packs
              </div>
              <div className="grid grid-cols-1 gap-2.5">
                {bundles.map((b) => (
                  <div
                    key={b.id}
                    className="rounded-xl border border-amber-200/80 dark:border-amber-900/60 bg-white/90 dark:bg-[#1b1814] px-4 py-3 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-stone-900 dark:text-[#f3efe6]">
                          {b.title}
                        </span>
                        {b.instrument && (
                          <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300">
                            {b.instrument}
                          </span>
                        )}
                        {b.score_files?.imslp_file_id && (
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-[#8a6526] dark:text-[#e3c27d]">
                            {b.score_files.imslp_file_id}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-stone-500 dark:text-stone-400">
                        {b.score_edition_layers?.length ?? 0} stacked layers · {b.upvotes} upvotes
                      </span>
                    </div>
                    {b.description && (
                      <p className="text-xs text-stone-600 dark:text-stone-400">
                        {b.description}
                      </p>
                    )}
                    {b.score_edition_layers && b.score_edition_layers.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {b.score_edition_layers
                          .slice()
                          .sort((x, y) => x.display_order - y.display_order)
                          .map((el) =>
                            el.score_layers ? (
                              <span
                                key={el.score_layers.id}
                                className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md bg-stone-100 dark:bg-stone-800/80 text-stone-700 dark:text-stone-300"
                              >
                                <Layers className="w-2.5 h-2.5 opacity-70" />
                                {el.score_layers.title} ({el.score_layers.mark_count} marks)
                              </span>
                            ) : null
                          )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Individual Composable Layers */}
          {layers.length === 0 ? (
            <div className="px-6 py-8 text-center space-y-2">
              <p className="text-sm font-medium text-stone-700 dark:text-stone-300">
                No shared overlay layers for this work yet.
              </p>
              <p className="text-xs text-stone-500 dark:text-stone-400 max-w-md mx-auto">
                Index this work&apos;s IMSLP parts and publish the first bowing, fingering, or cut
                layer so musicians using the standalone score reader can sync directly onto the
                same PDF.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-stone-100 dark:divide-stone-800/80">
              {layers.map((layer) => {
                const meta = LAYER_TYPE_META[layer.layer_type] ?? LAYER_TYPE_META.mixed;
                const sf = layer.score_files;
                return (
                  <li
                    key={layer.id}
                    className="px-6 py-4 hover:bg-[#faf8f4]/50 dark:hover:bg-[#221f1b]/50 transition-colors space-y-2.5"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full border ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                          <span className="text-sm font-semibold text-stone-900 dark:text-[#f3efe6]">
                            {layer.title}
                          </span>
                          {layer.is_locked && (
                            <span
                              title="Locked reference layer — subscribe read-only or fork to customize"
                              className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-stone-500 dark:text-stone-400"
                            >
                              <Lock className="w-2.5 h-2.5" />
                              Locked
                            </span>
                          )}
                          {layer.visibility !== "public" && (
                            <span className="text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-stone-500 dark:text-stone-400">
                              {layer.visibility}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-stone-500 dark:text-stone-400">
                          <span>
                            By <strong className="font-medium text-stone-700 dark:text-stone-300">{layer.author_name}</strong>
                            {layer.author_role ? ` · ${layer.author_role}` : ""}
                          </span>
                          {layer.tradition_tag && (
                            <span className="text-[#8a6526] dark:text-[#d4af6a]">
                              {layer.tradition_tag}
                            </span>
                          )}
                          <span>
                            v{layer.version} · {layer.mark_count} marks across {layer.page_count_annotated}{" "}
                            {layer.page_count_annotated === 1 ? "page" : "pages"}
                          </span>
                        </div>

                        {layer.description && (
                          <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed pt-0.5">
                            {layer.description}
                          </p>
                        )}

                        {sf && (
                          <div className="pt-1 flex flex-wrap items-center gap-2 text-[11px] text-stone-500 dark:text-stone-400">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-stone-100/90 dark:bg-stone-800/80 text-stone-700 dark:text-stone-300">
                              <FileMusic className="w-3 h-3 text-[#9a7432] dark:text-[#d4af6a]" />
                              {sf.part_name || "Score"}
                              {sf.publisher ? ` · ${sf.publisher}` : ""}
                              {sf.plate_number ? ` · Pl. ${sf.plate_number}` : ""}
                            </span>
                            {sf.imslp_file_id && (
                              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-stone-500 dark:text-stone-400">
                                {sf.imslp_file_id}
                              </span>
                            )}
                            {sf.imslp_page_url && (
                              <a
                                href={sf.imslp_page_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-0.5 text-[#9a7432] dark:text-[#d4af6a] hover:underline"
                              >
                                Matched PDF on IMSLP
                                <ExternalLink className="w-2.5 h-2.5" />
                              </a>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleLayerVote(layer.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-800 text-xs font-medium text-stone-600 dark:text-stone-300 hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-colors cursor-pointer"
                        >
                          <ThumbsUp className="w-3 h-3" />
                          {layer.upvotes}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleForkLayer(layer)}
                          title="Fork this layer to customize your own markings"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-800 text-xs font-medium text-stone-600 dark:text-stone-300 hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-colors cursor-pointer"
                        >
                          <GitFork className="w-3 h-3" />
                          Fork{layer.fork_count > 0 ? ` (${layer.fork_count})` : ""}
                        </button>

                        {layer.share_code && (
                          <button
                            type="button"
                            onClick={() => copyShareLink(layer)}
                            title="Copy share endpoint for standalone reader / QR sync"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-800 text-xs font-medium text-stone-600 dark:text-stone-300 hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-colors cursor-pointer"
                          >
                            {copiedId === `share-${layer.id}` ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Share2 className="w-3 h-3" />
                                Share
                              </>
                            )}
                          </button>
                        )}

                        <a
                          href={`/api/v1/scores/layers/${layer.id}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50/90 dark:bg-amber-950/50 border border-amber-200/80 dark:border-amber-800/70 text-xs font-medium text-[#8a6526] dark:text-[#e3c27d] hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors"
                        >
                          JSON
                          <ExternalLink className="w-2.5 h-2.5 opacity-75" />
                        </a>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : editions.length === 0 ? (
        <div className="px-6 py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-stone-500 dark:text-stone-400">
          <span>
            Browse available scores, parts, and editions directly on IMSLP.
          </span>
          <a
            href={imslpUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200/80 dark:border-amber-800/70 text-[#8a6526] dark:text-[#e3c27d] font-medium shrink-0"
          >
            <FileMusic className="w-3.5 h-3.5" />
            Open IMSLP Page
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      ) : (
        <div>
          {/* Score Kind Filter Bar */}
          <div className="px-6 py-2.5 border-b border-stone-100 dark:border-stone-800/70 flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "all", label: "All Editions" },
                { id: "full_score", label: "Full / Study Scores" },
                { id: "part", label: "Orchestral & Solo Parts" },
                { id: "other", label: "Vocal / Arrangements" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setKindFilter(f.id)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors cursor-pointer ${
                  kindFilter === f.id
                    ? "bg-stone-900 dark:bg-[#e3c27d] text-white dark:text-stone-950"
                    : "bg-stone-100 dark:bg-stone-800/80 text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <ul className="divide-y divide-stone-100 dark:divide-stone-800/80">
            {filteredEditions.map((ed, idx) => {
              const key = ed.fileName || ed.imslpId || `${idx}-${ed.description}`;
              const count = voteCounts[key] ?? 0;
              const liked = myVotes.has(key);
              const multiFiles = ed.files && ed.files.length > 1 ? ed.files : [];
              const isExpanded = expandedBlocks.has(idx);

              // Check if any file in this block already has registered overlays
              const matchedFilesInBlock = (ed.files ?? [])
                .map(
                  (f) =>
                    registeredByFilename.get(f.fileName.toLowerCase()) ||
                    (f.imslpFileId ? registeredByImslpId.get(f.imslpFileId.toUpperCase()) : undefined)
                )
                .filter((x): x is ScoreFileWithCount => Boolean(x));

              const totalBlockLayers = matchedFilesInBlock.reduce(
                (acc, sf) => acc + (sf.public_layer_count ?? 0),
                0
              );

              return (
                <li
                  key={key}
                  className="px-6 py-3.5 hover:bg-[#faf8f4]/60 dark:hover:bg-[#221f1b]/60 transition-colors"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium text-stone-900 dark:text-stone-100">
                          {ed.description}
                        </span>
                        {ed.imslpId && (
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-stone-500 dark:text-stone-400">
                            {ed.imslpId}
                          </span>
                        )}
                        {totalBlockLayers > 0 && (
                          <button
                            type="button"
                            onClick={() => setActiveTab("layers")}
                            className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 cursor-pointer"
                          >
                            <Layers className="w-2.5 h-2.5" />
                            {totalBlockLayers} shared {totalBlockLayers === 1 ? "layer" : "layers"}
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-stone-500 dark:text-stone-400">
                        {ed.publisher && <span>{ed.publisher}</span>}
                        {ed.editor && <span>Ed. {ed.editor}</span>}
                        {ed.plateNumber && <span>Pl. {ed.plateNumber}</span>}
                        {ed.copyright && (
                          <span className="text-[11px] opacity-80">
                            {ed.copyright}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-center">
                      {multiFiles.length > 0 && (
                        <button
                          type="button"
                          onClick={() => toggleExpandBlock(idx)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-800 text-xs font-medium text-stone-600 dark:text-stone-300 hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-colors cursor-pointer"
                        >
                          {isExpanded ? (
                            <ChevronDown className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5" />
                          )}
                          {multiFiles.length} Parts
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => toggleVote(key)}
                        title={
                          userId
                            ? "Recommend this edition"
                            : "Sign in to recommend editions"
                        }
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                          liked
                            ? "bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300"
                            : "border-stone-200 dark:border-stone-800 text-stone-500 dark:text-stone-400 hover:border-stone-400"
                        }`}
                      >
                        <Heart
                          className={`w-3 h-3 ${liked ? "fill-current" : ""}`}
                        />
                        {count > 0 ? count : "Like"}
                      </button>

                      <a
                        href={ed.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50/90 dark:bg-amber-950/50 border border-amber-200/80 dark:border-amber-800/70 text-xs font-medium text-[#8a6526] dark:text-[#e3c27d] hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors"
                      >
                        <FileMusic className="w-3.5 h-3.5" />
                        {multiFiles.length > 0 ? "First File" : "Open Score"}
                        <ExternalLink className="w-3 h-3 opacity-75" />
                      </a>
                    </div>
                  </div>

                  {/* Expanded Multi-Part Files Grid */}
                  {isExpanded && multiFiles.length > 0 && (
                    <div className="mt-3 pt-3 border-t border-stone-100 dark:border-stone-800/70 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {multiFiles.map((part) => {
                        const reg =
                          registeredByFilename.get(part.fileName.toLowerCase()) ||
                          (part.imslpFileId
                            ? registeredByImslpId.get(part.imslpFileId.toUpperCase())
                            : undefined);
                        return (
                          <a
                            key={`${idx}-${part.fileIndex}-${part.fileName}`}
                            href={part.imslpPageUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-stone-200/80 dark:border-stone-800 bg-white dark:bg-[#141210] hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-colors text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-medium text-stone-800 dark:text-stone-200 truncate">
                                {part.partName}
                              </div>
                              <div className="font-mono text-[10px] text-stone-400 truncate">
                                {part.imslpFileId || part.fileName}
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {reg && (reg.public_layer_count ?? 0) > 0 && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-semibold">
                                  {reg.public_layer_count}L
                                </span>
                              )}
                              <ExternalLink className="w-3 h-3 text-stone-400" />
                            </div>
                          </a>
                        );
                      })}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <ScorePdfPreviewModal
        isOpen={previewOpen}
        onClose={() => setPreviewOpen(false)}
        workId={workId}
        workTitle={workTitle}
        workKeySignature={workKeySignature}
        initialFile={selectedLocalPdf}
        layers={layers}
        scoreFiles={scoreFiles}
        userId={userId}
        accessToken={accessToken}
        isAdmin={isAdmin}
        onLayersUpdated={() => {
          refreshBackboneData(accessToken);
        }}
      />
    </section>
  );
}
