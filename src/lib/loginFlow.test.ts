import { describe, expect, it } from "vitest";
import { baselineOf, blockingSessions, confirmsByHand, flowView, headlineDe, hasDeviceLogin, isLoggedIn, isRunningSessionsError, loginInstruction, procState, stopTexts } from "./loginFlow";

describe("blockingSessions", () => {
  const mk = (id: string, accountId: string | null, running?: boolean) => ({ id, name: `S${id}`, accountId, runtime: running === undefined ? null : { running } });
  it("lists only running sessions of that account", () => {
    const all = { a: mk("a", "x", true), b: mk("b", "x", false), c: mk("c", "y", true), d: mk("d", "x"), e: mk("e", null, true) };
    expect(blockingSessions(all, "x").map((s) => s.id)).toEqual(["a"]);
    expect(blockingSessions(Object.values(all), "y").map((s) => s.id)).toEqual(["c"]);
    expect(blockingSessions(all, "z")).toEqual([]);
  });
});

describe("isRunningSessionsError", () => {
  it("recognises the backend refusal", () => {
    expect(isRunningSessionsError("Stop this account's sessions before changing its login. Other accounts can keep running.")).toBe(true);
    expect(isRunningSessionsError("bad provider")).toBe(false);
  });
});

describe("stopTexts", () => {
  it("is German by default and English on request", () => {
    expect(stopTexts(false, ["A"]).confirm).toBe("Stoppen und anmelden");
    expect(stopTexts(true, ["A"]).confirm).toBe("Stop them and log in");
  });
  it("promises that they start again", () => {
    expect(stopTexts(false, ["A"]).explain).toContain("von selbst wieder");
    expect(stopTexts(true, ["A"]).explain).toContain("by themselves");
  });
  it("names the sessions", () => {
    expect(stopTexts(false, ["A", "B"]).title).toContain("A, B");
    expect(stopTexts(true, ["A", "B"]).title).toContain("(2)");
  });
});

const out = { status: "logged-out" as const, email: null };
const inn = { status: "connected" as const, email: "a@x.de" };

describe("procState", () => {
  it("is starting without a session", () => {
    expect(procState(undefined)).toBe("starting");
  });
  it("follows the runtime flag", () => {
    expect(procState({ runtime: { running: true } })).toBe("running");
    expect(procState({ runtime: { running: false } })).toBe("exited");
  });
  it("falls back to status without runtime", () => {
    expect(procState({ status: "starting" })).toBe("running");
    expect(procState({ status: "stopped" })).toBe("exited");
  });
});

describe("isLoggedIn", () => {
  it("connected after being logged out counts at once", () => {
    expect(isLoggedIn({ baseline: out, status: "connected", email: null, proc: "running", exitCode: null })).toBe(true);
  });
  it("not connected is never success", () => {
    expect(isLoggedIn({ baseline: out, status: "logged-out", email: null, proc: "exited", exitCode: 0 })).toBe(false);
  });
  it("an already connected account needs the process to finish or another login", () => {
    expect(isLoggedIn({ baseline: inn, status: "connected", email: "a@x.de", proc: "running", exitCode: null })).toBe(false);
    expect(isLoggedIn({ baseline: inn, status: "connected", email: "b@x.de", proc: "running", exitCode: null })).toBe(true);
    expect(isLoggedIn({ baseline: inn, status: "connected", email: "a@x.de", proc: "exited", exitCode: 0 })).toBe(true);
    expect(isLoggedIn({ baseline: inn, status: "connected", email: "a@x.de", proc: "exited", exitCode: 1 })).toBe(false);
  });
  it("baselineOf reads status and email", () => {
    expect(baselineOf({ authStatus: "expired", authEmail: undefined })).toEqual({ status: "expired", email: null });
  });
});

describe("flowView", () => {
  const base = { loggedIn: false, proc: "running" as const, hasLoginUrl: false, elapsedMs: 0, finalChecked: false, startError: false };
  it("starts at step 1", () => {
    expect(flowView(base).steps).toEqual(["active", "pending", "pending"]);
    expect(flowView({ ...base, proc: "starting" }).steps[0]).toBe("active");
  });
  it("waits for the person once the link is there or time passed", () => {
    expect(flowView(base).headline).toContain("Opening");
    for (const v of [flowView({ ...base, hasLoginUrl: true }), flowView({ ...base, elapsedMs: 7000 })]) {
      expect(v.steps).toEqual(["active", "pending", "pending"]);
      expect(v.headline).toContain("Waiting");
      expect(headlineDe(v.headline)).toContain("Warte");
    }
  });
  it("moves to step 2 when a code was handed over", () => {
    expect(flowView({ ...base, hasLoginUrl: true, codeSent: true }).steps).toEqual(["done", "active", "pending"]);
  });
  it("success finishes all steps", () => {
    const v = flowView({ ...base, loggedIn: true });
    expect(v.phase).toBe("success");
    expect(v.steps).toEqual(["done", "done", "done"]);
  });
  it("exit: checks first, then fails", () => {
    expect(flowView({ ...base, proc: "exited" }).phase).toBe("working");
    const f = flowView({ ...base, proc: "exited", finalChecked: true });
    expect(f.phase).toBe("failed");
    expect(f.steps[1]).toBe("failed");
  });
  it("a start error fails step 1", () => {
    expect(flowView({ ...base, proc: "starting", startError: true }).steps[0]).toBe("failed");
  });
});

describe("loginInstruction", () => {
  it("names the account and differs per provider", () => {
    expect(loginInstruction("claude", "Claude A")).toContain("Claude A");
    expect(loginInstruction("codex", "Codex")).toContain("default browser");
    expect(loginInstruction("copilot", "C")).toContain("github.com/login/device");
    expect(loginInstruction("codex", "Codex", true)).toContain("code");
  });
  it("never sends anyone to a terminal", () => {
    for (const p of ["claude", "codex", "copilot", "antigravity", "custom"] as const)
      for (const de of [true, false])
        for (const device of [true, false]) expect(loginInstruction(p, "X", device, de)).not.toMatch(/\b(terminal|CLI|agy)\b/i);
  });
  it("only agy needs the word of the person", () => {
    expect(confirmsByHand("antigravity")).toBe(true);
    expect(confirmsByHand("claude")).toBe(false);
  });
  it("only codex has a device login", () => {
    expect(hasDeviceLogin("codex")).toBe(true);
    expect(hasDeviceLogin("claude")).toBe(false);
  });
});
