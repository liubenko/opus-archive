"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Building2,
  Calendar,
  Check,
  ExternalLink,
  Globe2,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  User,
  Users,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { Performer, Venue } from "@/types/database";
import type {
  EnrichedPerformerCandidate,
  EnrichedVenueCandidate,
} from "@/lib/catalog-lookup";
import { slugify } from "../../../scripts/lib/dedup.mjs";

export type DirectoryMode = "orchestras" | "soloists" | "venues";

interface AdminStageDirectoryTabProps {
  mode: DirectoryMode;
  onCatalogChanged: () => void;
  showToast: (type: "success" | "error", text: string) => void;
}

const MODE_META: Record<
  DirectoryMode,
  {
    title: string;
    subtitle: string;
    addLabel: string;
    defaultPerformerType?: "orchestra" | "soloist";
    allowedPerformerTypes?: ("orchestra" | "ensemble" | "soloist" | "conductor")[];
  }
> = {
  orchestras: {
    title: "Orchestras, Ensembles & Institutions",
    subtitle:
      "Manage symphony orchestras, chamber ensembles, choirs, and musical institutions. Auto-fetch metadata from Wikipedia/Wikidata and crawl their concert calendars.",
    addLabel: "Add Orchestra / Ensemble",
    defaultPerformerType: "orchestra",
    allowedPerformerTypes: ["orchestra", "ensemble"],
  },
  soloists: {
    title: "Soloists & Conductors",
    subtitle:
      "Manage soloists and conductors with their own artist pages, biographies, websites, and automatic tour date fetching.",
    addLabel: "Add Soloist / Conductor",
    defaultPerformerType: "soloist",
    allowedPerformerTypes: ["soloist", "conductor"],
  },
  venues: {
    title: "Concert Halls & Opera Houses",
    subtitle:
      "Manage global concert venues on the World Stage atlas, auto-fetch coordinates & architecture metadata, and crawl their season calendars.",
    addLabel: "Add Venue",
  },
};

