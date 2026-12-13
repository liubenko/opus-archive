"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { Map as MLMap, GeoJSONSource, ExpressionSpecification } from "maplibre-gl";
import { Minus, Plus, Globe2, Crosshair } from "lucide-react";
import { HISTORY_EVENTS, HISTORY_KIND_META, type HistoryEvent } from "@/lib/explore/history";
import { shortPlace } from "@/lib/explore/places";
import {
  isAlive,
  relationMeta,
  type ExploreComposer,
  type ExploreJourney,
  type ExploreMoment,
  type ExploreRelation,
  type ExploreVenue,
} from "@/lib/explore/types";
import { placeAt, routeSplit } from "@/lib/explore/living";

interface AtlasMapProps {
  composers: ExploreComposer[];
  relations: ExploreRelation[];
  venues: ExploreVenue[];
  year: number;
  selectedId: number | null;
  hoveredId: number | null;
  pathIds: number[] | null;
  showHistory: boolean;
  /** Itineraries for the composers who have them: their portraits travel. */
  journeysBy: Map<number, ExploreJourney[]>;
  /** Fractional year, for smooth travel between cities. */
  timeF: number;
  /** Follow mode: the camera tracks this composer and their posts float above them. */
  follow: { id: number; t: number; at: [number, number]; moment: ExploreMoment | null } | null;
  onSelect: (id: number | null) => void;
  onHover: (id: number | null) => void;
  onEventPick: (e: HistoryEvent) => void;
}

type HoverInfo =
  | { kind: "composer"; x: number; y: number; c: ExploreComposer }
  | { kind: "event"; x: number; y: number; e: HistoryEvent }
  | { kind: "venue"; x: number; y: number; v: ExploreVenue };

const EVENT_WINDOW = 6;
const EUROPE_VIEW = { center: [12, 48.5] as [number, number], zoom: 3.35 };
const WORLD_VIEW = { center: [10, 30] as [number, number], zoom: 1.35 };

const HIDE_LAYER = /^(highway|road|railway|aeroway|building|landuse|landcover|waterway|water_name|place_other|place_suburb|place_village|place_town|place_state|place_city$|place_country_other|boundary_state)/;
const EN_NAME: ExpressionSpecification = ["coalesce", ["get", "name:en"], ["get", "name:latin"], ["get", "name"]];

const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

/**
 * Historical border snapshots (simplified from aourednik/historical-basemaps,
 * GPL-3.0) served from /public/historical-borders/<year>.json.
 */
const BORDER_YEARS = [1400, 1500, 1530, 1600, 1650, 1700, 1715, 1783, 1800, 1815, 1880, 1900, 1914, 1920, 1930, 1938, 1945, 1960, 1994, 2000, 2010];

function borderSnapshot(year: number) {
  let snap = BORDER_YEARS[0];
  for (const y of BORDER_YEARS) if (y <= year) snap = y;
  return snap;
}

const borderCache = new Map<number, Promise<GeoJSON.FeatureCollection>>();
function loadBorders(snap: number) {
  let p = borderCache.get(snap);
  if (!p) {
    p = fetch(`/historical-borders/${snap}.json`).then((r) => {
      if (!r.ok) throw new Error(`borders ${snap}: ${r.status}`);
      return r.json() as Promise<GeoJSON.FeatureCollection>;
    });
    p.catch(() => borderCache.delete(snap));
    borderCache.set(snap, p);
  }
  return p;
}

const BORDER_LAYERS: Array<[string, "fill-opacity" | "line-opacity" | "text-opacity"]> = [
  ["hb-fill", "fill-opacity"],
  ["hb-line", "line-opacity"],
  ["hb-label", "text-opacity"],
];
const BORDER_OPACITY: Record<string, number> = { "hb-fill": 0.06, "hb-line": 0.42, "hb-label": 0.9 };

/** Quadratic arc between two points, bulging perpendicular to the chord. */
function arc(a: [number, number], b: [number, number], bend = 0.22, steps = 28) {
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const cx = mx - dy * bend;
  const cy = my + dx * bend;
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    pts.push([u * u * a[0] + 2 * u * t * cx + t * t * b[0], u * u * a[1] + 2 * u * t * cy + t * t * b[1]]);
  }
  return pts;
}

interface MarkerEntry {
  marker: import("maplibre-gl").Marker;
  root: HTMLDivElement;
  face: HTMLButtonElement;
  label: HTMLSpanElement;
  at: [number, number];
  base: number;
  dx: number;
  dy: number;
  prio: number;
  focus: boolean;
  labelW: number;
  /** Pending removal while the portrait fades out. */
  leaving?: number;
}

const FADE_MS = 450;

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0])
    .slice(0, 2)
    .join("");
}

