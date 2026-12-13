import type { ExploreJourney, ExploreMoment } from "./types";

export interface LivingPlace {
  at: [number, number];
  /** Where they are, or "Salzburg → Munich" while travelling. */
  label: string;
  travelling: boolean;
  note: string | null;
  /** The stay currently in effect (or the one being left). */
  stay: ExploreJourney | null;
}

/** Group by composer, each list sorted by start time. */
export function indexJourneys(journeys: ExploreJourney[]) {
  const by = new Map<number, ExploreJourney[]>();
  for (const j of journeys) {
    const list = by.get(j.c);
    if (list) list.push(j);
    else by.set(j.c, [j]);
  }
  by.forEach((l) => l.sort((a, b) => a.s - b.s));
  return by;
}

export function indexMoments(moments: ExploreMoment[]) {
  const by = new Map<number, ExploreMoment[]>();
  for (const m of moments) {
    const list = by.get(m.c);
    if (list) list.push(m);
    else by.set(m.c, [m]);
  }
  by.forEach((l) => l.sort((a, b) => a.t - b.t));
  return by;
}

const ease = (x: number) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);

/**
 * Where a composer is at fractional year t. Between two stays the position is
 * interpolated along the road (eased), so the portrait glides from city to city.
 */
export function placeAt(list: ExploreJourney[] | undefined, t: number): LivingPlace | null {
  if (!list?.length) return null;
  if (t <= list[0].s) return { at: list[0].at, label: list[0].place, travelling: false, note: list[0].note, stay: list[0] };
  for (let i = 0; i < list.length; i++) {
    const j = list[i];
    const end = j.e ?? (list[i + 1]?.s ?? Infinity);
    if (t >= j.s && t <= end) return { at: j.at, label: j.place, travelling: false, note: j.note, stay: j };
    const next = list[i + 1];
    if (next && t > end && t < next.s) {
      if (next.place === j.place) return { at: j.at, label: j.place, travelling: false, note: j.note, stay: j };
      const f = ease((t - end) / (next.s - end));
      return {
        at: [j.at[0] + (next.at[0] - j.at[0]) * f, j.at[1] + (next.at[1] - j.at[1]) * f],
        label: `${j.place} → ${next.place}`,
        travelling: true,
        note: null,
        stay: j,
      };
    }
  }
  const last = list[list.length - 1];
  return { at: last.at, label: last.place, travelling: false, note: last.note, stay: last };
}

/** The route as line coordinates, split into travelled-so-far and still-to-come. */
export function routeSplit(list: ExploreJourney[] | undefined, t: number) {
  const past: Array<[number, number]> = [];
  const future: Array<[number, number]> = [];
  if (!list?.length) return { past, future };
  const here = placeAt(list, t);
  for (const j of list) {
    if (j.s <= t) {
      const prev = past[past.length - 1];
      if (!prev || prev[0] !== j.at[0] || prev[1] !== j.at[1]) past.push(j.at);
    }
  }
  if (here) past.push(here.at);
  future.push(here ? here.at : list[0].at);
  for (const j of list) {
    if (j.s > t) {
      const prev = future[future.length - 1];
      if (prev[0] !== j.at[0] || prev[1] !== j.at[1]) future.push(j.at);
    }
  }
  return { past, future };
}
