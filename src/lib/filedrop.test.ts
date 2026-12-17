import { describe, expect, it } from "vitest";
import { insideRect } from "./filedrop";

describe("insideRect", () => {
  const r = { left: 10, top: 20, right: 110, bottom: 220 };
  it("is true inside and on the edge", () => {
    expect(insideRect(r, 50, 50)).toBe(true);
    expect(insideRect(r, 10, 20)).toBe(true);
  });
  it("is false outside", () => {
    expect(insideRect(r, 5, 50)).toBe(false);
    expect(insideRect(r, 50, 230)).toBe(false);
  });
});
