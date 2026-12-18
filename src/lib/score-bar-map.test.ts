import { describe, expect, it } from "vitest";
import {
  barAtTime,
  buildBarTimeline,
  fitToAnchors,
  measuresFromCount,
  playOrder,
  splitRest,
  timeAtBar,
  upsertTap,
  type BarBox,
  type BarMeasure,
} from "./score-bar-map";

const bars = (count: number, changes: Record<number, Partial<BarMeasure>> = {}): BarMeasure[] =>
  measuresFromCount(count).map((m, i) => ({ ...m, ...changes[i + 1] }));
const played = (measures: BarMeasure[], skip?: string[]) => playOrder(measures, skip).map((s) => measures[s.i].n).join(" ");
const box = (x0: number, x1: number, a?: number): BarBox => ({ p: 1, x0, x1, y0: 0.1, y1: 0.2, a });

describe("playOrder", () => {
  it("plays a repeated section twice", () => {
    expect(played(bars(4, { 2: { rs: true }, 3: { re: 2 } }))).toBe("1 2 3 2 3 4");
  });

  it("takes the first ending, then the second", () => {
    expect(played(bars(4, { 2: { e: [1], re: 2 }, 3: { e: [2] } }))).toBe("1 2 1 3 4");
  });

  it("goes straight to the last ending when the repeat is left out", () => {
    expect(played(bars(4, { 2: { e: [1], re: 2 }, 3: { e: [2] } }), ["2"])).toBe("1 3 4");
  });
});

describe("buildBarTimeline", () => {
  it("shares the movement's time out by bar length when nothing is tapped", () => {
    const tl = buildBarTimeline(bars(4, { 4: { beats: 2 } }), [], { start: 10, end: 20 })!;
    expect(tl.synced).toBe(false);
    expect(tl.starts).toEqual([10, 12, 14, 16, 20]);
  });

  it("keeps each time through a repeat apart", () => {
    const measures = bars(3, { 2: { re: 2 } });
    const tl = buildBarTimeline(measures, [{ m: "1", sec: 0 }, { m: "1", k: 2, sec: 4 }, { m: "3", sec: 10 }], null)!;
    expect(tl.synced).toBe(true);
    expect(timeAtBar(tl, 1)).toBe(2);
    expect(timeAtBar(tl, 1, 8)).toBe(7);
    expect(barAtTime(tl, 7.5)).toMatchObject({ index: 1, k: 2 });
  });

  it("ignores a tap that runs backwards", () => {
    const tl = buildBarTimeline(bars(4), [{ m: "1", sec: 0 }, { m: "3", sec: 4 }, { m: "2", sec: 5 }], null)!;
    expect(tl.starts.slice(0, 4)).toEqual([0, 2, 4, 6]);
  });

  it("has no timeline without bars, or without any time to go by", () => {
    expect(buildBarTimeline([], [], { start: 0, end: 10 })).toBeNull();
    expect(buildBarTimeline(bars(4), [], null)).toBeNull();
  });
});

describe("upsertTap", () => {
  it("drops later bars that would now sound too early", () => {
    const measures = bars(4);
    const points = [{ m: "1", sec: 0 }, { m: "3", sec: 4 }, { m: "4", sec: 9 }];
    expect(upsertTap(points, measures, playOrder(measures), 1, 5)).toEqual([
      { m: "1", sec: 0 },
      { m: "2", sec: 5 },
      { m: "4", sec: 9 },
    ]);
  });
});

describe("fitToAnchors", () => {
  it("folds a false barline away between two pinned numbers", () => {
    const { boxes } = fitToAnchors([box(0, 0.3, 0), box(0.3, 0.35), box(0.35, 0.7), box(0.7, 1, 2)], 0);
    expect(boxes).toHaveLength(3);
    expect(boxes.map((b) => b.a).filter((a) => a !== undefined)).toEqual([0, 2]);
  });

  it("never folds the bars of a long rest", () => {
    const rest = splitRest(box(0.2, 0.5), 3);
    const { boxes } = fitToAnchors([box(0, 0.2, 0), ...rest, box(0.5, 0.6), box(0.6, 0.8), box(0.8, 1, 5)], 0);
    expect(boxes.filter((b) => b.r === 3)).toHaveLength(3);
  });
});
