import { describe, expect, it } from "vitest";
import { isNotStarted, ownNotice } from "./notices";

describe("the cockpit's own notices", () => {
  it("says them in the user's language, with the name", () => {
    expect(ownNotice("Not started yet: look at its terminal, or restart it", "Jana", true)).toBe("Jana kommt nicht hoch. Sieh ins Terminal oder starte neu.");
    expect(ownNotice("Answer the dialog in the terminal (e.g. trust this folder) — your queued task is sent right after", "Jana", true)).toMatch(/^Jana wartet auf eine Antwort/);
    expect(ownNotice("Your text is in the input box but was not sent: press Enter in the terminal", "Jana", false)).toMatch(/Jana's input box/);
  });
  it("leaves the CLI's words alone", () => {
    expect(ownNotice("Claude needs your permission to use Bash", "Jana", true)).toBeNull();
    expect(isNotStarted("Claude needs your permission")).toBe(false);
    expect(isNotStarted(null)).toBe(false);
  });
});
