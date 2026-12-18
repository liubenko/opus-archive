import { describe, expect, it } from "vitest";
import { GB, planRoom, type SpaceEntry } from "./score-space";

const DAY = 86_400_000;
const NOW = 400 * DAY;
const score = (id: string, openedDaysAgo: number, change: Partial<SpaceEntry> = {}): SpaceEntry => ({
  id,
  fileSize: GB,
  fileName: `IMSLP${id}.pdf`,
  imslpFileId: id,
  scoreFileId: null,
  savedAt: 0,
  openedAt: NOW - openedDaysAgo * DAY,
  countFrom: null,
  keep: false,
  ...change,
});
const own = { fileName: "My part.pdf", imslpFileId: null };
const ids = (list: SpaceEntry[]) => list.map((e) => e.id);

describe("planRoom", () => {
  it("removes the score unused the longest first", () => {
    const plan = planRoom([score("1", 1), score("2", 50)], { limitBytes: 2 * GB, idleDays: null }, NOW, GB);
    expect(ids(plan.remove)).toEqual(["2"]);
    expect(plan.fits).toBe(true);
  });

  it("never removes a kept score, the open one or the reader's own file", () => {
    const entries = [score("1", 90, { keep: true }), score("2", 80), score("3", 70, own)];
    const plan = planRoom(entries, { limitBytes: 3 * GB, idleDays: null }, NOW, GB, "2");
    expect(plan).toEqual({ remove: [], ask: [], fits: false });
  });

  it("asks about the reader's own unused files", () => {
    const plan = planRoom([score("1", 40), score("2", 40, own), score("3", 5)], { limitBytes: 10 * GB, idleDays: 30 }, NOW);
    expect(ids(plan.remove)).toEqual(["1"]);
    expect(ids(plan.ask)).toEqual(["2"]);
  });
});
