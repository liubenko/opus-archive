import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  ExternalLink,
  Layers,
  MapPin,
  Music,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { RecitalProgram, ScoreLayer, UserProfile } from "@/types/database";
import { getProfileInitials, getRoleLabel } from "@/lib/musician-profile";

export const dynamic = "force-dynamic";

interface MusicianPageProps {
  params: Promise<{ handle: string }>;
}

async function fetchPublicProfile(handleRaw: string): Promise<UserProfile | null> {
  const clean = decodeURIComponent(handleRaw).trim().toLowerCase();
  if (!clean) return null;
  const { data } = await supabase
    .from("user_profiles")
    .select("*")
    .ilike("handle", clean)
    .eq("is_public", true)
    .maybeSingle();
  return (data as UserProfile | null) ?? null;
}

export async function generateMetadata({
  params,
}: MusicianPageProps): Promise<Metadata> {
  const { handle } = await params;
  const profile = await fetchPublicProfile(handle);
  if (!profile) {
    return { title: "Musician Not Found | Opus Archive" };
  }
  const titleName = profile.display_name || `@${profile.handle}`;
  return {
    title: `${titleName} (@${profile.handle}) | Opus Archive`,
    description:
      profile.bio ||
      `${titleName} — ${getRoleLabel(profile.role)} on Opus Archive.`,
  };
}

