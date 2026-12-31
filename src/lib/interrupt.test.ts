import { describe, expect, it } from "vitest";
import { afterInterruption, isEcho } from "./interrupt";

const SAID = "Bei uns arbeitet gerade Anna an der Startseite. Bert fragt dich: Netto oder brutto?";

describe("interrupting by word", () => {
  it("its own voice from the speakers is no interruption", () => {
    expect(isEcho("arbeitet gerade Anna an der Startseite", SAID)).toBe(true);
    expect(isEcho("Bei uns arbeitet gerade Hanna an der Startseite", SAID)).toBe(true);
  });
  it("your words are, also when they repeat one of its own", () => {
    for (const s of ["Netto", "Stopp", "Anna, warte", "Marketing, wie steht's bei euch?", "Was macht Anna an der Startseite genau?"]) expect(isEcho(s, SAID), s).toBe(false);
  });
  it("noise and silence let it go on, words do not", () => {
    expect(afterInterruption("", false, SAID)).toBe("goOn");
    expect(afterInterruption("Untertitel der Amara.org-Community", true, SAID)).toBe("goOn");
    expect(afterInterruption("Stopp", false, SAID)).toBe("words");
  });
});
