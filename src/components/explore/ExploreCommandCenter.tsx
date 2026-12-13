"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  ChevronLeft,
  ChevronRight,
  Dices,
  Gauge,
  Globe2,
  Landmark,
  Mail,
  Network,
  Orbit,
  Pause,
  Waves,
  Play,
  Search,
  X,
} from "lucide-react";
import { HISTORY_EVENTS, HISTORY_KIND_META, periodAt, type HistoryEvent } from "@/lib/explore/history";
import { shortPlace } from "@/lib/explore/places";
import {
  YEAR_CEIL,
  YEAR_FLOOR,
  clampYear,
  formatYearDate,
  isAlive,
  type ExploreData,
  type ExploreMoment,
} from "@/lib/explore/types";
import { indexJourneys, indexMoments, placeAt } from "@/lib/explore/living";
import { FollowFeed } from "./FollowFeed";
import { TimeRiver } from "./TimeRiver";
import { InfluenceWeb } from "./InfluenceWeb";
import { OrbitRing } from "./OrbitRing";
import { StreamsFlow } from "./StreamsFlow";
import { IntelPanel, type PanelTab } from "./IntelPanel";

const AtlasMap = dynamic(() => import("./AtlasMap").then((m) => m.AtlasMap), {
  ssr: false,
  loading: () => (
    <div className="grid h-full w-full place-items-center bg-[#100e0c]">
      <span className="font-mono text-[10px] uppercase tracking-[0.3em] text-[#d4af6a]/70">Charting the continent…</span>
    </div>
  ),
});

type Stage = "atlas" | "orbit" | "web" | "streams";
const STAGES: Stage[] = ["atlas", "orbit", "web", "streams"];
/** Playback speed is a continuous slider on a log scale (0–100 → min…max years per second). */
const SPEED_RANGE = { min: 1, max: 40 } as const;
const FOLLOW_SPEED_RANGE = { min: 1 / 24, max: 2 } as const;
const posToSpeed = (pos: number, r: { min: number; max: number }) => r.min * Math.pow(r.max / r.min, pos / 100);
const speedToPos = (v: number, r: { min: number; max: number }) => (100 * Math.log(v / r.min)) / Math.log(r.max / r.min);
function speedLabel(v: number) {
  if (v < 1) {
    const months = v * 12;
    const m = months < 1 ? Math.round(months * 4) / 4 : Math.round(months * 2) / 2;
    if (months < 0.9) return `${Math.max(1, Math.round(months * 4.35))} weeks / sec`;
    return `${m} month${m === 1 ? "" : "s"} / sec`;
  }
  const y = v < 10 ? Math.round(v * 2) / 2 : Math.round(v);
  return `${y} year${y === 1 ? "" : "s"} / sec`;
}
/** Follow mode runs on a human clock: a month, a season or a year per second. */
/** Presets the Follow feed's speed pill steps through. */
const FOLLOW_PRESETS = [1 / 12, 0.25, 1] as const;
/** How long playback lingers on each kind of moment (ms). */
const DWELL: Record<ExploreMoment["kind"], number> = { post: 2600, letter: 6500, milestone: 2400 };
const DEFAULT_YEAR = 1830;
const BOOT_FROM = 1600;

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function shortestPath(relations: ExploreData["relations"], from: number, to: number): number[] {
  const adj = new Map<number, number[]>();
  for (const r of relations) {
    (adj.get(r.s) ?? adj.set(r.s, []).get(r.s)!).push(r.t);
    (adj.get(r.t) ?? adj.set(r.t, []).get(r.t)!).push(r.s);
  }
  const prev = new Map<number, number>([[from, from]]);
  const q = [from];
  while (q.length) {
    const n = q.shift()!;
    if (n === to) break;
    for (const m of adj.get(n) ?? []) {
      if (!prev.has(m)) {
        prev.set(m, n);
        q.push(m);
      }
    }
  }
  if (!prev.has(to)) return [from];
  const path = [to];
  while (path[0] !== from) path.unshift(prev.get(path[0])!);
  return path;
}

