import { describe, expect, it } from "vitest";
import { NAV_GROUPS, navOf, tabsOf, viewLabel } from "./viewLabels";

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

describe("the sidebar in two groups (AL.6)", () => {
  it("every view is reachable: in the sidebar or as a tab of a page in it", () => {
    const all = ["chat", "overview", "workspace", "assistants", "voice", "tasks", "review", "pins", "loops", "accounts", "usage", "history", "security", "settings"] as const;
    const side = NAV_GROUPS.flatMap((g) => g.views);
    expect(side.length).toBeLessThanOrEqual(10);
    for (const v of all) expect(side).toContain(navOf(v));
  });
  it("a moved view lights its page and shows the page's tabs", () => {
    expect(navOf("usage")).toBe("accounts");
    expect(navOf("loops")).toBe("tasks");
    expect(navOf("pins")).toBe("history");
    expect(navOf("security")).toBe("settings");
    expect(tabsOf("security")).toEqual(["settings", "security"]);
    expect(tabsOf("chat")).toBeNull();
  });
});
