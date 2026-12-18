import { describe, expect, it } from "vitest";
import { partLabel, partRank } from "./score-parts";

describe("partLabel", () => {
  it.each([
    ["IMSLP717675_Symphony_No_5_Cellos", "Cello"],
    ["IMSLP43312-PMLP05726-Dvorak-Sym5.Violin1.pdf", "Violin I"],
    ["Violin II", "Violin II"],
    ["Flute 1, 2", "Flute 1, 2"],
  ])("%s is %s", (part_name, label) => {
    expect(partLabel({ part_name })).toBe(label);
  });

  it("doesn't take a bass clarinet for a double bass", () => {
    expect(partLabel({ part_name: "Bass Clarinet" })).toBe("Bass Clarinet");
  });

  it("falls back to the file's name, then says it has none", () => {
    expect(partLabel({ part_name: null, imslp_filename: "IMSLP1234-Viola.pdf" })).toBe("Viola");
    expect(partLabel({})).toBe("Unnamed part");
  });
});

it("puts the strings in score order", () => {
  const parts = ["Cello", "Flute", "Viola", "Violin II", "Double Bass", "Violin I"];
  expect(parts.sort((a, b) => partRank(a) - partRank(b))).toEqual(["Violin I", "Violin II", "Viola", "Cello", "Double Bass", "Flute"]);
});
