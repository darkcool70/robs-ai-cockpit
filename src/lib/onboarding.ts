// Geführter Einstieg „Los geht's“: drei Schritte (KI-Programm, Konto, Loslegen). Reine Logik plus
// ein kleiner Zustand (localStorage `cockpit.onboarding.v1` + Speicher für „Später“/„Wieder öffnen“).
import { useSyncExternalStore } from "react";
import type { Account, CliInfo, Project } from "./api";

export type SetupStepId = "cli" | "account" | "start";
export interface SetupStep {
  id: SetupStepId;
  done: boolean;
  /** the first step that is not done yet */
  current: boolean;
}
export interface SetupInput {
  clis: Pick<CliInfo, "provider" | "path">[];
  accounts: Pick<Account, "authStatus">[];
  projects: Pick<Project, "id">[];
}

export const ONBOARDING_KEY = "cockpit.onboarding.v1";

interface Saved {
  hidden: boolean;
  chatUsed: boolean;
}

function readSaved(): Saved {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(ONBOARDING_KEY) : null;
    const j = raw ? JSON.parse(raw) : {};
    return { hidden: j?.hidden === true, chatUsed: j?.chatUsed === true };
  } catch {
    return { hidden: false, chatUsed: false };
  }
}
function writeSaved(patch: Partial<Saved>) {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(ONBOARDING_KEY, JSON.stringify({ ...readSaved(), ...patch }));
  } catch {
    /* no storage: the state just lives in memory this time */
  }
}

/** Pure: the three steps with their state. `chatUsed` counts like a project for step 3. */
export function setupSteps(input: SetupInput, chatUsed = false): SetupStep[] {
  const done = [
    input.clis.some((c) => (c.provider === "claude" || c.provider === "codex") && !!c.path),
    input.accounts.some((a) => a.authStatus === "connected"),
    input.projects.length > 0 || chatUsed,
  ];
  const ids: SetupStepId[] = ["cli", "account", "start"];
  const firstOpen = done.findIndex((d) => !d);
  return ids.map((id, i) => ({ id, done: done[i], current: i === firstOpen }));
}
export const setupDone = (input: SetupInput, chatUsed = false) => setupSteps(input, chatUsed).every((s) => s.done);
/** „2/3“ */
export const setupCount = (input: SetupInput, chatUsed = false) => {
  const s = setupSteps(input, chatUsed);
  return `${s.filter((x) => x.done).length}/${s.length}`;
};

// ---- Zustand ----
interface Mem {
  later: boolean;
  forced: boolean;
  saved: Saved;
}
let mem: Mem = { later: false, forced: false, saved: readSaved() };
const listeners = new Set<() => void>();
const set = (patch: Partial<Mem>) => {
  mem = { ...mem, ...patch };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** Step 3 is done once the user has used the chat. */
export function markChatUsed() {
  writeSaved({ chatUsed: true });
  set({ saved: { ...mem.saved, chatUsed: true } });
}
/** Close until the next start. */
export function snoozeOnboarding() {
  set({ later: true, forced: false });
}
/** Never show on its own again (the status bar chip still opens it). */
export function hideOnboarding() {
  writeSaved({ hidden: true });
  set({ saved: { ...mem.saved, hidden: true }, forced: false });
}
/** Open it again (status bar chip, command palette). */
export function openOnboarding() {
  set({ forced: true });
}
export function closeOnboarding() {
  set({ forced: false, later: true });
}
/** Test helper. */
export function resetOnboardingForTest() {
  mem = { later: false, forced: false, saved: { hidden: false, chatUsed: false } };
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(ONBOARDING_KEY);
  } catch { /* ignore */ }
}

export interface OnboardingState {
  later: boolean;
  forced: boolean;
  hidden: boolean;
  chatUsed: boolean;
}
export function useOnboardingState(): OnboardingState {
  const m = useSyncExternalStore(subscribe, () => mem);
  return { later: m.later, forced: m.forced, hidden: m.saved.hidden, chatUsed: m.saved.chatUsed };
}

/** Pure: does the onboarding window show itself right now? */
export function onboardingVisible(st: OnboardingState, done: boolean): boolean {
  return st.forced || (!done && !st.hidden && !st.later);
}
