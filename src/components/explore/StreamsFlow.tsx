"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { ERA_ORDER } from "@/lib/constants";
import { atlasEraHex, isAlive, type ExploreComposer, type ExploreFlow } from "@/lib/explore/types";

interface StreamsFlowProps {
  flows: ExploreFlow[];
  composers: ExploreComposer[];
  totalWorks: number;
  year: number;
  selected: ExploreComposer | null;
  onPickComposerOf?: (era: string, nat: string) => void;
}

type Col = 0 | 1 | 2;
interface FNode {
  id: string; // `${col}:${label}`
  col: Col;
  label: string;
  total: number;
  y: number;
  h: number;
  hex: string;
}
interface Ribbon {
  key: string;
  era: string;
  nat: string;
  genre: string | null; // null for era → school ribbons
  n: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  h0: number;
  h1: number;
}

const GENRE_HEX: Record<string, string> = {
  Chamber: "#d4af6a",
  Orchestral: "#e07a5f",
  "Piano Solo": "#81b29a",
  "Choral & Vocal": "#c39ad9",
  Opera: "#e98aa8",
  Concerto: "#e8a24f",
  Symphony: "#e0806b",
  "Solo Instrumental": "#79b8d9",
  Sacred: "#a99ad9",
  "Stage & Incidental": "#e89a5c",
  Ballet: "#6fc4a0",
};

/** The catalogue mixes countries and adjectives ("Germany", "German"): fold them into one school. */
const SCHOOL: Record<string, string> = {
  germany: "German", german: "German", prussia: "German", prussian: "German",
  italy: "Italian", italian: "Italian", venetian: "Italian",
  france: "French", french: "French",
  austria: "Austrian", austrian: "Austrian", "austria-hungary": "Austrian",
  "united kingdom": "British", uk: "British", england: "British", english: "British", british: "British",
  scotland: "British", scottish: "British", wales: "British", welsh: "British",
  "united states": "American", usa: "American", "united states of america": "American", american: "American",
  russia: "Russian", russian: "Russian", "soviet union": "Russian", soviet: "Russian",
  spain: "Spanish", spanish: "Spanish",
  poland: "Polish", polish: "Polish",
  "czech republic": "Czech", czech: "Czech", bohemia: "Czech", bohemian: "Czech", czechia: "Czech",
  hungary: "Hungarian", hungarian: "Hungarian",
  norway: "Norwegian", norwegian: "Norwegian",
  sweden: "Swedish", swedish: "Swedish",
  finland: "Finnish", finnish: "Finnish",
  denmark: "Danish", danish: "Danish",
  netherlands: "Dutch", dutch: "Dutch", flemish: "Franco-Flemish", "franco-flemish": "Franco-Flemish", belgium: "Belgian", belgian: "Belgian",
  brazil: "Brazilian", brazilian: "Brazilian",
  argentina: "Argentine", argentine: "Argentine", argentinian: "Argentine",
  ireland: "Irish", irish: "Irish",
  switzerland: "Swiss", swiss: "Swiss",
  armenia: "Armenian", armenian: "Armenian",
  japan: "Japanese", japanese: "Japanese",
  estonia: "Estonian", estonian: "Estonian",
  ukraine: "Ukrainian", ukrainian: "Ukrainian",
  european: "Other",
};
const school = (raw: string) => SCHOOL[raw.trim().toLowerCase()] ?? (raw.trim() || "Other");

const NW = 10; // node width
const GAP = 6;
const PAD = { t: 116, b: 46, l: 118, r: 168 };
const MAX_NATS = 12;
const MAX_GENRES = 10;

const fmt = (n: number) => n.toLocaleString("en-US");

