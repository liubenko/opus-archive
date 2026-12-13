"use client";

import Link from "next/link";
import { memo, useMemo, useState } from "react";
import {
  ArrowUpRight,
  Dices,
  MapPin,
  Route,
  X,
} from "lucide-react";
import {
  CULTURE_FIELD_META,
  CULTURE_FIGURES,
  HISTORY_EVENTS,
  HISTORY_KIND_META,
  type CultureField,
  type HistoryEvent,
} from "@/lib/explore/history";
import { distanceKm, shortPlace } from "@/lib/explore/places";
import {
  isAlive,
  relationMeta,
  type ExploreComposer,
  type ExploreRelation,
  type ExploreWork,
} from "@/lib/explore/types";

export type PanelTab = "dispatch" | "dossier";

interface IntelPanelProps {
  tab: PanelTab;
  onTab: (t: PanelTab) => void;
  year: number;
  composers: ExploreComposer[];
  relations: ExploreRelation[];
  works: ExploreWork[];
  showHistory: boolean;
  selected: ExploreComposer | null;
  pathIds: number[] | null;
  onSelect: (id: number | null) => void;
  onHover: (id: number | null) => void;
  onJump: (year: number) => void;
  onEventPick: (e: HistoryEvent) => void;
  onTracePath: (fromId: number, toId: number) => void;
  onClearPath: () => void;
  /** Composers with a curated itinerary and feed, and how many moments each has. */
  followable: Array<{ c: ExploreComposer; moments: number }>;
  onFollow: (id: number) => void;
}

function Portrait({ c, size = 36, ring = false }: { c: ExploreComposer; size?: number; ring?: boolean }) {
  const [err, setErr] = useState(false);
  const initials = c.name
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0])
    .slice(0, 2)
    .join("");
  return (
    <span
      className="relative grid shrink-0 place-items-center overflow-hidden rounded-full bg-[#1b1814] font-serif text-[#e4d8c2]"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.34,
        boxShadow: ring ? `0 0 0 2px #0f0e0c, 0 0 0 3.5px ${c.hex}` : `inset 0 0 0 1px ${c.hex}66`,
      }}
    >
      {c.avatar && !err ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={c.avatar}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setErr(true)}
          className="h-full w-full object-cover object-top grayscale-[35%] sepia-[15%]"
        />
      ) : (
        initials
      )}
    </span>
  );
}

function SectionLabel({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="mb-2.5 flex items-center justify-between gap-3">
      <h3 className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#d4af6a]/80">{children}</h3>
      {right}
    </div>
  );
}

function relTime(delta: number) {
  if (delta === 0) return "this year";
  const n = Math.abs(delta);
  return delta < 0 ? `${n} yr${n > 1 ? "s" : ""} ago` : `in ${n} yr${n > 1 ? "s" : ""}`;
}

