import { describe, expect, it } from "vitest";
import { clearBottom } from "./keepClear";

describe("what sits in the corner covers no input", () => {
  const box = (top: number, right = 1200, width = 400, height = 100) => ({ top, right, width, height });
  it("goes above the field and the question over it", () => {
    expect(clearBottom([box(700)], 800, 800, 32)).toBe(108);
    expect(clearBottom([box(700), box(620)], 800, 800, 32)).toBe(188);
  });
  it("stays down when nothing is in the way", () => {
    expect(clearBottom([], 800, 800, 32)).toBe(32);
    expect(clearBottom([box(700, 600)], 800, 800, 32)).toBe(32);
    expect(clearBottom([box(700, 1200, 0, 0)], 800, 800, 32)).toBe(32);
    expect(clearBottom([box(100)], 800, 800, 32)).toBe(32);
  });
});
