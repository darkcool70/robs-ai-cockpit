import { describe, expect, it } from "vitest";
import { viewLabel } from "./viewLabels";

describe("viewLabel", () => {
  it("names the views in German by default and in English when chosen", () => {
    expect(viewLabel("assistants", false)).toBe("Assistenten");
    expect(viewLabel("overview", false)).toBe("Übersicht");
    expect(viewLabel("assistants", true)).toBe("Assistants");
    expect(viewLabel("overview", true)).toBe("Overview");
  });

  it("has a German name for every view in the sidebar", () => {
    const views = ["overview", "workspace", "assistants", "voice", "tasks", "review", "pins", "loops", "accounts", "usage", "history", "security", "settings"] as const;
    for (const v of views) expect(viewLabel(v, false)).not.toBe(v);
    expect(new Set(views.map((v) => viewLabel(v, false))).size).toBe(views.length);
  });
});