// ── Dispatch: what is happening in the world this year ──────────────────────
function Dispatch({
  year,
  composers,
  works,
  showHistory,
  onSelect,
  onHover,
  onJump,
  onEventPick,
  followable,
  onFollow,
}: Pick<
  IntelPanelProps,
  "year" | "composers" | "works" | "showHistory" | "onSelect" | "onHover" | "onJump" | "onEventPick" | "followable" | "onFollow"
>) {
  const [seed, setSeed] = useState(0);
  const byId = useMemo(() => new Map(composers.map((c) => [c.id, c])), [composers]);

  const alive = useMemo(
    () => composers.filter((c) => isAlive(c, year)).sort((a, b) => b.works - a.works),
    [composers, year]
  );

  const events = useMemo(() => {
    if (!showHistory) return [];
    return HISTORY_EVENTS.map((e) => {
      const inSpan = e.end != null && year >= e.year && year <= e.end;
      return { e, d: inSpan ? 0 : e.year - year, inSpan };
    })
      .filter((x) => x.inSpan || Math.abs(x.d) <= 6)
      .sort((a, b) => Math.abs(a.d) - Math.abs(b.d) || Number(a.inSpan) - Number(b.inSpan))
      .slice(0, 6);
  }, [year, showHistory]);

  const newMusic = useMemo(() => {
    const near = works
      .map((w) => ({ w, d: w.year - year }))
      .filter((x) => Math.abs(x.d) <= 2)
      .sort((a, b) => Math.abs(a.d) - Math.abs(b.d));
    if (near.length) return { list: near.slice(0, 7), nearest: false };
    const nearest = works
      .map((w) => ({ w, d: w.year - year }))
      .sort((a, b) => Math.abs(a.d) - Math.abs(b.d))
      .slice(0, 4);
    return { list: nearest, nearest: true };
  }, [works, year]);

  const turning = useMemo(() => {
    const born = composers.filter((c) => c.birth === year);
    const died = composers.filter((c) => c.death === year);
    const next = composers
      .filter((c) => c.birth > year)
      .sort((a, b) => a.birth - b.birth)[0];
    return { born, died, next };
  }, [composers, year]);

  const culture = useMemo(() => {
    const groups: Record<CultureField, Array<{ name: string; role: string; age: number }>> = {
      painting: [],
      letters: [],
      thought: [],
    };
    for (const f of CULTURE_FIGURES) {
      if (f.born <= year && (f.died ?? 2026) >= year) {
        groups[f.field].push({ name: f.name, role: f.role, age: year - f.born });
      }
    }
    (Object.keys(groups) as CultureField[]).forEach((k) => groups[k].sort((a, b) => b.age - a.age));
    return groups;
  }, [year]);

  // "Explore the unknown": someone alive now whom the catalog barely covers.
  const unknown = useMemo(() => {
    if (alive.length < 2) return null;
    const pool = alive.slice(Math.floor(alive.length * 0.4));
    if (!pool.length) return null;
    return pool[(year * 7 + seed * 13) % pool.length];
  }, [alive, year, seed]);

  return (
    <div className="space-y-6">
      {/* Composers alive */}
      <section>
        <SectionLabel
          right={<span className="font-mono text-[10px] text-stone-500 tabular-nums">{alive.length} alive</span>}
        >
          Composers at work
        </SectionLabel>
        {alive.length === 0 ? (
          <p className="text-sm text-stone-500">No composer in the catalog is alive in {year}.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {alive.slice(0, 15).map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => onSelect(c.id)}
                onMouseEnter={() => onHover(c.id)}
                onMouseLeave={() => onHover(null)}
                className="group flex items-center gap-1.5 rounded-full border border-white/5 bg-white/[0.03] py-0.5 pl-0.5 pr-2.5 transition hover:border-[#d4af6a]/40 hover:bg-[#d4af6a]/10"
              >
                <Portrait c={c} size={22} />
                <span className="text-[12px] text-stone-200 group-hover:text-[#f3efe6]">{c.short}</span>
                <span className="font-mono text-[10px] text-stone-500 tabular-nums">{year - c.birth}</span>
              </button>
            ))}
            {alive.length > 15 && (
              <span className="self-center px-1 font-mono text-[10px] text-stone-500">+{alive.length - 15} more on the map</span>
            )}
          </div>
        )}
      </section>

      {/* Turning points: who arrives and who leaves this year */}
      {(turning.born.length > 0 || turning.died.length > 0 || turning.next) && (
        <section>
          <SectionLabel>
            {turning.born.length || turning.died.length ? `Born & died in ${year}` : "Next arrival"}
          </SectionLabel>
          <ul className="-mx-2 space-y-0.5">
            {turning.born.map((c) => (
              <li key={`b${c.id}`}>
                <button type="button" onClick={() => onSelect(c.id)} className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left transition hover:bg-[#f0d49a]/[0.07]">
                  <Portrait c={c} size={30} ring />
                  <span className="min-w-0 flex-1 truncate font-serif text-[15px] text-[#f3efe6]">{c.name}</span>
                  <span className="shrink-0 text-[11.5px] text-[#f0d49a]">born{shortPlace(c.place) ? ` in ${shortPlace(c.place)}` : ""}</span>
                </button>
              </li>
            ))}
            {turning.died.map((c) => (
              <li key={`d${c.id}`}>
                <button type="button" onClick={() => onSelect(c.id)} className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left transition hover:bg-white/[0.05]">
                  <Portrait c={c} size={30} />
                  <span className="min-w-0 flex-1 truncate font-serif text-[15px] text-stone-300">{c.name}</span>
                  <span className="shrink-0 text-[11.5px] text-stone-500">died, aged {year - c.birth}</span>
                </button>
              </li>
            ))}
            {turning.born.length === 0 && turning.next && (
              <li>
                <button type="button" onClick={() => onJump(turning.next!.birth)} className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left transition hover:bg-white/[0.05]">
                  <span className="min-w-0 flex-1 truncate font-serif text-[15px] text-stone-200">{turning.next.name}</span>
                  <span className="shrink-0 text-[11.5px] text-stone-500">born {relTime(turning.next.birth - year)}</span>
                  <span className="shrink-0 font-mono text-[11px] text-[#d4af6a] tabular-nums">→ {turning.next.birth}</span>
                </button>
              </li>
            )}
          </ul>
        </section>
      )}

      {/* World events */}
      {showHistory && (
        <section>
          <SectionLabel>On the world stage</SectionLabel>
          {events.length === 0 ? (
            <p className="text-sm text-stone-500">A quiet stretch in our chronicle. Scrub on, or press play.</p>
          ) : (
            <ol className="relative space-y-2.5 border-l border-white/10 pl-4">
              {events.map(({ e, d, inSpan }) => {
                const meta = HISTORY_KIND_META[e.kind];
                return (
                  <li key={e.id} className="relative">
                    <span className="absolute -left-[21px] top-1.5 h-2 w-2 rotate-45" style={{ background: meta.hex, opacity: d === 0 || inSpan ? 1 : 0.55 }} />
                    <button type="button" onClick={() => onEventPick(e)} className="group block w-full text-left">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="text-[13px] leading-snug text-stone-200 group-hover:text-[#f3efe6]">{e.title}</span>
                        <span className="shrink-0 font-mono text-[10px] text-stone-500">
                          {inSpan ? `${e.year}–${e.end}` : relTime(d)}
                        </span>
                      </span>
                      <span className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em]" style={{ color: meta.hex }}>
                        {meta.label}
                        {e.place && <span className="text-stone-500 normal-case tracking-normal">· {e.place}</span>}
                      </span>
                      {e.note && <span className="mt-1 block text-[12px] leading-snug text-stone-400">{e.note}</span>}
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      )}

      {/* New music */}
      <section>
        <SectionLabel>{newMusic.nearest ? "Nearest landmark works" : "New music around " + year}</SectionLabel>
        <ul className="divide-y divide-white/5">
          {newMusic.list.map(({ w, d }) => {
            const c = byId.get(w.composerId);
            return (
              <li key={w.id}>
                <Link
                  href={`/works/${w.slug}`}
                  onMouseEnter={() => c && onHover(c.id)}
                  onMouseLeave={() => onHover(null)}
                  className="group flex items-center gap-3 py-2"
                >
                  <span className="w-10 shrink-0 font-mono text-[11px] tabular-nums" style={{ color: d === 0 ? "#f0d49a" : "#8a8175" }}>
                    {w.year}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-serif text-[14px] text-stone-200 group-hover:text-[#f3efe6]">{w.title}</span>
                    {c && <span className="block truncate text-[11px] text-stone-500">{c.name}</span>}
                  </span>
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-stone-600 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[#d4af6a]" />
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Culture */}
      {showHistory && (
        <section>
          <SectionLabel>Also alive</SectionLabel>
          <div className="space-y-2.5">
            {(Object.keys(culture) as CultureField[]).map((k) =>
              culture[k].length ? (
                <div key={k}>
                  <div className="mb-1 font-mono text-[10px] uppercase tracking-[0.12em]" style={{ color: CULTURE_FIELD_META[k].hex }}>
                    {CULTURE_FIELD_META[k].label}
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-[12.5px] text-stone-300">
                    {culture[k].slice(0, 7).map((f) => (
                      <span key={f.name} title={`${f.role}, aged ${f.age}`}>
                        {f.name} <span className="font-mono text-[10px] text-stone-500">{f.age}</span>
                      </span>
                    ))}
                  </div>
                </div>
              ) : null
            )}
          </div>
        </section>
      )}

      {/* Live a life: composers with a curated itinerary, posts and letters */}
      {followable.length > 0 && (
        <section>
          <SectionLabel>Live a life</SectionLabel>
          <div className="space-y-2">
            {followable.map(({ c, moments }) => (
              <button
                key={c.id}
                type="button"
                onClick={() => onFollow(c.id)}
                onMouseEnter={() => onHover(c.id)}
                onMouseLeave={() => onHover(null)}
                className="group flex w-full items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] p-2.5 text-left transition hover:border-[#d4af6a]/35 hover:bg-[#d4af6a]/[0.06]"
              >
                <Portrait c={c} size={36} ring />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] text-stone-100">Follow {c.short}</span>
                  <span className="block font-mono text-[10px] text-stone-500">
                    {c.birth}–{c.death} · journeys, {moments} posts &amp; letters
                  </span>
                </span>
                <Route className="h-4 w-4 text-stone-500 transition group-hover:text-[#f0d49a]" />
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Explore the unknown */}
      {unknown && (
        <section>
          <SectionLabel
            right={
              <button type="button" onClick={() => setSeed((s) => s + 1)} className="-m-1 rounded-md p-1 text-stone-500 transition hover:text-[#f0d49a]" aria-label="Suggest someone else" title="Suggest someone else">
                <Dices className="h-3.5 w-3.5" />
              </button>
            }
          >
            Seldom heard, alive in {year}
          </SectionLabel>
          <button type="button" onClick={() => onSelect(unknown.id)} className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 py-1.5 text-left transition hover:bg-white/[0.05]">
            <Portrait c={unknown} size={44} ring />
            <span className="min-w-0">
              <span className="block font-serif text-[16px] leading-tight text-[#f3efe6]">{unknown.name}</span>
              <span className="mt-0.5 block text-[12px] text-stone-400">
                Aged {year - unknown.birth} · {shortPlace(unknown.place) ?? unknown.nationality} · {unknown.works} work{unknown.works === 1 ? "" : "s"} in the archive
              </span>
            </span>
          </button>
        </section>
      )}
    </div>
  );
}

// ── Dossier: everything about one composer ──────────────────────────────────
function Dossier({
  c,
  year,
  composers,
  relations,
  pathIds,
  onSelect,
  onHover,
  onJump,
  onTracePath,
  onClearPath,
  followable,
  onFollow,
}: {
  c: ExploreComposer;
} & Pick<
  IntelPanelProps,
  "year" | "composers" | "relations" | "pathIds" | "onSelect" | "onHover" | "onJump" | "onTracePath" | "onClearPath" | "followable" | "onFollow"
>) {
  const byId = useMemo(() => new Map(composers.map((k) => [k.id, k])), [composers]);
  const [target, setTarget] = useState("");

  const ties = useMemo(() => {
    const groups = new Map<string, ExploreComposer[]>();
    for (const r of relations) {
      let label: string | null = null;
      let other: number | null = null;
      if (r.s === c.id) {
        label = relationMeta(r.type).label;
        other = r.t;
      } else if (r.t === c.id) {
        label = relationMeta(r.type).reverse;
        other = r.s;
      }
      const o = other != null ? byId.get(other) : null;
      if (!label || !o) continue;
      const g = groups.get(label) ?? [];
      if (!g.some((x) => x.id === o.id)) g.push(o);
      groups.set(label, g);
    }
    return [...groups.entries()];
  }, [relations, c.id, byId]);

  const nearby = useMemo(
    () =>
      composers
        .filter((k) => k.id !== c.id && !k.approx && !c.approx)
        .map((k) => ({ k, d: distanceKm(c.at, k.at) }))
        .filter((x) => x.d <= 160)
        .sort((a, b) => a.d - b.d || a.k.birth - b.k.birth)
        .slice(0, 6),
    [composers, c]
  );

  const culture = useMemo(() => {
    const end = c.death ?? 2026;
    return CULTURE_FIGURES.map((f) => {
      const overlap = Math.min(end, f.died ?? 2026) - Math.max(c.birth + 15, f.born + 15);
      return { f, overlap };
    })
      .filter((x) => x.overlap >= 10)
      .sort((a, b) => b.overlap - a.overlap)
      .slice(0, 6);
  }, [c]);

  const networkIds = useMemo(() => {
    const s = new Set<number>();
    relations.forEach((r) => {
      s.add(r.s);
      s.add(r.t);
    });
    return s;
  }, [relations]);
  const traceOptions = useMemo(
    () => composers.filter((k) => k.id !== c.id && networkIds.has(k.id)).sort((a, b) => a.name.localeCompare(b.name)),
    [composers, networkIds, c.id]
  );

  const end = c.death ?? 2026;
  const span = Math.max(1, end - c.birth);
  // Some catalog dates are posthumous publications; keep the ribbon to the lifetime.
  const lifeOutput = c.output.filter(([yr]) => yr >= c.birth && yr <= end);
  const maxOut = Math.max(1, ...lifeOutput.map((o) => o[1]));
  const status = isAlive(c, year)
    ? `Aged ${year - c.birth} in ${year}`
    : c.birth > year
      ? `Born ${c.birth - year} years after ${year}`
      : `Died ${year - end} years before ${year}`;
  const peak = lifeOutput.length ? [...lifeOutput].sort((a, b) => b[1] - a[1])[0][0] : null;

  return (
    <div className="space-y-6">
      <header className="flex items-start gap-4">
        <Portrait c={c} size={64} ring />
        <div className="min-w-0 flex-1">
          <h2 className="font-serif text-[22px] leading-tight text-[#f3efe6]">{c.name}</h2>
          <p className="mt-1 font-mono text-[11px] text-stone-400">
            {c.birth}–{c.death ?? "present"} · <span style={{ color: c.hex }}>{c.era}</span>
          </p>
          <p className="mt-1 flex items-center gap-1 text-[12px] text-stone-400">
            <MapPin className="h-3 w-3 text-[#d4af6a]" />
            {shortPlace(c.place) ?? "Birthplace unknown"}
            {c.approx ? " (approx.)" : ""} · {c.nationality}
          </p>
          <p className="mt-1.5 inline-flex rounded-full border border-[#d4af6a]/25 bg-[#d4af6a]/[0.07] px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-[#f0d49a]">
            {status}
          </p>
        </div>
      </header>

      {c.notable && <p className="text-[13px] leading-relaxed text-stone-300">{c.notable}</p>}

      {followable.some((f) => f.c.id === c.id) && (
        <button
          type="button"
          onClick={() => onFollow(c.id)}
          className="flex w-full items-center gap-3 rounded-xl border border-[#d4af6a]/30 bg-[#d4af6a]/[0.08] px-3.5 py-3 text-left transition hover:border-[#d4af6a]/55"
        >
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#d4af6a] text-[#14110c]">
            <Route className="h-4 w-4" />
          </span>
          <span className="min-w-0">
            <span className="block text-[13px] font-medium text-[#f3efe6]">Follow {c.short}&rsquo;s life</span>
            <span className="block text-[11.5px] text-stone-400">Travel with them, read their letters, see what they were up to.</span>
          </span>
        </button>
      )}

      {/* Life ribbon */}
      <section>
        <SectionLabel right={<span className="font-mono text-[10px] text-stone-500">{c.works} works · {c.output.reduce((s, o) => s + o[1], 0)} dated</span>}>
          A life in works
        </SectionLabel>
        <div
          className="relative h-14 cursor-pointer overflow-hidden rounded-lg border border-white/5 bg-white/[0.02]"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            onJump(Math.round(c.birth + ((e.clientX - r.left) / r.width) * span));
          }}
          title="Click to travel to that moment"
        >
          {lifeOutput.map(([yr, n]) => (
            <span
              key={yr}
              className="absolute bottom-0 w-[3px] -translate-x-1/2 rounded-t-sm"
              style={{
                left: `${((yr - c.birth) / span) * 100}%`,
                height: `${10 + (n / maxOut) * 80}%`,
                background: c.hex,
                opacity: 0.85,
              }}
            />
          ))}
          {year >= c.birth && year <= end && (
            <span className="absolute inset-y-0 w-px bg-[#f0d49a] shadow-[0_0_8px_#f0d49a]" style={{ left: `${((year - c.birth) / span) * 100}%` }} />
          )}
        </div>
        <div className="mt-1 flex justify-between font-mono text-[9px] text-stone-500">
          <span>{c.birth}</span>
          <span>{c.death ?? ""}</span>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {[
            { label: "Birth", y: c.birth },
            ...(peak ? [{ label: "Busiest year", y: peak }] : []),
            ...(c.death ? [{ label: "Final year", y: c.death }] : []),
          ].map((b) => (
            <button key={b.label} type="button" onClick={() => onJump(b.y)} className="rounded-full border border-white/10 px-2.5 py-1 text-[11px] text-stone-300 transition hover:border-[#d4af6a]/50 hover:text-[#f0d49a]">
              {b.label} <span className="font-mono text-stone-500">{b.y}</span>
            </button>
          ))}
        </div>
      </section>

      {/* Ties */}
      <section>
        <SectionLabel>Ties</SectionLabel>
        {ties.length === 0 ? (
          <p className="text-[13px] text-stone-500">No recorded lineage yet. A lone voice in our graph.</p>
        ) : (
          <div className="space-y-2.5">
            {ties.map(([label, list]) => (
              <div key={label} className="flex gap-3">
                <span className="w-24 shrink-0 pt-1 font-mono text-[10px] uppercase tracking-[0.1em] text-stone-500">{label}</span>
                <div className="flex flex-wrap gap-1.5">
                  {list.map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => onSelect(o.id)}
                      onMouseEnter={() => onHover(o.id)}
                      onMouseLeave={() => onHover(null)}
                      className="flex items-center gap-1.5 rounded-full border border-white/5 bg-white/[0.03] py-0.5 pl-0.5 pr-2.5 text-[12px] text-stone-200 transition hover:border-[#d4af6a]/40"
                    >
                      <Portrait c={o} size={20} />
                      {o.short}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Trace a path */}
      {networkIds.has(c.id) && (
        <section>
          <SectionLabel>Six degrees</SectionLabel>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const t = traceOptions.find((k) => k.name === target);
              if (t) onTracePath(c.id, t.id);
            }}
          >
            <input
              list="explore-trace-options"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder="How is this composer linked to…"
              className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/30 px-3 py-1.5 text-[13px] text-stone-200 placeholder:text-stone-600 focus:border-[#d4af6a]/50 focus:outline-none"
            />
            <datalist id="explore-trace-options">
              {traceOptions.map((k) => (
                <option key={k.id} value={k.name} />
              ))}
            </datalist>
            <button type="submit" className="flex items-center gap-1.5 rounded-lg border border-[#d4af6a]/30 bg-[#d4af6a]/10 px-3 text-[12px] text-[#f0d49a] transition hover:bg-[#d4af6a]/20">
              <Route className="h-3.5 w-3.5" /> Trace
            </button>
          </form>
          {pathIds && (
            <div className="mt-3 rounded-xl border border-[#f0d49a]/20 bg-[#f0d49a]/[0.05] p-3">
              {pathIds.length < 2 ? (
                <p className="text-[12px] text-stone-400">No chain of recorded ties connects them yet.</p>
              ) : (
                <ol className="flex flex-wrap items-center gap-1.5 text-[12px]">
                  {pathIds.map((id, i) => {
                    const k = byId.get(id);
                    if (!k) return null;
                    return (
                      <li key={id} className="flex items-center gap-1.5">
                        <button type="button" onClick={() => onSelect(id)} className="text-stone-200 hover:text-[#f0d49a]">
                          {k.short}
                        </button>
                        {i < pathIds.length - 1 && <span className="text-[#d4af6a]">→</span>}
                      </li>
                    );
                  })}
                </ol>
              )}
              <button type="button" onClick={onClearPath} className="mt-2 font-mono text-[10px] uppercase tracking-[0.14em] text-stone-500 hover:text-stone-300">
                Clear path
              </button>
            </div>
          )}
        </section>
      )}

      {/* Same soil */}
      {nearby.length > 0 && (
        <section>
          <SectionLabel>Born on the same soil</SectionLabel>
          <div className="space-y-1">
            {nearby.map(({ k, d }) => (
              <button
                key={k.id}
                type="button"
                onClick={() => onSelect(k.id)}
                onMouseEnter={() => onHover(k.id)}
                onMouseLeave={() => onHover(null)}
                className="flex w-full items-center gap-3 rounded-lg px-1.5 py-1 text-left transition hover:bg-white/[0.04]"
              >
                <Portrait c={k} size={24} />
                <span className="min-w-0 flex-1 truncate text-[13px] text-stone-200">{k.name}</span>
                <span className="shrink-0 font-mono text-[10px] text-stone-500">
                  {d < 5 ? shortPlace(k.place) : `${Math.round(d)} km`} · {k.birth}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Culture overlap */}
      {culture.length > 0 && (
        <section>
          <SectionLabel>Their world</SectionLabel>
          <div className="flex flex-wrap gap-1.5">
            {culture.map(({ f, overlap }) => (
              <span
                key={f.name}
                className="rounded-full border px-2.5 py-1 text-[12px] text-stone-300"
                style={{ borderColor: `${CULTURE_FIELD_META[f.field].hex}40` }}
                title={`${f.role} · ${f.born}–${f.died ?? ""} · ${overlap} shared adult years`}
              >
                {f.name} <span className="text-stone-500">· {f.role}</span>
              </span>
            ))}
          </div>
        </section>
      )}

      <Link
        href={`/composers/${c.slug}`}
        className="group flex items-center justify-between rounded-xl border border-[#d4af6a]/25 bg-[#d4af6a]/[0.06] px-4 py-3 text-[13px] text-[#f0d49a] transition hover:bg-[#d4af6a]/[0.12]"
      >
        Open the full profile and catalog
        <ArrowUpRight className="h-4 w-4 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
      </Link>
    </div>
  );
}

function IntelPanelImpl(props: IntelPanelProps) {
  const { tab, onTab, year, selected, onSelect } = props;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-1 border-b border-white/5 px-3 pt-2">
        {(
          [
            { id: "dispatch", label: `Year ${year}` },
            { id: "dossier", label: selected ? selected.short : "Composer" },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onTab(t.id)}
            disabled={t.id === "dossier" && !selected}
            className={`relative px-3 py-2 font-mono text-[11px] uppercase tracking-[0.14em] transition disabled:opacity-30 ${
              tab === t.id ? "text-[#f0d49a]" : "text-stone-500 hover:text-stone-300"
            }`}
          >
            {t.label}
            {tab === t.id && <span className="absolute inset-x-2 -bottom-px h-px bg-[#d4af6a]" />}
          </button>
        ))}
        {selected && (
          <button
            type="button"
            onClick={() => onSelect(null)}
            className="ml-auto rounded-md p-1.5 text-stone-500 transition hover:text-stone-200"
            aria-label="Clear selection"
            title="Clear selection (Esc)"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <div key={tab === "dossier" ? `d${selected?.id}` : "dispatch"} className="opus-panel-in min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-5 py-5 [scrollbar-width:thin]">
        {tab === "dossier" && selected ? <Dossier c={selected} {...props} /> : <Dispatch {...props} />}
      </div>
    </div>
  );
}

export const IntelPanel = memo(IntelPanelImpl);
