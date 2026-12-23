import { expect, test } from "vitest";
import { dragTarget, rowShift } from "../src/lib/routineDrag";

test("stable thresholds when crossing rows of different heights and reversing", () => {
  const centers = [32, 124, 220, 294];
  expect([124, 219, 220, 221, 220, 219, 31].map(y => dragTarget(centers, y, 1)))
    .toEqual([1, 1, 2, 2, 2, 1, 0]);
  expect(dragTarget(centers, 700, 0)).toBe(3);
  expect(dragTarget(centers, -50, 3)).toBe(0);
});
test("only the rows crossed by the dragged task make space", () => {
  const shifts = (from: number, to: number) => [0,1,2,3].map(i => rowShift(i, from, to, 75));
  expect(shifts(1,3)).toEqual([0,0,-75,-75]);
  expect(shifts(2,0)).toEqual([75,75,0,0]);
  expect(shifts(2,2)).toEqual([0,0,0,0]);
});
