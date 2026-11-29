import { describe, expect, it } from "vitest";
import { cantAnswer, cantAnswerSpeech, continueLabel, holdsMessages, limitAlternative, limitResetAt } from "./cantAnswer";

const session = (status: string, error?: { kind: string; message: string; at: number }) => ({ runtime: { status, error, attention: null, turnEndedAt: 5 } }) as never;
// Saturday 14.11.2026, 21:44 local time
const AT = new Date(2026, 10, 14, 21, 44, 41).getTime();
const LIMIT = "You've hit your 5-hour limit · resets 2:20am (Europe/Berlin)";

describe("the assistant cannot answer", () => {
  it("knows why: a limit, a failed turn — or nothing is wrong", () => {
    expect(cantAnswer(session("rate-limited", { kind: "limit", message: LIMIT, at: AT }))).toEqual({ kind: "limit", message: LIMIT, at: AT });
    expect(cantAnswer(session("error", { kind: "auth", message: "Login expired", at: 9 }))).toMatchObject({ kind: "auth" });
    expect(cantAnswer(session("error"))).toMatchObject({ kind: "unknown", at: 5 });
    expect(cantAnswer(session("working"))).toBeNull();
    expect(cantAnswer(session("waiting"))).toBeNull();
    expect(cantAnswer(undefined)).toBeNull();
  });

  it("reads when a limit resets from the CLI's words", () => {
    const next = limitResetAt(LIMIT, AT)!;
    expect(new Date(next).getDate()).toBe(15);
    expect([new Date(next).getHours(), new Date(next).getMinutes()]).toEqual([2, 20]);
    expect(new Date(limitResetAt("You've hit your weekly limit · resets 11pm", AT)!).getHours()).toBe(23);
    expect(new Date(limitResetAt("limit reached, resets at 14:30", AT)!).getDate()).toBe(15);
    expect(limitResetAt("usage limit reached", AT)).toBeNull();
  });

  it("says it once and plainly — no waiting phrases", () => {
    const c = cantAnswer(session("rate-limited", { kind: "limit", message: LIMIT, at: AT }))!;
    expect(cantAnswerSpeech(c)).toBe("Mein Kontingent ist aufgebraucht. Ab 2:20 Uhr kann ich weitermachen.");
    expect(cantAnswerSpeech(c, true)).toBe("My usage limit is used up. I can go on at 2:20 am.");
    expect(cantAnswerSpeech({ kind: "limit", message: "limit", at: AT })).toContain("Kontingent ist aufgebraucht");
    for (const kind of ["auth", "model", "server", "network", "request", "unknown"] as const) {
      const say = cantAnswerSpeech({ kind, message: "", at: 0 });
      expect(say.length).toBeGreaterThan(20);
      expect(say).not.toMatch(/moment|gleich|warte|bescheid/i);
    }
  });

  it("holds new messages only while the limit is in force", () => {
    const c = cantAnswer(session("rate-limited", { kind: "limit", message: LIMIT, at: AT }))!;
    expect(holdsMessages(c, AT + 60_000)).toBe(true);
    expect(holdsMessages(c, limitResetAt(LIMIT, AT)! + 1000)).toBe(false);
    expect(holdsMessages({ kind: "limit", message: "limit", at: AT }, AT + 60_000)).toBe(true);
    expect(holdsMessages({ kind: "server", message: "", at: AT }, AT)).toBe(false);
    expect(holdsMessages(null)).toBe(false);
  });

  it("offers another account for a used-up limit, in the room's language", () => {
    const c = cantAnswer(session("rate-limited", { kind: "limit", message: LIMIT, at: AT }))!;
    expect(cantAnswerSpeech(c, false, { label: "Codex" })).toBe("Mein Kontingent ist aufgebraucht. Ich kann sofort mit Codex weitermachen – sag einfach ja.");
    expect(cantAnswerSpeech(c, true, { label: "Codex" })).toBe("My usage limit is used up. I can go on right away with Codex — just say yes.");
    expect(cantAnswerSpeech({ kind: "auth", message: "", at: 0 }, false, { label: "Codex" })).toBe(cantAnswerSpeech({ kind: "auth", message: "", at: 0 }));
    expect(continueLabel({ accountName: "Rob Codex" })).toBe("Mit Rob Codex weitermachen");
    expect(continueLabel({ accountName: "Rob Codex" }, true)).toBe("Continue with Rob Codex");
  });
});

describe("the account to go on with", () => {
  const acc = (id: string, provider: string, authStatus = "connected") => ({ id, name: `N-${id}`, provider, authStatus }) as never;
  const accounts = [acc("c1", "claude"), acc("c2", "claude"), acc("x1", "codex"), acc("g1", "copilot"), acc("x2", "codex", "needs-login")];
  const stuck = { accountId: "c1", runtime: { status: "rate-limited" } } as never;
  const cur = { provider: "claude" as const, accountId: "c1" };
  const w = (usedPercent: number) => [{ usedPercent }] as never;

  it("prefers another account of the same provider, with the most quota left", () => {
    const more = [...accounts, acc("c3", "claude")];
    const o = limitAlternative(cur, more, { c2: w(60), c3: w(10), x1: w(0) }, [stuck]);
    expect(o).toEqual({ accountId: "c3", accountName: "N-c3", provider: "claude", label: "N-c3" });
  });

  it("goes to the other board provider when the same one has nobody left", () => {
    const o = limitAlternative(cur, accounts, { c2: w(99), x1: w(30) }, [stuck]);
    expect(o).toEqual({ accountId: "x1", accountName: "N-x1", provider: "codex", label: "Codex" });
    expect(limitAlternative(cur, accounts, {}, [stuck, { accountId: "c2", runtime: { status: "rate-limited" } } as never])?.provider).toBe("codex");
  });

  it("skips avoided, logged-out and free-tier accounts — and says nothing when there is none", () => {
    expect(limitAlternative(cur, accounts, {}, [stuck], Date.now(), new Set(["c2", "x1"]))).toBeNull();
    expect(limitAlternative(cur, [acc("c1", "claude"), acc("g1", "copilot"), acc("x2", "codex", "needs-login")], {}, [stuck])).toBeNull();
  });

  it("a Codex operator goes on with another Codex account first, then Claude", () => {
    const o = limitAlternative({ provider: "codex", accountId: "x1" }, [...accounts, acc("x3", "codex")], {}, []);
    expect(o?.accountId).toBe("x3");
    expect(limitAlternative({ provider: "codex", accountId: "x1" }, accounts, {}, [])?.provider).toBe("claude");
  });
});
