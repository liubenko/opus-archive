#!/usr/bin/env node
/**
 * Autofetch Classical Work Movements & Individual Durations (`scripts/sync-work-movements.mjs`)
 *
 * Uses a fast multi-source classical metadata waterfall:
 *   1. iTunes / Apple Music Classical Tracklist API (exact per-movement durations in seconds,
 *      grouped by album, excluding arrangements, taking the median across matching recordings)
 *   2. IMSLP `{{Work Info}}` wikitext parser (authoritative movement titles & tempos)
 *
 * Usage:
 *   node scripts/sync-work-movements.mjs --work-id=21330
 *   node scripts/sync-work-movements.mjs --composer="Johann Sebastian Bach" --popular-only --limit=20
 *   node scripts/sync-work-movements.mjs --popular-only --limit=50
 *   node scripts/sync-work-movements.mjs --work-id=21330 --dry-run
 */

import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const UA = "OpusArchive/1.0 (https://opus-archive.mykolaliubenko.workers.dev)";
const ROMAN_LABELS = [
  "I.", "II.", "III.", "IV.", "V.", "VI.", "VII.", "VIII.", "IX.", "X.",
  "XI.", "XII.", "XIII.", "XIV.", "XV.", "XVI.", "XVII.", "XVIII.", "XIX.", "XX.",
];

const ROMAN_MAP = {
  I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10,
  XI: 11, XII: 12, XIII: 13, XIV: 14, XV: 15, XVI: 16, XVII: 17, XVIII: 18, XIX: 19, XX: 20,
};

function loadDotEnvIfNeeded() {
  if (
    (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL) &&
    (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY)
  ) {
    return;
  }
  for (const filename of [".env.local", ".env"]) {
    const p = path.resolve(process.cwd(), filename);
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      let val = m[2].trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (!process.env[m[1]]) process.env[m[1]] = val;
    }
  }
}

function parseArgs(argv) {
  const opts = {
    workId: null,
    composer: null,
    popularOnly: false,
    limit: 25,
    force: false,
    dryRun: false,
  };
  for (const arg of argv) {
    if (arg.startsWith("--work-id=")) opts.workId = Number(arg.split("=")[1]);
    else if (arg.startsWith("--composer=")) opts.composer = arg.slice("--composer=".length);
    else if (arg === "--popular-only") opts.popularOnly = true;
    else if (arg.startsWith("--limit=")) opts.limit = Math.max(1, Number(arg.split("=")[1]) || 25);
    else if (arg === "--force") opts.force = true;
    else if (arg === "--dry-run") opts.dryRun = true;
  }
  return opts;
}

