import { describe, expect, it } from "vitest";
import { PACES, paceOf } from "./voicePace";

describe("the voice's pace", () => {
  it("nothing set is normal; each preset is recognised", () => {
    expect(paceOf({})).toBe("normal");
    expect(paceOf({ ...PACES.calm })).toBe("calm");
    expect(paceOf({ ...PACES.fast, voiceAutoSend: false })).toBe("fast");
  });
  it("one value tuned by hand: no preset", () => {
    expect(paceOf({ voiceSilenceMs: 2500 })).toBeNull();
  });
});
