import { expect, it } from "vitest";
import { resolvePdfGesture } from "./pdf-gesture";

it("leaves a click or a small wobble unmarked", () => {
  expect(resolvePdfGesture("strings", 8, 9).active).toBe(false);
  expect(resolvePdfGesture("strings", 0, 14).markType).toBe("down_bow");
});

it("follows the dominant direction for a string player's bow or thumb", () => {
  expect(resolvePdfGesture("strings", 8, -35).markType).toBe("up_bow");
  expect(resolvePdfGesture("strings", -35, 8).markType).toBe("thumb");
});

it("steps through string fingerings at the distances shown on the ruler", () => {
  expect([14, 35, 36, 58, 80, 200].map((dx) => resolvePdfGesture("strings", dx, 0).fingerIndex))
    .toEqual([1, 1, 2, 3, 4, 4]);
});

it("puts left and right piano fingerings on opposite sides of the staff", () => {
  expect(resolvePdfGesture("piano", -95, 0)).toMatchObject({ fingerIndex: 5, placement: "below_staff" });
  expect(resolvePdfGesture("piano", 95, 0)).toMatchObject({ fingerIndex: 5, placement: "above_finger" });
});