export default async function PublicMusicianProfilePage({
  params,
}: MusicianPageProps) {
  const { handle } = await params;
  const profile = await fetchPublicProfile(handle);
  if (!profile) {
    notFound();
  }

  const [programsRes, layersRes] = await Promise.all([
    supabase
      .from("recital_programs")
      .select("*")
      .eq("user_id", profile.user_id)
      .eq("is_public", true)
      .order("created_at", { ascending: false })
      .limit(24),
    supabase
      .from("score_layers")
      .select("*, works(id, slug, title, catalog_display, composers(name))")
      .eq("owner_user_id", profile.user_id)
      .eq("visibility", "public")
      .order("updated_at", { ascending: false })
      .limit(24),
  ]);

  const publicPrograms = (programsRes.data ?? []) as RecitalProgram[];
  const publicLayers = (layersRes.data ?? []) as (ScoreLayer & {
    works: {
      id: number;
      slug: string | null;
      title: string;
      catalog_display: string | null;
      composers: { name: string } | null;
    } | null;
  })[];

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
      <Link
        href="/"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 transition-colors"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Back to Opus Archive
      </Link>

      {/* Musician Hero Card */}
      <section className="bg-white dark:bg-[#191714] rounded-3xl border border-stone-200/90 dark:border-stone-800/90 p-6 sm:p-8 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start gap-5">
          <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-[#1a1816] to-[#30281e] dark:from-[#d4af6a] dark:to-[#9a7432] text-[#f3efe6] dark:text-[#11100e] flex items-center justify-center font-serif text-3xl font-bold shrink-0 shadow-sm">
            {getProfileInitials(profile.display_name, profile.handle)}
          </div>

          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-serif text-3xl font-bold text-stone-900 dark:text-[#f3efe6]">
                {profile.display_name || `@${profile.handle}`}
              </h1>
              {profile.handle && (
                <span className="font-mono text-sm text-stone-500 dark:text-stone-400">
                  @{profile.handle}
                </span>
              )}
              <span className="text-[11px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/60 text-[#9a7432] dark:text-[#e5c27b] border border-amber-200/80 dark:border-amber-800/70">
                {getRoleLabel(profile.role)}
              </span>
            </div>

            {profile.location && (
              <p className="inline-flex items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400">
                <MapPin className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
                {profile.location}
              </p>
            )}

            {profile.bio && (
              <p className="text-sm text-stone-700 dark:text-stone-300 leading-relaxed max-w-2xl pt-1">
                {profile.bio}
              </p>
            )}

            {(profile.primary_instruments.length > 0 ||
              profile.favorite_eras.length > 0) && (
              <div className="flex flex-wrap items-center gap-1.5 pt-2">
                {profile.primary_instruments.map((inst) => (
                  <span
                    key={inst}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/80 dark:border-stone-800 text-xs font-medium text-stone-700 dark:text-stone-200"
                  >
                    <Music className="w-3 h-3 text-[#9a7432] dark:text-[#d4af6a]" />
                    {inst}
                  </span>
                ))}
                {profile.favorite_eras.map((era) => (
                  <span
                    key={era}
                    className="px-2.5 py-1 rounded-lg bg-stone-100/80 dark:bg-stone-800/70 text-xs text-stone-600 dark:text-stone-300"
                  >
                    {era}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Public Recital Programs */}
      <section className="space-y-4">
        <h2 className="font-serif text-xl font-bold text-stone-900 dark:text-[#f3efe6] flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-[#9a7432] dark:text-[#d4af6a]" />
          Public Recital Programs ({publicPrograms.length})
        </h2>

        {publicPrograms.length === 0 ? (
          <div className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200/80 dark:border-stone-800/80 p-6 text-xs text-stone-500 dark:text-stone-400">
            No public recital programs shared yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {publicPrograms.map((prog) => (
              <Link
                key={prog.id}
                href={prog.share_slug ? `/programs/${prog.share_slug}` : "/studio"}
                className="group bg-white dark:bg-[#191714] rounded-2xl border border-stone-200/90 dark:border-stone-800/90 p-5 hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-all space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] uppercase tracking-wider font-semibold text-[#9a7432] dark:text-[#d4af6a]">
                    Concert Program
                  </span>
                  <ExternalLink className="w-3.5 h-3.5 text-stone-400 group-hover:text-[#d4af6a]" />
                </div>
                <h3 className="font-serif text-base font-bold text-stone-900 dark:text-[#f3efe6] group-hover:text-[#9a7432] dark:group-hover:text-[#d4af6a] transition-colors">
                  {prog.title}
                </h3>
                {(prog.venue || prog.event_date) && (
                  <p className="inline-flex items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400">
                    <Calendar className="w-3 h-3" />
                    {[prog.venue, prog.event_date].filter(Boolean).join(" · ")}
                  </p>
                )}
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Public Score Overlay Layers */}
      <section className="space-y-4">
        <h2 className="font-serif text-xl font-bold text-stone-900 dark:text-[#f3efe6] flex items-center gap-2">
          <Layers className="w-4 h-4 text-[#9a7432] dark:text-[#d4af6a]" />
          Shared Score Overlay Layers ({publicLayers.length})
        </h2>

        {publicLayers.length === 0 ? (
          <div className="bg-white dark:bg-[#191714] rounded-2xl border border-stone-200/80 dark:border-stone-800/80 p-6 text-xs text-stone-500 dark:text-stone-400">
            No public score overlay layers shared yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {publicLayers.map((layer) => (
              <Link
                key={layer.id}
                href={`/works/${layer.works?.slug || layer.work_id}`}
                className="group bg-white dark:bg-[#191714] rounded-2xl border border-stone-200/90 dark:border-stone-800/90 p-5 hover:border-[#9a7432] dark:hover:border-[#d4af6a] transition-all space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="uppercase tracking-wider font-semibold text-[#9a7432] dark:text-[#d4af6a]">
                    {layer.layer_type}
                    {layer.instrument ? ` · ${layer.instrument}` : ""}
                  </span>
                  <span className="font-mono text-stone-400">
                    {layer.mark_count} marks
                  </span>
                </div>
                <h3 className="font-serif text-base font-bold text-stone-900 dark:text-[#f3efe6] group-hover:text-[#9a7432] dark:group-hover:text-[#d4af6a] transition-colors">
                  {layer.title}
                </h3>
                {layer.works && (
                  <p className="text-xs text-stone-500 dark:text-stone-400 truncate">
                    {layer.works.composers?.name
                      ? `${layer.works.composers.name} — `
                      : ""}
                    {layer.works.title}
                  </p>
                )}
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
