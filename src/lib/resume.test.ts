import { describe, expect, it } from "vitest";
import { paneCapacity, resumable, resumeTexts, splitForResume } from "./resume";

const s = (name: string, o: Record<string, unknown> = {}) => ({ id: name, name, kind: "agent", closed: false, runtime: null, ...o }) as never;

describe("resume", () => {
  it("offers only open agents that are not running, in order, once", () => {
    const sessions = {
      a: s("a"),
      b: s("b", { runtime: { running: true } }),
      c: s("c", { kind: "login" }),
      d: s("d", { closed: true }),
      e: s("e"),
    };
    expect(resumable(["e", "a", "b", "c", "d", "gone", "a"], sessions).map((x) => x.name)).toEqual(["e", "a"]);
  });

  it("computes pane room", () => {
    expect(paneCapacity(true, 3, 4, 8)).toBe(1);
    expect(paneCapacity(false, 1, 4, 8)).toBe(5);
    expect(paneCapacity(false, 0, 8, 8)).toBe(0);
  });

  it("splits by capacity but always moves at least one", () => {
    expect(splitForResume([1, 2, 3], 2)).toEqual({ now: [1, 2], later: [3] });
    expect(splitForResume([1, 2], 0)).toEqual({ now: [1], later: [2] });
  });

  it("speaks German unless English", () => {
    expect(resumeTexts(["A", "B"], false).text).toBe("2 Agenten liefen beim Beenden: A, B");
    expect(resumeTexts(["A"], true).text).toContain("1 agent was running");
  });
});
