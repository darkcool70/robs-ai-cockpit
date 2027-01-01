import { describe, expect, it } from "vitest";
import type { CliDialog, Session } from "./api";
import { askOf, stuckOf } from "./cliDialog";

const d = (kind: CliDialog["kind"], options: string[], text: string[] = []): CliDialog => ({ kind, options, text, cursor: 0 });

describe("a question on a CLI's screen", () => {
  it("is asked in the user's words, the choices keep their place", () => {
    const a = askOf(d("folder", ["No, exit", "Yes, I trust this folder"], ["Trust this folder?", "C:\\x", "Learn more: https://y.z/a"]), "Lea", true);
    expect(a.title).toBe("Darf Lea in diesem Ordner arbeiten?");
    expect(a.detail).toBe("Agenten können dort Dateien lesen und ändern und Programme starten. C:\\x");
    expect(a.options.map((o) => [o.n, o.label, o.tone])).toEqual([[0, "Nein, beenden", "no"], [1, "Ja, vertrauen", "yes"]]);
  });
  it("keeps the words of choices nobody knows", () => {
    expect(askOf(d("other", ["By date", "By place"]), "Lea", true).options.map((o) => o.label)).toEqual(["By date", "By place"]);
    expect(askOf(d("permission", ["Yes, proceed (y)", "Yes, and don't ask again for `git push` (p)", "No, and tell Codex what to do differently (esc)"]), "Cody", true).options.map((o) => o.label)).toEqual(["Ja", "Ja, nicht mehr fragen", "Nein"]);
  });
  it("knows what the user can settle", () => {
    const s = (runtime: object) => ({ id: "s", kind: "agent", accountId: "a", name: "Lea", runtime: { running: true, status: "idle", ...runtime } }) as unknown as Session;
    expect(stuckOf(s({}))).toBeNull();
    expect(stuckOf(s({ dialog: d("other", ["a", "b"]) }))).toBe("ask");
    expect(stuckOf(s({ notice: "Your text is in the input box but was not sent" }))).toBe("unsent");
    expect(stuckOf(s({ notice: "Not started yet: it takes longer than usual" }))).toBe("slow");
    expect(stuckOf(s({ status: "error", error: { kind: "auth", message: "401", at: 1 } }))).toBe("login");
    expect(stuckOf(s({ running: false, dialog: d("other", ["a", "b"]) }))).toBeNull();
  });
});
