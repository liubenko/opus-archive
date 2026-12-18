import { expect, it } from "vitest";
import { isWantedPdf } from "./score-names";

it("matches by IMSLP number, whatever the rest is called", () => {
  expect(isWantedPdf("IMSLP27317-renamed.pdf", { imslpFileId: "IMSLP27317" })).toBe(true);
  expect(isWantedPdf("IMSLP27318-Cello.pdf", { imslpFilename: "IMSLP27317-Cello.pdf" })).toBe(false);
});

it("matches a second download by name", () => {
  expect(isWantedPdf("Dvorak_Cello (1).pdf", { imslpFilename: "Dvorak Cello.pdf" })).toBe(true);
});

it("matches nothing when no file is wanted", () => {
  expect(isWantedPdf("", {})).toBe(false);
});
