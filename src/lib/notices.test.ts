import { describe, expect, it } from "vitest";
import { isNotStarted, ownNotice } from "./notices";

describe("the cockpit's own notices", () => {
  it("says them in the user's language, with the name", () => {
    expect(ownNotice("Not started yet: it takes longer than usual", "Jana", true)).toBe("Jana kommt nicht hoch. Ein Neustart hilft meistens.");
    expect(ownNotice("It asks something before it can go on", "Jana", true)).toMatch(/^Jana fragt dich etwas/);
    expect(ownNotice("Your text is in the input box but was not sent", "Jana", false)).toMatch(/Jana's input box/);
  });
  it("leaves the CLI's words alone", () => {
    expect(ownNotice("Claude needs your permission to use Bash", "Jana", true)).toBeNull();
    expect(isNotStarted("Claude needs your permission")).toBe(false);
    expect(isNotStarted(null)).toBe(false);
  });
});