function formatMMSS(sec) {
  if (!sec || sec <= 0) return "—";
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeTrackWorkFilter(work) {
  // Prefer exact catalog number (e.g. "BWV 1011", "Op. 23", "K. 550")
  if (work.catalog_display) {
    const cat = work.catalog_display.trim();
    const m = cat.match(/^([A-Za-z]+\.?)\s*(\d+[a-z]?)/i);
    if (m) {
      const prefix = m[1].replace(/\.$/, "");
      const num = m[2];
      return new RegExp(`\\b${escapeRegex(prefix)}\\.?\\s*${escapeRegex(num)}\\b`, "i");
    }
  }
  // Fallback: match key distinctive words from title (e.g., "No. 5", "Symphony", "Concerto")
  const numMatch = work.title.match(/\bNo\.?\s*(\d+)\b/i);
  const firstWord = work.title.split(/\s+/)[0] || "";
  if (numMatch && firstWord.length >= 4) {
    return new RegExp(
      `\\b${escapeRegex(firstWord)}\\b.*\\bNo\\.?\\s*${numMatch[1]}\\b`,
      "i"
    );
  }
  return null;
}

function isUnwantedArrangement(trackName, albumName, work) {
  const combined = `${trackName} ${albumName}`.toLowerCase();
  const workCtx = `${work.title} ${work.instrumentation || ""}`.toLowerCase();
  const arrTerms = [
    ["guitar", /\bguitar\b/],
    ["mandolin", /\bmandolin\b/],
    ["marimba", /\bmarimba\b/],
    ["accordion", /\baccordion\b/],
    ["saxophone", /\bsaxophone\b/],
    ["harp", /\bharp\b/],
    ["lute", /\blute\b/],
    ["arr.", /\barr\.\b|\btranscribed\b|\btranscription\b/],
  ];
  for (const [label, rx] of arrTerms) {
    if (rx.test(combined) && !workCtx.includes(label)) {
      return true;
    }
  }
  return false;
}

function extractMovementFromTrack(trackName) {
  // Split after last ":" or " - "
  const colonIdx = trackName.lastIndexOf(":");
  const dashIdx = trackName.lastIndexOf(" - ");
  const splitIdx = Math.max(colonIdx, dashIdx);
  let part =
    splitIdx !== -1
      ? trackName.slice(splitIdx + (splitIdx === dashIdx ? 3 : 1)).trim()
      : trackName.trim();

  // Strip trailing "(Live)" or "[Remastered]"
  part = part.replace(/\s*[\(\[](?:live|remaster|mono|stereo|bonus)[^\)\]]*[\)\]]\s*$/gi, "").trim();

  // Check Roman numeral prefix: "I. Prélude", "V. Gavottes I & II"
  let order = null;
  let label = null;
  const romanMatch = part.match(/^([IVX]{1,4})\.\s+(.+)$/);
  if (romanMatch && ROMAN_MAP[romanMatch[1]]) {
    order = ROMAN_MAP[romanMatch[1]];
    label = `${romanMatch[1]}.`;
    part = romanMatch[2].trim();
  } else {
    const numMatch = part.match(/^(\d{1,2})\.\s+(.+)$/);
    if (numMatch) {
      order = Number(numMatch[1]);
      label = ROMAN_LABELS[order - 1] || `${order}.`;
      part = numMatch[2].trim();
    }
  }

  if (!part || part.length < 2 || part.length > 140) return null;
  return { order, label, title: part };
}

