import { beforeEach, describe, expect, it } from "vitest";
import {
  hideOnboarding, markChatUsed, onboardingVisible, openOnboarding, resetOnboardingForTest, setupCount, setupDone, setupSteps, snoozeOnboarding,
} from "./onboarding";

const cli = (provider: string, path: string | null) => ({ provider: provider as "claude", path });
const acc = (authStatus: string) => ({ authStatus: authStatus as "connected" });

describe("setupSteps", () => {
  it("starts with nothing done and step 1 as the current one", () => {
    const s = setupSteps({ clis: [cli("claude", null)], accounts: [], projects: [] });
    expect(s.map((x) => x.done)).toEqual([false, false, false]);
    expect(s.map((x) => x.current)).toEqual([true, false, false]);
  });
  it("counts claude or codex as found, other tools not", () => {
    expect(setupSteps({ clis: [cli("gemini", "/x")], accounts: [], projects: [] })[0].done).toBe(false);
    expect(setupSteps({ clis: [cli("codex", "C:/codex")], accounts: [], projects: [] })[0].done).toBe(true);
  });
  it("needs a connected account", () => {
    expect(setupSteps({ clis: [], accounts: [acc("logged-out"), acc("expired")], projects: [] })[1].done).toBe(false);
    expect(setupSteps({ clis: [], accounts: [acc("logged-out"), acc("connected")], projects: [] })[1].done).toBe(true);
  });
  it("step 3 is done by a project or by the chat", () => {
    expect(setupSteps({ clis: [], accounts: [], projects: [{ id: "p" }] })[2].done).toBe(true);
    expect(setupSteps({ clis: [], accounts: [], projects: [] }, true)[2].done).toBe(true);
  });
  it("counts and finishes", () => {
    const input = { clis: [cli("claude", "/c")], accounts: [acc("connected")], projects: [] };
    expect(setupCount(input)).toBe("2/3");
    expect(setupDone(input)).toBe(false);
    expect(setupSteps(input).map((x) => x.current)).toEqual([false, false, true]);
    expect(setupCount(input, true)).toBe("3/3");
    expect(setupDone(input, true)).toBe(true);
  });
});

describe("state", () => {
  beforeEach(() => resetOnboardingForTest());
  const st = (o: Partial<{ later: boolean; forced: boolean; hidden: boolean; chatUsed: boolean }> = {}) => ({ later: false, forced: false, hidden: false, chatUsed: false, ...o });
  it("shows only while not done, not hidden and not snoozed", () => {
    expect(onboardingVisible(st(), false)).toBe(true);
    expect(onboardingVisible(st(), true)).toBe(false);
    expect(onboardingVisible(st({ hidden: true }), false)).toBe(false);
    expect(onboardingVisible(st({ later: true }), false)).toBe(false);
    expect(onboardingVisible(st({ forced: true, hidden: true }), true)).toBe(true);
  });
  it("actions do not throw without a browser store", () => {
    markChatUsed();
    snoozeOnboarding();
    hideOnboarding();
    openOnboarding();
  });
});