export function AdminStageDirectoryTab({
  mode,
  onCatalogChanged,
  showToast,
}: AdminStageDirectoryTabProps) {
  const meta = MODE_META[mode];
  const isVenueMode = mode === "venues";

  const [performers, setPerformers] = useState<Performer[]>([]);
  const [venues, setVenues] = useState<Venue[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [subFilter, setSubFilter] = useState<string>("all");

  // Modal state
  const [editingPerformer, setEditingPerformer] =
    useState<Partial<Performer> | null>(null);
  const [editingVenue, setEditingVenue] = useState<Partial<Venue> | null>(null);
  const [saving, setSaving] = useState(false);
  const [fetchingMeta, setFetchingMeta] = useState(false);
  const [crawlingId, setCrawlingId] = useState<number | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    if (isVenueMode) {
      const { data } = await supabase
        .from("venues")
        .select("*")
        .order("tier", { ascending: true })
        .order("name", { ascending: true });
      setVenues(data ?? []);
    } else {
      const types = meta.allowedPerformerTypes || ["soloist", "conductor"];
      const { data } = await supabase
        .from("performers")
        .select("*")
        .in("performer_type", types)
        .order("is_featured", { ascending: false })
        .order("name", { ascending: true });
      setPerformers(data ?? []);
    }
    setLoading(false);
  }, [isVenueMode, meta.allowedPerformerTypes]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function getAdminToken(): Promise<string | null> {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.access_token) {
      showToast("error", "Admin session expired — please sign in again.");
      return null;
    }
    return session.access_token;
  }

  // Auto-fetch performer metadata from Wikipedia / Wikidata / MusicBrainz / Website
  async function handleAutoFetchPerformer() {
    const name = editingPerformer?.name?.trim();
    if (!name || name.length < 2) {
      showToast("error", "Enter a name first before clicking Auto-Fetch.");
      return;
    }
    setFetchingMeta(true);
    try {
      const res = await fetch(
        `/api/v1/suggest/lookup?type=performer&q=${encodeURIComponent(name)}`
      );
      if (!res.ok) {
        showToast("error", "Lookup failed.");
        return;
      }
      const data = (await res.json()) as {
        candidates?: EnrichedPerformerCandidate[];
      };
      const top = data.candidates?.[0];
      if (!top) {
        showToast("error", `No open-data match found for "${name}".`);
        return;
      }

      setEditingPerformer((prev) => ({
        ...prev,
        name: top.name || prev?.name,
        slug: prev?.slug || slugify(top.name || name),
        performer_type:
          meta.allowedPerformerTypes?.includes(top.performer_type)
            ? top.performer_type
            : prev?.performer_type || meta.defaultPerformerType || "soloist",
        instrument_or_role: top.instrument_or_role || prev?.instrument_or_role,
        nationality: top.nationality || prev?.nationality,
        home_city: top.home_city || prev?.home_city,
        website_url: top.website_url || prev?.website_url,
        calendar_url: top.calendar_url || top.website_url || prev?.calendar_url,
        avatar_url: top.avatar_url || prev?.avatar_url,
        short_bio: top.short_bio || prev?.short_bio,
        wikidata_qid: top.wikidata_qid || prev?.wikidata_qid,
      }));

      showToast(
        "success",
        `Auto-fetched via ${(top.sources || ["Wikidata"]).join(" · ")}!`
      );
    } finally {
      setFetchingMeta(false);
    }
  }

  // Auto-fetch venue metadata from Wikipedia / Wikidata / OpenStreetMap
  async function handleAutoFetchVenue() {
    const name = editingVenue?.name?.trim();
    if (!name || name.length < 2) {
      showToast("error", "Enter a venue name first before clicking Auto-Fetch.");
      return;
    }
    setFetchingMeta(true);
    try {
      const params = new URLSearchParams({
        type: "venue",
        q: name,
        ...(editingVenue?.city ? { city: editingVenue.city } : {}),
      });
      const res = await fetch(`/api/v1/suggest/lookup?${params.toString()}`);
      if (!res.ok) {
        showToast("error", "Lookup failed.");
        return;
      }
      const data = (await res.json()) as {
        candidates?: EnrichedVenueCandidate[];
      };
      const top = data.candidates?.[0];
      if (!top) {
        showToast("error", `No open-data match found for "${name}".`);
        return;
      }

      setEditingVenue((prev) => ({
        ...prev,
        name: top.name || prev?.name,
        short_name: top.short_name || prev?.short_name,
        slug:
          prev?.slug ||
          slugify(`${top.short_name || top.name}-${top.city || ""}`),
        city:
          top.city && top.city !== "Unknown City" ? top.city : prev?.city || "",
        country:
          top.country && top.country !== "International"
            ? top.country
            : prev?.country || "",
        country_code: top.country_code || prev?.country_code,
        latitude: top.latitude ?? prev?.latitude,
        longitude: top.longitude ?? prev?.longitude,
        capacity: top.capacity ?? prev?.capacity,
        opened_year: top.opened_year ?? prev?.opened_year,
        architect_or_acoustics:
          top.architect_or_acoustics || prev?.architect_or_acoustics,
        website_url: top.website_url || prev?.website_url,
        calendar_url: top.calendar_url || top.website_url || prev?.calendar_url,
        photo_url: top.photo_url || prev?.photo_url,
        description: top.short_bio || prev?.description,
        wikidata_qid: top.wikidata_qid || prev?.wikidata_qid,
      }));

      showToast(
        "success",
        `Auto-fetched venue via ${(top.sources || ["Wikidata"]).join(" · ")}!`
      );
    } finally {
      setFetchingMeta(false);
    }
  }

  async function crawlPerformerConcerts(perfId: number, perfName: string) {
    setCrawlingId(perfId);
    try {
      const token = await getAdminToken();
      if (!token) return;
      const res = await fetch("/api/admin/import-season", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          mode: "artist_tour",
          performerId: perfId,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        extractedRawEvents?: number;
        stagedNewConcerts?: number;
        stagedMergeCandidates?: number;
        skippedDuplicates?: number;
        tierUsed?: string;
      };
      if (!res.ok) {
        showToast("error", json.error || `Could not crawl ${perfName}.`);
        return;
      }
      showToast(
        "success",
        `${perfName}: ${json.stagedNewConcerts ?? 0} new concerts & ${json.stagedMergeCandidates ?? 0} merges staged in Stage & Inbox (${json.extractedRawEvents ?? 0} parsed via ${json.tierUsed || "auto"}).`
      );
      loadData();
      onCatalogChanged();
    } finally {
      setCrawlingId(null);
    }
  }

  async function crawlVenueConcerts(venue: Venue) {
    const targetUrl = venue.calendar_url || venue.website_url;
    if (!targetUrl) {
      showToast("error", `No calendar or website URL set for ${venue.name}.`);
      return;
    }
    setCrawlingId(venue.id);
    try {
      const token = await getAdminToken();
      if (!token) return;
      const res = await fetch("/api/admin/import-season", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          mode: "url",
          url: targetUrl,
          defaultVenueId: venue.id,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        extractedRawEvents?: number;
        stagedNewConcerts?: number;
        stagedMergeCandidates?: number;
        tierUsed?: string;
      };
      if (!res.ok) {
        showToast("error", json.error || `Could not crawl ${venue.name}.`);
        return;
      }
      showToast(
        "success",
        `${venue.short_name || venue.name}: ${json.stagedNewConcerts ?? 0} new concerts & ${json.stagedMergeCandidates ?? 0} merges staged in Stage & Inbox.`
      );
      loadData();
      onCatalogChanged();
    } finally {
      setCrawlingId(null);
    }
  }

  async function handleSavePerformer(crawlAfter: boolean) {
    if (!editingPerformer?.name?.trim()) {
      showToast("error", "Name is required.");
      return;
    }
    setSaving(true);
    const cleanName = editingPerformer.name.trim();
    const payload = {
      name: cleanName,
      slug: (editingPerformer.slug?.trim() || slugify(cleanName)).trim(),
      performer_type:
        editingPerformer.performer_type ||
        meta.defaultPerformerType ||
        "soloist",
      instrument_or_role:
        editingPerformer.instrument_or_role?.trim() ||
        (mode === "orchestras" ? "Symphony Orchestra" : "Soloist"),
      nationality: editingPerformer.nationality?.trim() || null,
      home_city: editingPerformer.home_city?.trim() || null,
      website_url: editingPerformer.website_url?.trim() || null,
      calendar_url:
        editingPerformer.calendar_url?.trim() ||
        editingPerformer.website_url?.trim() ||
        null,
      avatar_url: editingPerformer.avatar_url?.trim() || null,
      short_bio:
        editingPerformer.short_bio?.trim() ||
        `${cleanName} — classical performing artist on Opus Archive.`,
      wikidata_qid: editingPerformer.wikidata_qid?.trim() || null,
      is_featured: editingPerformer.is_featured ?? true,
      updated_at: new Date().toISOString(),
    };

    const res = editingPerformer.id
      ? await supabase
          .from("performers")
          .update(payload)
          .eq("id", editingPerformer.id)
          .select("*")
          .single()
      : await supabase
          .from("performers")
          .upsert(payload, { onConflict: "slug" })
          .select("*")
          .single();

    setSaving(false);
    if (res.error || !res.data) {
      showToast("error", res.error?.message || "Failed to save performer.");
      return;
    }

    const saved = res.data;
    setEditingPerformer(null);
    showToast(
      "success",
      editingPerformer.id
        ? `Updated ${saved.name}.`
        : `Added ${saved.name} to catalog!`
    );
    await loadData();
    onCatalogChanged();

    if (crawlAfter) {
      await crawlPerformerConcerts(saved.id, saved.name);
    }
  }

  async function handleSaveVenue(crawlAfter: boolean) {
    if (!editingVenue?.name?.trim() || !editingVenue?.city?.trim()) {
      showToast("error", "Venue name and city are required.");
      return;
    }
    if (
      editingVenue.latitude == null ||
      editingVenue.longitude == null ||
      Number.isNaN(Number(editingVenue.latitude)) ||
      Number.isNaN(Number(editingVenue.longitude))
    ) {
      showToast(
        "error",
        "Latitude and Longitude are required (click Auto-Fetch or enter coordinates)."
      );
      return;
    }
    setSaving(true);
    const cleanName = editingVenue.name.trim();
    const shortName = (editingVenue.short_name || cleanName).trim();
    const payload = {
      name: cleanName,
      short_name: shortName,
      slug: (
        editingVenue.slug?.trim() || slugify(`${shortName}-${editingVenue.city}`)
      ).trim(),
      city: editingVenue.city.trim(),
      country: editingVenue.country?.trim() || "International",
      country_code: editingVenue.country_code?.trim()?.toUpperCase() || null,
      latitude: Number(editingVenue.latitude),
      longitude: Number(editingVenue.longitude),
      capacity: editingVenue.capacity ? Number(editingVenue.capacity) : null,
      opened_year: editingVenue.opened_year
        ? Number(editingVenue.opened_year)
        : null,
      architect_or_acoustics:
        editingVenue.architect_or_acoustics?.trim() || null,
      website_url: editingVenue.website_url?.trim() || null,
      calendar_url:
        editingVenue.calendar_url?.trim() ||
        editingVenue.website_url?.trim() ||
        null,
      photo_url: editingVenue.photo_url?.trim() || null,
      description:
        editingVenue.description?.trim() ||
        `${cleanName} — classical concert venue in ${editingVenue.city}.`,
      wikidata_qid: editingVenue.wikidata_qid?.trim() || null,
      tier: editingVenue.tier ? Number(editingVenue.tier) : 2,
      updated_at: new Date().toISOString(),
    };

    const res = editingVenue.id
      ? await supabase
          .from("venues")
          .update(payload)
          .eq("id", editingVenue.id)
          .select("*")
          .single()
      : await supabase
          .from("venues")
          .upsert(payload, { onConflict: "slug" })
          .select("*")
          .single();

    setSaving(false);
    if (res.error || !res.data) {
      showToast("error", res.error?.message || "Failed to save venue.");
      return;
    }

    const saved = res.data;
    setEditingVenue(null);
    showToast(
      "success",
      editingVenue.id ? `Updated ${saved.name}.` : `Added ${saved.name}!`
    );
    await loadData();
    onCatalogChanged();

    if (crawlAfter) {
      await crawlVenueConcerts(saved);
    }
  }

  async function handleDeletePerformer(p: Performer) {
    if (!window.confirm(`Delete "${p.name}" from Opus Archive?`)) return;
    const { error } = await supabase.from("performers").delete().eq("id", p.id);
    if (error) {
      showToast("error", error.message);
      return;
    }
    showToast("success", `Deleted ${p.name}.`);
    loadData();
    onCatalogChanged();
  }

  async function handleDeleteVenue(v: Venue) {
    if (!window.confirm(`Delete venue "${v.name}" from Opus Archive?`)) return;
    const { error } = await supabase.from("venues").delete().eq("id", v.id);
    if (error) {
      showToast("error", error.message);
      return;
    }
    showToast("success", `Deleted ${v.name}.`);
    loadData();
    onCatalogChanged();
  }

  const qLower = search.trim().toLowerCase();

  const filteredPerformers = performers.filter((p) => {
    if (subFilter !== "all" && p.performer_type !== subFilter) return false;
    if (!qLower) return true;
    return (
      p.name.toLowerCase().includes(qLower) ||
      (p.instrument_or_role || "").toLowerCase().includes(qLower) ||
      (p.nationality || "").toLowerCase().includes(qLower) ||
      (p.home_city || "").toLowerCase().includes(qLower)
    );
  });

  const filteredVenues = venues.filter((v) => {
    if (subFilter === "tier1" && v.tier !== 1) return false;
    if (subFilter === "tier2" && v.tier === 1) return false;
    if (!qLower) return true;
    return (
      v.name.toLowerCase().includes(qLower) ||
      v.city.toLowerCase().includes(qLower) ||
      v.country.toLowerCase().includes(qLower)
    );
  });

  return (
    <div className="space-y-5">
      {/* Header & Add Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-[#191714] rounded-2xl border border-stone-200 dark:border-stone-800 p-5">
        <div className="space-y-1">
          <h2 className="font-serif text-xl font-bold text-stone-900 dark:text-[#f3efe6] flex items-center gap-2">
            {isVenueMode ? (
              <Building2 className="w-5 h-5 text-[#9a7432] dark:text-[#d4af6a]" />
            ) : mode === "orchestras" ? (
              <Users className="w-5 h-5 text-[#9a7432] dark:text-[#d4af6a]" />
            ) : (
              <User className="w-5 h-5 text-[#9a7432] dark:text-[#d4af6a]" />
            )}
            {meta.title}
          </h2>
          <p className="text-xs text-stone-500 dark:text-stone-400 max-w-2xl">
            {meta.subtitle}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            if (isVenueMode) {
              setEditingVenue({ tier: 2, country: "Germany" });
            } else {
              setEditingPerformer({
                performer_type: meta.defaultPerformerType || "soloist",
                is_featured: true,
              });
            }
          }}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
          {meta.addLabel}
        </button>
      </div>

      {/* Search & Filter Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              isVenueMode
                ? "Search venues by name, city, or country..."
                : "Search by name, instrument/role, nationality, or city..."
            }
            className="w-full pl-9 pr-3 py-2 text-sm rounded-xl bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-800 text-stone-900 dark:text-stone-100"
          />
        </div>

        <div className="flex items-center gap-1.5">
          {mode === "orchestras" &&
            [
              { id: "all", label: "All" },
              { id: "orchestra", label: "Orchestras" },
              { id: "ensemble", label: "Ensembles" },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setSubFilter(f.id)}
                className={`px-3 py-2 rounded-xl text-xs font-medium cursor-pointer ${
                  subFilter === f.id
                    ? "bg-[#1a1816] dark:bg-[#f3efe6] text-white dark:text-[#11100e]"
                    : "bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-800 text-stone-600 dark:text-stone-300"
                }`}
              >
                {f.label}
              </button>
            ))}

          {mode === "soloists" &&
            [
              { id: "all", label: "All" },
              { id: "soloist", label: "Soloists" },
              { id: "conductor", label: "Conductors" },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setSubFilter(f.id)}
                className={`px-3 py-2 rounded-xl text-xs font-medium cursor-pointer ${
                  subFilter === f.id
                    ? "bg-[#1a1816] dark:bg-[#f3efe6] text-white dark:text-[#11100e]"
                    : "bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-800 text-stone-600 dark:text-stone-300"
                }`}
              >
                {f.label}
              </button>
            ))}

          {isVenueMode &&
            [
              { id: "all", label: `All (${venues.length})` },
              { id: "tier1", label: "Top 100 (Tier 1)" },
              { id: "tier2", label: "Other Halls" },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setSubFilter(f.id)}
                className={`px-3 py-2 rounded-xl text-xs font-medium cursor-pointer ${
                  subFilter === f.id
                    ? "bg-[#1a1816] dark:bg-[#f3efe6] text-white dark:text-[#11100e]"
                    : "bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-800 text-stone-600 dark:text-stone-300"
                }`}
              >
                {f.label}
              </button>
            ))}
        </div>
      </div>

      {/* Directory List */}
      {loading ? (
        <div className="p-10 text-center text-xs text-stone-500 flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading directory...
        </div>
      ) : !isVenueMode ? (
        <div className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200 dark:border-stone-800 divide-y divide-stone-100 dark:divide-stone-800/80 overflow-hidden">
          {filteredPerformers.length === 0 ? (
            <div className="p-8 text-center text-sm text-stone-500">
              No matching entries yet. Click <strong>{meta.addLabel}</strong> to
              add one and auto-fetch their profile & concerts.
            </div>
          ) : (
            filteredPerformers.map((p) => (
              <div
                key={p.id}
                className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-[#faf8f4]/50 dark:hover:bg-[#221f1b]/40 transition-colors"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  {p.avatar_url ? (
                    <img
                      src={p.avatar_url}
                      alt={p.name}
                      className="w-11 h-11 rounded-xl object-cover shrink-0 border border-stone-200 dark:border-stone-700"
                    />
                  ) : (
                    <div className="w-11 h-11 rounded-xl bg-stone-100 dark:bg-stone-800 flex items-center justify-center text-stone-400 shrink-0">
                      <User className="w-5 h-5" />
                    </div>
                  )}

                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Link
                        href={`/stage/artists/${p.slug}`}
                        className="font-serif font-semibold text-sm text-stone-900 dark:text-[#f3efe6] hover:text-[#9a7432] dark:hover:text-[#d4af6a] truncate"
                      >
                        {p.name}
                      </Link>
                      <span className="text-[10px] uppercase tracking-wider font-semibold px-2 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300">
                        {p.instrument_or_role || p.performer_type}
                      </span>
                      {p.nationality && (
                        <span className="text-xs text-stone-500 dark:text-stone-400">
                          {p.nationality}
                          {p.home_city ? ` · ${p.home_city}` : ""}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-stone-500 dark:text-stone-400">
                      {p.website_url && (
                        <a
                          href={p.website_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 hover:underline"
                        >
                          <Globe2 className="w-3 h-3" />
                          Website
                        </a>
                      )}
                      {p.calendar_url && (
                        <a
                          href={p.calendar_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#9a7432] dark:text-[#d4af6a] hover:underline"
                        >
                          <Calendar className="w-3 h-3" />
                          Tour Calendar
                        </a>
                      )}
                      {p.last_synced_at && (
                        <span>
                          Synced {p.last_synced_at.slice(0, 10)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                  <button
                    type="button"
                    disabled={crawlingId === p.id}
                    onClick={() => crawlPerformerConcerts(p.id, p.name)}
                    title="Fetch upcoming concerts from artist's website into Stage & Inbox"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-300/80 dark:border-amber-700/70 bg-amber-50/80 dark:bg-amber-950/40 text-xs font-medium text-amber-900 dark:text-amber-200 hover:bg-amber-100/80 cursor-pointer disabled:opacity-60"
                  >
                    {crawlingId === p.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    Fetch Concerts
                  </button>

                  <Link
                    href={`/stage/artists/${p.slug}`}
                    target="_blank"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-xs text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
                  >
                    Page
                    <ExternalLink className="w-3 h-3" />
                  </Link>

                  <button
                    type="button"
                    onClick={() => setEditingPerformer(p)}
                    className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                    title="Edit"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDeletePerformer(p)}
                    className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-400 hover:text-red-500 hover:border-red-300 cursor-pointer"
                    title="Delete"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200 dark:border-stone-800 divide-y divide-stone-100 dark:divide-stone-800/80 overflow-hidden">
          {filteredVenues.length === 0 ? (
            <div className="p-8 text-center text-sm text-stone-500">
              No matching venues found.
            </div>
          ) : (
            filteredVenues.map((v) => (
              <div
                key={v.id}
                className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-[#faf8f4]/50 dark:hover:bg-[#221f1b]/40 transition-colors"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  {v.photo_url ? (
                    <img
                      src={v.photo_url}
                      alt={v.name}
                      className="w-12 h-11 rounded-xl object-cover shrink-0 border border-stone-200 dark:border-stone-700"
                    />
                  ) : (
                    <div className="w-12 h-11 rounded-xl bg-stone-100 dark:bg-stone-800 flex items-center justify-center text-stone-400 shrink-0">
                      <Building2 className="w-5 h-5" />
                    </div>
                  )}

                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Link
                        href={`/stage/venues/${v.slug}`}
                        className="font-serif font-semibold text-sm text-stone-900 dark:text-[#f3efe6] hover:text-[#9a7432] dark:hover:text-[#d4af6a] truncate"
                      >
                        {v.name}
                      </Link>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-stone-500">
                        Tier {v.tier}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-stone-500 dark:text-stone-400">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3 h-3" />
                        {v.city}, {v.country}
                      </span>
                      {v.capacity && <span>{v.capacity} seats</span>}
                      {v.calendar_url && (
                        <a
                          href={v.calendar_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#9a7432] dark:text-[#d4af6a] hover:underline"
                        >
                          <Calendar className="w-3 h-3" />
                          Season Feed
                        </a>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                  <button
                    type="button"
                    disabled={crawlingId === v.id}
                    onClick={() => crawlVenueConcerts(v)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-300/80 dark:border-amber-700/70 bg-amber-50/80 dark:bg-amber-950/40 text-xs font-medium text-amber-900 dark:text-amber-200 hover:bg-amber-100/80 cursor-pointer disabled:opacity-60"
                  >
                    {crawlingId === v.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    Fetch Season
                  </button>

                  <Link
                    href={`/stage/venues/${v.slug}`}
                    target="_blank"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-xs text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
                  >
                    Page
                    <ExternalLink className="w-3 h-3" />
                  </Link>

                  <button
                    type="button"
                    onClick={() => setEditingVenue(v)}
                    className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                    title="Edit"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDeleteVenue(v)}
                    className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-400 hover:text-red-500 hover:border-red-300 cursor-pointer"
                    title="Delete"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* PERFORMER ADD / EDIT MODAL */}
      {editingPerformer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          onClick={() => !saving && setEditingPerformer(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-800 shadow-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-stone-200 dark:border-stone-800 pb-3">
              <h3 className="font-serif text-lg font-bold text-stone-900 dark:text-[#f3efe6]">
                {editingPerformer.id ? "Edit" : "Add"}{" "}
                {mode === "orchestras"
                  ? "Orchestra / Ensemble"
                  : "Soloist / Conductor"}
              </h3>
              <button
                type="button"
                onClick={() => setEditingPerformer(null)}
                className="p-1.5 rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2 space-y-1">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Name *
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={editingPerformer.name || ""}
                    onChange={(e) =>
                      setEditingPerformer((p) => ({
                        ...p,
                        name: e.target.value,
                      }))
                    }
                    placeholder={
                      mode === "orchestras"
                        ? "e.g. Berliner Philharmoniker"
                        : "e.g. Raphaela Gromes"
                    }
                    className="flex-1 px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm text-stone-900 dark:text-stone-100"
                  />
                  <button
                    type="button"
                    disabled={fetchingMeta}
                    onClick={handleAutoFetchPerformer}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-300/80 dark:border-amber-700/70 bg-amber-50/90 dark:bg-amber-950/50 text-xs font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100 cursor-pointer disabled:opacity-60 shrink-0"
                  >
                    {fetchingMeta ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    Auto-Fetch Data
                  </button>
                </div>
              </div>

              <label className="space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Category
                </span>
                <select
                  value={
                    editingPerformer.performer_type ||
                    meta.defaultPerformerType ||
                    "soloist"
                  }
                  onChange={(e) =>
                    setEditingPerformer((p) => ({
                      ...p,
                      performer_type: e.target.value,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm text-stone-900 dark:text-stone-100"
                >
                  {mode === "orchestras" ? (
                    <>
                      <option value="orchestra">Orchestra</option>
                      <option value="ensemble">Ensemble / Choir</option>
                    </>
                  ) : (
                    <>
                      <option value="soloist">Soloist</option>
                      <option value="conductor">Conductor</option>
                    </>
                  )}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Instrument / Role
                </span>
                <input
                  type="text"
                  value={editingPerformer.instrument_or_role || ""}
                  onChange={(e) =>
                    setEditingPerformer((p) => ({
                      ...p,
                      instrument_or_role: e.target.value,
                    }))
                  }
                  placeholder="e.g. Cello, Violin, Conductor, Symphony Orchestra"
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm text-stone-900 dark:text-stone-100"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Nationality
                </span>
                <input
                  type="text"
                  value={editingPerformer.nationality || ""}
                  onChange={(e) =>
                    setEditingPerformer((p) => ({
                      ...p,
                      nationality: e.target.value,
                    }))
                  }
                  placeholder="e.g. German, Ukrainian"
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm text-stone-900 dark:text-stone-100"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Home City
                </span>
                <input
                  type="text"
                  value={editingPerformer.home_city || ""}
                  onChange={(e) =>
                    setEditingPerformer((p) => ({
                      ...p,
                      home_city: e.target.value,
                    }))
                  }
                  placeholder="e.g. Munich, Kyiv"
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm text-stone-900 dark:text-stone-100"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Official Website URL
                </span>
                <input
                  type="url"
                  value={editingPerformer.website_url || ""}
                  onChange={(e) =>
                    setEditingPerformer((p) => ({
                      ...p,
                      website_url: e.target.value,
                    }))
                  }
                  placeholder="https://www.raphaelagromes.de"
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-xs font-mono text-stone-900 dark:text-stone-100"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Concerts / Tour Calendar URL
                </span>
                <input
                  type="url"
                  value={editingPerformer.calendar_url || ""}
                  onChange={(e) =>
                    setEditingPerformer((p) => ({
                      ...p,
                      calendar_url: e.target.value,
                    }))
                  }
                  placeholder="https://www.raphaelagromes.de/de/live/"
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-xs font-mono text-stone-900 dark:text-stone-100"
                />
              </label>

              <label className="sm:col-span-2 space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Portrait / Photo URL
                </span>
                <input
                  type="url"
                  value={editingPerformer.avatar_url || ""}
                  onChange={(e) =>
                    setEditingPerformer((p) => ({
                      ...p,
                      avatar_url: e.target.value,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-xs font-mono text-stone-900 dark:text-stone-100"
                />
              </label>

              <label className="sm:col-span-2 space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Short Biography
                </span>
                <textarea
                  rows={3}
                  value={editingPerformer.short_bio || ""}
                  onChange={(e) =>
                    setEditingPerformer((p) => ({
                      ...p,
                      short_bio: e.target.value,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm text-stone-900 dark:text-stone-100"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-stone-200 dark:border-stone-800">
              <button
                type="button"
                onClick={() => setEditingPerformer(null)}
                className="px-4 py-2 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-medium text-stone-600 dark:text-stone-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSavePerformer(false)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#221f1b] text-xs font-semibold text-stone-800 dark:text-stone-100 cursor-pointer disabled:opacity-60"
              >
                <Check className="w-3.5 h-3.5" />
                Save Only
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSavePerformer(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 cursor-pointer disabled:opacity-60"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Calendar className="w-3.5 h-3.5" />
                )}
                Save &amp; Fetch Concerts Now
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VENUE ADD / EDIT MODAL */}
      {editingVenue && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          onClick={() => !saving && setEditingVenue(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#191714] border border-stone-200 dark:border-stone-800 shadow-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-stone-200 dark:border-stone-800 pb-3">
              <h3 className="font-serif text-lg font-bold text-stone-900 dark:text-[#f3efe6]">
                {editingVenue.id ? "Edit Venue" : "Add Venue"}
              </h3>
              <button
                type="button"
                onClick={() => setEditingVenue(null)}
                className="p-1.5 rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2 space-y-1">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Venue Name *
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={editingVenue.name || ""}
                    onChange={(e) =>
                      setEditingVenue((v) => ({ ...v, name: e.target.value }))
                    }
                    placeholder="e.g. Brucknerhaus Linz"
                    className="flex-1 px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm text-stone-900 dark:text-stone-100"
                  />
                  <button
                    type="button"
                    disabled={fetchingMeta}
                    onClick={handleAutoFetchVenue}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-300/80 dark:border-amber-700/70 bg-amber-50/90 dark:bg-amber-950/50 text-xs font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100 cursor-pointer disabled:opacity-60 shrink-0"
                  >
                    {fetchingMeta ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    Auto-Fetch Data
                  </button>
                </div>
              </div>

              <label className="space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  City *
                </span>
                <input
                  type="text"
                  value={editingVenue.city || ""}
                  onChange={(e) =>
                    setEditingVenue((v) => ({ ...v, city: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm text-stone-900 dark:text-stone-100"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Country *
                </span>
                <input
                  type="text"
                  value={editingVenue.country || ""}
                  onChange={(e) =>
                    setEditingVenue((v) => ({ ...v, country: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm text-stone-900 dark:text-stone-100"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Latitude *
                </span>
                <input
                  type="number"
                  step="any"
                  value={editingVenue.latitude ?? ""}
                  onChange={(e) =>
                    setEditingVenue((v) => ({
                      ...v,
                      latitude: e.target.value ? Number(e.target.value) : undefined,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm font-mono text-stone-900 dark:text-stone-100"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Longitude *
                </span>
                <input
                  type="number"
                  step="any"
                  value={editingVenue.longitude ?? ""}
                  onChange={(e) =>
                    setEditingVenue((v) => ({
                      ...v,
                      longitude: e.target.value ? Number(e.target.value) : undefined,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm font-mono text-stone-900 dark:text-stone-100"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Capacity
                </span>
                <input
                  type="number"
                  value={editingVenue.capacity ?? ""}
                  onChange={(e) =>
                    setEditingVenue((v) => ({
                      ...v,
                      capacity: e.target.value ? Number(e.target.value) : null,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm font-mono text-stone-900 dark:text-stone-100"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Opened Year
                </span>
                <input
                  type="number"
                  value={editingVenue.opened_year ?? ""}
                  onChange={(e) =>
                    setEditingVenue((v) => ({
                      ...v,
                      opened_year: e.target.value ? Number(e.target.value) : null,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm font-mono text-stone-900 dark:text-stone-100"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Official Website URL
                </span>
                <input
                  type="url"
                  value={editingVenue.website_url || ""}
                  onChange={(e) =>
                    setEditingVenue((v) => ({
                      ...v,
                      website_url: e.target.value,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-xs font-mono text-stone-900 dark:text-stone-100"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Season Calendar URL
                </span>
                <input
                  type="url"
                  value={editingVenue.calendar_url || ""}
                  onChange={(e) =>
                    setEditingVenue((v) => ({
                      ...v,
                      calendar_url: e.target.value,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-xs font-mono text-stone-900 dark:text-stone-100"
                />
              </label>

              <label className="sm:col-span-2 space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Photo URL
                </span>
                <input
                  type="url"
                  value={editingVenue.photo_url || ""}
                  onChange={(e) =>
                    setEditingVenue((v) => ({
                      ...v,
                      photo_url: e.target.value,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-xs font-mono text-stone-900 dark:text-stone-100"
                />
              </label>

              <label className="sm:col-span-2 space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Description
                </span>
                <textarea
                  rows={3}
                  value={editingVenue.description || ""}
                  onChange={(e) =>
                    setEditingVenue((v) => ({
                      ...v,
                      description: e.target.value,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm text-stone-900 dark:text-stone-100"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-stone-200 dark:border-stone-800">
              <button
                type="button"
                onClick={() => setEditingVenue(null)}
                className="px-4 py-2 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-medium text-stone-600 dark:text-stone-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSaveVenue(false)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-[#221f1b] text-xs font-semibold text-stone-800 dark:text-stone-100 cursor-pointer disabled:opacity-60"
              >
                <Check className="w-3.5 h-3.5" />
                Save Only
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSaveVenue(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 cursor-pointer disabled:opacity-60"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Calendar className="w-3.5 h-3.5" />
                )}
                Save &amp; Fetch Season Now
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