function StreamsFlowImpl({ flows, composers, totalWorks, year, selected }: StreamsFlowProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1000, h: 600 });
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const W = size.w;
  const H = size.h;
  const narrow = W < 640;
  const pad = narrow ? { ...PAD, l: 84, r: 112, t: 124 } : PAD;

  // ── Layout ────────────────────────────────────────────────────────────────
  const { nodes, nodeById, ribbons, total, schools } = useMemo(() => {
    const natT = new Map<string, number>();
    const genT = new Map<string, number>();
    flows = flows.map((f) => ({ ...f, nat: school(f.nat) }));
    for (const f of flows) {
      natT.set(f.nat, (natT.get(f.nat) ?? 0) + f.n);
      genT.set(f.genre, (genT.get(f.genre) ?? 0) + f.n);
    }
    const topNat = new Set([...natT].sort((a, b) => b[1] - a[1]).slice(0, MAX_NATS).map(([k]) => k));
    const topGen = new Set([...genT].sort((a, b) => b[1] - a[1]).slice(0, MAX_GENRES).map(([k]) => k));
    const norm = flows.map((f) => ({
      era: f.era,
      nat: topNat.has(f.nat) ? f.nat : "Other",
      genre: topGen.has(f.genre) ? f.genre : "Other",
      n: f.n,
    }));
    const eraT = new Map<string, number>();
    const natT2 = new Map<string, number>();
    const genT2 = new Map<string, number>();
    for (const f of norm) {
      eraT.set(f.era, (eraT.get(f.era) ?? 0) + f.n);
      natT2.set(f.nat, (natT2.get(f.nat) ?? 0) + f.n);
      genT2.set(f.genre, (genT2.get(f.genre) ?? 0) + f.n);
    }
    const total = norm.reduce((s, f) => s + f.n, 0) || 1;
    const eraOrder = [...eraT.keys()].sort(
      (a, b) => (ERA_ORDER.indexOf(a as never) + 99) % 99 - (ERA_ORDER.indexOf(b as never) + 99) % 99
    );
    const last = (k: string) => (k === "Other" ? 1 : 0);
    const natOrder = [...natT2].sort((a, b) => last(a[0]) - last(b[0]) || b[1] - a[1]).map(([k]) => k);
    const genOrder = [...genT2].sort((a, b) => last(a[0]) - last(b[0]) || b[1] - a[1]).map(([k]) => k);

    const ih = Math.max(120, H - pad.t - pad.b);
    const colX = [pad.l, Math.round(W / 2 - NW / 2), W - pad.r - NW];
    const place = (col: Col, order: string[], totals: Map<string, number>, hex: (k: string) => string) => {
      const usable = ih - GAP * (order.length - 1);
      let y = pad.t;
      return order.map((label) => {
        const t = totals.get(label) ?? 0;
        const h = Math.max(1.5, (t / total) * usable);
        const node: FNode = { id: `${col}:${label}`, col, label, total: t, y, h, hex: hex(label) };
        y += h + GAP;
        return node;
      });
    };
    const nodes = [
      ...place(0, eraOrder, eraT, atlasEraHex),
      ...place(1, natOrder, natT2, () => "#cbbd9f"),
      ...place(2, genOrder, genT2, (g) => GENRE_HEX[g] ?? "#8f846f"),
    ];
    const nodeById = new Map(nodes.map((n) => [n.id, n]));
    const scale = (n: number) => (n / total) * (ih - GAP * (Math.max(eraOrder.length, natOrder.length, genOrder.length) - 1));
    // Use each column's own scale so ribbon thickness matches the node it touches.
    const colScale = (col: Col) => {
      const count = col === 0 ? eraOrder.length : col === 1 ? natOrder.length : genOrder.length;
      return (n: number) => (n / total) * (ih - GAP * (count - 1));
    };
    void scale;

    // era → school
    const es = new Map<string, number>();
    for (const f of norm) es.set(`${f.era}|${f.nat}`, (es.get(`${f.era}|${f.nat}`) ?? 0) + f.n);
    // school → genre, keeping era identity so colour runs all the way through
    const sge = new Map<string, number>();
    for (const f of norm) sge.set(`${f.nat}|${f.genre}|${f.era}`, (sge.get(`${f.nat}|${f.genre}|${f.era}`) ?? 0) + f.n);

    const ribbons: Ribbon[] = [];
    const cursor = new Map<string, number>(); // running offset per node side
    const take = (id: string, side: "out" | "in", h: number) => {
      const k = `${id}:${side}`;
      const n = nodeById.get(id)!;
      const off = cursor.get(k) ?? 0;
      cursor.set(k, off + h);
      return n.y + off;
    };
    const s0 = colScale(0);
    const s1 = colScale(1);
    const s2 = colScale(2);
    // Outgoing from eras, ordered by school; incoming to schools ordered by era.
    const esList = [...es].map(([k, n]) => {
      const [era, nat] = k.split("|");
      return { era, nat, n };
    });
    const byEraThenNat = [...esList].sort((a, b) => eraOrder.indexOf(a.era) - eraOrder.indexOf(b.era) || natOrder.indexOf(a.nat) - natOrder.indexOf(b.nat));
    const outY = new Map<string, number>();
    for (const r of byEraThenNat) outY.set(`${r.era}|${r.nat}`, take(`0:${r.era}`, "out", s0(r.n)));
    const byNatThenEra = [...esList].sort((a, b) => natOrder.indexOf(a.nat) - natOrder.indexOf(b.nat) || eraOrder.indexOf(a.era) - eraOrder.indexOf(b.era));
    for (const r of byNatThenEra) {
      const y1 = take(`1:${r.nat}`, "in", s1(r.n));
      ribbons.push({
        key: `a|${r.era}|${r.nat}`,
        era: r.era,
        nat: r.nat,
        genre: null,
        n: r.n,
        x0: colX[0] + NW,
        y0: outY.get(`${r.era}|${r.nat}`)!,
        h0: s0(r.n),
        x1: colX[1],
        y1,
        h1: s1(r.n),
      });
    }
    const sgList = [...sge].map(([k, n]) => {
      const [nat, genre, era] = k.split("|");
      return { nat, genre, era, n };
    });
    const out2 = new Map<string, number>();
    const byNatGenEra = [...sgList].sort(
      (a, b) =>
        natOrder.indexOf(a.nat) - natOrder.indexOf(b.nat) ||
        genOrder.indexOf(a.genre) - genOrder.indexOf(b.genre) ||
        eraOrder.indexOf(a.era) - eraOrder.indexOf(b.era)
    );
    for (const r of byNatGenEra) out2.set(`${r.nat}|${r.genre}|${r.era}`, take(`1:${r.nat}`, "out", s1(r.n)));
    const byGenNatEra = [...sgList].sort(
      (a, b) =>
        genOrder.indexOf(a.genre) - genOrder.indexOf(b.genre) ||
        natOrder.indexOf(a.nat) - natOrder.indexOf(b.nat) ||
        eraOrder.indexOf(a.era) - eraOrder.indexOf(b.era)
    );
    for (const r of byGenNatEra) {
      const y1 = take(`2:${r.genre}`, "in", s2(r.n));
      ribbons.push({
        key: `b|${r.nat}|${r.genre}|${r.era}`,
        era: r.era,
        nat: r.nat,
        genre: r.genre,
        n: r.n,
        x0: colX[1] + NW,
        y0: out2.get(`${r.nat}|${r.genre}|${r.era}`)!,
        h0: s1(r.n),
        x1: colX[2],
        y1,
        h1: s2(r.n),
      });
    }
    return { nodes, nodeById, ribbons, total, schools: natT.size };
  }, [flows, W, H, pad.l, pad.r, pad.t, pad.b]);

  // ── Who is writing in `year`: share of living composers per era ──────────
  const eraShare = useMemo(() => {
    const m = new Map<string, number>();
    let n = 0;
    for (const c of composers) {
      if (!isAlive(c, year) || year - c.birth < 16) continue;
      m.set(c.era, (m.get(c.era) ?? 0) + 1);
      n++;
    }
    if (n) m.forEach((v, k) => m.set(k, v / n));
    return m;
  }, [composers, year]);

  // ── Focus: a clicked node, a hovered node/ribbon, or the selected composer ──
  const [pinned, setPinned] = useState<string | null>(null);
  const [hoverNode, setHoverNode] = useState<string | null>(null);
  const [hoverRib, setHoverRib] = useState<{ r: Ribbon; x: number; y: number } | null>(null);
  const focusNode = hoverNode ?? pinned;
  const matchNode = (r: Ribbon, id: string) => {
    const [col, label] = [Number(id[0]) as Col, id.slice(2)];
    return col === 0 ? r.era === label : col === 1 ? r.nat === label : r.genre === label || (r.genre === null && false);
  };
  // A genre focus should also light the era → school ribbons that feed it.
  const genreFeeders = useMemo(() => {
    if (!focusNode || focusNode[0] !== "2") return null;
    const g = focusNode.slice(2);
    const s = new Set<string>();
    for (const r of ribbons) if (r.genre === g) s.add(`${r.era}|${r.nat}`);
    return s;
  }, [focusNode, ribbons]);
  const selEra = selected?.era ?? null;
  const selNat = selected ? (nodeById.has(`1:${school(selected.nationality)}`) ? school(selected.nationality) : "Other") : null;

  const ribbonOpacity = (r: Ribbon) => {
    if (hoverRib) return hoverRib.r.key === r.key ? 0.85 : 0.05;
    if (focusNode) {
      if (focusNode[0] === "2" && r.genre === null) return genreFeeders?.has(`${r.era}|${r.nat}`) ? 0.55 : 0.04;
      return matchNode(r, focusNode) ? 0.62 : 0.04;
    }
    if (selEra) return r.era === selEra && r.nat === selNat ? 0.75 : r.era === selEra ? 0.3 : 0.05;
    const share = eraShare.get(r.era) ?? 0;
    return 0.09 + 0.6 * Math.sqrt(share);
  };

  const band = (r: Ribbon) => {
    const mx = (r.x0 + r.x1) / 2;
    return `M${r.x0},${r.y0} C${mx},${r.y0} ${mx},${r.y1} ${r.x1},${r.y1} L${r.x1},${r.y1 + r.h1} C${mx},${r.y1 + r.h1} ${mx},${r.y0 + r.h0} ${r.x0},${r.y0 + r.h0} Z`;
  };

  const colX = [pad.l, Math.round(W / 2 - NW / 2), W - pad.r - NW];
  const living = [...eraShare].sort((a, b) => b[1] - a[1]).slice(0, 3);
  const nodeLit = (n: FNode) => {
    if (focusNode) {
      if (n.id === focusNode) return true;
      return ribbons.some((r) => ribbonOpacity(r) > 0.3 && (n.col === 0 ? r.era === n.label : n.col === 1 ? r.nat === n.label : r.genre === n.label));
    }
    if (selEra) return (n.col === 0 && n.label === selEra) || (n.col === 1 && n.label === selNat) || n.col === 2;
    return n.col !== 0 || (eraShare.get(n.label) ?? 0) > 0;
  };

  return (
    <div
      ref={wrapRef}
      className="relative h-full w-full overflow-hidden bg-[radial-gradient(ellipse_at_50%_40%,#16130f_0%,#0b0a09_75%)]"
      onMouseLeave={() => {
        setHoverNode(null);
        setHoverRib(null);
      }}
    >
      <svg width={W} height={H} className="block select-none" onClick={() => setPinned(null)} role="img" aria-label="Streams: works flowing from era to national school to genre">
        {/* column headings */}
        {(["Era", "National school", "Genre"] as const).map((t, i) => (
          <text
            key={t}
            x={i === 0 ? colX[0] + NW : i === 1 ? colX[1] + NW / 2 : colX[2]}
            y={pad.t - 16}
            textAnchor={i === 0 ? "end" : i === 1 ? "middle" : "start"}
            className="font-mono uppercase"
            style={{ fontSize: 9.5, letterSpacing: "0.22em" }}
            fill="#8f846f"
          >
            {t}
          </text>
        ))}

        {/* ribbons */}
        <g>
          {ribbons.map((r) => (
            <path
              key={r.key}
              d={band(r)}
              fill={atlasEraHex(r.era)}
              fillOpacity={ribbonOpacity(r)}
              style={{ transition: "fill-opacity 0.3s" }}
              onMouseEnter={(e) => {
                const b = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                setHoverRib({ r, x: e.clientX - b.left, y: e.clientY - b.top });
              }}
              onMouseMove={(e) => {
                const b = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                setHoverRib({ r, x: e.clientX - b.left, y: e.clientY - b.top });
              }}
              onMouseLeave={() => setHoverRib(null)}
            />
          ))}
        </g>

        {/* nodes + labels */}
        {nodes.map((n) => {
          const lit = nodeLit(n);
          const isF = n.id === focusNode;
          const share = n.col === 0 ? eraShare.get(n.label) ?? 0 : 0;
          const showLabel = n.h >= 7 || isF || n.col === 0;
          const lx = n.col === 0 ? colX[0] - 8 : n.col === 1 ? colX[1] + NW + 6 : colX[2] + NW + 8;
          const anchor = n.col === 0 ? "end" : "start";
          return (
            <g
              key={n.id}
              className="cursor-pointer"
              onMouseEnter={() => setHoverNode(n.id)}
              onMouseLeave={() => setHoverNode(null)}
              onClick={(e) => {
                e.stopPropagation();
                setPinned((p) => (p === n.id ? null : n.id));
              }}
              opacity={lit ? 1 : 0.35}
              style={{ transition: "opacity 0.3s" }}
            >
              <rect x={colX[n.col]} y={n.y} width={NW} height={n.h} rx={2} fill={n.hex} fillOpacity={isF ? 1 : 0.85} />
              {isF && <rect x={colX[n.col] - 2.5} y={n.y - 2.5} width={NW + 5} height={n.h + 5} rx={3.5} fill="none" stroke="#f0d49a" strokeOpacity={0.8} />}
              {/* generous hit area incl. label */}
              <rect x={n.col === 0 ? colX[0] - pad.l + 4 : colX[n.col]} y={n.y - 1} width={n.col === 0 ? pad.l + NW - 4 : pad.r} height={Math.max(n.h + 2, 12)} fill="transparent" />
              {showLabel && (
                <text
                  x={lx}
                  y={n.y + n.h / 2}
                  textAnchor={anchor}
                  dominantBaseline="middle"
                  style={{ fontSize: n.col === 1 ? 11 : 12, fontWeight: isF ? 600 : 400 }}
                  fill={isF ? "#f0d49a" : n.col === 0 ? n.hex : "#e4d8c2"}
                  stroke="#0b0a09"
                  strokeWidth={3}
                  paintOrder="stroke"
                >
                  {n.col === 1 && n.h < 7 ? "" : n.label}
                  {n.col === 2 && <tspan fill="#8f846f" fontSize={10}>{`  ${fmt(n.total)}`}</tspan>}
                  {n.col === 0 && share > 0 && !focusNode && !selEra && (
                    <tspan fill="#f0d49a" fontSize={9.5} className="font-mono">{`  ${Math.round(share * 100)}%`}</tspan>
                  )}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {/* headline: what the year looks like */}
      <div className="pointer-events-none absolute left-4 right-4 top-[60px] flex flex-wrap items-baseline gap-x-5 gap-y-1 font-mono text-[10px] uppercase tracking-[0.16em] text-stone-500 sm:top-16">
        <span>
          <span className="text-[13px] tracking-normal text-stone-100 tabular-nums">{fmt(totalWorks || total)}</span> works
        </span>
        <span>
          <span className="text-[13px] tracking-normal text-stone-100 tabular-nums">{schools}</span> schools
        </span>
        {living.length > 0 && !focusNode && !selEra && (
          <span className="normal-case tracking-normal text-stone-400">
            Writing in <span className="text-[#f0d49a]">{year}</span>:{" "}
            {living.map(([era, sh], i) => (
              <span key={era}>
                {i ? ", " : ""}
                <span style={{ color: atlasEraHex(era) }}>{era}</span> {Math.round(sh * 100)}%
              </span>
            ))}
          </span>
        )}
        {selected && !focusNode && (
          <span className="normal-case tracking-normal text-stone-400">
            Tracing <span className="text-[#f0d49a]">{selected.short}</span>: {selEra} · {selNat}
          </span>
        )}
      </div>

      {hoverRib && (
        <div
          className="pointer-events-none absolute z-10 rounded-lg border border-white/10 bg-[#0e0d0b]/95 px-3 py-2 text-[12px] shadow-xl backdrop-blur"
          style={{ left: Math.min(hoverRib.x + 14, W - 230), top: Math.max(8, hoverRib.y - 54) }}
        >
          <div className="text-stone-100">
            <span style={{ color: atlasEraHex(hoverRib.r.era) }}>{hoverRib.r.era}</span> · {hoverRib.r.nat}
            {hoverRib.r.genre ? ` → ${hoverRib.r.genre}` : ""}
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-stone-400">
            {fmt(hoverRib.r.n)} works · {((hoverRib.r.n / total) * 100).toFixed(1)}% of the archive
          </div>
        </div>
      )}

      <div className="pointer-events-none absolute bottom-3 left-4 right-4 font-mono text-[9.5px] text-stone-600">
        Ribbon colour = era · brightness follows who is writing in {year} · click a column to trace it
      </div>
    </div>
  );
}

export const StreamsFlow = memo(StreamsFlowImpl);
