import { describe, expect, it, vi } from "vitest";

vi.mock("./api", () => ({ api: {} }));
const { dialogKeys, dialogOptions, isTrustDialog } = await import("./dialogKeys");

const DOWN = "\x1b[B";
const UP = "\x1b[A";

// Claude Code 2.1.336, a new folder (as seen in the probe run): the cursor is on "No, exit"
const TRUST_21 = [
  "──────────────────────────────────────────",
  " Accessing workspace:",
  " C:\\Users\\x\\cafe-website",
  " Quick safety check: Is this a project you created or one you trust? (Like your",
  " own code, a well-known open source project, or work from your team). If not,",
  " take a moment to review what's in this folder first.",
  " Claude Code'll be able to read, edit, and execute files here.",
  " Security guide",
  "",
  " ❯ No, exit",
  "   Yes, I trust this folder",
  "",
  " Enter to confirm · Esc to cancel",
  "",
].join("\n");

// older Claude: numbered, the cursor on "1. Yes, proceed"
const TRUST_OLD = " Do you trust the files in this folder?\n\n ❯ 1. Yes, proceed\n   2. No, exit\n\n Enter to confirm · Esc to exit";

const PERMISSION = [
  " Bash command",
  "   npm run build",
  " Do you want to proceed?",
  " ❯ 1. Yes",
  "   2. Yes, and don't ask again for npm run build commands in C:\\x",
  "   3. No, and tell Claude what to do differently (esc)",
].join("\n");

describe("answering a CLI's select dialog", () => {
  it("reads the options of the cursor's block and where the cursor is", () => {
    expect(dialogOptions(TRUST_21)).toEqual({ options: ["No, exit", "Yes, I trust this folder"], cursor: 0 });
    expect(dialogOptions(TRUST_OLD)).toEqual({ options: ["Yes, proceed", "No, exit"], cursor: 0 });
    expect(dialogOptions(PERMISSION)?.options).toHaveLength(3);
    expect(dialogOptions("just some output\n> not a menu")).toEqual({ options: ["not a menu"], cursor: 0 });
  });

  it("moves to yes before Enter when the cursor is on No (Claude 2.1)", () => {
    expect(dialogKeys(TRUST_21, true)).toEqual([DOWN, "\r"]);
    expect(dialogKeys(TRUST_21, false)).toEqual(["\r"]);
  });

  it("Enter alone when the cursor is on yes, arrows up or down to no", () => {
    expect(dialogKeys(TRUST_OLD, true)).toEqual(["\r"]);
    expect(dialogKeys(TRUST_OLD, false)).toEqual([DOWN, "\r"]);
    expect(dialogKeys(PERMISSION, false)).toEqual([DOWN, DOWN, "\r"]);
    expect(dialogKeys(TRUST_21.replace(" ❯ No, exit\n   Yes", "   No, exit\n ❯ Yes"), false)).toEqual([UP, "\r"]);
  });

  it("nothing it understands: null (the caller falls back to Enter / Esc)", () => {
    expect(dialogKeys("plain output, no dialog", true)).toBeNull();
    expect(dialogKeys(" ❯ Option A\n   Option B", true)).toBeNull();
  });

  it("knows the trust question", () => {
    expect(isTrustDialog(TRUST_21)).toBe(true);
    expect(isTrustDialog(TRUST_OLD)).toBe(true);
    expect(isTrustDialog(PERMISSION)).toBe(false);
    expect(isTrustDialog("Claude Code didn't start because this folder isn't trusted.")).toBe(false);
  });
});
