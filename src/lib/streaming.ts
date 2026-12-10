export type StreamingPlatform = "youtube" | "apple" | "spotify";

export function extractYouTubeId(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  const patterns = [
    /[?&]v=([a-zA-Z0-9_-]{11})/,
    /youtu\.be\/([a-zA-Z0-9_-]{11})/,
    /youtube(?:-nocookie)?\.com\/(?:embed|shorts|v)\/([a-zA-Z0-9_-]{11})/,
  ];
  for (const re of patterns) {
    const m = trimmed.match(re);
    if (m) return m[1];
  }
  return null;
}

/**
 * Converts a standard Apple Music URL (album, song/track ?i=..., or playlist)
 * into an official playable Apple Music Embed iframe URL.
 */
export function toAppleMusicEmbedUrl(
  url: string | null | undefined
): { embedUrl: string; isTrack: boolean } | null {
  if (!url) return null;
  try {
    const u = new URL(url.trim());
    if (
      !u.hostname.includes("music.apple.com") &&
      !u.hostname.includes("itunes.apple.com")
    ) {
      return null;
    }
    if (u.pathname.includes("/search")) return null;
    if (
      !u.pathname.includes("/album/") &&
      !u.pathname.includes("/playlist/") &&
      !u.pathname.includes("/song/")
    ) {
      return null;
    }
    const embedHost = "https://embed.music.apple.com";
    const isTrack =
      u.pathname.includes("/song/") || Boolean(u.searchParams.get("i"));
    return {
      embedUrl: `${embedHost}${u.pathname}${u.search}`,
      isTrack,
    };
  } catch {
    return null;
  }
}

/**
 * Converts a standard Spotify URL (track, album, playlist)
 * into an official playable Spotify Embed iframe URL.
 */
export function toSpotifyEmbedUrl(
  url: string | null | undefined
): { embedUrl: string; isTrack: boolean } | null {
  if (!url) return null;
  try {
    const u = new URL(url.trim());
    if (!u.hostname.includes("spotify.com")) return null;
    const match = u.pathname.match(
      /\/(?:embed\/)?(?:intl-[a-z-]+\/)?(track|album|playlist)\/([a-zA-Z0-9]+)/
    );
    if (!match) return null;
    const [, kind, id] = match;
    return {
      embedUrl: `https://open.spotify.com/embed/${kind}/${id}?utm_source=generator&theme=0`,
      isTrack: kind === "track",
    };
  } catch {
    return null;
  }
}

export function formatClockTime(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

/**
 * Parses either raw seconds ("452") or mm:ss ("7:32") or hh:mm:ss ("1:07:32").
 */
export function parseClockTimeToSec(raw: string): number | undefined {
  const t = raw.trim();
  if (!t) return undefined;
  if (/^\d+(\.\d+)?$/.test(t)) return Math.floor(Number(t));
  const parts = t.split(":").map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return undefined;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return undefined;
}