export function ExploreCommandCenter({ data }: { data: ExploreData }) {
  const { composers, relations, venues, works, outputByYear } = data;
  const byId = useMemo(() => new Map(composers.map((c) => [c.id, c])), [composers]);
  const bySlug = useMemo(() => new Map(composers.map((c) => [c.slug, c])), [composers]);

  // ── Time engine ───────────────────────────────────────────────────────────
  const [year, setYearRaw] = useState<number>(DEFAULT_YEAR);
  const [playing, setPlaying] = useState(false);
  const [speedPos, setSpeedPos] = useState(() => speedToPos(8, SPEED_RANGE));
  const tweenRef = useRef<number | null>(null);
  const [tweening, setTweening] = useState(false);
  const yearRef = useRef(year);
  yearRef.current = year;

  // ── Living composers (journeys + moments) ──────────────────────────────────
  const journeysBy = useMemo(() => indexJourneys(data.journeys), [data.journeys]);
  const momentsBy = useMemo(() => indexMoments(data.moments), [data.moments]);
  const followable = useMemo(
    () =>
      [...momentsBy.entries()]
        .map(([id, ms]) => ({ c: byId.get(id)!, moments: ms.length }))
        .filter((f) => f.c)
        .sort((a, b) => a.c.birth - b.c.birth),
    [momentsBy, byId]
  );
  const [followId, setFollowId] = useState<number | null>(null);
  const [followSpeedPos, setFollowSpeedPos] = useState(() => speedToPos(0.25, FOLLOW_SPEED_RANGE));
  const [activeMoment, setActiveMoment] = useState<ExploreMoment | null>(null);
  const followIdRef = useRef<number | null>(null);
  followIdRef.current = followId;
  const holdRef = useRef(0);
  const speed = followId != null ? posToSpeed(followSpeedPos, FOLLOW_SPEED_RANGE) : posToSpeed(speedPos, SPEED_RANGE);
  const speedRef = useRef<number>(speed);
  speedRef.current = speed;
  /** End of a followed life: the last dated stay or moment. */
  const lifeEnd = useCallback(
    (id: number) => {
      const c = byId.get(id);
      const js = journeysBy.get(id);
      const ms = momentsBy.get(id);
      const ends = [...(js ?? []).map((j) => j.e ?? j.s), ...(ms ?? []).map((m) => m.t)];
      return ends.length ? Math.max(...ends) : (c?.death ?? YEAR_CEIL) + 0.99;
    },
    [byId, journeysBy, momentsBy]
  );
  const followRef = useRef<{ moments: ExploreMoment[]; end: number } | null>(null);
  followRef.current = followId != null ? { moments: momentsBy.get(followId) ?? [], end: lifeEnd(followId) } : null;

  const stopTween = () => {
    if (tweenRef.current) cancelAnimationFrame(tweenRef.current);
    tweenRef.current = null;
    setTweening(false);
  };
  const setYear = useCallback((y: number) => {
    stopTween();
    setYearRaw(clampYear(y));
  }, []);

  const travelTo = useCallback((target: number, ms = 1100) => {
    stopTween();
    setPlaying(false);
    const from = yearRef.current;
    const to = clampYear(target);
    if (Math.abs(to - from) < 0.5 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setYearRaw(to);
      return;
    }
    const dur = Math.min(1800, ms + Math.abs(to - from) * 2);
    const t0 = performance.now();
    setTweening(true);
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / dur);
      setYearRaw(from + (to - from) * easeInOut(k));
      if (k < 1) tweenRef.current = requestAnimationFrame(step);
      else {
        tweenRef.current = null;
        setTweening(false);
      }
    };
    tweenRef.current = requestAnimationFrame(step);
  }, []);

  useEffect(() => {
    if (!playing) return;
    stopTween();
    let raf = 0;
    let last = performance.now();
    const tick = (t: number) => {
      const dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      // Linger on a moment so it can be read.
      if (t < holdRef.current) {
        raf = requestAnimationFrame(tick);
        return;
      }
      const cur = yearRef.current;
      let next = cur + dt * speedRef.current;
      const f = followRef.current;
      if (f) {
        const m = f.moments.find((x) => x.t > cur && x.t <= next);
        if (m) {
          next = m.t;
          holdRef.current = t + DWELL[m.kind];
          setActiveMoment(m);
        }
        if (next >= f.end) {
          setYearRaw(f.end);
          setPlaying(false);
          return;
        }
      }
      if (next >= YEAR_CEIL) {
        setYearRaw(YEAR_CEIL);
        setPlaying(false);
        return;
      }
      setYearRaw(next);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  // Scrubbing by hand while following: surface the latest moment you swept past.
  const prevYearRef = useRef(year);
  useEffect(() => {
    const prev = prevYearRef.current;
    prevYearRef.current = year;
    if (playing || followId == null || year <= prev) return;
    const ms = momentsBy.get(followId) ?? [];
    let hit: ExploreMoment | null = null;
    for (const m of ms) if (m.t > prev && m.t <= year) hit = m;
    if (hit) setActiveMoment(hit);
  }, [year, playing, followId, momentsBy]);

  // A moment stays on screen a little longer than playback lingers on it.
  useEffect(() => {
    if (!activeMoment) return;
    const id = window.setTimeout(() => setActiveMoment((m) => (m === activeMoment ? null : m)), DWELL[activeMoment.kind] + 2600);
    return () => window.clearTimeout(id);
  }, [activeMoment]);

  const yearInt = Math.round(year);

  // ── Selection & lenses ────────────────────────────────────────────────────
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [hoveredId, setHoveredId] = useState<number | null>(null);
  const [pathIds, setPathIds] = useState<number[] | null>(null);
  const [stage, setStage] = useState<Stage>("atlas");
  const [showHistory, setShowHistory] = useState(true);
  const [tab, setTab] = useState<PanelTab>("dispatch");

  const select = useCallback(
    (id: number | null, opts: { travel?: boolean } = {}) => {
      if (id !== followIdRef.current && followIdRef.current != null) {
        setFollowId(null);
        setActiveMoment(null);
      }
      setSelectedId(id);
      setPathIds(null);
      if (id == null) {
        setTab("dispatch");
        return;
      }
      setTab("dossier");
      const c = byId.get(id);
      // If they aren't alive "now", travel to the heart of their life.
      if (c && (opts.travel ?? true) && !isAlive(c, yearRef.current)) {
        const end = c.death ?? YEAR_CEIL;
        travelTo(Math.round(c.birth + Math.min(40, (end - c.birth) * 0.6)));
      }
    },
    [byId, travelTo]
  );

  const startFollow = useCallback(
    (id: number) => {
      const c = byId.get(id);
      if (!c) return;
      stopTween();
      setSelectedId(id);
      setPathIds(null);
      setTab("dossier");
      setStage("atlas");
      setFollowId(id);
      setActiveMoment(null);
      const start = journeysBy.get(id)?.[0]?.s ?? c.birth;
      const end = lifeEnd(id);
      const cur = yearRef.current;
      setYearRaw(cur >= start && cur < end - 0.01 ? cur : start);
      holdRef.current = performance.now() + 1400; // let the camera arrive first
      setPlaying(true);
    },
    [byId, journeysBy, lifeEnd]
  );

  const stopFollow = useCallback(() => {
    setFollowId(null);
    setActiveMoment(null);
    setPlaying(false);
  }, []);

  const pickEvent = useCallback(
    (e: HistoryEvent) => {
      travelTo(e.year);
      setTab("dispatch");
    },
    [travelTo]
  );

  const tracePath = useCallback(
    (from: number, to: number) => {
      const p = shortestPath(relations, from, to);
      setPathIds(p);
      if (p.length > 1) setStage("web");
    },
    [relations]
  );

  const surprise = useCallback(() => {
    // Lean toward the lesser-known: sample from the less-catalogued half.
    const pool = [...composers].sort((a, b) => a.works - b.works).slice(0, Math.ceil(composers.length * 0.6));
    const c = pool[Math.floor(Math.random() * pool.length)];
    if (!c) return;
    setSelectedId(c.id);
    setPathIds(null);
    setTab("dossier");
    setStage("atlas");
    const end = c.death ?? YEAR_CEIL;
    travelTo(Math.round(c.birth + Math.min(35, (end - c.birth) * 0.5)));
  }, [composers, travelTo]);

  // ── URL state (shareable moments) & boot sequence ─────────────────────────
  const booted = useRef(false);
  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    const q = new URLSearchParams(window.location.search);
    const qYear = Number(q.get("year"));
    const qc = q.get("c");
    const qView = q.get("view");
    if (qView === "web" || qView === "orbit" || qView === "streams") setStage(qView);
    if (qc && bySlug.get(qc)) {
      setSelectedId(bySlug.get(qc)!.id);
      setTab("dossier");
    }
    if (qYear >= YEAR_FLOOR && qYear <= YEAR_CEIL) {
      setYearRaw(qYear);
      return;
    }
    // Boot: sweep the playhead through two centuries on arrival.
    setYearRaw(BOOT_FROM);
    const id = window.setTimeout(() => travelTo(DEFAULT_YEAR, 1700), 350);
    return () => window.clearTimeout(id);
  }, [bySlug, travelTo]);

  useEffect(() => {
    if (playing || tweening) return;
    const t = window.setTimeout(() => {
      const q = new URLSearchParams(window.location.search);
      q.set("year", String(yearInt));
      const sel = selectedId != null ? byId.get(selectedId) : null;
      if (sel) q.set("c", sel.slug);
      else q.delete("c");
      if (stage !== "atlas") q.set("view", stage);
      else q.delete("view");
      window.history.replaceState(window.history.state, "", `${window.location.pathname}?${q.toString()}`);
    }, 400);
    return () => window.clearTimeout(t);
  }, [yearInt, selectedId, stage, playing, tweening, byId]);

  // ── Command bar search ────────────────────────────────────────────────────
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const out: Array<
      | { kind: "year"; year: number; label: string }
      | { kind: "composer"; id: number; label: string; sub: string; hex: string }
      | { kind: "event"; e: HistoryEvent; label: string; sub: string; hex: string }
    > = [];
    if (/^\d{3,4}$/.test(q)) {
      const y = Number(q);
      if (y >= YEAR_FLOOR && y <= YEAR_CEIL) out.push({ kind: "year", year: y, label: `Travel to ${y}` });
    }
    const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const nq = norm(q);
    const cs = composers
      .filter(
        (c) =>
          norm(c.name).includes(nq) ||
          (c.place && (norm(c.place).includes(nq) || norm(shortPlace(c.place) ?? "").includes(nq))) ||
          norm(c.nationality).includes(nq)
      )
      .sort((a, b) => Number(norm(b.name).startsWith(nq)) - Number(norm(a.name).startsWith(nq)) || b.works - a.works)
      .slice(0, 7);
    for (const c of cs) {
      out.push({ kind: "composer", id: c.id, label: c.name, sub: `${c.birth}–${c.death ?? ""} · ${shortPlace(c.place) ?? c.nationality}`, hex: c.hex });
    }
    const es = HISTORY_EVENTS.filter((e) => norm(e.title).includes(nq) || (e.place && norm(e.place).includes(nq))).slice(0, 4);
    for (const e of es) {
      out.push({ kind: "event", e, label: e.title, sub: `${e.year}${e.end ? `–${e.end}` : ""} · ${e.place ?? ""}`, hex: HISTORY_KIND_META[e.kind].hex });
    }
    return out;
  }, [query, composers]);

  const runResult = (i: number) => {
    const r = results[i];
    if (!r) return;
    if (r.kind === "year") travelTo(r.year);
    else if (r.kind === "composer") select(r.id);
    else pickEvent(r.e);
    setQuery("");
    setSearchOpen(false);
    searchRef.current?.blur();
  };

  // ── Keyboard (only while the command center is on screen) ─────────────────
  const centerRef = useRef<HTMLElement>(null);
  const centerVisible = useRef(true);
  useEffect(() => {
    const el = centerRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => (centerVisible.current = e.intersectionRatio > 0.35), {
      threshold: [0, 0.35, 0.6, 1],
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
      if (typing || e.metaKey || e.ctrlKey || !centerVisible.current) return;
      const ae = document.activeElement as HTMLElement | null;
      const onControl = !!ae && ae !== document.body && /^(BUTTON|A)$/.test(ae.tagName);
      if (e.key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === " ") {
        if (onControl) return; // let Space press the focused button
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        if (e.altKey) return;
        e.preventDefault();
        setPlaying(false);
        setYear(Math.round(yearRef.current) + (e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 10 : 1));
      } else if (e.key === "Escape") {
        if (followIdRef.current != null) stopFollow();
        else select(null);
      } else if (e.key.toLowerCase() === "h") {
        setShowHistory((s) => !s);
      } else if (e.key.toLowerCase() === "n") {
        setStage((s) => STAGES[(STAGES.indexOf(s) + 1) % STAGES.length]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [select, setYear, stopFollow]);

  // ── Derived HUD numbers ───────────────────────────────────────────────────
  const period = periodAt(yearInt);
  const aliveCount = useMemo(() => composers.filter((c) => isAlive(c, yearInt)).length, [composers, yearInt]);
  const decadeWorks = useMemo(() => {
    const d0 = Math.floor(yearInt / 10) * 10;
    return outputByYear.reduce((s, [y, n]) => (y >= d0 && y < d0 + 10 ? s + n : s), 0);
  }, [outputByYear, yearInt]);
  const activeSpans = useMemo(
    () => (showHistory ? HISTORY_EVENTS.filter((e) => e.end != null && e.end - e.year >= 2 && yearInt >= e.year && yearInt <= e.end) : []),
    [yearInt, showHistory]
  );

  const selected = selectedId != null ? byId.get(selectedId) ?? null : null;
  const followed = followId != null ? byId.get(followId) ?? null : null;
  const followPlace = useMemo(
    () => (followId != null ? placeAt(journeysBy.get(followId), year) : null),
    [followId, journeysBy, year]
  );
  // The feed only needs to refresh about weekly in story time.
  const feedT = Math.floor(year * 52) / 52 + 1 / 104;
  const followMap = useMemo(
    () => (followId != null && followPlace ? { id: followId, t: year, at: followPlace.at, moment: activeMoment } : null),
    [followId, followPlace, year, activeMoment]
  );
  const onHover = useCallback((id: number | null) => setHoveredId(id), []);
  // A stray click on empty map shouldn't end Follow mode (Esc or Stop does).
  const onSelectFromStage = useCallback(
    (id: number | null) => {
      if (id == null && followIdRef.current != null) return;
      select(id, { travel: false });
    },
    [select]
  );
  const onSelectWithTravel = useCallback((id: number | null) => select(id), [select]);
  const onScrub = useCallback((y: number) => {
    setPlaying(false);
    setYear(y);
  }, [setYear]);
  const onJump = useCallback((y: number) => travelTo(y), [travelTo]);
  const clearPath = useCallback(() => setPathIds(null), []);

  return (
    <section
      ref={centerRef}
      data-explore-center
      className="relative mx-auto w-full max-w-[1800px] px-2 pt-3 sm:px-4"
      aria-label="Explore command center"
    >
      <div className="relative overflow-hidden rounded-[22px] border border-[#d4af6a]/15 bg-[#0b0a09] text-stone-200 shadow-[0_40px_120px_-40px_rgba(0,0,0,0.8)]">
        <div className="pointer-events-none absolute inset-0 opus-grain opacity-[0.05]" />

        <h1 className="sr-only">The atlas of music history</h1>

        {/* ── Stage + intel panel ─────────────────────────────────────── */}
        <div className="relative grid lg:h-[max(460px,calc(100svh-360px))] lg:grid-cols-[minmax(0,1fr)_380px] lg:grid-rows-[minmax(0,1fr)]">
          <div className="relative h-[52svh] min-h-[340px] lg:h-full lg:min-h-0">
            <div className={`absolute inset-0 isolate transition-opacity duration-500 ${stage === "atlas" ? "opacity-100" : "pointer-events-none opacity-0"}`} aria-hidden={stage !== "atlas"}>
              <AtlasMap
                composers={composers}
                relations={relations}
                venues={venues}
                year={yearInt}
                selectedId={selectedId}
                hoveredId={hoveredId}
                pathIds={pathIds}
                showHistory={showHistory}
                journeysBy={journeysBy}
                timeF={year}
                follow={followMap}
                onSelect={onSelectFromStage}
                onHover={onHover}
                onEventPick={pickEvent}
              />
            </div>
            <div className={`absolute inset-0 transition-opacity duration-500 ${stage === "orbit" ? "opacity-100" : "pointer-events-none opacity-0"}`} aria-hidden={stage !== "orbit"}>
              {stage === "orbit" && (
                <OrbitRing
                  composers={composers}
                  relations={relations}
                  year={yearInt}
                  selectedId={selectedId}
                  hoveredId={hoveredId}
                  pathIds={pathIds}
                  onSelect={onSelectWithTravel}
                  onHover={onHover}
                />
              )}
            </div>
            <div className={`absolute inset-0 transition-opacity duration-500 ${stage === "streams" ? "opacity-100" : "pointer-events-none opacity-0"}`} aria-hidden={stage !== "streams"}>
              {stage === "streams" && (
                <StreamsFlow flows={data.flows} composers={composers} totalWorks={data.totalWorks} year={yearInt} selected={selected} />
              )}
            </div>
            <div className={`absolute inset-0 transition-opacity duration-500 ${stage === "web" ? "opacity-100" : "pointer-events-none opacity-0"}`} aria-hidden={stage !== "web"}>
              {stage === "web" && (
                <InfluenceWeb
                  composers={composers}
                  relations={relations}
                  year={yearInt}
                  selectedId={selectedId}
                  hoveredId={hoveredId}
                  pathIds={pathIds}
                  onSelect={onSelectWithTravel}
                  onHover={onHover}
                />
              )}
            </div>

            {/* ── Floating command bar over the stage ── */}
            <div className="pointer-events-none absolute left-3 right-14 top-3 z-20 flex flex-col items-start gap-2 sm:left-4 sm:right-auto sm:top-4 sm:flex-row sm:items-center">
          {/* search */}
            <div className="pointer-events-auto relative w-full min-w-0 sm:w-80 sm:flex-none">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-500" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIdx(0);
                  setSearchOpen(true);
                }}
                onFocus={() => setSearchOpen(true)}
                onBlur={() => window.setTimeout(() => setSearchOpen(false), 120)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setActiveIdx((i) => Math.min(results.length - 1, i + 1));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setActiveIdx((i) => Math.max(0, i - 1));
                  } else if (e.key === "Enter") {
                    e.preventDefault();
                    runResult(activeIdx);
                  } else if (e.key === "Escape") {
                    setQuery("");
                    searchRef.current?.blur();
                  }
                }}
                placeholder="Composer, city, event, year…"
                aria-label="Search the atlas"
                className="h-9 w-full rounded-xl border border-white/10 bg-[#0b0a09]/75 pl-9 pr-3 text-[13px] sm:pr-10 text-stone-100 shadow-[0_8px_30px_-12px_rgba(0,0,0,0.9)] backdrop-blur-md placeholder:text-stone-500 transition focus:border-[#d4af6a]/50 focus:bg-[#0b0a09]/90 focus:outline-none"
              />
              <kbd className="pointer-events-none absolute right-2.5 hidden sm:block top-1/2 -translate-y-1/2 rounded border border-white/10 px-1.5 font-mono text-[10px] text-stone-500">/</kbd>
              {searchOpen && results.length > 0 && (
                <ul className="absolute left-0 right-0 top-full z-30 mt-1.5 overflow-hidden rounded-xl border border-[#d4af6a]/20 bg-[#0e0d0b]/98 py-1 shadow-[0_20px_50px_-15px_rgba(0,0,0,0.9)] backdrop-blur">
                  {results.map((r, i) => (
                    <li key={`${r.kind}-${i}`}>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => runResult(i)}
                        onMouseEnter={() => setActiveIdx(i)}
                        className={`flex w-full items-center gap-3 px-3 py-2 text-left ${i === activeIdx ? "bg-[#d4af6a]/10" : ""}`}
                      >
                        {r.kind === "year" ? (
                          <span className="font-mono text-[12px] text-[#f0d49a]">⟶ {r.label}</span>
                        ) : (
                          <>
                            <span className={`h-2 w-2 shrink-0 ${r.kind === "event" ? "rotate-45" : "rounded-full"}`} style={{ background: r.hex }} />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[13px] text-stone-100">{r.label}</span>
                              <span className="block truncate font-mono text-[10px] text-stone-500">{r.sub}</span>
                            </span>
                          </>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
  
                {/* view + layers: quiet icon row */}
              <div className="pointer-events-auto flex h-9 shrink-0 items-center gap-0.5 rounded-xl border border-white/10 bg-[#0b0a09]/75 p-0.5 shadow-[0_8px_30px_-12px_rgba(0,0,0,0.9)] backdrop-blur-md">
                {(
                  [
                    { id: "atlas", label: "Atlas", icon: Globe2 },
                    { id: "orbit", label: "Orbit", icon: Orbit },
                    { id: "web", label: "Influence web", icon: Network },
                    { id: "streams", label: "Streams", icon: Waves },
                  ] as const
                ).map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={stage === id}
                    aria-label={label}
                    onClick={() => setStage(id)}
                    title={`${label} (N)`}
                    className={`grid h-8 w-8 place-items-center rounded-[10px] transition ${
                      stage === id ? "bg-[#d4af6a]/15 text-[#f0d49a]" : "text-stone-500 hover:text-stone-200"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </button>
                ))}
                <span className="mx-0.5 hidden h-4 w-px bg-white/10 sm:block" />
                <button
                  type="button"
                  onClick={() => setShowHistory((s) => !s)}
                  aria-pressed={showHistory}
                  aria-label="World history layer"
                  title="World history layer (H)"
                  className={`grid h-8 w-8 place-items-center rounded-[10px] transition ${
                    showHistory ? "bg-[#d4af6a]/15 text-[#f0d49a]" : "text-stone-500 hover:text-stone-200"
                  }`}
                >
                  <Landmark className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={surprise}
                  aria-label="Surprise me"
                  title="Surprise me: meet a lesser-known composer"
                  className="grid h-8 w-8 place-items-center rounded-[10px] text-stone-500 transition hover:text-[#f0d49a]"
                >
                  <Dices className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* letter, unfolded on the stage while Follow mode lingers on it */}
            {followed && activeMoment?.kind === "letter" && stage === "atlas" && (
              <div key={activeMoment.id} className="opus-letter-in pointer-events-none absolute bottom-24 left-4 z-10 w-[min(440px,calc(100%-2rem))] sm:bottom-8">
                <div className="rounded-2xl border border-[#d4af6a]/30 bg-[#f1e6cf] px-5 py-4 text-[#2b2118] shadow-[0_30px_80px_-20px_rgba(0,0,0,0.9)]">
                  <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-[#7a5c33]">
                    <Mail className="h-3 w-3" /> {followed.short} to {activeMoment.to}
                    <span className="ml-auto normal-case tracking-normal">
                      {activeMoment.place ? `${activeMoment.place}, ` : ""}
                      {formatYearDate(activeMoment.t, activeMoment.precision)}
                    </span>
                  </div>
                  <p className="mt-2.5 font-serif text-[16px] italic leading-relaxed">&ldquo;{activeMoment.body}&rdquo;</p>
                  {activeMoment.source && <p className="mt-2 text-[10px] leading-snug text-[#7a5c33]/80">{activeMoment.source}</p>}
                </div>
              </div>
            )}

            {/* big year readout */}
            <div className={`pointer-events-none absolute bottom-9 right-4 text-right transition-opacity duration-500 sm:bottom-8 sm:right-5 ${stage !== "atlas" ? "opacity-0" : ""}`}>
              <div className="font-serif text-5xl leading-none text-[#f3efe6]/90 tabular-nums [text-shadow:0_2px_24px_rgba(0,0,0,0.85)] sm:text-7xl">
                {followed ? Math.floor(year) : yearInt}
              </div>
              {followed && <div className="mt-1 font-mono text-[11px] text-[#f0d49a]/80">{formatYearDate(year)}</div>}
              <div className="mt-1.5 font-mono text-[10px] uppercase tracking-[0.24em]" style={{ color: period.hex === "#78716c" ? "#a8a092" : period.hex }}>
                {period.name}
                {activeSpans[0] ? <span className="text-stone-500"> · {activeSpans[0].title}</span> : null}
              </div>
            </div>
          </div>

          <aside className="relative flex min-h-0 flex-col overflow-hidden border-t border-white/5 bg-[#0f0e0c]/95 lg:border-l lg:border-t-0 max-lg:h-[62svh]">
            {followed ? (
              <FollowFeed
                composer={followed}
                t={feedT}
                moments={momentsBy.get(followed.id) ?? []}
                place={followPlace}
                activeId={activeMoment?.id ?? null}
                playing={playing}
                speedLabel={speedLabel(speed)}
                onTogglePlay={() => {
                  if (!playing && yearRef.current >= lifeEnd(followed.id) - 0.01) setYearRaw(journeysBy.get(followed.id)?.[0]?.s ?? followed.birth);
                  setPlaying((p) => !p);
                }}
                onSpeed={() => {
                  const next = FOLLOW_PRESETS.find((p) => p > speed * 1.05) ?? FOLLOW_PRESETS[0];
                  setFollowSpeedPos(speedToPos(next, FOLLOW_SPEED_RANGE));
                }}
                onStop={stopFollow}
                onJump={(t) => {
                  setPlaying(false);
                  setYear(t);
                }}
              />
            ) : (
            <IntelPanel
              tab={tab}
              onTab={setTab}
              year={yearInt}
              composers={composers}
              relations={relations}
              works={works}
              showHistory={showHistory}
              selected={selected}
              pathIds={pathIds}
              onSelect={onSelectWithTravel}
              onHover={onHover}
              onJump={onJump}
              onEventPick={pickEvent}
              onTracePath={tracePath}
              onClearPath={clearPath}
              followable={followable}
              onFollow={startFollow}
            />
            )}
          </aside>
        </div>

        {/* ── Transport ───────────────────────────────────────────────── */}
        <div className="relative flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-white/5 px-4 py-2.5 sm:px-5">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setYear(Math.round(year) - 10)}
              className="grid h-8 w-8 place-items-center rounded-lg text-stone-400 transition hover:bg-white/5 hover:text-stone-100"
              aria-label="Back ten years"
              title="Back 10 years (Shift+←)"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (!playing && yearRef.current >= YEAR_CEIL - 1) setYearRaw(1450);
                setPlaying((p) => !p);
              }}
              className="grid h-9 w-9 place-items-center rounded-full bg-[#d4af6a] text-[#14110c] shadow-[0_6px_18px_-6px_rgba(0,0,0,0.9)] transition hover:bg-[#e2c28a]"
              aria-label={playing ? "Pause" : "Play through time"}
              title="Play / pause (Space)"
            >
              {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-[1px]" />}
            </button>
            <button
              type="button"
              onClick={() => setYear(Math.round(year) + 10)}
              className="grid h-8 w-8 place-items-center rounded-lg text-stone-400 transition hover:bg-white/5 hover:text-stone-100"
              aria-label="Forward ten years"
              title="Forward 10 years (Shift+→)"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <label
              className="group ml-2 flex h-8 items-center gap-2 rounded-lg border border-white/10 px-2.5 transition hover:border-[#d4af6a]/35"
              title="Playback speed: how much history passes each second"
            >
              <Gauge className="h-3.5 w-3.5 shrink-0 text-[#d4af6a]/80" />
              <input
                type="range"
                min={0}
                max={100}
                step={0.5}
                value={followId != null ? followSpeedPos : speedPos}
                onChange={(e) => (followId != null ? setFollowSpeedPos : setSpeedPos)(Number(e.target.value))}
                aria-label="Playback speed"
                aria-valuetext={speedLabel(speed)}
                className="opus-range w-16 sm:w-28"
                style={{ ["--fill" as string]: `${followId != null ? followSpeedPos : speedPos}%` }}
              />
              <span className="whitespace-nowrap sm:w-[92px] font-mono text-[10px] tabular-nums text-stone-400 group-hover:text-stone-200">{speedLabel(speed)}</span>
            </label>
          </div>

          <dl className="flex flex-wrap items-center gap-x-5 gap-y-1 font-mono text-[10px] uppercase tracking-[0.16em] text-stone-500">
            <div className="flex items-baseline gap-1.5">
              <dt>Alive</dt>
              <dd className="text-[13px] text-stone-100 tabular-nums">{aliveCount}</dd>
            </div>
            <div className="flex items-baseline gap-1.5">
              <dt>Works this decade</dt>
              <dd className="text-[13px] text-stone-100 tabular-nums">{decadeWorks}</dd>
            </div>
            {activeSpans.slice(0, 2).map((e) => (
              <div key={e.id} className="flex items-center gap-1.5 normal-case tracking-normal">
                <span className="h-1.5 w-1.5 rotate-45" style={{ background: HISTORY_KIND_META[e.kind].hex }} />
                <span className="text-[11px] text-stone-300">{e.title}</span>
              </div>
            ))}
          </dl>

          <div className="ml-auto hidden items-center gap-3 font-mono text-[10px] text-stone-600 xl:flex">
            <span><kbd className="text-stone-400">Space</kbd> play</span>
            <span><kbd className="text-stone-400">← →</kbd> year</span>
            <span><kbd className="text-stone-400">N</kbd> view</span>
            <span><kbd className="text-stone-400">H</kbd> history</span>
            {selected && (
              <button type="button" onClick={() => select(null)} className="flex items-center gap-1 text-stone-500 hover:text-stone-300">
                <X className="h-3 w-3" /> <kbd className="text-stone-400">Esc</kbd> clear
              </button>
            )}
          </div>
        </div>

        {/* ── River of time ───────────────────────────────────────────── */}
        <div className="relative h-[190px] border-t border-white/5 bg-[#0d0c0a] px-1 pb-1 xl:h-[200px]">
          <TimeRiver
            composers={composers}
            outputByYear={outputByYear}
            year={year}
            selectedId={selectedId}
            hoveredId={hoveredId}
            pathIds={pathIds}
            showHistory={showHistory}
            onScrub={onScrub}
            onSelect={onSelectFromStage}
            onHover={onHover}
            onEventPick={pickEvent}
          />
        </div>
      </div>
    </section>
  );
}