function AtlasMapImpl({
  composers,
  relations,
  venues,
  year,
  selectedId,
  hoveredId,
  pathIds,
  showHistory,
  journeysBy,
  timeF,
  follow,
  onSelect,
  onHover,
  onEventPick,
}: AtlasMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const mlRef = useRef<typeof import("maplibre-gl") | null>(null);
  const markersRef = useRef(new Map<number, MarkerEntry>());
  const layoutLabelsRef = useRef<() => void>(() => {});
  /** Until when the user is steering the camera (Follow mode yields to them). */
  const userCamRef = useRef(0);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [hover, setHover] = useState<HoverInfo | null>(null);
  const [bordersOf, setBordersOf] = useState<number | null>(null);

  // Keep latest callbacks/data reachable from map event handlers.
  const cbRef = useRef({ onSelect, onHover, onEventPick });
  cbRef.current = { onSelect, onHover, onEventPick };

  const byId = useMemo(() => new Map(composers.map((c) => [c.id, c])), [composers]);
  const venueById = useMemo(() => new Map(venues.map((v) => [v.id, v])), [venues]);
  const eventById = useMemo(() => new Map(HISTORY_EVENTS.map((e) => [e.id, e])), []);
  const lookupRef = useRef({ byId, venueById, eventById });
  lookupRef.current = { byId, venueById, eventById };

  // Spread composers who share a birthplace onto a small golden-angle spiral.
  const positions = useMemo(() => {
    const groups = new Map<string, ExploreComposer[]>();
    for (const c of composers) {
      const k = `${c.at[0].toFixed(2)},${c.at[1].toFixed(2)}`;
      const g = groups.get(k);
      if (g) g.push(c);
      else groups.set(k, [c]);
    }
    const pos = new Map<number, [number, number]>();
    for (const g of groups.values()) {
      g.sort((a, b) => a.birth - b.birth);
      g.forEach((c, i) => {
        if (i === 0) return pos.set(c.id, c.at);
        const ang = i * 2.39996;
        const r = 0.09 * Math.sqrt(i);
        pos.set(c.id, [c.at[0] + Math.cos(ang) * r * 1.4, c.at[1] + Math.sin(ang) * r]);
      });
    }
    return pos;
  }, [composers]);

  const maxWorks = useMemo(() => Math.max(1, ...composers.map((c) => c.works)), [composers]);

  // ── Init ──────────────────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    let map: MLMap | null = null;

    (async () => {
      try {
        const maplibregl = await import("maplibre-gl");
        if (cancelled || !containerRef.current) return;
        maplibregl.setWorkerUrl("/maplibre-gl-worker.mjs");
        mlRef.current = maplibregl;
        const narrow = containerRef.current.clientWidth < 640;
        map = new maplibregl.Map({
          container: containerRef.current,
          style: "https://tiles.openfreemap.org/styles/dark",
          center: EUROPE_VIEW.center,
          zoom: narrow ? 2.6 : EUROPE_VIEW.zoom,
          minZoom: 1,
          maxZoom: 9,
          attributionControl: false,
          // On touch screens one finger scrolls the page; two fingers move the map.
          cooperativeGestures: window.matchMedia("(pointer: coarse)").matches,
          dragRotate: false,
          pitchWithRotate: false,
          renderWorldCopies: false,
        });
        mapRef.current = map;
            map.touchZoomRotate.disableRotation();

        map.on("load", () => {
          if (cancelled || !map) return;
          const m = map;
          // Re-dress the basemap: ink-black land, deeper water, faint gold borders.
          for (const layer of m.getStyle().layers ?? []) {
            const id = layer.id;
            if (id === "background") m.setPaintProperty(id, "background-color", "#100e0c");
            else if (id === "water") m.setPaintProperty(id, "fill-color", "#060505");
            else if (HIDE_LAYER.test(id)) m.setLayoutProperty(id, "visibility", "none");
            else if (id.startsWith("boundary_country") || id.startsWith("place_country")) {
              m.setLayoutProperty(id, "visibility", "none");
            } else if (layer.type === "symbol" && id.startsWith("place_")) {
              m.setLayoutProperty(id, "text-field", EN_NAME);
              // Modern city names only once zoomed in; historical states lead at overview.
              m.setLayerZoomRange(id, 4.6, 24);
              m.setPaintProperty(id, "text-color", id.includes("country") ? "#4a443b" : "#575045");
              m.setPaintProperty(id, "text-halo-color", "#0b0a09");
              m.setPaintProperty(id, "text-halo-width", 1.2);
            }
          }

          // ── Historical borders (below every data layer) ──
          m.addSource("borders", { type: "geojson", data: EMPTY, tolerance: 0.6 });
          m.addLayer({
            id: "hb-fill",
            type: "fill",
            source: "borders",
            filter: ["!=", ["get", "label"], 1],
            paint: {
              "fill-color": ["to-color", ["concat", "hsl(", ["to-string", ["get", "h"]], ", 38%, 58%)"]],
              "fill-opacity": BORDER_OPACITY["hb-fill"],
              "fill-opacity-transition": { duration: 350 },
            },
          });
          m.addLayer({
            id: "hb-line",
            type: "line",
            source: "borders",
            filter: ["!=", ["get", "label"], 1],
            layout: { "line-join": "round" },
            paint: {
              "line-color": "#d4af6a",
              "line-width": ["interpolate", ["linear"], ["zoom"], 2, 0.5, 6, 1.2],
              "line-opacity": BORDER_OPACITY["hb-line"],
              "line-opacity-transition": { duration: 350 },
            },
          });
          m.addLayer({
            id: "hb-label",
            type: "symbol",
            source: "borders",
            filter: ["all", ["==", ["get", "label"], 1], [">", ["get", "a"], 0.08]],
            layout: {
              "text-field": ["upcase", ["get", "n"]],
              "text-font": ["Noto Sans Regular"],
              "text-size": ["interpolate", ["linear"], ["zoom"], 2, ["min", 11, ["+", 7, ["*", 0.04, ["get", "a"]]]], 6, 13],
              "text-letter-spacing": 0.16,
              "text-max-width": 9,
              "text-optional": true,
              "symbol-sort-key": ["-", 0, ["get", "a"]],
            },
            paint: {
              "text-color": "#b8a273",
              "text-halo-color": "#0b0a09",
              "text-halo-width": 1.2,
              "text-opacity": BORDER_OPACITY["hb-label"],
              "text-opacity-transition": { duration: 350 },
            },
          });

          m.addSource("venues", { type: "geojson", data: EMPTY });
          m.addSource("events", { type: "geojson", data: EMPTY });
          m.addSource("links", { type: "geojson", data: EMPTY });
          m.addSource("composers", { type: "geojson", data: EMPTY });

          m.addLayer({
            id: "venues",
            type: "circle",
            source: "venues",
            paint: {
              "circle-radius": ["interpolate", ["linear"], ["zoom"], 1, 1.4, 6, 3.2],
              "circle-color": "#f3efe6",
              "circle-opacity": 0.38,
            },
          });
          m.addLayer({
            id: "links",
            type: "line",
            source: "links",
            layout: { "line-cap": "round" },
            paint: {
              "line-color": ["get", "hex"],
              "line-width": ["case", ["==", ["get", "path"], 1], 2.4, 1.3],
              "line-opacity": ["case", ["==", ["get", "path"], 1], 0.95, 0.7],
            },
          });
          // Itineraries: faint lines for everyone who travels; a bright one while following.
          m.addSource("routes", { type: "geojson", data: EMPTY });
          m.addLayer({
            id: "routes-faint",
            type: "line",
            source: "routes",
            filter: ["==", ["get", "kind"], "faint"],
            layout: { "line-cap": "round", "line-join": "round" },
            paint: { "line-color": ["get", "hex"], "line-width": 1.4, "line-opacity": 0.38, "line-dasharray": [1, 2.2] },
          });
          m.addLayer({
            id: "routes-future",
            type: "line",
            source: "routes",
            filter: ["==", ["get", "kind"], "future"],
            layout: { "line-cap": "round", "line-join": "round" },
            paint: { "line-color": "#f0d49a", "line-width": 1.3, "line-opacity": 0.35, "line-dasharray": [1.5, 2.5] },
          });
          m.addLayer({
            id: "routes-past",
            type: "line",
            source: "routes",
            filter: ["==", ["get", "kind"], "past"],
            layout: { "line-cap": "round", "line-join": "round" },
            paint: { "line-color": "#f0d49a", "line-width": 2.4, "line-opacity": 0.9, "line-blur": 0.4 },
          });
          m.addLayer({
            id: "routes-stops",
            type: "circle",
            source: "routes",
            filter: ["==", ["get", "kind"], "stop"],
            paint: {
              "circle-radius": ["case", ["==", ["get", "seen"], 1], 3.2, 2.4],
              "circle-color": ["case", ["==", ["get", "seen"], 1], "#f0d49a", "#0b0a09"],
              "circle-stroke-color": "#f0d49a",
              "circle-stroke-width": 1.2,
              "circle-stroke-opacity": ["case", ["==", ["get", "seen"], 1], 0.9, 0.45],
            },
          });
          m.addLayer({
            id: "routes-stop-labels",
            type: "symbol",
            source: "routes",
            filter: ["==", ["get", "kind"], "stop"],
            minzoom: 4.2,
            layout: {
              "text-field": ["get", "place"],
              "text-size": 10.5,
              "text-offset": [0, 0.9],
              "text-anchor": "top",
              "text-optional": true,
            },
            paint: {
              "text-color": ["case", ["==", ["get", "seen"], 1], "#e9d6ad", "#8f846f"],
              "text-halo-color": "#0b0a09",
              "text-halo-width": 1.4,
            },
          });
          m.addLayer({
            id: "cmp-departed",
            type: "circle",
            source: "composers",
            filter: ["==", ["get", "state"], 2],
            paint: {
              "circle-radius": ["interpolate", ["linear"], ["zoom"], 1, 1.2, 6, 2.8],
              "circle-color": "#7d7264",
              "circle-opacity": 0.45,
            },
          });
          m.addLayer({
            id: "events-ring",
            type: "circle",
            source: "events",
            paint: {
              "circle-radius": ["+", 6, ["*", 7, ["get", "p"]]],
              "circle-color": "rgba(0,0,0,0)",
              "circle-stroke-color": ["get", "hex"],
              "circle-stroke-width": ["+", 0.8, ["get", "p"]],
              "circle-stroke-opacity": ["+", 0.25, ["*", 0.7, ["get", "p"]]],
            },
          });
          m.addLayer({
            id: "events-dot",
            type: "circle",
            source: "events",
            paint: {
              "circle-radius": 2.2,
              "circle-color": ["get", "hex"],
              "circle-opacity": ["+", 0.35, ["*", 0.65, ["get", "p"]]],
            },
          });
          m.addLayer({
            id: "events-label",
            type: "symbol",
            source: "events",
            // At continent scale the names sit on top of portraits; the diamond + hover card carry it.
            minzoom: 4.6,
            filter: [">=", ["get", "p"], 0.62],
            layout: {
              "text-field": ["get", "label"],
              "text-font": ["Noto Sans Regular"],
              "text-size": 10.5,
              "text-anchor": "left",
              "text-offset": [1.1, 0],
              "text-max-width": 13,
              "text-optional": true,
              "symbol-sort-key": ["-", 1, ["get", "p"]],
            },
            paint: {
              "text-color": ["get", "hex"],
              "text-halo-color": "#0b0a09",
              "text-halo-width": 1.4,
              "text-opacity": ["get", "p"],
            },
          });

          // ── Interaction ─────────────────────────────────────────────────
          const pick = (layers: string[], e: { point: { x: number; y: number } }) =>
            m.queryRenderedFeatures([
              [e.point.x - 6, e.point.y - 6],
              [e.point.x + 6, e.point.y + 6],
            ], { layers: layers.filter((l) => m.getLayer(l)) });

          m.on("mousemove", (e) => {
            const hits = pick(["cmp-departed", "events-dot", "events-ring", "venues"], e);
            const f = hits[0];
            const { byId: B, eventById: E, venueById: V } = lookupRef.current;
            if (!f) {
              m.getCanvas().style.cursor = "";
              setHover(null);
              cbRef.current.onHover(null);
              return;
            }
            m.getCanvas().style.cursor = "pointer";
            const p = f.properties as Record<string, unknown>;
            if (f.layer.id.startsWith("cmp")) {
              const c = B.get(Number(p.id));
              if (c) {
                setHover({ kind: "composer", x: e.point.x, y: e.point.y, c });
                cbRef.current.onHover(c.id);
              }
            } else if (f.layer.id.startsWith("events")) {
              const ev = E.get(String(p.id));
              if (ev) setHover({ kind: "event", x: e.point.x, y: e.point.y, e: ev });
              cbRef.current.onHover(null);
            } else {
              const v = V.get(Number(p.id));
              if (v) setHover({ kind: "venue", x: e.point.x, y: e.point.y, v });
              cbRef.current.onHover(null);
            }
          });
          m.on("mouseout", () => {
            setHover(null);
            cbRef.current.onHover(null);
          });
          m.on("click", (e) => {
            const hits = pick(["cmp-departed", "events-dot", "events-ring"], e);
            const f = hits[0];
            if (!f) return;
            const p = f.properties as Record<string, unknown>;
            if (f.layer.id.startsWith("cmp")) cbRef.current.onSelect(Number(p.id));
            else {
              const ev = lookupRef.current.eventById.get(String(p.id));
              if (ev) cbRef.current.onEventPick(ev);
            }
          });

          const applyScale = () => {
            const z = m.getZoom();
            const k = Math.min(1.3, Math.max(0.55, 0.55 + (z - 2) * 0.22));
            m.getContainer().style.setProperty("--atlas-k", k.toFixed(3));
          };
          applyScale();
          // Labels re-flow every frame while zooming, so nothing jumps.
          let labelRaf = 0;
          const relabel = () => {
            if (labelRaf) return;
            labelRaf = requestAnimationFrame(() => {
              labelRaf = 0;
              layoutLabelsRef.current();
            });
          };
          m.on("zoom", () => {
            applyScale();
            relabel();
          });
          m.on("resize", relabel);

          // Trackpad: two-finger swipe pans, pinch zooms (like Figma / Apple Maps).
          // A classic mouse wheel keeps zooming.
          let trackpadUntil = 0;
          const onWheel = (e: WheelEvent) => {
            if (e.ctrlKey) return; // pinch → MapLibre's own zoom
            const now = performance.now();
            const looksLikeMouse =
              e.deltaMode !== 0 ||
              (e.deltaX === 0 && Math.abs(e.deltaY) >= 50 && Math.abs(e.deltaY % 1) < 1e-6 && now > trackpadUntil);
            if (looksLikeMouse) return;
            trackpadUntil = now + 300;
            e.preventDefault();
            e.stopPropagation();
            m.panBy([e.deltaX, e.deltaY], { animate: false });
          };
          m.getContainer().addEventListener("wheel", onWheel, { capture: true, passive: false });
          const steer = () => (userCamRef.current = performance.now() + 5000);
          m.getContainer().addEventListener("pointerdown", steer, { capture: true });
          m.getContainer().addEventListener("wheel", steer, { capture: true, passive: true });

          setReady(true);
        });

        map.on("error", (e) => {
          // Tile hiccups are routine; only a style failure is fatal.
          if (!map?.isStyleLoaded() && String(e?.error?.message ?? "").includes("style")) setFailed(true);
        });
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();

    return () => {
      cancelled = true;
      markersRef.current.forEach(({ marker }) => marker.remove());
      markersRef.current.clear();
      map?.remove();
      mapRef.current = null;
    };
  }, []);

  // ── Data: composers ─────────────────────────────────────────────────────
  const focusSet = useMemo(() => {
    const s = new Set<number>();
    if (selectedId != null) s.add(selectedId);
    if (hoveredId != null) s.add(hoveredId);
    pathIds?.forEach((id) => s.add(id));
    return s;
  }, [selectedId, hoveredId, pathIds]);

  useEffect(() => {
    const m = mapRef.current;
    if (!ready || !m) return;
    const src = m.getSource("composers") as GeoJSONSource | undefined;
    if (!src) return;
    // ── Fan out portraits that share a birthplace ──
    // Offsets are in base pixels and scale with the CSS zoom factor (--k), so the
    // rings grow and shrink continuously with the map instead of snapping after a zoom.
    const pinned = new Set<number>([...(selectedId != null ? [selectedId] : []), ...(pathIds ?? [])]);
    const isNewborn = (c: ExploreComposer) => c.birth >= year - 3 && c.birth <= year;
    const offset = new Map<number, [number, number]>();
    const clusters = new Map<string, ExploreComposer[]>();
    // Composers with an itinerary stand where they were living that year, not where they were born.
    const here = new Map<number, [number, number]>();
    for (const [id, list] of journeysBy) {
      const c = byId.get(id);
      if (c && isAlive(c, year)) {
        const p = placeAt(list, year + 0.5);
        if (p) here.set(id, p.at);
      }
    }
    for (const c of composers) {
      if (!isAlive(c, year) && !pinned.has(c.id)) continue;
      const at = here.get(c.id) ?? c.at;
      const key = `${at[0].toFixed(2)},${at[1].toFixed(2)}`;
      const g = clusters.get(key);
      if (g) g.push(c);
      else clusters.set(key, [c]);
    }
    const basePx = (c: ExploreComposer) => 20 + 16 * Math.sqrt(c.works / maxWorks);
    for (const g of clusters.values()) {
      // centre: the pinned one, then a newborn, then the most catalogued
      g.sort(
        (a, b) =>
          Number(pinned.has(b.id)) - Number(pinned.has(a.id)) ||
          Number(isNewborn(b)) - Number(isNewborn(a)) ||
          b.works - a.works
      );
      const S = Math.max(...g.map(basePx)) * 1.08;
      let ring = 0;
      let slot = 0;
      g.forEach((c, i) => {
        if (i === 0) return offset.set(c.id, [0, 0]);
        if (slot >= ring * 6) {
          ring += 1;
          slot = 0;
        }
        const ang = -Math.PI / 2 + (slot / (ring * 6)) * Math.PI * 2 + (ring % 2 ? 0 : Math.PI / (ring * 6));
        offset.set(c.id, [Math.cos(ang) * ring * S, Math.sin(ang) * ring * S]);
        slot += 1;
      });
    }

    const features: GeoJSON.Feature[] = [];
    for (const c of composers) {
      const focus = focusSet.has(c.id) ? 1 : 0;
      const state = isAlive(c, year) ? 1 : c.birth > year ? 0 : 2;
      if (state === 0 && !focus) continue;
      features.push({
        type: "Feature",
        geometry: { type: "Point", coordinates: offset.has(c.id) ? c.at : positions.get(c.id) ?? c.at },
        properties: {
          id: c.id,
          short: c.short,
          hex: c.hex,
          w: Math.sqrt(c.works / maxWorks),
          state,
          focus,
          newborn: c.birth >= year - 3 && c.birth <= year ? 1 : 0,
        },
      });
    }
    src.setData({ type: "FeatureCollection", features });

    // ── Portrait markers for the living (and anyone in focus) ──
    const ml = mlRef.current;
    if (!ml) return;
    const live = markersRef.current;
    const want = new Set<number>();
    for (const f of features) {
      const pr = f.properties as { id: number; state: number; focus: number; newborn: number; w: number; hex: string };
      if (pr.state !== 1 && !pr.focus) continue;
      want.add(pr.id);
      let entry = live.get(pr.id);
      if (entry?.leaving) {
        // Came back before it finished fading out (scrubbing back and forth).
        window.clearTimeout(entry.leaving);
        entry.leaving = undefined;
        entry.root.classList.remove("is-leaving");
      }
      if (!entry) {
        const c = byId.get(pr.id)!;
        const root = document.createElement("div");
        root.className = "atlas-avatar-root is-entering";
        // Next frame: drop the class so the portrait fades and grows in.
        requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove("is-entering")));
        const base = Math.round(20 + 16 * pr.w);
        root.style.setProperty("--s", `${base}px`);
        const face = document.createElement("button");
        face.type = "button";
        face.className = "atlas-avatar";
        face.setAttribute("aria-label", c.name);
        face.style.setProperty("--ring", c.hex);
        const label = document.createElement("span");
        label.className = "atlas-avatar-label";
        label.textContent = c.short;
        const inner = document.createElement("span");
        inner.className = "atlas-avatar-img";
        if (c.avatar) {
          const img = document.createElement("img");
          img.src = c.avatar;
          img.alt = "";
          img.loading = "lazy";
          img.referrerPolicy = "no-referrer";
          img.onerror = () => {
            img.remove();
            inner.textContent = initials(c.name);
          };
          inner.appendChild(img);
        } else inner.textContent = initials(c.name);
        face.appendChild(inner);
        root.appendChild(face);
        root.appendChild(label);
        face.addEventListener("click", (ev) => {
          ev.stopPropagation();
          cbRef.current.onSelect(c.id);
        });
        face.addEventListener("mouseenter", () => {
          const fr = face.getBoundingClientRect();
          const cr = m.getContainer().getBoundingClientRect();
          setHover({ kind: "composer", x: fr.left + fr.width / 2 - cr.left, y: fr.top - cr.top + 4, c });
          cbRef.current.onHover(c.id);
        });
        face.addEventListener("mouseleave", () => {
          setHover(null);
          cbRef.current.onHover(null);
        });
        const at0 = here.get(c.id) ?? c.at;
        const marker = new ml.Marker({ element: root, anchor: "center" }).setLngLat(at0).addTo(m);
        entry = { marker, root, face, label, at: at0, base, dx: 0, dy: 0, prio: 0, focus: false, labelW: 0 };
        live.set(pr.id, entry);
      }
      {
        const c = byId.get(pr.id)!;
        const span = Math.max(1, (c.death ?? new Date().getFullYear()) - c.birth);
        if (!journeysBy.has(pr.id) && !entry.root.style.getPropertyValue("--life")) {
          entry.root.style.setProperty("--life", Math.max(0, Math.min(1, (year - c.birth) / span)).toFixed(3));
        }
        entry.face.title = isAlive(c, year) ? `${c.name}, aged ${Math.max(0, year - c.birth)}` : c.name;
      }
      const [dx, dy] = offset.get(pr.id) ?? [0, 0];
      entry.dx = dx;
      entry.dy = dy;
      entry.root.style.setProperty("--dx", `${dx.toFixed(1)}px`);
      entry.root.style.setProperty("--dy", `${dy.toFixed(1)}px`);
      entry.focus = pr.focus === 1;
      entry.label.classList.toggle("is-focus", entry.focus);
      entry.face.classList.toggle("is-focus", pr.id === selectedId || (pathIds?.includes(pr.id) ?? false));
      entry.face.classList.toggle("is-newborn", pr.newborn === 1 && pr.state === 1);
      entry.face.classList.toggle("is-ghost", pr.state !== 1);
      // selected/hovered on top, then anyone just born, then by catalogue weight
      entry.prio = pr.focus ? 1000 : pr.newborn && pr.state === 1 ? 900 : Math.round(pr.w * 100);
      entry.root.style.zIndex = String(entry.prio);
    }
    for (const [id, entry] of live) {
      if (!want.has(id) && !entry.leaving) {
        entry.root.classList.add("is-leaving");
        entry.leaving = window.setTimeout(() => {
          entry.marker.remove();
          if (live.get(id) === entry) live.delete(id);
        }, FADE_MS);
      }
    }
    layoutLabelsRef.current();
  }, [ready, composers, positions, year, focusSet, maxWorks, byId, selectedId, pathIds, journeysBy]);

  // ── Travellers: portraits glide between the cities of their itinerary ──
  useEffect(() => {
    const m = mapRef.current;
    if (!ready || !m) return;
    let moved = false;
    for (const [id, list] of journeysBy) {
      const entry = markersRef.current.get(id);
      if (!entry) continue;
      const c = byId.get(id);
      const t = follow?.id === id ? follow.t : timeF;
      const at = follow?.id === id ? follow.at : placeAt(list, t)?.at;
      if (!at) continue;
      if (at[0] !== entry.at[0] || at[1] !== entry.at[1]) {
        entry.marker.setLngLat(at);
        entry.at = at;
        moved = true;
      }
      if (c) {
        const span = Math.max(1, (c.death ?? new Date().getFullYear()) - c.birth);
        entry.root.style.setProperty("--life", Math.max(0, Math.min(1, (t - c.birth) / span)).toFixed(4));
      }
    }
    // Every portrait's life arc grows continuously with the playhead, not once a year.
    for (const [id, entry] of markersRef.current) {
      if (journeysBy.has(id) || entry.leaving) continue;
      const c = byId.get(id);
      if (!c) continue;
      const span = Math.max(1, (c.death ?? new Date().getFullYear()) - c.birth);
      entry.root.style.setProperty("--life", Math.max(0, Math.min(1, (timeF - c.birth) / span)).toFixed(4));
    }
    if (moved) layoutLabelsRef.current();
  }, [ready, journeysBy, byId, timeF, follow, year, composers]);

  // ── Routes: faint for every traveller alive now; bright past + dashed future while following ──
  const followRouteKey = follow ? `${follow.id}:${Math.floor(follow.t * 24)}` : "";
  useEffect(() => {
    const m = mapRef.current;
    if (!ready || !m) return;
    const src = m.getSource("routes") as GeoJSONSource | undefined;
    if (!src) return;
    const features: GeoJSON.Feature[] = [];
    const line = (coords: Array<[number, number]>, props: Record<string, unknown>) => {
      if (coords.length > 1) features.push({ type: "Feature", geometry: { type: "LineString", coordinates: coords }, properties: props });
    };
    if (follow) {
      const list = journeysBy.get(follow.id);
      const { past, future } = routeSplit(list, follow.t);
      past[past.length - 1] = follow.at;
      future[0] = follow.at;
      // Only hint at the next leg: the whole future itinerary reads as a tangle.
      const next = future.slice(0, 2);
      line(next, { kind: "future" });
      line(past, { kind: "past" });
      const seenStops = new Map<string, { at: [number, number]; place: string; seen: boolean }>();
      for (const j of list ?? []) {
        const key = j.at.join(",");
        const prev = seenStops.get(key);
        const seen = j.s <= follow.t || !!prev?.seen;
        const isNext = next.length > 1 && next[1][0] === j.at[0] && next[1][1] === j.at[1];
        if (seen || isNext || prev) seenStops.set(key, { at: j.at, place: j.place.split(",")[0], seen });
      }
      for (const st of seenStops.values()) {
        features.push({ type: "Feature", geometry: { type: "Point", coordinates: st.at }, properties: { kind: "stop", place: st.place, seen: st.seen ? 1 : 0 } });
      }
    } else {
      for (const [id, list] of journeysBy) {
        const c = byId.get(id);
        if (!c || !isAlive(c, year)) continue;
        line(routeSplit(list, year + 0.5).past, { kind: "faint", hex: c.hex });
      }
    }
    src.setData({ type: "FeatureCollection", features });
    // follow.t is covered by followRouteKey (24 updates a story-year is plenty)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, journeysBy, byId, year, followRouteKey, follow?.id]);

  // ── Follow camera: fly in once, then drift after the traveller ──
  const followId = follow?.id ?? null;
  useEffect(() => {
    const m = mapRef.current;
    if (!ready || !m || followId == null || !follow) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dur = reduce ? 0 : 1400;
    // Hold the per-frame drift until the fly-in lands (jumpTo would cancel it).
    userCamRef.current = performance.now() + dur + 60;
    m.flyTo({ center: follow.at, zoom: Math.max(m.getZoom(), 5.4), duration: dur, essential: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, followId]);
  useEffect(() => {
    const m = mapRef.current;
    if (!ready || !m || !follow) return;
    if (m.isMoving() || performance.now() < userCamRef.current) return;
    const c = m.getCenter();
    const pc = m.project(c);
    const pt = m.project(follow.at);
    const dist = Math.hypot(pt.x - pc.x, pt.y - pc.y);
    if (dist < 2) return;
    // Ease toward the traveller; jump outright if they are far off screen.
    const k = dist > 600 ? 1 : 0.1;
    m.jumpTo({ center: [c.lng + (follow.at[0] - c.lng) * k, c.lat + (follow.at[1] - c.lat) * k] });
  }, [ready, follow]);

  // ── Speech bubble over the followed portrait ──
  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const momentId = follow?.moment?.id ?? null;
  useEffect(() => {
    const entry = followId != null ? markersRef.current.get(followId) : undefined;
    let b = bubbleRef.current;
    if (!entry || !follow?.moment) {
      b?.classList.remove("is-on");
      return;
    }
    if (!b) {
      b = document.createElement("div");
      b.className = "atlas-bubble";
      bubbleRef.current = b;
    }
    if (b.parentElement !== entry.root) entry.root.appendChild(b);
    const mo = follow.moment;
    b.replaceChildren();
    const body = document.createElement("p");
    if (mo.kind === "letter") {
      b.dataset.kind = "letter";
      body.textContent = `✉ Writing to ${mo.to ?? "a friend"}…`;
      b.appendChild(body);
    } else {
      b.dataset.kind = mo.kind;
      body.textContent = mo.body;
      b.appendChild(body);
      if (mo.paraphrase) {
        const tag = document.createElement("span");
        tag.className = "atlas-bubble-tag";
        tag.textContent = "paraphrase";
        b.appendChild(tag);
      }
    }
    entry.root.style.zIndex = "2000";
    // restart the pop-in
    b.classList.remove("is-on");
    void b.offsetWidth;
    b.classList.add("is-on");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [followId, momentId]);
  useEffect(() => {
    if (followId == null) bubbleRef.current?.remove();
  }, [followId]);

  // ── Portrait labels: greedy, collision-free, recomputed every zoom frame ──
  useEffect(() => {
    layoutLabelsRef.current = () => {
      const m = mapRef.current;
      if (!m) return;
      const z = m.getZoom();
      const k = Math.min(1.3, Math.max(0.55, 0.55 + (z - 2) * 0.22));
      const entries = [...markersRef.current.values()].filter((e) => !e.leaving);
      const circles = entries.map((e) => {
        const p = m.project(e.at);
        return { x: p.x + e.dx * k, y: p.y + e.dy * k, r: (e.base * k) / 2 + 1 };
      });
      const placed: Array<[number, number, number, number]> = [];
      const order = entries.map((e, i) => i).sort((a, b) => entries[b].prio - entries[a].prio);
      for (const i of order) {
        const e = entries[i];
        if (!e.labelW) e.labelW = e.label.offsetWidth || e.label.textContent!.length * 6.5;
        const c = circles[i];
        const x0 = c.x - e.labelW / 2;
        const y0 = c.y + c.r + 2;
        const box: [number, number, number, number] = [x0, y0, x0 + e.labelW, y0 + 14];
        const clash =
          !e.focus &&
          (placed.some((b) => b[0] < box[2] + 2 && b[2] + 2 > box[0] && b[1] < box[3] && b[3] > box[1]) ||
            circles.some((o, j) => j !== i && o.x + o.r > box[0] && o.x - o.r < box[2] && o.y + o.r > box[1] && o.y - o.r < box[3]));
        e.label.classList.toggle("is-hidden", clash);
        if (!clash) placed.push(box);
      }
    };
    layoutLabelsRef.current();
  }, []);

  // ── Historical borders: swap snapshot with a cross-fade ─────────────────
  const snap = borderSnapshot(year);
  useEffect(() => {
    const m = mapRef.current;
    if (!ready || !m) return;
    let cancelled = false;
    let swapTimer = 0;
    loadBorders(snap)
      .then((fc) => {
        if (cancelled) return;
        const src = m.getSource("borders") as GeoJSONSource | undefined;
        if (!src) return;
        const first = bordersOf == null;
        if (first) {
          src.setData(fc);
          setBordersOf(snap);
          return;
        }
        BORDER_LAYERS.forEach(([id, prop]) => m.getLayer(id) && m.setPaintProperty(id, prop, 0));
        swapTimer = window.setTimeout(() => {
          if (cancelled) return;
          src.setData(fc);
          BORDER_LAYERS.forEach(([id, prop]) => m.getLayer(id) && m.setPaintProperty(id, prop, BORDER_OPACITY[id]));
          setBordersOf(snap);
        }, 320);
        // warm the neighbouring snapshots for smooth playback
        const i = BORDER_YEARS.indexOf(snap);
        [BORDER_YEARS[i + 1], BORDER_YEARS[i - 1]].forEach((y) => y && loadBorders(y).catch(() => {}));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      window.clearTimeout(swapTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, snap]);

  // ── Data: venues (halls that have opened by this year) ──────────────────
  useEffect(() => {
    const m = mapRef.current;
    if (!ready || !m) return;
    const src = m.getSource("venues") as GeoJSONSource | undefined;
    src?.setData({
      type: "FeatureCollection",
      features: venues
        .filter((v) => v.opened != null && v.opened <= year)
        .map((v) => ({
          type: "Feature" as const,
          geometry: { type: "Point" as const, coordinates: v.at },
          properties: { id: v.id },
        })),
    });
  }, [ready, venues, year]);

  // ── Data: world events near this year ──────────────────────────────────
  useEffect(() => {
    const m = mapRef.current;
    if (!ready || !m) return;
    const src = m.getSource("events") as GeoJSONSource | undefined;
    if (!src) return;
    if (!showHistory) {
      src.setData(EMPTY);
      return;
    }
    const features: GeoJSON.Feature[] = [];
    for (const e of HISTORY_EVENTS) {
      if (!e.at) continue;
      const inSpan = e.end != null && year >= e.year && year <= e.end;
      const d = inSpan ? 0 : Math.abs(e.year - year);
      if (d > EVENT_WINDOW) continue;
      const p = inSpan ? 0.7 : 1 - d / (EVENT_WINDOW + 1);
      features.push({
        type: "Feature",
        geometry: { type: "Point", coordinates: e.at },
        properties: {
          id: e.id,
          hex: HISTORY_KIND_META[e.kind].hex,
          p,
          label: `${e.title} · ${e.year}`,
        },
      });
    }
    src.setData({ type: "FeatureCollection", features });
  }, [ready, year, showHistory]);

  // ── Data: influence arcs for the focused composer / traced path ─────────
  useEffect(() => {
    const m = mapRef.current;
    if (!ready || !m) return;
    const src = m.getSource("links") as GeoJSONSource | undefined;
    if (!src) return;
    const features: GeoJSON.Feature[] = [];
    const pos = (id: number) => positions.get(id) ?? byId.get(id)?.at;
    if (pathIds && pathIds.length > 1) {
      for (let i = 0; i < pathIds.length - 1; i++) {
        const a = pos(pathIds[i]);
        const b = pos(pathIds[i + 1]);
        if (a && b) {
          features.push({
            type: "Feature",
            geometry: { type: "LineString", coordinates: arc(a, b) },
            properties: { hex: "#f0d49a", path: 1 },
          });
        }
      }
    }
    const focus = selectedId ?? hoveredId;
    if (focus != null) {
      for (const r of relations) {
        if (r.s !== focus && r.t !== focus) continue;
        const a = pos(r.s);
        const b = pos(r.t);
        if (!a || !b) continue;
        features.push({
          type: "Feature",
          geometry: { type: "LineString", coordinates: arc(a, b) },
          properties: { hex: relationMeta(r.type).hex, path: 0 },
        });
      }
    }
    src.setData({ type: "FeatureCollection", features });
  }, [ready, relations, positions, byId, selectedId, hoveredId, pathIds]);

  // ── Camera: glide to the selected composer ──────────────────────────────
  useEffect(() => {
    const m = mapRef.current;
    if (!ready || !m || selectedId == null) return;
    const at = positions.get(selectedId);
    if (!at) return;
    m.flyTo({
      center: at,
      zoom: Math.max(m.getZoom(), 4.4),
      speed: 0.9,
      curve: 1.5,
      essential: true,
      padding: { top: 40, bottom: 40, left: 40, right: 40 },
    });
  }, [ready, selectedId, positions]);

  const hallCount = useMemo(() => venues.filter((v) => v.opened != null && v.opened <= year).length, [venues, year]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#100e0c]">
      <div ref={containerRef} className="!absolute inset-0 isolate h-full w-full" aria-label="Map of composers' birthplaces" role="application" />

      {/* vignette + grain */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_45%,rgba(5,4,3,0.75)_100%)]" />
      <div className="pointer-events-none absolute inset-0 opus-grain opacity-[0.07]" />

      {/* Legend: one quiet line, bottom-left (the live count lives in the transport bar) */}
      <div className="pointer-events-none absolute bottom-3 left-4 hidden items-center gap-3.5 rounded-md bg-[#0b0a09]/65 px-2.5 py-1.5 text-[11px] text-stone-400 backdrop-blur-sm sm:flex">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border-[1.5px] border-[#d4af6a] bg-[#2a241b]" /> Alive
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-[#7d7264]" /> Died
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full border border-[#f0d49a]" /> Just born
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-[#f3efe6]/50" /> {hallCount} {hallCount === 1 ? "hall" : "halls"}
        </span>
        {bordersOf != null && (
          <span className="flex items-center gap-1.5">
            <span className="h-px w-2.5 bg-[#d4af6a]/70" /> Borders of <span className="tabular-nums text-stone-300">{bordersOf}</span>
          </span>
        )}
      </div>

      {/* HUD: zoom + views */}
      <div className="absolute right-3 top-3 flex flex-col gap-1">
        {[
          { label: "Zoom in", icon: Plus, fn: () => mapRef.current?.zoomIn() },
          { label: "Zoom out", icon: Minus, fn: () => mapRef.current?.zoomOut() },
          { label: "Europe", icon: Crosshair, fn: () => mapRef.current?.flyTo({ ...EUROPE_VIEW, speed: 1.1 }) },
          { label: "World", icon: Globe2, fn: () => mapRef.current?.flyTo({ ...WORLD_VIEW, speed: 1.1 }) },
        ].map(({ label, icon: Icon, fn }) => (
          <button
            key={label}
            type="button"
            onClick={fn}
            title={label}
            aria-label={label}
            className="grid h-8 w-8 place-items-center rounded-lg border border-[#d4af6a]/20 bg-[#0b0a09]/80 text-stone-300 backdrop-blur transition hover:border-[#d4af6a]/60 hover:text-[#f0d49a]"
          >
            <Icon className="h-3.5 w-3.5" />
          </button>
        ))}
      </div>

      <div className="pointer-events-none absolute bottom-1.5 right-3 max-w-[calc(100%-1.5rem)] truncate text-[9.5px] text-stone-600 sm:bottom-3 sm:right-4">
        Borders:{" "}
        <a
          href="https://github.com/aourednik/historical-basemaps"
          target="_blank"
          rel="noreferrer"
          className="pointer-events-auto underline decoration-stone-700 underline-offset-2 hover:text-stone-400"
        >
          historical-basemaps
        </a>
        <span className="hidden sm:inline"> (GPL-3.0)</span> · © OpenFreeMap · OpenStreetMap
      </div>

      {/* Tooltip */}
      {hover && (
        <div
          className="pointer-events-none absolute z-10 max-w-[16rem] -translate-x-1/2 -translate-y-[calc(100%+14px)] rounded-lg border border-[#d4af6a]/25 bg-[#0b0a09]/95 px-3 py-2 shadow-[0_10px_30px_-10px_rgba(0,0,0,0.9)] backdrop-blur"
          style={{ left: hover.x, top: hover.y }}
        >
          {hover.kind === "composer" && (
            <>
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full" style={{ background: hover.c.hex }} />
                <span className="font-serif text-sm text-[#f3efe6]">{hover.c.name}</span>
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-stone-400">
                {hover.c.birth}–{hover.c.death ?? ""} ·{" "}
                {(isAlive(hover.c, year) && placeAt(journeysBy.get(hover.c.id), timeF)?.label) || shortPlace(hover.c.place) || hover.c.nationality}
              </div>
              <div className="mt-1 text-[10px] text-[#d4af6a]">
                {isAlive(hover.c, year) ? `Aged ${year - hover.c.birth} in ${year}` : hover.c.birth > year ? `Born in ${hover.c.birth - year} yrs` : `Died ${year - (hover.c.death ?? year)} yrs ago`}
              </div>
            </>
          )}
          {hover.kind === "event" && (
            <>
              <div className="font-mono text-[10px] uppercase tracking-[0.14em]" style={{ color: HISTORY_KIND_META[hover.e.kind].hex }}>
                {HISTORY_KIND_META[hover.e.kind].label} · {hover.e.year}
                {hover.e.end ? `–${hover.e.end}` : ""}
              </div>
              <div className="mt-0.5 text-[13px] leading-snug text-[#f3efe6]">{hover.e.title}</div>
              {hover.e.note && <div className="mt-1 text-[11px] leading-snug text-stone-400">{hover.e.note}</div>}
            </>
          )}
          {hover.kind === "venue" && (
            <>
              <div className="text-[13px] text-[#f3efe6]">{hover.v.name}</div>
              <div className="mt-0.5 font-mono text-[10px] text-stone-400">
                {hover.v.city} · opened {hover.v.opened}
              </div>
            </>
          )}
        </div>
      )}

      {failed && (
        <div className="absolute inset-0 grid place-items-center bg-[#0b0a09]/90 p-6 text-center">
          <div>
            <p className="font-serif text-lg text-[#f3efe6]">The map couldn&apos;t load</p>
            <p className="mt-1 text-sm text-stone-400">
              Your browser may have WebGL turned off. The timeline, network and dispatch still work.
            </p>
          </div>
        </div>
      )}
      {!ready && !failed && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <span className="font-mono text-[10px] uppercase tracking-[0.3em] text-[#d4af6a]/70 animate-pulse">
            Charting the continent…
          </span>
        </div>
      )}
    </div>
  );
}

export const AtlasMap = memo(AtlasMapImpl);
