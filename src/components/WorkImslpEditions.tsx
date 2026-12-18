"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  Search,
  HardDrive,
  SlidersHorizontal,
  Trash2,
  ArrowUpDown,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { ScoreFile, ScoreLayer } from "@/types/database";
import {
  ScorePdfPreviewModal,
  type TargetPartPreviewContext,
} from "@/components/ScorePdfPreviewModal";
import {
  deleteLocalVaultEntry,
  listLocalVaultEntries,
  matchVaultEntry,
  openVaultEntry,
  savePdfToLocalVault,
  tidyVault,
  type LocalVaultSummary,
} from "@/lib/pdf-local-vault";
import { findScore } from "@/lib/find-score";
import { canGetAgain } from "@/lib/score-space";
import { partLabel } from "@/lib/score-parts";
import { buildImslpFileUrl } from "@/lib/score-backbone";
import { normalizePdfName as stripFilenamePrefix } from "@/lib/score-names";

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
  imageType?: string | null;
  thumbUrl?: string | null;
  fileSizeBytes?: number | null;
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
  imageType?: string | null;
  fileName: string | null;
  imslpId: string | null;
  url: string;
  thumbUrl?: string | null;
  fileSizeBytes?: number | null;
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
  score_file_id?: number;
  score_files?: {
    id?: number;
    imslp_file_id: string | null;
    imslp_filename?: string | null;
    imslp_page_url?: string | null;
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

interface HoverPreviewState {
  title: string;
  subtitle: string;
  fileName: string | null;
  thumbUrl: string | null;
  fileSizeBytes?: number | null;
  loading?: boolean;
  x: number;
  y: number;
}

type SortMode = "smart" | "likes" | "imslp" | "newest" | "oldest";
type CategoryGroupKey = "full_score" | "part" | "arrangement";

interface WorkImslpEditionsProps {
  workId: number;
  workTitle?: string | null;
  imslpUrl: string;
  workKeySignature?: string | null;
}

const LAYER_TYPE_META: Record<
  string,
  { label: string; badgeClass: string; dotColor: string }
> = {
  bowings: {
    label: "Bowings",
    badgeClass:
      "bg-rose-50 dark:bg-rose-950/50 border-rose-200/80 dark:border-rose-900/70 text-rose-700 dark:text-rose-300",
    dotColor: "#b91c1c",
  },
  fingerings: {
    label: "Fingerings",
    badgeClass:
      "bg-sky-50 dark:bg-sky-950/50 border-sky-200/80 dark:border-sky-900/70 text-sky-700 dark:text-sky-300",
    dotColor: "#1d4ed8",
  },
  dynamics: {
    label: "Dynamics",
    badgeClass:
      "bg-violet-50 dark:bg-violet-950/50 border-violet-200/80 dark:border-violet-900/70 text-violet-700 dark:text-violet-300",
    dotColor: "#7c3aed",
  },
  cuts: {
    label: "Cuts & Form",
    badgeClass:
      "bg-amber-50 dark:bg-amber-950/50 border-amber-200/80 dark:border-amber-900/70 text-amber-800 dark:text-amber-300",
    dotColor: "#b45309",
  },
  analysis: {
    label: "Analysis",
    badgeClass:
      "bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200/80 dark:border-emerald-900/70 text-emerald-700 dark:text-emerald-300",
    dotColor: "#047857",
  },
  freehand: {
    label: "Handwritten",
    badgeClass:
      "bg-stone-100 dark:bg-stone-800/80 border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300",
    dotColor: "#57534e",
  },
  mixed: {
    label: "All markings",
    badgeClass:
      "bg-amber-50 dark:bg-amber-950/50 border-amber-200/80 dark:border-amber-900/70 text-[#8a6526] dark:text-[#e3c27d]",
    dotColor: "#9a7432",
  },
};

const INSTRUMENT_LABELS: Record<string, string> = {
  full_score: "Full Score",
  violin: "Violin",
  viola: "Viola",
  cello: "Cello",
  double_bass: "Double Bass",
  piano: "Piano",
  flute: "Flute",
  oboe: "Oboe",
  clarinet: "Clarinet",
  bassoon: "Bassoon",
  horn: "Horn",
  trumpet: "Trumpet",
  trombone: "Trombone",
  tuba: "Tuba",
  percussion: "Timpani / Perc.",
  harp: "Harp",
  organ: "Organ",
  guitar: "Guitar",
  voice: "Voice / Choir",
  other: "Other",
};

const INSTRUMENT_ORDER = [
  "cello",
  "violin",
  "viola",
  "double_bass",
  "piano",
  "flute",
  "oboe",
  "clarinet",
  "bassoon",
  "horn",
  "trumpet",
  "trombone",
  "tuba",
  "percussion",
  "harp",
  "voice",
  "organ",
  "guitar",
  "full_score",
];

function formatFileSize(bytes?: number | null): string | null {
  if (!bytes || bytes <= 0) return null;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function computePublisherQualityScore(ed: ImslpEdition): number {
  const hay = `${ed.publisher || ""} ${ed.editor || ""} ${ed.description || ""}`.toLowerCase();
  let score = 0;
  if (/\bbärenreiter|barenreiter|henle\b/.test(hay)) score += 45;
  else if (/\bbreitkopf\b/.test(hay)) score += 38;
  else if (/\bpeters|schott|boosey|eulenburg|universal|durand|ricordi|norton\b/.test(hay)) score += 30;
  else if (/\bkalmus|dover|litolff|richault\b/.test(hay)) score += 18;

  if (/\burtext|critical|del mar|clive brown|new edition|neue ausgabe\b/.test(hay)) score += 16;
  if (/\bmanuscript|autograph\b/.test(hay)) score += 6;
  if (/\bcomplete\b/.test(hay)) score += 5;
  return score;
}

function getEditionCategory(ed: ImslpEdition): CategoryGroupKey {
  const k = ed.scoreKind || "other";
  if (k === "full_score" || k === "study_score") return "full_score";
  if (k === "part") return "part";
  return "arrangement";
}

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
  /** Lists of parts and layers being read again */
  const [refreshing, setRefreshing] = useState(0);
  const [userId, setUserId] = useState<string | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [voteCounts, setVoteCounts] = useState<Record<string, number>>({});
  const [myVotes, setMyVotes] = useState<Set<string>>(new Set());

  // Unified UX Filters, Sorting & Collapsible Category State
  const [instrumentFilter, setInstrumentFilter] = useState<string>("all");
  const [sortMode, setSortMode] = useState<SortMode>("smart");
  const [searchQuery, setSearchQuery] = useState("");
  const [collapsedCategories, setCollapsedCategories] = useState<Set<CategoryGroupKey>>(
    () => new Set<CategoryGroupKey>(["arrangement"])
  );
  const [expandedCategories, setExpandedCategories] = useState<Set<CategoryGroupKey>>(new Set());
  const [expandedBlocks, setExpandedBlocks] = useState<Set<string>>(new Set());
  const [expandedInlineLayers, setExpandedInlineLayers] = useState<Set<string>>(new Set());

  // Local IndexedDB PDF Vault summaries
  const [vaultEntries, setVaultEntries] = useState<LocalVaultSummary[]>([]);

  // Hover First-Page PNG Preview + Lazy Part Thumbnail Cache
  const [partThumbCache, setPartThumbCache] = useState<
    Record<string, { thumbUrl: string | null; fileSizeBytes: number | null }>
  >({});
  const pendingThumbFetches = useRef<Set<string>>(new Set());
  const [hoverPreview, setHoverPreview] = useState<HoverPreviewState | null>(null);

  // Misc actions & modals
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [indexingParts, setIndexingParts] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [matchingPdf, setMatchingPdf] = useState(false);
  const [localMatch, setLocalMatch] = useState<LocalMatchSummary | null>(null);
  const [selectedLocalPdf, setSelectedLocalPdf] = useState<File | null>(null);
  const [targetPartContext, setTargetPartContext] = useState<TargetPartPreviewContext | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  // Quick "+ New Layer" inline form
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newScoreFileId, setNewScoreFileId] = useState<string>("");
  const [newTitle, setNewTitle] = useState("");
  const [newLayerType, setNewLayerType] = useState("mixed");
  const [newVisibility, setNewVisibility] = useState("private");
  const [creatingLayer, setCreatingLayer] = useState(false);
  /** The layer the viewer opens to write on */
  const [startLayerId, setStartLayerId] = useState<number | null>(null);
  /** One's own layer waiting for a yes before it is deleted */
  const [deletingLayer, setDeletingLayer] = useState<{ id: number; busy: boolean } | null>(null);

  const refreshVault = useCallback(async () => {
    const list = await listLocalVaultEntries();
    setVaultEntries(list);
  }, []);

  const refreshBackboneData = useCallback(
    async (token?: string | null) => {
      const headers: Record<string, string> = token
        ? { Authorization: `Bearer ${token}` }
        : {};
      setRefreshing((n) => n + 1);
      try {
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
      } finally {
        setRefreshing((n) => n - 1);
      }
    },
    [workId, newScoreFileId]
  );

  // A sign-in lasts about an hour before it is renewed: an old token can't save anything. This also
  // picks up signing in from another tab.
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user?.id ?? null);
      setAccessToken(session?.access_token ?? null);
      setIsAdmin(session?.user?.app_metadata?.role === "admin");
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    let cancelled = false;
    // Scores nobody opened for as long as the reader allows make way first
    void tidyVault().then(refreshVault);

    Promise.all([
      fetch(`/api/v1/imslp/editions?url=${encodeURIComponent(imslpUrl)}`).then((res) =>
        res.ok ? (res.json() as Promise<{ editions?: ImslpEdition[] }>) : { editions: [] }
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

        await refreshBackboneData(tok);
        if (!cancelled) setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workId, imslpUrl]);

  // Signed in or out since the lists were read: private layers come and go with it
  const listedForRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (loading) return;
    if (listedForRef.current !== undefined && listedForRef.current !== userId) void refreshBackboneData(accessToken);
    listedForRef.current = userId;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, userId]);

  // ---- Correlate ScoreFiles, Shared Layers & Local Vault Entries ----
  const registeredByFilename = useMemo(() => {
    const map = new Map<string, ScoreFileWithCount>();
    for (const sf of scoreFiles) {
      if (sf.imslp_filename) {
        map.set(sf.imslp_filename.toLowerCase(), sf);
        map.set(stripFilenamePrefix(sf.imslp_filename), sf);
      }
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

  const layersByScoreFileId = useMemo(() => {
    const map = new Map<number, ScoreLayerWithFile[]>();
    for (const layer of layers) {
      const sfId = layer.score_file_id;
      const list = map.get(sfId) ?? [];
      list.push(layer);
      map.set(sfId, list);
    }
    return map;
  }, [layers]);

  // Quick lookup from IMSLP fileName / imslpId to parsed IMSLP metadata (for thumbnails in Spotlight!)
  const parsedFileLookup = useMemo(() => {
    const byName = new Map<string, { file: ParsedImslpFile; edition: ImslpEdition }>();
    const byId = new Map<string, { file: ParsedImslpFile; edition: ImslpEdition }>();
    for (const ed of editions) {
      for (const f of ed.files ?? []) {
        byName.set(f.fileName.toLowerCase(), { file: f, edition: ed });
        byName.set(stripFilenamePrefix(f.fileName), { file: f, edition: ed });
        if (f.imslpFileId) {
          byId.set(f.imslpFileId.toUpperCase(), { file: f, edition: ed });
        }
      }
    }
    return { byName, byId };
  }, [editions]);

  // Helper: check if a specific scoreFile / IMSLP file is cached in local browser IndexedDB
  const findVaultMatch = useCallback(
    (q: {
      scoreFileId?: number | null;
      imslpFileId?: string | null;
      fileName?: string | null;
    }): LocalVaultSummary | null => {
      return matchVaultEntry(vaultEntries, { ...q, workId }) ?? null;
    },
    [vaultEntries, workId]
  );

  // Helper: resolve all correlated shared layers for an entire IMSLP edition block OR a single part
  const getPartCorrelatedInfo = useCallback(
    (part: ParsedImslpFile) => {
      const reg =
        registeredByFilename.get(part.fileName.toLowerCase()) ||
        registeredByFilename.get(stripFilenamePrefix(part.fileName)) ||
        (part.imslpFileId
          ? registeredByImslpId.get(part.imslpFileId.toUpperCase())
          : undefined) ||
        null;
      const partLayers = reg ? layersByScoreFileId.get(reg.id) ?? [] : [];
      const vault = findVaultMatch({
        scoreFileId: reg?.id ?? null,
        imslpFileId: part.imslpFileId ?? reg?.imslp_file_id ?? null,
        fileName: part.fileName,
      });
      return { reg, layers: partLayers, vault };
    },
    [registeredByFilename, registeredByImslpId, layersByScoreFileId, findVaultMatch]
  );

  const getEditionCorrelatedInfo = useCallback(
    (ed: ImslpEdition) => {
      const matchedLayersMap = new Map<number, ScoreLayerWithFile>();
      let primaryReg: ScoreFileWithCount | null = null;
      let cachedVault: LocalVaultSummary | null = null;

      const files = ed.files ?? [];
      for (const f of files) {
        const info = getPartCorrelatedInfo(f);
        if (!primaryReg && info.reg) primaryReg = info.reg;
        if (!cachedVault && info.vault) cachedVault = info.vault;
        for (const l of info.layers) matchedLayersMap.set(l.id, l);
      }

      if (files.length === 0) {
        const reg =
          (ed.fileName
            ? registeredByFilename.get(ed.fileName.toLowerCase()) ||
              registeredByFilename.get(stripFilenamePrefix(ed.fileName))
            : undefined) ||
          (ed.imslpId ? registeredByImslpId.get(ed.imslpId.toUpperCase()) : undefined) ||
          null;
        primaryReg = reg;
        if (reg) {
          for (const l of layersByScoreFileId.get(reg.id) ?? []) {
            matchedLayersMap.set(l.id, l);
          }
        }
        cachedVault = findVaultMatch({
          scoreFileId: reg?.id ?? null,
          imslpFileId: ed.imslpId ?? reg?.imslp_file_id ?? null,
          fileName: ed.fileName,
        });
      }

      // Also match layers whose score_files publisher + plate matches this edition block (e.g. Breitkopf Orch.-B. 10)
      if (ed.plateNumber) {
        const normPlate = ed.plateNumber.toLowerCase().replace(/[^a-z0-9]/g, "");
        if (normPlate.length >= 3) {
          for (const l of layers) {
            const lp = l.score_files?.plate_number
              ?.toLowerCase()
              .replace(/[^a-z0-9]/g, "");
            if (lp && lp === normPlate && !matchedLayersMap.has(l.id)) {
              matchedLayersMap.set(l.id, l);
            }
          }
        }
      }

      return {
        primaryReg,
        layers: Array.from(matchedLayersMap.values()),
        vault: cachedVault,
      };
    },
    [
      getPartCorrelatedInfo,
      registeredByFilename,
      registeredByImslpId,
      layersByScoreFileId,
      findVaultMatch,
      layers,
    ]
  );

  // ---- Unified Spotlight: Group all Shared Overlays by their correlated ScoreFile ----
  const spotlightGroups = useMemo(() => {
    const groups = new Map<
      number,
      {
        scoreFileId: number;
        partName: string;
        pageCount: number | null;
        publisher: string | null;
        plateNumber: string | null;
        imslpFileId: string | null;
        imslpFilename: string | null;
        imslpPageUrl: string;
        thumbUrl: string | null;
        layers: ScoreLayerWithFile[];
        bundles: ScoreEditionBundle[];
        vault: LocalVaultSummary | null;
      }
    >();

    for (const layer of layers) {
      // A sheet with nothing on it is of use only to whoever made it
      if (layer.mark_count === 0 && !(userId && layer.owner_user_id === userId)) continue;
      const sf = layer.score_files;
      const sfId = layer.score_file_id;
      let existing = groups.get(sfId);
      if (!existing) {
        const matchedParsed =
          (sf?.imslp_filename
            ? parsedFileLookup.byName.get(sf.imslp_filename.toLowerCase()) ||
              parsedFileLookup.byName.get(stripFilenamePrefix(sf.imslp_filename))
            : undefined) ||
          (sf?.imslp_file_id
            ? parsedFileLookup.byId.get(sf.imslp_file_id.toUpperCase())
            : undefined);

        const cachedThumb = sf?.imslp_filename
          ? partThumbCache[sf.imslp_filename]?.thumbUrl ?? null
          : null;

        existing = {
          scoreFileId: sfId,
          partName: sf
            ? partLabel({ ...sf, part_name: sf.part_name || matchedParsed?.file.partName })
            : matchedParsed?.file.partName || "Orchestral part or score",
          pageCount: sf?.page_count ?? null,
          publisher:
            sf?.publisher || matchedParsed?.edition.publisher || null,
          plateNumber:
            sf?.plate_number || matchedParsed?.edition.plateNumber || null,
          imslpFileId:
            sf?.imslp_file_id || matchedParsed?.file.imslpFileId || null,
          imslpFilename:
            sf?.imslp_filename || matchedParsed?.file.fileName || null,
          imslpPageUrl:
            sf?.imslp_page_url || matchedParsed?.file.imslpPageUrl || imslpUrl,
          thumbUrl:
            cachedThumb ||
            matchedParsed?.file.thumbUrl ||
            matchedParsed?.edition.thumbUrl ||
            null,
          layers: [],
          bundles: [],
          vault: findVaultMatch({
            scoreFileId: sfId,
            imslpFileId: sf?.imslp_file_id ?? null,
            fileName: sf?.imslp_filename ?? null,
          }),
        };
        groups.set(sfId, existing);
      }
      existing.layers.push(layer);
    }

    // Attach Audition Edition Bundles to their matching group (or first group)
    for (const b of bundles) {
      const sfId = b.score_file_id ?? b.score_files?.id;
      const target =
        (sfId ? groups.get(sfId) : undefined) ??
        Array.from(groups.values()).find(
          (g) =>
            b.score_files?.imslp_file_id &&
            g.imslpFileId?.toUpperCase() ===
              b.score_files.imslp_file_id.toUpperCase()
        ) ??
        Array.from(groups.values())[0];
      if (target) target.bundles.push(b);
    }

    // Parts that only have an empty layer come last
    const written = (g: { layers: ScoreLayerWithFile[] }) => g.layers.filter((l) => l.mark_count > 0).length;
    return Array.from(groups.values()).sort(
      (a, b) => written(b) - written(a) || b.layers.length - a.layers.length
    );
  }, [layers, bundles, parsedFileLookup, partThumbCache, imslpUrl, findVaultMatch, userId]);

  // Lazily warm thumbnails for spotlight score_files that didn't match a primary block thumb
  useEffect(() => {
    const missing = spotlightGroups
      .filter((g) => !g.thumbUrl && g.imslpFilename && !pendingThumbFetches.current.has(g.imslpFilename))
      .map((g) => g.imslpFilename!)
      .slice(0, 10);
    if (missing.length === 0) return;

    for (const f of missing) pendingThumbFetches.current.add(f);
    fetch(`/api/v1/imslp/editions?thumb_file=${encodeURIComponent(missing.join("|"))}`)
      .then((r) =>
        r.ok
          ? (r.json() as Promise<{
              thumbnails?: Record<
                string,
                { thumbUrl: string | null; fileSizeBytes: number | null }
              >;
            }>)
          : null
      )
      .then((data) => {
        if (!data?.thumbnails) return;
        setPartThumbCache((prev) => ({ ...prev, ...data.thumbnails }));
      })
      .catch(() => {});
  }, [spotlightGroups]);

  // ---- Available Instrument Pills (auto-populated from all IMSLP parts) ----
  const instrumentFacets = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ed of editions) {
      const seenInEd = new Set<string>();
      const files = ed.files ?? [];
      if (files.length === 0) {
        const k = getEditionCategory(ed) === "full_score" ? "full_score" : "other";
        seenInEd.add(k);
      } else {
        for (const f of files) {
          seenInEd.add(f.instrumentGroup || "other");
        }
      }
      for (const inst of seenInEd) {
        counts.set(inst, (counts.get(inst) ?? 0) + 1);
      }
    }

    const entries = Array.from(counts.entries())
      .filter(([key]) => key !== "other")
      .sort((a, b) => {
        const ia = INSTRUMENT_ORDER.indexOf(a[0]);
        const ib = INSTRUMENT_ORDER.indexOf(b[0]);
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      });
    return entries.map(([key, count]) => ({
      key,
      label: INSTRUMENT_LABELS[key] ?? key,
      count,
    }));
  }, [editions]);

  // ---- Filtered, Ranked & Category-Grouped Editions ----
  const groupedEditions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const decorated = editions
      .map((ed, originalIndex) => {
        const voteKey = ed.imslpId || ed.fileName || `ed-${originalIndex}`;
        const likes = voteCounts[voteKey] ?? 0;
        const correlated = getEditionCorrelatedInfo(ed);
        const qualityScore = computePublisherQualityScore(ed);
        const category = getEditionCategory(ed);
        return {
          ed,
          originalIndex,
          voteKey,
          likes,
          correlated,
          qualityScore,
          category,
        };
      })
      .filter((item) => {
        // Instrument filter
        if (instrumentFilter !== "all") {
          const files = item.ed.files ?? [];
          if (instrumentFilter === "full_score") {
            if (item.category !== "full_score") return false;
          } else {
            const hasInst = files.some((f) => f.instrumentGroup === instrumentFilter);
            if (!hasInst) return false;
          }
        }

        // Text filter (publisher, editor, plate, description, or part name)
        if (q) {
          const hay = [
            item.ed.description,
            item.ed.publisher,
            item.ed.editor,
            item.ed.plateNumber,
            item.ed.sectionHeading,
            item.ed.imslpId,
            ...(item.ed.files ?? []).map((f) => `${f.partName} ${f.instrumentGroup}`),
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

    // Sort according to user's selected mode
    decorated.sort((a, b) => {
      if (sortMode === "imslp") {
        return a.originalIndex - b.originalIndex;
      }
      if (sortMode === "likes") {
        return (
          b.likes - a.likes ||
          b.correlated.layers.length - a.correlated.layers.length ||
          a.originalIndex - b.originalIndex
        );
      }
      if (sortMode === "newest") {
        return (
          (b.ed.editionYear ?? 0) - (a.ed.editionYear ?? 0) ||
          a.originalIndex - b.originalIndex
        );
      }
      if (sortMode === "oldest") {
        const ay = a.ed.editionYear ?? 9999;
        const by = b.ed.editionYear ?? 9999;
        return ay - by || a.originalIndex - b.originalIndex;
      }
      // Smart Default: ① Shared Overlays → ② Local Cached → ③ Likes → ④ Urtext/Standard Publisher → ⑤ IMSLP Order
      const aOverlay = a.correlated.layers.length > 0 ? 1 : 0;
      const bOverlay = b.correlated.layers.length > 0 ? 1 : 0;
      if (aOverlay !== bOverlay) return bOverlay - aOverlay;
      if (a.correlated.layers.length !== b.correlated.layers.length) {
        return b.correlated.layers.length - a.correlated.layers.length;
      }
      const aCached = a.correlated.vault ? 1 : 0;
      const bCached = b.correlated.vault ? 1 : 0;
      if (aCached !== bCached) return bCached - aCached;
      if (a.likes !== b.likes) return b.likes - a.likes;
      if (a.qualityScore !== b.qualityScore) return b.qualityScore - a.qualityScore;
      return a.originalIndex - b.originalIndex;
    });

    const buckets: Record<CategoryGroupKey, typeof decorated> = {
      full_score: [],
      part: [],
      arrangement: [],
    };
    for (const item of decorated) {
      buckets[item.category].push(item);
    }

    const order: CategoryGroupKey[] =
      instrumentFilter !== "all" && instrumentFilter !== "full_score"
        ? ["part", "full_score", "arrangement"]
        : ["full_score", "part", "arrangement"];

    const META: Record<CategoryGroupKey, { title: string; subtitle: string }> = {
      full_score: {
        title: "Full & Study Scores",
        subtitle: "Complete orchestral scores, manuscripts, and critical Urtext editions",
      },
      part: {
        title: "Orchestral & Solo Parts",
        subtitle: "Individual instrument parts — expand any set or filter by instrument above",
      },
      arrangement: {
        title: "Arrangements, Vocal & Reductions",
        subtitle: "Piano reductions, chamber transcriptions, and alternate scorings",
      },
    };

    return order
      .map((key) => ({
        key,
        title: META[key].title,
        subtitle: META[key].subtitle,
        items: buckets[key],
      }))
      .filter((g) => g.items.length > 0);
  }, [editions, voteCounts, getEditionCorrelatedInfo, instrumentFilter, searchQuery, sortMode]);

  // ---- Hover Preview Handlers (anchored cleanly away from action buttons!) ----
  const showHoverPreview = useCallback(
    (
      e: React.MouseEvent<HTMLElement>,
      opts: {
        title: string;
        subtitle: string;
        fileName: string | null;
        thumbUrl?: string | null;
        fileSizeBytes?: number | null;
        preferSide?: "left" | "right";
      }
    ) => {
      const cached = opts.fileName ? partThumbCache[opts.fileName] : undefined;
      const resolvedUrl = opts.thumbUrl ?? cached?.thumbUrl ?? null;
      const resolvedSize = opts.fileSizeBytes ?? cached?.fileSizeBytes ?? null;

      const PREVIEW_W = 280;
      const PREVIEW_H = 380;
      const GAP = 14;
      const rect = e.currentTarget.getBoundingClientRect();

      let x: number;
      if (opts.preferSide === "left") {
        // Place cleanly to the LEFT of the Preview button so right-hand action buttons are NEVER covered!
        x = rect.left - PREVIEW_W - GAP;
        if (x < 12) {
          x = Math.min(window.innerWidth - PREVIEW_W - 12, rect.right + GAP);
        }
      } else {
        // Place cleanly to the RIGHT of left-edge miniature cover thumbnails
        x = rect.right + GAP;
        if (x + PREVIEW_W > window.innerWidth - 12) {
          x = Math.max(12, rect.left - PREVIEW_W - GAP);
        }
      }

      const y = Math.min(
        window.innerHeight - PREVIEW_H - 12,
        Math.max(12, rect.top - 90)
      );

      setHoverPreview({
        title: opts.title,
        subtitle: opts.subtitle,
        fileName: opts.fileName,
        thumbUrl: resolvedUrl,
        fileSizeBytes: resolvedSize,
        loading: !resolvedUrl && Boolean(opts.fileName) && cached === undefined,
        x,
        y,
      });

      if (!resolvedUrl && opts.fileName && cached === undefined && !pendingThumbFetches.current.has(opts.fileName)) {
        const fn = opts.fileName;
        pendingThumbFetches.current.add(fn);
        fetch(`/api/v1/imslp/editions?thumb_file=${encodeURIComponent(fn)}`)
          .then((r) =>
            r.ok
              ? (r.json() as Promise<{ thumbUrl?: string | null; fileSizeBytes?: number | null }>)
              : null
          )
          .then((data) => {
            const entry = {
              thumbUrl: data?.thumbUrl ?? null,
              fileSizeBytes: data?.fileSizeBytes ?? null,
            };
            setPartThumbCache((prev) => ({ ...prev, [fn]: entry }));
            setHoverPreview((cur) =>
              cur && cur.fileName === fn
                ? {
                    ...cur,
                    thumbUrl: entry.thumbUrl,
                    fileSizeBytes: entry.fileSizeBytes,
                    loading: false,
                  }
                : cur
            );
          })
          .catch(() => {
            setPartThumbCache((prev) => ({
              ...prev,
              [fn]: { thumbUrl: null, fileSizeBytes: null },
            }));
            setHoverPreview((cur) =>
              cur && cur.fileName === fn ? { ...cur, loading: false } : cur
            );
          });
      }
    },
    [partThumbCache]
  );

  // ---- Open Cached PDF in 1 Click OR Launch Guided 2-Step Preview Modal ----
  const handleOpenPartOrEdition = useCallback(
    async (ctx: TargetPartPreviewContext, layerId: number | null = null) => {
      setStartLayerId(layerId);
      const found = await findScore({
        scoreFileId: ctx.scoreFileId ?? null,
        imslpFileId: ctx.imslpFileId ?? null,
        fileName: ctx.imslpFilename ?? null,
        workId,
      });
      setTargetPartContext(ctx);
      setSelectedLocalPdf(found?.file ?? null);
      setPreviewOpen(true);
    },
    [workId]
  );

  // Coming from My scores: ?score= is the saved PDF to open
  const askedScoreRef = useRef(false);
  useEffect(() => {
    const url = new URL(window.location.href);
    const id = url.searchParams.get("score");
    if (!id || askedScoreRef.current) return;
    askedScoreRef.current = true;
    url.searchParams.delete("score");
    window.history.replaceState(window.history.state, "", url);
    void (async () => {
      const entry = (await listLocalVaultEntries()).find((e) => e.id === id);
      const file = entry ? await openVaultEntry(id) : null;
      if (!entry || !file) {
        setActionMsg("That score is no longer saved on this device. Choose it below to open it again.");
        return;
      }
      const name = entry.label ?? entry.fileName.replace(/\.pdf$/i, "").replace(/_/g, " ");
      setTargetPartContext(
        canGetAgain(entry)
          ? {
              title: name,
              partName: name,
              imslpUrl: buildImslpFileUrl(null, entry.imslpFileId, imslpUrl),
              imslpFileId: entry.imslpFileId,
              imslpFilename: entry.fileName,
              scoreFileId: entry.scoreFileId,
            }
          : null
      );
      setSelectedLocalPdf(file);
      setPreviewOpen(true);
    })();
  }, [imslpUrl]);

  // ---- Existing Actions (Votes, Indexing, Local Match, Layer CRUD) ----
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
      const data = (await res.json()) as {
        indexed?: number;
        total_for_work?: number;
        error?: string;
      };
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
    setTargetPartContext(null);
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

      const matchedSf = data.best_match?.score_file ?? null;
      await savePdfToLocalVault(file, {
        workId,
        label: matchedSf && partLabel(matchedSf),
        scoreFileId: matchedSf?.id ?? null,
        imslpFileId:
          matchedSf?.imslp_file_id ?? (imslpMatch ? imslpMatch[0].toUpperCase() : null),
        imslpFilename: matchedSf?.imslp_filename ?? file.name,
        sha256,
      });
      await refreshVault();

      setLocalMatch({
        fileName: file.name,
        sha256,
        matched: Boolean(data.matched && data.best_match),
        tier: data.best_match?.tier,
        confidence: data.best_match?.confidence,
        matchedFile: matchedSf ?? undefined,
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

  const newLayerPart = scoreFiles.find((f) => f.id === Number(newScoreFileId));
  async function handleCreateLayer(e: React.FormEvent) {
    e.preventDefault();
    if (!accessToken) {
      window.location.href = "/studio";
      return;
    }
    const file = scoreFiles.find((f) => f.id === Number(newScoreFileId));
    if (!file) return;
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
          score_file_id: file.id,
          title: newTitle.trim() || `My markings, ${partLabel(file)}`,
          layer_type: newLayerType,
          visibility: newVisibility,
        }),
      });
      const data = (await res.json()) as { layer?: ScoreLayer; error?: string };
      if (!res.ok || !data.layer) {
        setActionMsg(data.error || "Could not create the layer.");
        return;
      }
      setNewTitle("");
      setShowCreateForm(false);
      await refreshBackboneData(accessToken);
      const part = partLabel(file);
      await handleOpenPartOrEdition(
        {
          title: part,
          partName: part,
          publisher: file.publisher,
          imslpUrl: file.imslp_page_url ?? imslpUrl,
          imslpFileId: file.imslp_file_id,
          imslpFilename: file.imslp_filename,
          scoreFileId: file.id,
        },
        data.layer.id
      );
    } catch {
      setActionMsg("Could not create the layer. Check your connection and try again.");
    } finally {
      setCreatingLayer(false);
    }
  }

  async function handleDeleteLayer(layer: ScoreLayerWithFile) {
    setDeletingLayer({ id: layer.id, busy: true });
    try {
      const res = await fetch(`/api/v1/scores/layers/${layer.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) throw new Error();
      await refreshBackboneData(accessToken);
    } catch {
      setActionMsg(`Could not delete “${layer.title}”. Try again.`);
    } finally {
      setDeletingLayer(null);
    }
  }

  function copyShareLink(layer: ScoreLayerWithFile) {
    if (!layer.share_code) return;
    const url = `${window.location.origin}/api/v1/scores/share/${layer.share_code}`;
    navigator.clipboard.writeText(url);
    setCopiedId(`share-${layer.id}`);
    setTimeout(() => setCopiedId(null), 2000);
  }

  function toggleCategoryCollapsed(key: CategoryGroupKey) {
    setCollapsedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleCategoryShowAll(key: CategoryGroupKey) {
    setExpandedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleExpandBlock(key: string) {
    setExpandedBlocks((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleInlineLayers(key: string) {
    setExpandedInlineLayers((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const workVaultCount = useMemo(
    () =>
      vaultEntries.filter(
        (v) =>
          v.workId === workId ||
          scoreFiles.some((sf) => sf.id === v.scoreFileId)
      ).length,
    [vaultEntries, workId, scoreFiles]
  );

  function renderCompactLayerRow(layer: ScoreLayerWithFile) {
    const meta = LAYER_TYPE_META[layer.layer_type] ?? LAYER_TYPE_META.mixed;
    const isOwner = Boolean(userId && layer.owner_user_id === userId);
    return (
      <div
        key={layer.id}
        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white dark:bg-[#141210] border border-stone-200/80 dark:border-stone-800/90 text-xs"
      >
        <div className="min-w-0 flex items-center gap-2 flex-wrap">
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: meta.dotColor }}
          />
          <span
            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full border ${meta.badgeClass}`}
          >
            {meta.label}
          </span>
          <span className="font-medium text-stone-900 dark:text-[#f3efe6] truncate">
            {layer.title}
          </span>
          {layer.tradition_tag && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300">
              {layer.tradition_tag}
            </span>
          )}
          {layer.visibility !== "public" && (
            <span className="inline-flex items-center gap-0.5 text-[10px] text-stone-400">
              <Lock className="w-2.5 h-2.5" />
              {{ private: "Only you", unlisted: "With link", ensemble: "Ensemble" }[layer.visibility] ?? layer.visibility}
            </span>
          )}
          <span className="text-[11px] text-stone-400">
            {isOwner ? "Yours" : `By ${layer.author_name}`} ·{" "}
            {layer.mark_count === 0 ? "nothing on it yet" : `${layer.mark_count} mark${layer.mark_count === 1 ? "" : "s"}`}
            {layer.version > 1 && ` · version ${layer.version}`}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => handleLayerVote(layer.id)}
            title="Upvote layer"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-stone-200 dark:border-stone-800 text-[11px] text-stone-600 dark:text-stone-300 hover:border-[#9a7432] dark:hover:border-[#d4af6a] cursor-pointer"
          >
            <ThumbsUp className="w-3 h-3" />
            {layer.upvotes}
          </button>
          {!isOwner && (
            <button
              type="button"
              onClick={() => handleForkLayer(layer)}
              title="Fork layer into your private workspace"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-stone-200 dark:border-stone-800 text-[11px] text-stone-600 dark:text-stone-300 hover:border-[#9a7432] dark:hover:border-[#d4af6a] cursor-pointer"
            >
              <GitFork className="w-3 h-3" />
              Fork
            </button>
          )}
          {layer.share_code && (
            <button
              type="button"
              onClick={() => copyShareLink(layer)}
              title="Copy JSON sync share link"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-stone-200 dark:border-stone-800 text-[11px] text-stone-600 dark:text-stone-300 hover:border-[#9a7432] dark:hover:border-[#d4af6a] cursor-pointer"
            >
              {copiedId === `share-${layer.id}` ? (
                <Check className="w-3 h-3 text-emerald-500" />
              ) : (
                <Share2 className="w-3 h-3" />
              )}
              {copiedId === `share-${layer.id}` ? "Copied" : "Share"}
            </button>
          )}
          {isOwner && (
            <button
              type="button"
              onClick={() => setDeletingLayer({ id: layer.id, busy: false })}
              aria-label={`Delete ${layer.title}`}
              title="Delete this layer"
              className="inline-flex items-center px-2 py-1.5 rounded-md border border-stone-200 dark:border-stone-800 text-stone-500 dark:text-stone-400 hover:text-rose-600 dark:hover:text-rose-300 hover:border-rose-300 dark:hover:border-rose-800 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>
        {deletingLayer?.id === layer.id && (
          <div role="alert" className="flex w-full flex-wrap items-center gap-2 pt-1 text-stone-700 dark:text-stone-200">
            <span>
              Delete “{layer.title}”
              {layer.mark_count > 0 ? ` and its ${layer.mark_count} mark${layer.mark_count === 1 ? "" : "s"}` : ""}? This can&apos;t be undone.
            </span>
            <button
              type="button"
              disabled={deletingLayer.busy}
              onClick={() => void handleDeleteLayer(layer)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-700 text-white font-semibold hover:bg-rose-600 cursor-pointer disabled:opacity-50"
            >
              {deletingLayer.busy && <Loader2 className="w-3 h-3 animate-spin" />}
              Delete layer
            </button>
            <button
              type="button"
              disabled={deletingLayer.busy}
              onClick={() => setDeletingLayer(null)}
              className="px-2.5 py-1 rounded-md font-medium hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
            >
              Keep it
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <section className="relative bg-white dark:bg-[#191714] rounded-2xl border border-stone-200/90 dark:border-stone-800/90 overflow-hidden">
      {/* Header */}
      <div className="px-5 sm:px-6 py-4 border-b border-stone-200/80 dark:border-stone-800/80 flex flex-col gap-3.5">
        <div className="min-w-0">
          <div className="flex items-start justify-between gap-3">
          <h2 className="font-serif text-xl font-bold text-stone-900 dark:text-[#f3efe6] flex items-center gap-2 flex-wrap">
            <BookMarked className="w-4 h-4 text-[#9a7432] dark:text-[#d4af6a] shrink-0" />
            <span>Scores, parts and layers</span>
            {workVaultCount > 0 && (
              <span className="inline-flex items-center gap-1 text-[10.5px] font-sans font-semibold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300">
                <HardDrive className="w-3 h-3" />
                {workVaultCount} PDF{workVaultCount === 1 ? "" : "s"} cached locally
              </span>
            )}
          </h2>
            <a
              href={imslpUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[#9a7432] dark:text-[#d4af6a] hover:underline underline-offset-2"
            >
              All editions on IMSLP
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
            Open a part to read it, write bowings and fingerings on it, or add photos of your marked copy.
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
            onClick={() => {
              setTargetPartContext(null);
              setPreviewOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#9a7432] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-95 transition-opacity cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            Open a PDF
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={matchingPdf}
            title="Hash a local PDF in your browser to match it & save to your local vault"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-900 text-xs font-medium text-stone-700 dark:text-stone-200 hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-colors cursor-pointer disabled:opacity-50"
          >
            {matchingPdf ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileSearch className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
            )}
            Match PDF
          </button>
          <button
            type="button"
            onClick={() => {
              if (!userId) {
                window.location.href = "/studio";
                return;
              }
              setShowCreateForm((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-900 text-xs font-medium text-stone-700 dark:text-stone-200 hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
            New layer
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={handleIndexImslpParts}
              disabled={indexingParts}
              title={`Index IMSLP parts into Opus Archive (${scoreFiles.length} indexed)`}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-800 text-[11px] font-medium text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200 cursor-pointer disabled:opacity-50"
            >
              {indexingParts ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Database className="w-3 h-3" />
              )}
              Index ({scoreFiles.length})
            </button>
          )}
        </div>
      </div>

      {/* Action Feedback Banner */}
      {actionMsg && (
        <div className="px-6 py-2.5 bg-amber-50/70 dark:bg-amber-950/30 border-b border-amber-200/70 dark:border-amber-900/50 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2">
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

      {/* Local PDF Match Result Banner */}
      {localMatch && (
        <div className="px-6 py-3 bg-emerald-50/60 dark:bg-emerald-950/25 border-b border-emerald-200/80 dark:border-emerald-900/50 text-xs flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <div className="font-semibold text-stone-900 dark:text-[#f3efe6] flex items-center gap-2 flex-wrap">
              <span>{localMatch.fileName}</span>
              <span className="text-[10px] font-mono text-stone-500">
                SHA-256: {localMatch.sha256.slice(0, 14)}…
              </span>
              <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 font-semibold">
                <HardDrive className="w-2.5 h-2.5" />
                Saved to local browser vault
              </span>
            </div>
            {localMatch.matched && localMatch.matchedFile ? (
              <div className="text-emerald-700 dark:text-emerald-300">
                Matched{" "}
                <strong>
                  {partLabel(localMatch.matchedFile)}
                </strong>{" "}
                ({localMatch.tier}, {Math.round((localMatch.confidence ?? 1) * 100)}%) ·{" "}
                {localMatch.layerCount} overlay layer{localMatch.layerCount === 1 ? "" : "s"} available.
              </div>
            ) : (
              <div className="text-stone-600 dark:text-stone-400">
                Not registered in Opus Archive yet — open it in the viewer to draw overlays or save its fingerprint.
              </div>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {selectedLocalPdf && (
              <button
                type="button"
                onClick={() => setPreviewOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#9a7432] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                Open in Viewer
              </button>
            )}
            <button
              type="button"
              onClick={() => setLocalMatch(null)}
              className="text-[11px] text-stone-500 hover:text-stone-800 dark:hover:text-stone-200 cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Create New Layer Inline Form */}
      {showCreateForm && (
        <form
          onSubmit={handleCreateLayer}
          className="px-6 py-4 bg-stone-50/90 dark:bg-[#141210] border-b border-stone-200/80 dark:border-stone-800/80 space-y-3"
        >
          <div>
            <h3 className="text-sm font-semibold text-stone-900 dark:text-[#f3efe6]">New layer</h3>
            <p className="mt-1 max-w-[68ch] text-xs leading-relaxed text-stone-600 dark:text-stone-400">
              A layer is a clear sheet over one part. Your marks are on the sheet, so the printed page never changes. Write on it yourself, or add photos of
              your marked paper part once it is open.
            </p>
          </div>

          {scoreFiles.length === 0 ? (
            <p className="text-xs leading-relaxed text-stone-600 dark:text-stone-400">
              No part of this work is listed yet. Open one below with Preview and press Annotate: your first marks start its layer.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-stone-600 dark:text-stone-400">Part</span>
                <select value={newScoreFileId} onChange={(e) => setNewScoreFileId(e.target.value)} required className="w-full px-2.5 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#191714] text-stone-900 dark:text-stone-100">
                  {scoreFiles.map((sf) => (
                    <option key={sf.id} value={sf.id}>
                      {[partLabel(sf), sf.publisher, sf.imslp_file_id].filter(Boolean).join(", ")}
                    </option>
                  ))}
                </select>
                <span className="block leading-relaxed text-stone-500 dark:text-stone-400">
                  Not here? Open it below with Preview and press Annotate. Your first marks start its layer.
                </span>
              </label>

              <label className="space-y-1">
                <span className="text-stone-600 dark:text-stone-400">Name</span>
                <input
                  type="text"
                  value={newTitle}
                  maxLength={140}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder={newLayerPart ? `My markings, ${partLabel(newLayerPart)}` : "My markings"}
                  className="w-full px-2.5 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#191714] text-stone-900 dark:text-stone-100"
                />
              </label>

              <label className="space-y-1">
                <span className="text-stone-600 dark:text-stone-400">What goes on it</span>
                <select value={newLayerType} onChange={(e) => setNewLayerType(e.target.value)} className="w-full px-2.5 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#191714] text-stone-900 dark:text-stone-100">
                  <option value="mixed">All markings</option>
                  <option value="bowings">Bowings</option>
                  <option value="fingerings">Fingerings</option>
                  <option value="dynamics">Dynamics</option>
                  <option value="cuts">Cuts and form</option>
                  <option value="analysis">Analysis</option>
                  <option value="freehand">Handwriting</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-stone-600 dark:text-stone-400">Who sees it</span>
                <select value={newVisibility} onChange={(e) => setNewVisibility(e.target.value)} className="w-full px-2.5 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#191714] text-stone-900 dark:text-stone-100">
                  <option value="private">Only me</option>
                  <option value="unlisted">People with its link</option>
                  <option value="public">Everyone</option>
                </select>
              </label>
            </div>
          )}
          <div className="flex items-center gap-2 text-xs">
            {scoreFiles.length > 0 && (
              <button
                type="submit"
                disabled={creatingLayer}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#9a7432] dark:bg-[#d4af6a] text-white dark:text-[#11100e] font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {creatingLayer && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Create and open
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="px-3 py-2 rounded-lg font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-200/60 dark:hover:bg-stone-800 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="px-6 py-10 flex items-center gap-2.5 text-sm text-stone-500 dark:text-stone-400">
          <Loader2 className="w-4 h-4 animate-spin text-[#9a7432] dark:text-[#d4af6a]" />
          Loading IMSLP scores, thumbnails &amp; correlated overlay layers...
        </div>
      ) : (
        <div className="divide-y divide-stone-200/80 dark:divide-stone-800/80">
          {/* ===================================================================
              SECTION A: FEATURED SPOTLIGHT — EDITIONS WITH SHARED OVERLAYS
             =================================================================== */}
          {spotlightGroups.length > 0 && (
            <div className="p-6 bg-gradient-to-b from-amber-50/45 via-amber-50/15 to-transparent dark:from-amber-950/20 dark:via-amber-950/5 dark:to-transparent space-y-4">
              <div>
                <h3 className="text-base font-semibold text-stone-900 dark:text-[#f3efe6]">Parts with layers</h3>
                <p className="mt-0.5 text-xs leading-relaxed text-stone-600 dark:text-stone-400">
                  Someone has written on these. Each layer fits only the edition it was written on.
                </p>
              </div>

              <div className="space-y-3">
                {spotlightGroups.map((group) => (
                  <div
                    key={`spot-${group.scoreFileId}`}
                    className="rounded-xl bg-white/95 dark:bg-[#171512] border border-amber-200/80 dark:border-amber-900/50 p-4 space-y-3 shadow-sm"
                  >
                    {/* Correlated Score Header */}
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="flex items-start gap-3.5 min-w-0 flex-1">
                        {/* First-Page Sheet Music Thumbnail */}
                        <div
                          onMouseEnter={(e) =>
                            showHoverPreview(e, {
                              title: group.partName,
                              subtitle: [group.publisher, group.plateNumber ? `Pl. ${group.plateNumber}` : null]
                                .filter(Boolean)
                                .join(" · "),
                              fileName: group.imslpFilename,
                              thumbUrl: group.thumbUrl,
                            })
                          }
                          onMouseLeave={() => setHoverPreview(null)}
                          className="w-12 h-16 shrink-0 rounded-md overflow-hidden border border-stone-200 dark:border-stone-700 bg-white flex items-center justify-center shadow-sm cursor-zoom-in"
                        >
                          {group.thumbUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={group.thumbUrl}
                              alt={`Page 1 preview of ${group.partName}`}
                              loading="lazy"
                              className="w-full h-full object-cover object-top"
                            />
                          ) : (
                            <FileMusic className="w-5 h-5 text-stone-400" />
                          )}
                        </div>

                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="min-w-0 break-words font-serif text-base font-bold text-stone-900 dark:text-[#f3efe6]">
                              {group.partName}
                            </span>
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-100/80 dark:bg-amber-950/70 border border-amber-300/60 dark:border-amber-800/70 text-[#8a6526] dark:text-[#e3c27d]">
                              <Layers className="w-2.5 h-2.5" />
                              {group.layers.length} layer{group.layers.length === 1 ? "" : "s"}
                            </span>
                            {group.vault && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300">
                                <HardDrive className="w-2.5 h-2.5" />
                                Saved locally
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-stone-600 dark:text-stone-300">{workTitle}</p>
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-stone-500 dark:text-stone-400">
                            {group.publisher && <span>{group.publisher}</span>}
                            {group.plateNumber && (
                              <span className="font-mono text-[11px]">Pl. {group.plateNumber}</span>
                            )}
                            {group.imslpFileId && (
                              <span className="font-mono text-[11px] text-[#9a7432] dark:text-[#d4af6a]">
                                {group.imslpFileId}
                              </span>
                            )}
                            {group.pageCount && <span>{group.pageCount} pages</span>}
                          </div>

                          {/* Curated Bundles attached to this score */}
                          {group.bundles.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {group.bundles.map((b) => (
                                <span
                                  key={b.id}
                                  className="inline-flex items-center gap-1 text-[10.5px] px-2 py-0.5 rounded-md bg-stone-100 dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 text-stone-700 dark:text-stone-300"
                                >
                                  <Sparkles className="w-2.5 h-2.5 text-[#9a7432] dark:text-[#d4af6a]" />
                                  <strong>{b.title}</strong>
                                  <span className="text-stone-400">· {b.author_name}</span>
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            handleOpenPartOrEdition({
                              title: group.partName,
                              partName: group.partName,
                              publisher: group.publisher,
                              imslpUrl: group.imslpPageUrl,
                              imslpFileId: group.imslpFileId,
                              imslpFilename: group.imslpFilename,
                              scoreFileId: group.scoreFileId,
                              thumbUrl: group.thumbUrl,
                              layerCount: group.layers.length,
                            })
                          }
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                            group.vault
                              ? "bg-emerald-600 hover:bg-emerald-500 text-white"
                              : "bg-[#9a7432] dark:bg-[#d4af6a] text-white dark:text-[#11100e] hover:opacity-95"
                          }`}
                        >
                          <Eye className="w-3.5 h-3.5" />
                          {group.vault ? "Open Cached PDF" : "Get PDF & Preview"}
                        </button>

                        {group.vault && (
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteLocalVaultEntry(group.vault!.id);
                              await refreshVault();
                              setActionMsg("Removed cached PDF from your browser vault.");
                            }}
                            title="Remove locally cached PDF from this browser"
                            className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-800 text-stone-400 hover:text-rose-500 hover:border-rose-300 dark:hover:border-rose-800 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}

                        <a
                          href={group.imslpPageUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Open exact score file on IMSLP"
                          className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-800 text-stone-500 dark:text-stone-400 hover:text-[#9a7432] dark:hover:text-[#d4af6a] hover:border-[#9a7432] dark:hover:border-[#d4af6a]"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </div>

                    {/* Inline Correlated Layers List */}
                    <div className="space-y-1.5 pt-1">
                      {group.layers.map((layer) => renderCompactLayerRow(layer))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ===================================================================
              SECTION B: UNIFIED IMSLP EDITIONS — FILTER, SORT & COLLAPSIBLE GROUPS
             =================================================================== */}
          <div className="p-6 space-y-5">
            {/* Smart Instrument Filter + Search + Sort Bar */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="relative flex-1 min-w-[200px] max-w-sm">
                  <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter publisher, editor, plate, instrument..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-[#141210] text-xs text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:border-[#9a7432] dark:focus:border-[#d4af6a]"
                  />
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1 text-[11px] text-stone-500 dark:text-stone-400">
                    <ArrowUpDown className="w-3 h-3" />
                    Sort:
                  </span>
                  <select
                    aria-label="Sort IMSLP editions"
                    value={sortMode}
                    onChange={(e) => setSortMode(e.target.value as SortMode)}
                    className="px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-[#141210] text-xs font-medium text-stone-800 dark:text-stone-200 cursor-pointer focus:outline-none focus:border-[#9a7432] dark:focus:border-[#d4af6a]"
                  >
                    <option value="smart">Smart (Overlays &amp; Standard)</option>
                    <option value="likes">Most Liked</option>
                    <option value="imslp">IMSLP Page Order</option>
                    <option value="newest">Newest Editions First</option>
                    <option value="oldest">Oldest / First Editions</option>
                  </select>
                </div>
              </div>

              {/* Instrument Filter Pills */}
              {instrumentFacets.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-[11px] text-stone-400 mr-1 shrink-0">
                    <SlidersHorizontal className="w-3 h-3" />
                    Part:
                  </span>
                  <button
                    type="button"
                    onClick={() => setInstrumentFilter("all")}
                    className={`px-2.5 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer shrink-0 ${
                      instrumentFilter === "all"
                        ? "bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e]"
                        : "bg-stone-100 dark:bg-stone-800/80 text-stone-600 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-stone-700"
                    }`}
                  >
                    All ({editions.length})
                  </button>
                  {instrumentFacets.map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => {
                        const next = instrumentFilter === f.key ? "all" : f.key;
                        setInstrumentFilter(next);
                        if (next !== "all" && next !== "full_score") {
                          setCollapsedCategories((prev) => {
                            const s = new Set(prev);
                            s.delete("part");
                            return s;
                          });
                        }
                      }}
                      className={`px-2.5 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer shrink-0 ${
                        instrumentFilter === f.key
                          ? "bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e]"
                          : "bg-stone-100 dark:bg-stone-800/80 text-stone-600 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-stone-700"
                      }`}
                    >
                      {f.label}
                      <span className="ml-1 opacity-65 text-[10.5px]">{f.count}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Collapsible Category Groups */}
            {groupedEditions.length === 0 ? (
              <div className="py-8 text-center text-xs text-stone-500 dark:text-stone-400 space-y-2">
                <p>No editions match your current filter.</p>
                {(instrumentFilter !== "all" || searchQuery) && (
                  <button
                    type="button"
                    onClick={() => {
                      setInstrumentFilter("all");
                      setSearchQuery("");
                    }}
                    className="px-3 py-1 rounded-lg bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-200 font-medium cursor-pointer"
                  >
                    Reset Filters
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                {groupedEditions.map((group) => {
                  const isSearchingOrFiltering =
                    instrumentFilter !== "all" || searchQuery.trim().length > 0;
                  const isCollapsed =
                    !isSearchingOrFiltering && collapsedCategories.has(group.key);
                  const showAll =
                    isSearchingOrFiltering || expandedCategories.has(group.key);
                  const DEFAULT_LIMIT = 5;
                  const visibleItems = showAll
                    ? group.items
                    : group.items.slice(0, DEFAULT_LIMIT);
                  const hiddenCount = Math.max(0, group.items.length - visibleItems.length);

                  return (
                    <div
                      key={group.key}
                      className="rounded-xl border border-stone-200/80 dark:border-stone-800/80 overflow-hidden bg-stone-50/40 dark:bg-[#141210]/60"
                    >
                      {/* Collapsible Group Header */}
                      <button
                        type="button"
                        onClick={() => toggleCategoryCollapsed(group.key)}
                        className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left bg-stone-50/90 dark:bg-[#181613] hover:bg-stone-100/70 dark:hover:bg-[#1e1b17] transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {isCollapsed ? (
                            <ChevronRight className="w-4 h-4 text-stone-400 shrink-0" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-[#9a7432] dark:text-[#d4af6a] shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-semibold text-stone-900 dark:text-[#f3efe6]">
                                {group.title}
                              </span>
                              <span className="font-mono text-[11px] px-1.5 py-0.5 rounded-full bg-stone-200/70 dark:bg-stone-800 text-stone-600 dark:text-stone-300">
                                {group.items.length}
                              </span>
                            </div>
                            <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
                              {group.subtitle}
                            </p>
                          </div>
                        </div>

                        <span className="text-[11px] text-stone-400 shrink-0 hidden sm:inline">
                          {isCollapsed ? "Expand" : "Collapse"}
                        </span>
                      </button>

                      {/* Group Items */}
                      {!isCollapsed && (
                        <div className="divide-y divide-stone-200/70 dark:divide-stone-800/70 bg-white dark:bg-[#191714]">
                          {visibleItems.map((item) => {
                            const { ed, voteKey, likes, correlated } = item;
                            const liked = myVotes.has(voteKey);
                            const allParts = ed.files ?? [];
                            const matchingParts =
                              instrumentFilter !== "all" && instrumentFilter !== "full_score"
                                ? allParts.filter((f) => f.instrumentGroup === instrumentFilter)
                                : allParts;
                            const isMultiPart = allParts.length > 1;
                            const autoExpandForInst =
                              instrumentFilter !== "all" &&
                              instrumentFilter !== "full_score" &&
                              matchingParts.length > 0;
                            const isExpanded =
                              autoExpandForInst || expandedBlocks.has(voteKey);
                            const showInlineLayerList = expandedInlineLayers.has(voteKey);
                            const sizeLabel = formatFileSize(ed.fileSizeBytes);

                            return (
                              <div key={voteKey} className="p-4 space-y-3 hover:bg-stone-50/50 dark:hover:bg-[#1d1a16]/50 transition-colors">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                  {/* Left: First-Page Miniature Thumbnail + Edition Metadata */}
                                  <div className="flex items-start gap-3 min-w-0 flex-1">
                                    <div
                                      onMouseEnter={(e) =>
                                        showHoverPreview(e, {
                                          title: ed.description || "IMSLP Score",
                                          subtitle: [
                                            ed.publisher,
                                            ed.editor ? `Ed. ${ed.editor}` : null,
                                            ed.plateNumber ? `Pl. ${ed.plateNumber}` : null,
                                          ]
                                            .filter(Boolean)
                                            .join(" · "),
                                          fileName: ed.fileName,
                                          thumbUrl: ed.thumbUrl,
                                          fileSizeBytes: ed.fileSizeBytes,
                                        })
                                      }
                                      onMouseLeave={() => setHoverPreview(null)}
                                      className="w-10 h-14 shrink-0 rounded border border-stone-200 dark:border-stone-700/90 bg-white overflow-hidden flex items-center justify-center shadow-xs cursor-zoom-in relative group"
                                      title="Hover to preview first page"
                                    >
                                      {ed.thumbUrl ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img
                                          src={ed.thumbUrl}
                                          alt={`First page of ${ed.description}`}
                                          loading="lazy"
                                          className="w-full h-full object-cover object-top"
                                        />
                                      ) : (
                                        <FileMusic className="w-4 h-4 text-stone-400" />
                                      )}
                                    </div>

                                    <div className="min-w-0 space-y-1 flex-1">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <p className="text-sm font-semibold text-stone-900 dark:text-[#f3efe6] leading-snug">
                                          {ed.publisher || ed.description}
                                        </p>
                                        {ed.editionYear &&
                                          !(ed.publisher || "").includes(String(ed.editionYear)) && (
                                            <span className="font-mono text-[11px] text-stone-400">
                                              {ed.editionYear}
                                            </span>
                                          )}
                                        {correlated.layers.length > 0 && (
                                          <button
                                            type="button"
                                            onClick={() => toggleInlineLayers(voteKey)}
                                            className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-100/80 dark:bg-amber-950/70 border border-amber-300/60 dark:border-amber-800/70 text-[#8a6526] dark:text-[#e3c27d] hover:opacity-90 cursor-pointer"
                                          >
                                            <Layers className="w-2.5 h-2.5" />
                                            {correlated.layers.length} shared layer
                                            {correlated.layers.length === 1 ? "" : "s"}
                                          </button>
                                        )}
                                        {correlated.vault && (
                                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300">
                                            <HardDrive className="w-2.5 h-2.5" />
                                            Saved locally
                                          </span>
                                        )}
                                      </div>

                                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-stone-500 dark:text-stone-400">
                                        {ed.publisher && <span>{ed.description}</span>}
                                        {ed.editor && <span>Ed. {ed.editor}</span>}
                                        {ed.plateNumber && (
                                          <span className="font-mono text-[11px]">
                                            Pl. {ed.plateNumber}
                                          </span>
                                        )}
                                        {sizeLabel && (
                                          <span className="font-mono text-[10.5px] text-stone-400">
                                            {sizeLabel}
                                          </span>
                                        )}
                                        {ed.copyright && (
                                          <span className="text-[11px] text-stone-400">
                                            · {ed.copyright}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </div>

                                  {/* Right: Action Buttons */}
                                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                    {isMultiPart && (
                                      <button
                                        type="button"
                                        onClick={() => toggleExpandBlock(voteKey)}
                                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                                          isExpanded
                                            ? "bg-stone-900 dark:bg-stone-200 border-stone-900 dark:border-stone-200 text-white dark:text-stone-950"
                                            : "border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:border-[#9a7432] dark:hover:border-[#d4af6a]"
                                        }`}
                                      >
                                        {isExpanded ? (
                                          <ChevronDown className="w-3.5 h-3.5" />
                                        ) : (
                                          <ChevronRight className="w-3.5 h-3.5" />
                                        )}
                                        {allParts.length} Parts
                                      </button>
                                    )}

                                    <button
                                      type="button"
                                      onClick={() => toggleVote(voteKey)}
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
                                      <Heart className={`w-3 h-3 ${liked ? "fill-current" : ""}`} />
                                      {likes > 0 ? likes : "Like"}
                                    </button>

                                    {!isMultiPart && (
                                        <button
                                          type="button"
                                          onMouseEnter={(e) =>
                                            showHoverPreview(e, {
                                              title: ed.description || "IMSLP Score",
                                              subtitle: [
                                                ed.publisher,
                                                ed.editor ? `Ed. ${ed.editor}` : null,
                                                ed.plateNumber ? `Pl. ${ed.plateNumber}` : null,
                                              ]
                                                .filter(Boolean)
                                                .join(" · "),
                                              fileName: ed.fileName,
                                              thumbUrl: ed.thumbUrl,
                                              fileSizeBytes: ed.fileSizeBytes,
                                              preferSide: "left",
                                            })
                                          }
                                          onMouseLeave={() => setHoverPreview(null)}
                                          onClick={() => {
                                            setHoverPreview(null);
                                            handleOpenPartOrEdition({
                                              title: ed.publisher || ed.description,
                                              partName: ed.description,
                                              publisher: ed.publisher,
                                              imslpUrl: ed.url,
                                              imslpFileId: ed.imslpId,
                                              imslpFilename: ed.fileName,
                                              scoreFileId: correlated.primaryReg?.id ?? null,
                                              thumbUrl: ed.thumbUrl ?? null,
                                              layerCount: correlated.layers.length,
                                            });
                                          }}
                                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                                            correlated.vault
                                              ? "bg-emerald-600 hover:bg-emerald-500 text-white"
                                              : "bg-amber-50/90 dark:bg-amber-950/50 border border-amber-200/80 dark:border-amber-800/70 text-[#8a6526] dark:text-[#e3c27d] hover:bg-amber-100 dark:hover:bg-amber-900/50"
                                          }`}
                                        >
                                          <Eye className="w-3.5 h-3.5" />
                                          {correlated.vault ? "Open Cached" : "Preview"}
                                        </button>
                                    )}

                                    <a
                                      href={ed.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title="Open on IMSLP"
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-800 text-xs font-medium text-stone-600 dark:text-stone-300 hover:border-[#9a7432] dark:hover:border-[#d4af6a] hover:text-[#9a7432] dark:hover:text-[#d4af6a] transition-colors"
                                    >
                                      <span>{isMultiPart ? "IMSLP" : "PDF"}</span>
                                      <ExternalLink className="w-3 h-3 opacity-75" />
                                    </a>
                                  </div>
                                </div>

                                {/* Inline Expandable Correlated Shared Layers for this Edition */}
                                {showInlineLayerList && correlated.layers.length > 0 && (
                                  <div className="pl-2 sm:pl-13 space-y-1.5 pt-1">
                                    {correlated.layers.map((layer) => renderCompactLayerRow(layer))}
                                  </div>
                                )}

                                {/* Expanded Multi-Part Grid (with Hover Thumbnail Preview + Inline Overlay & Vault Badges!) */}
                                {isExpanded && matchingParts.length > 0 && (
                                  <div className="pt-3 border-t border-stone-100 dark:border-stone-800/70 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                    {matchingParts.map((part) => {
                                      const partInfo = getPartCorrelatedInfo(part);
                                      const partCachedThumb =
                                        part.thumbUrl ??
                                        partThumbCache[part.fileName]?.thumbUrl ??
                                        null;
                                      const hasLayers = partInfo.layers.length > 0;
                                      return (
                                        <div
                                          key={`${voteKey}-${part.fileIndex}-${part.fileName}`}
                                          className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs transition-colors ${
                                            hasLayers
                                              ? "bg-amber-50/40 dark:bg-amber-950/20 border-amber-300/70 dark:border-amber-800/70"
                                              : "bg-stone-50/70 dark:bg-[#141210] border-stone-200/80 dark:border-stone-800 hover:border-[#9a7432] dark:hover:border-[#d4af6a]"
                                          }`}
                                        >
                                          <div className="min-w-0">
                                            <div className="font-medium text-stone-800 dark:text-stone-100 truncate flex items-center gap-1.5">
                                              <span className="truncate">{part.partName}</span>
                                              {partInfo.vault && (
                                                <span
                                                  title="Saved locally in your browser — opens in 1 click"
                                                  className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"
                                                />
                                              )}
                                            </div>
                                            <div className="flex items-center gap-1.5 text-[10px] text-stone-400 truncate">
                                              {hasLayers ? (
                                                <span className="font-semibold text-[#8a6526] dark:text-[#e3c27d]">
                                                  {partInfo.layers.length} overlay
                                                  {partInfo.layers.length === 1 ? "" : "s"}
                                                </span>
                                              ) : (
                                                <span className="font-mono truncate">
                                                  {part.imslpFileId ||
                                                    INSTRUMENT_LABELS[part.instrumentGroup] ||
                                                    "Part"}
                                                </span>
                                              )}
                                            </div>
                                          </div>

                                          <div className="flex items-center gap-1 shrink-0">
                                            <button
                                              type="button"
                                              onMouseEnter={(e) =>
                                                showHoverPreview(e, {
                                                  title: part.partName,
                                                  subtitle: [
                                                    ed.publisher,
                                                    ed.plateNumber ? `Pl. ${ed.plateNumber}` : null,
                                                  ]
                                                    .filter(Boolean)
                                                    .join(" · "),
                                                  fileName: part.fileName,
                                                  thumbUrl: partCachedThumb,
                                                  fileSizeBytes: part.fileSizeBytes,
                                                  preferSide: "left",
                                                })
                                              }
                                              onMouseLeave={() => setHoverPreview(null)}
                                              onClick={() => {
                                                setHoverPreview(null);
                                                handleOpenPartOrEdition({
                                                  title: ed.publisher || part.partName,
                                                  partName: part.partName,
                                                  publisher: ed.publisher,
                                                  imslpUrl: part.imslpPageUrl,
                                                  imslpFileId:
                                                    part.imslpFileId ??
                                                    partInfo.reg?.imslp_file_id ??
                                                    null,
                                                  imslpFilename: part.fileName,
                                                  scoreFileId: partInfo.reg?.id ?? null,
                                                  thumbUrl: partCachedThumb ?? ed.thumbUrl ?? null,
                                                  layerCount: partInfo.layers.length,
                                                });
                                              }}
                                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
                                                partInfo.vault
                                                  ? "bg-emerald-600 hover:bg-emerald-500 text-white"
                                                  : "bg-white dark:bg-stone-800 hover:bg-amber-50 dark:hover:bg-stone-700 border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200"
                                              }`}
                                            >
                                              <Eye className="w-3 h-3" />
                                              {partInfo.vault ? "Open" : "Preview"}
                                            </button>
                                            <a
                                              href={part.imslpPageUrl}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              title="Open part on IMSLP"
                                              className="p-1 rounded-md text-stone-400 hover:text-[#9a7432] dark:hover:text-[#d4af6a]"
                                            >
                                              <ExternalLink className="w-3 h-3" />
                                            </a>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          })}

                          {/* Show More / Fewer Toggle */}
                          {(hiddenCount > 0 || (showAll && group.items.length > DEFAULT_LIMIT && !isSearchingOrFiltering)) && (
                            <div className="px-4 py-2.5 bg-stone-50/70 dark:bg-[#151310] text-center">
                              <button
                                type="button"
                                onClick={() => toggleCategoryShowAll(group.key)}
                                className="text-xs font-semibold text-[#9a7432] dark:text-[#d4af6a] hover:underline cursor-pointer"
                              >
                                {hiddenCount > 0
                                  ? `Show all ${group.items.length} ${group.title.toLowerCase()} (+${hiddenCount} more)`
                                  : "Show fewer"}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Floating First-Page IMSLP Sheet Music Preview Popover (Hover) */}
      {hoverPreview && (
        <div
          style={{ left: hoverPreview.x, top: hoverPreview.y }}
          className="hidden md:block fixed z-50 pointer-events-none w-[280px] rounded-xl bg-[#161411]/95 backdrop-blur-md border border-amber-700/50 shadow-2xl overflow-hidden"
        >
          <div className="bg-white min-h-[220px] max-h-[340px] overflow-hidden flex items-center justify-center relative">
            {hoverPreview.loading ? (
              <div className="flex flex-col items-center gap-2 py-12 text-stone-500 text-xs">
                <Loader2 className="w-5 h-5 animate-spin text-[#9a7432]" />
                <span>Loading page 1 preview...</span>
              </div>
            ) : hoverPreview.thumbUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={hoverPreview.thumbUrl}
                alt={`Page 1 preview of ${hoverPreview.title}`}
                className="w-full h-auto block"
              />
            ) : (
              <div className="py-12 px-4 text-center text-xs text-stone-400">
                No page 1 thumbnail published on IMSLP for this file.
              </div>
            )}
          </div>
          <div className="px-3 py-2 space-y-0.5 border-t border-stone-800">
            <div className="text-xs font-semibold text-[#f3efe6] truncate">
              {hoverPreview.title}
            </div>
            <div className="text-[10.5px] text-stone-400 flex items-center justify-between gap-2">
              <span className="truncate">{hoverPreview.subtitle || "IMSLP Sheet Music"}</span>
              {formatFileSize(hoverPreview.fileSizeBytes) && (
                <span className="font-mono text-[#e3c27d] shrink-0">
                  {formatFileSize(hoverPreview.fileSizeBytes)}
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      <ScorePdfPreviewModal
        isOpen={previewOpen}
        onClose={() => {
          setPreviewOpen(false);
          setStartLayerId(null);
        }}
        workId={workId}
        workTitle={workTitle}
        workKeySignature={workKeySignature}
        initialFile={selectedLocalPdf}
        targetPartContext={targetPartContext}
        startLayerId={startLayerId}
        layers={layers}
        layersLoading={loading || refreshing > 0}
        scoreFiles={scoreFiles}
        userId={userId}
        accessToken={accessToken}
        isAdmin={isAdmin}
        onLayersUpdated={() => {
          refreshBackboneData(accessToken);
        }}
        onPdfCached={() => {
          refreshVault();
        }}
      />
    </section>
  );
}
