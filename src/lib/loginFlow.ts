import type { Account, AuthStatus, Provider } from "./api";

/** State of the login process (the utility terminal session) as the dialog sees it. */
export type ProcState = "starting" | "running" | "exited";

/** What the dialog knew about the account before the login started. */
export interface Baseline {
  status: AuthStatus;
  email: string | null;
}

export type StepState = "pending" | "active" | "done" | "failed";

export interface FlowView {
  /** The three steps: sign in in the browser, check, done. */
  steps: [StepState, StepState, StepState];
  phase: "working" | "success" | "failed";
  headline: string;
}

export function baselineOf(a: Pick<Account, "authStatus" | "authEmail">): Baseline {
  return { status: a.authStatus, email: a.authEmail ?? null };
}

/** Process state from what the store knows about the login session. */
export function procState(
  s: { status?: string; endedAt?: string | null; runtime?: { running: boolean } | null } | null | undefined,
): ProcState {
  if (!s) return "starting";
  if (s.runtime) return s.runtime.running ? "running" : "exited";
  if (s.endedAt || s.status === "stopped" || s.status === "failed") return "exited";
  return "running";
}

/**
 * Has the login really happened? "connected" alone is not enough when the account was already
 * connected before (switching account): then the CLI has to finish (exit 0) or report another login.
 */
export function isLoggedIn(opts: {
  baseline: Baseline;
  status: AuthStatus;
  email: string | null;
  proc: ProcState;
  exitCode: number | null;
}): boolean {
  if (opts.status !== "connected") return false;
  if (opts.baseline.status !== "connected") return true;
  const changed = !!opts.email && opts.email !== opts.baseline.email;
  return changed || (opts.proc === "exited" && (opts.exitCode ?? 0) === 0);
}

export function flowView(opts: {
  loggedIn: boolean;
  proc: ProcState;
  hasLoginUrl: boolean;
  /** ms since the process started */
  elapsedMs: number;
  /** the final status check after the process exit has finished */
  finalChecked: boolean;
  startError: boolean;
  /** a code from the browser was just handed to the CLI */
  codeSent?: boolean;
}): FlowView {
  if (opts.loggedIn) return { steps: ["done", "done", "done"], phase: "success", headline: "Logged in" };
  if (opts.startError) return { steps: ["failed", "pending", "pending"], phase: "failed", headline: "The login could not be started" };
  if (opts.proc === "exited") {
    if (!opts.finalChecked) return { steps: ["done", "active", "pending"], phase: "working", headline: "Checking the login…" };
    return { steps: ["done", "failed", "pending"], phase: "failed", headline: "The login ended without a connected account" };
  }
  // The code went back to the CLI: the browser part is done.
  if (opts.codeSent) return { steps: ["done", "active", "pending"], phase: "working", headline: "Checking the login…" };
  // The page is on its way until the CLI printed its link, or a few seconds passed.
  const opening = opts.proc === "starting" || (!opts.hasLoginUrl && opts.elapsedMs < 6000);
  return {
    steps: ["active", "pending", "pending"],
    phase: "working",
    headline: opening ? "Opening the sign-in page…" : "Waiting for you to sign in. This window notices it by itself.",
  };
}

export const STEP_LABELS = ["Sign in in the browser", "Check the login", "Done"] as const;
export const STEP_LABELS_DE = ["Im Browser anmelden", "Anmeldung prüfen", "Fertig"] as const;

/** The headlines of `flowView` in German. */
const HEADLINE_DE: Record<string, string> = {
  "Logged in": "Angemeldet",
  "The login could not be started": "Die Anmeldung ließ sich nicht starten",
  "Checking the login…": "Prüfe die Anmeldung …",
  "The login ended without a connected account": "Die Anmeldung endete ohne verbundenes Konto",
  "Opening the sign-in page…": "Die Anmeldeseite wird geöffnet …",
  "Waiting for you to sign in. This window notices it by itself.": "Warte auf deine Anmeldung. Dieses Fenster merkt es von selbst.",
};
export const headlineDe = (h: string): string => HEADLINE_DE[h] ?? h;