async function fetchItunesMovements(work, composerName) {
  const composerLast = composerName.trim().split(/\s+/).pop() || "";
  const queryParts = [composerLast, work.title, work.catalog_display]
    .filter(Boolean)
    .join(" ");

  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(
    queryParts
  )}&media=music&entity=song&limit=60`;

  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) return [];
  const json = await res.json();
  const results = json.results || [];
  if (results.length === 0) return [];

  const workFilterRe = normalizeTrackWorkFilter(work);
  const byAlbum = new Map();

  for (const t of results) {
    if (!t.collectionId || !t.trackTimeMillis || !t.trackName) continue;
    const sec = Math.round(t.trackTimeMillis / 1000);
    if (sec < 15 || sec > 3600) continue;
    if (isUnwantedArrangement(t.trackName, t.collectionName || "", work)) continue;
    if (workFilterRe && !workFilterRe.test(t.trackName)) continue;

    const parsed = extractMovementFromTrack(t.trackName);
    if (!parsed) continue;

    const list = byAlbum.get(t.collectionId) || [];
    list.push({
      trackNumber: t.trackNumber || 0,
      discNumber: t.discNumber || 1,
      order: parsed.order,
      label: parsed.label,
      title: parsed.title,
      duration_seconds: sec,
      album: t.collectionName || "",
    });
    byAlbum.set(t.collectionId, list);
  }

  // Score candidate albums
  const targetCount = work.movements_count || null;
  const candidateAlbums = [];
  for (const [, tracks] of byAlbum.entries()) {
    tracks.sort(
      (a, b) =>
        a.discNumber - b.discNumber ||
        (a.order ?? a.trackNumber) - (b.order ?? b.trackNumber) ||
        a.trackNumber - b.trackNumber
    );
    // Deduplicate same movement order within an album
    const dedup = [];
    const seenOrders = new Set();
    for (const tr of tracks) {
      const key = tr.order ?? tr.title.toLowerCase();
      if (seenOrders.has(key)) continue;
      seenOrders.add(key);
      dedup.push(tr);
    }
    if (dedup.length < 2 && targetCount !== 1) continue;
    if (dedup.length > 24) continue;

    const hasRomanOrders = dedup.filter((d) => d.order != null).length;
    const exactCountBonus = targetCount && dedup.length === targetCount ? 50 : 0;
    const score = exactCountBonus + hasRomanOrders * 4 + dedup.length;
    candidateAlbums.push({ tracks: dedup, score });
  }

  if (candidateAlbums.length === 0) return [];
  candidateAlbums.sort((a, b) => b.score - a.score);

  const primary = candidateAlbums[0].tracks;
  // Take median duration across all candidate albums that have the exact same movement count
  const sameLengthAlbums = candidateAlbums
    .filter((a) => a.tracks.length === primary.length)
    .slice(0, 7);

  return primary.map((tr, idx) => {
    const durations = sameLengthAlbums
      .map((a) => a.tracks[idx]?.duration_seconds)
      .filter((n) => typeof n === "number" && n > 0)
      .sort((a, b) => a - b);
    const medianSec =
      durations.length > 0
        ? durations[Math.floor(durations.length / 2)]
        : tr.duration_seconds;

    const tempo = tr.title.split(/[—–(]/)[0].trim().slice(0, 60) || null;
    return {
      movement_number: idx + 1,
      label: tr.label || ROMAN_LABELS[idx] || `${idx + 1}.`,
      title: tr.title,
      tempo_marking: tempo,
      duration_seconds: medianSec,
    };
  });
}

async function fetchImslpMovements(imslpUrl) {
  if (!imslpUrl) return [];
  try {
    const u = new URL(imslpUrl);
    if (!u.hostname.includes("imslp.org")) return [];
    const rawPage = decodeURIComponent(
      u.pathname.replace(/^\/wiki\//i, "").replace(/_/g, " ")
    ).trim();
    if (!rawPage || rawPage.startsWith("Category:")) return [];

    const res = await fetch(
      `https://imslp.org/api.php?action=parse&page=${encodeURIComponent(
        rawPage
      )}&prop=wikitext&format=json`,
      { headers: { "User-Agent": UA } }
    );
    if (!res.ok) return [];
    const json = await res.json();
    const wt = json.parse?.wikitext?.["*"] || "";
    const block = wt.match(/^\|[ \t]*Movements\/Sections[ \t]*=([\s\S]*?)(?=^\||^\}\})/im);
    if (!block) return [];

    const out = [];
    for (const rawLine of block[1].split(/\r?\n/)) {
      const trimmed = rawLine.trim();
      const m = trimmed.match(/^(?:#+|\*+|\d+\.)\s+(.+)$/);
      if (!m) continue;
      const cleaned = m[1]
        .replace(/\[\[([^\]|]+\|)?([^\]]+)\]\]/g, "$2")
        .replace(/\{\{[^}]*\}\}/g, "")
        .replace(/<[^>]+>/g, "")
        .replace(/''+/g, "")
        .replace(/^(?:[IVXLCDM]+\.|\d+\.)\s*/, "")
        .replace(/\s+/g, " ")
        .trim();
      if (!cleaned || cleaned.length < 2 || cleaned.length > 140) continue;
      if (/^(?:movements?|sections?|act|part|book)\s*\d*$/i.test(cleaned)) continue;
      out.push({
        movement_number: out.length + 1,
        label: ROMAN_LABELS[out.length] || `${out.length + 1}.`,
        title: cleaned,
        tempo_marking: cleaned.split(/[—–:(]/)[0].trim().slice(0, 60) || null,
        duration_seconds: null,
      });
      if (out.length >= 24) break;
    }
    return out;
  } catch {
    return [];
  }
}

async function main() {
  loadDotEnvIfNeeded();
  const opts = parseArgs(process.argv.slice(2));

  const supabaseUrl =
    process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey =
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    (opts.dryRun ? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY : null);

  if (!supabaseUrl || !supabaseKey) {
    console.error(
      "Missing SUPABASE_URL / SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) in environment. Pass --dry-run to preview with publishable key."
    );
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false },
  });

  let query = supabase
    .from("works")
    .select(
      "id, title, catalog_display, genre, instrumentation, imslp_url, movements_count, duration_minutes, is_popular, composers(name)"
    );

  if (opts.workId) {
    query = query.eq("id", opts.workId);
  } else {
    if (opts.composer) {
      const { data: comps } = await supabase
        .from("composers")
        .select("id")
        .ilike("name", `%${opts.composer}%`);
      const ids = (comps || []).map((c) => c.id);
      if (ids.length === 0) {
        console.log(`No composer found matching "${opts.composer}".`);
        return;
      }
      query = query.in("composer_id", ids);
    }
    if (opts.popularOnly) {
      query = query.eq("is_popular", true);
    }
    query = query
      .order("is_popular", { ascending: false })
      .order("id", { ascending: true })
      .limit(opts.limit * 2);
  }

  const { data: works, error } = await query;
  if (error) {
    console.error("Failed to fetch works:", error.message);
    process.exit(1);
  }

  let processed = 0;
  let updated = 0;

  for (const work of works || []) {
    if (!opts.workId && processed >= opts.limit) break;

    const { data: existing } = await supabase
      .from("work_movements")
      .select("id, movement_number, title, duration_seconds")
      .eq("work_id", work.id)
      .order("movement_number", { ascending: true });

    const existingList = existing || [];
    const hasAllDurations =
      existingList.length > 0 &&
      existingList.every((m) => m.duration_seconds != null && m.duration_seconds > 0);

    if (hasAllDurations && !opts.force) {
      continue;
    }

    processed++;
    const composerName = work.composers?.name || "";
    console.log(
      `\n[${work.id}] ${composerName} — ${work.title}${
        work.catalog_display ? ` (${work.catalog_display})` : ""
      }`
    );

    const itunesMovs = await fetchItunesMovements(work, composerName);
    let finalMovs = itunesMovs;

    if (finalMovs.length === 0 && work.imslp_url) {
      finalMovs = await fetchImslpMovements(work.imslp_url);
    }

    if (finalMovs.length === 0) {
      console.log("  → No matching multi-movement recording found.");
      await new Promise((r) => setTimeout(r, 350));
      continue;
    }

    const totalSec = finalMovs.reduce((s, m) => s + (m.duration_seconds || 0), 0);
    for (const m of finalMovs) {
      console.log(
        `  ${m.label.padEnd(4)} ${m.title} — ${formatMMSS(m.duration_seconds)}`
      );
    }
    console.log(
      `  Total: ${finalMovs.length} movements (${formatMMSS(totalSec)} / ~${Math.max(
        1,
        Math.round(totalSec / 60)
      )} min)`
    );

    if (!opts.dryRun) {
      if (existingList.length > 0 && existingList.length === finalMovs.length && !opts.force) {
        // Fill missing durations on existing movements without losing custom titles
        for (let i = 0; i < existingList.length; i++) {
          if (!existingList[i].duration_seconds && finalMovs[i].duration_seconds) {
            await supabase
              .from("work_movements")
              .update({
                duration_seconds: finalMovs[i].duration_seconds,
                label: finalMovs[i].label,
              })
              .eq("id", existingList[i].id);
          }
        }
      } else {
        if (existingList.length > 0) {
          await supabase.from("work_movements").delete().eq("work_id", work.id);
        }
        const { error: insErr } = await supabase.from("work_movements").insert(
          finalMovs.map((m) => ({
            work_id: work.id,
            movement_number: m.movement_number,
            label: m.label,
            title: m.title,
            tempo_marking: m.tempo_marking,
            duration_seconds: m.duration_seconds,
          }))
        );
        if (insErr) {
          console.error("  ✗ Insert error:", insErr.message);
          continue;
        }
      }

      const workPatch = {
        movements_count: finalMovs.length,
        ...(totalSec > 0
          ? { duration_minutes: Math.max(1, Math.round(totalSec / 60)) }
          : {}),
      };
      await supabase.from("works").update(workPatch).eq("id", work.id);
      updated++;
      console.log("  ✓ Saved to Supabase.");
    }

    // Polite pause between iTunes API requests
    await new Promise((r) => setTimeout(r, 400));
  }

  console.log(
    `\nDone. Checked ${processed} work(s), updated ${updated}${
      opts.dryRun ? " (dry-run)" : ""
    }.`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
