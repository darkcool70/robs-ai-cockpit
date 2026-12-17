import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";
import { api, type ReleaseUpdate } from "./api";
import { useApp } from "../store";
import { tr } from "./lang";
import { confirmDialog } from "./confirm";

/** Updates from GitHub (AL.12): looked for 20 s after the start and every 6 hours; a newer
 *  version is offered in a calm bar ("Jetzt neu starten" / "Später"). */
export const FIRST_CHECK_MS = 20_000;
export const EVERY_MS = 6 * 3_600_000;

interface ReleaseState {
  current: string | null;
  update: ReleaseUpdate | null;
  /** the version the user said "Später" to: not offered again until a newer one comes */
  later: string | null;
  checkedAt: number | null;
  phase: "idle" | "checking" | "fetching" | "error";
  progress: number | null;
  error: string | null;
}

export const useRelease = create<ReleaseState>(() => ({ current: null, update: null, later: typeof localStorage === "undefined" ? null : localStorage.getItem("updateLater"), checkedAt: null, phase: "idle", progress: null, error: null }));

/** The bar shows a version that is there and not put off. (pure) */
export function offered(update: ReleaseUpdate | null, later: string | null): boolean {
  return !!update && update.version !== later;
}

export async function checkRelease(auto: boolean): Promise<ReleaseUpdate | null> {
  if (auto && useApp.getState().settings.autoUpdate === false) return null;
  useRelease.setState({ phase: "checking", error: null });
  try {
    const r = await api.releaseUpdateCheck(auto);
    useRelease.setState({ current: r.current, update: r.update, checkedAt: Date.now(), phase: "idle" });
    return r.update;
  } catch (e) {
    // the check on its own stays silent (offline, no release yet); asked for, it says why
    useRelease.setState({ phase: auto ? "idle" : "error", error: String(e), checkedAt: Date.now() });
    return null;
  }
}

export function putOff() {
  const v = useRelease.getState().update?.version ?? null;
  if (v) localStorage.setItem("updateLater", v);
  useRelease.setState({ later: v });
}

/** Fetch, install and start the new version – after a yes when sessions are running. */
export async function installRelease(): Promise<void> {
  const running = Object.values(useApp.getState().sessions).filter((s) => s.runtime?.running).length;
  if (running && !(await confirmDialog({
    title: tr("Jetzt neu starten?", "Restart now?"),
    text: tr(`${running} Sitzung(en) laufen. Sie halten an und lassen sich nach dem Neustart fortsetzen.`, `${running} session(s) are running. They stop and can be resumed after the restart.`),
    ok: tr("Neu starten", "Restart"),
  }))) return;
  useRelease.setState({ phase: "fetching", progress: 0, error: null });
  const off = await listen<{ got: number; total: number | null }>("release-update-progress", (e) => {
    useRelease.setState({ progress: e.payload.total ? Math.min(1, e.payload.got / e.payload.total) : null });
  });
  try {
    await api.releaseUpdateInstall();
  } catch (e) {
    useRelease.setState({ phase: "error", error: String(e) });
    useApp.getState().toast(`${tr("Update gescheitert", "Update failed")}: ${String(e)}`, "error");
  } finally {
    off();
  }
}

let started = false;
/** The checks on their own; once per main window. */
export function startReleaseChecks() {
  if (started) return;
  started = true;
  window.setTimeout(() => void checkRelease(true), FIRST_CHECK_MS);
  window.setInterval(() => void checkRelease(true), EVERY_MS);
}