/** One line: what will happen for this provider. */
export function loginInstruction(provider: Provider, name: string, device = false, de = false): string {
  if (de) {
    if (device) return `Gleich erscheint hier ein kurzer Code. Öffne die Anmeldeseite, gib ihn dort ein und melde dich mit dem Konto an, das du für ${name} willst.`;
    switch (provider) {
      case "claude":
        return `Ein neues privates Browserfenster öffnet sich, damit du das Konto für ${name} wählen kannst. Melde dich dort an – das Cockpit merkt es.`;
      case "codex":
        return `Dein Standardbrowser öffnet sich. Ist dort das falsche ChatGPT-Konto angemeldet, nimm „Anmeldung im privaten Fenster öffnen“ oder die Anmeldung per Gerätecode.`;
      case "copilot":
        return `Melde dich im Browser mit deinem GitHub-Konto an. Braucht GitHub einen Einmal-Code, erscheint er hier: Gib ihn auf github.com/login/device ein.`;
      case "antigravity":
        return `Melde dich im Browser mit deinem Google-Konto an. Was dabei gefragt wird, beantwortest du hier mit einem Klick.`;
      default:
        return `Melde dich bei ${name} an. Was dabei gefragt wird, erscheint hier.`;
    }
  }
  if (device) {
    return `A short code appears here in a moment. Open the sign-in page, enter it there and sign in with the account you want for ${name}.`;
  }
  switch (provider) {
    case "claude":
      return `A fresh private browser window opens so you can choose the account for ${name}. Sign in there — the cockpit notices it.`;
    case "codex":
      return `Your default browser opens. If it is signed in to the wrong ChatGPT account, use "Open login in private window" or the device code login.`;
    case "copilot":
      return `Sign in with your GitHub account in the browser. If GitHub needs a one-time code, it appears here: enter it on github.com/login/device.`;
    case "antigravity":
      return `Sign in with your Google account in the browser. Whatever it asks on the way, you answer here with a click.`;
    default:
      return `Sign in to ${name}. Whatever it asks on the way appears here.`;
  }
}

/** agy never reports its Google login (it stays in the system keyring) and keeps running after it:
 *  "connected" only means installed there, so the person says when the sign-in is done. */
export function confirmsByHand(provider: Provider): boolean {
  return provider === "antigravity";
}

/** The sessions of this account that are running right now (the backend refuses a login then). */
export function blockingSessions<T extends { id: string; name: string; accountId: string | null; runtime?: { running: boolean } | null }>(
  sessions: Record<string, T> | T[],
  accountId: string,
): T[] {
  const list = Array.isArray(sessions) ? sessions : Object.values(sessions);
  return list.filter((s) => s.accountId === accountId && !!s.runtime?.running);
}

/** Is this the backend's "stop the account's sessions first" refusal? */
export function isRunningSessionsError(message: string): boolean {
  return /sessions before changing its login/i.test(message);
}

export interface StopTexts {
  title: string;
  explain: string;
  confirm: string;
  cancel: string;
  stopping: string;
  timeout: string;
}

/** Texts of the "sessions are running" step; German unless the UI language is English. */
export function stopTexts(en: boolean, names: string[]): StopTexts {
  const list = names.join(", ");
  return en
    ? {
        title: names.length === 1 ? `Still running for this account: ${list}` : `Still running for this account (${names.length}): ${list}`,
        explain: "The login needs these sessions stopped. Afterwards they start again by themselves.",
        confirm: "Stop them and log in",
        cancel: "Cancel",
        stopping: "Stopping the sessions…",
        timeout: "The sessions did not stop in time. Please try again in a moment.",
      }
    : {
        title: names.length === 1 ? `Läuft noch für dieses Konto: ${list}` : `Laufen noch für dieses Konto (${names.length}): ${list}`,
        explain: "Für die Anmeldung müssen diese Sitzungen gestoppt sein. Danach starten sie von selbst wieder.",
        confirm: "Stoppen und anmelden",
        cancel: "Abbrechen",
        stopping: "Sitzungen werden gestoppt …",
        timeout: "Die Sitzungen wurden nicht rechtzeitig gestoppt. Bitte gleich noch einmal versuchen.",
      };
}

/** Providers whose login CLI offers a device-code variant. */
export function hasDeviceLogin(provider: Provider): boolean {
  return provider === "codex";
}
