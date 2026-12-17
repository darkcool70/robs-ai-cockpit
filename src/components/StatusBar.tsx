import { useEffect, useState } from "react";
import { api, type DevServer } from "../lib/api";
import { useApp } from "../store";
import { cx } from "./ui";
import { currentWindows, resetLabel } from "../lib/format";
import { openOnboarding, setupCount, setupDone, useOnboardingState } from "../lib/onboarding";
import { uiEn } from "../lib/uiLang";

const AUTH_DOT: Record<string, string> = {
  connected: "bg-ok",
  "connected-api": "bg-warn",
  "logged-out": "bg-err",
  expired: "bg-err",
  error: "bg-err",
  unknown: "bg-faint",
};

/** Servers the agents of the sessions left running: a small chip, a list to open or stop them. */
function DevServerChip({ t }: { t: (de: string, en: string) => string }) {
  const [list, setList] = useState<DevServer[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let live = true;
    const load = () => {
      if (document.hidden) return;
      api.devServers().then((l) => live && setList(l), () => {});
    };
    load();
    const timer = window.setInterval(load, 10_000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, []);
  if (list.length === 0) return null;
  const stop = (s: DevServer) => api.devServerStop(s.pid).then(() => api.devServers().then(setList), () => {});
  return (
    <span className="relative">
      <button className="rounded px-1 hover:bg-hover hover:text-fg" title={t("Server, die eine Sitzung gestartet hat", "Servers a session has started")} onClick={() => setOpen((o) => !o)}>
        <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-ok" />
        {list.length} {t("Dev-Server", list.length === 1 ? "dev server" : "dev servers")}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute bottom-6 right-0 z-50 min-w-[300px] rounded-md border border-line bg-panel p-1.5 text-fg shadow-lg">
            {list.map((s) => (
              <div key={s.pid + ":" + s.port} className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-hover">
                <span className="tabular w-11 shrink-0 text-fg/90">:{s.port}</span>
                <span className="min-w-0 flex-1 truncate" title={s.sessionName ?? ""}>
                  {s.name.replace(/\.exe$/i, "")}
                  {s.sessionName && <span className="text-faint"> · {s.sessionName}</span>}
                </span>
                <button className="rounded border border-line px-1.5 hover:bg-hover" onClick={() => void api.devServerOpen(s.url).catch(() => {})}>{t("Öffnen", "Open")}</button>
                <button className="rounded border border-line px-1.5 hover:bg-hover hover:text-err" onClick={() => void stop(s)}>{t("Stoppen", "Stop")}</button>
              </div>
            ))}
          </div>
        </>
      )}
    </span>
  );
}

export function StatusBar() {
  const accounts = useApp((s) => s.accounts);
  const quota = useApp((s) => s.quota);
  const sessions = useApp((s) => s.sessions);
  const clis = useApp((s) => s.clis);
  const projects = useApp((s) => s.projects);
  const onb = useOnboardingState();
  const setup = { clis, accounts, projects };
  const setupOpen = !setupDone(setup, onb.chatUsed);
  const setView = useApp((s) => s.setView);
  const en = useApp((s) => uiEn(s.settings));
  const t = (de: string, english: string) => (en ? english : de);
  const running = Object.values(sessions).filter((s) => s.runtime?.running).length;

  return (
    <footer className="flex h-6 items-center gap-4 border-t border-line bg-panel px-2 text-[11px] text-muted">
      {setupOpen && (
        <button className="rounded border border-accent/50 bg-accent/10 px-1.5 text-accent hover:bg-accent/20" title={t("Geführte Einrichtung öffnen", "Open the guided setup")} onClick={openOnboarding}>
          {t("Einrichtung", "Setup")} {setupCount(setup, onb.chatUsed)}
        </button>
      )}
      <button className="flex items-center gap-1.5 hover:text-fg" onClick={() => setView("accounts")}>
        {accounts.length === 0 && !setupOpen && <span className="text-faint">{t("Kein Konto – lege eins unter Konten an", "No accounts — add one in Accounts")}</span>}
        {accounts.map((a) => {
          const q = currentWindows(quota[a.id]);
          const five = q.find((w) => w.window === "five_hour");
          const week = q.find((w) => w.window === "seven_day");
          const limited = Object.values(sessions).some((s) => s.accountId === a.id && (s.runtime?.status ?? s.status) === "rate-limited");
          return (
            <span key={a.id} className="mr-3 flex items-center gap-1.5" title={`${a.name}${a.authEmail ? ` (${a.authEmail})` : ""}: ${a.authDetail ?? a.authStatus}`}>
              <span className={cx("h-1.5 w-1.5 rounded-full", AUTH_DOT[a.authStatus] ?? "bg-faint")} />
              <span className="text-fg/90">{a.name}</span>
              {five && (
                <span className={cx("tabular", five.usedPercent >= 90 ? "text-err" : five.usedPercent >= 70 ? "text-warn" : "")} title={t(`5-Stunden-Fenster, neu ab ${resetLabel(five.resetsAt)}`, `5h window, resets ${resetLabel(five.resetsAt)}`)}>
                  5h {five.usedPercent.toFixed(0)}%
                </span>
              )}
              {limited && !(five && five.usedPercent >= 100) && <span className="text-err" title={t("Eine Sitzung dieses Kontos meldet ihr Limit", "A session of this account reports its usage limit")}>{t("Limit", "limit")}</span>}
              {week && (
                <span className="tabular" title={t(`Woche, neu ab ${resetLabel(week.resetsAt)}`, `Weekly, resets ${resetLabel(week.resetsAt)}`)}>
                  {t("Woche", "Week")} {week.usedPercent.toFixed(0)}%
                </span>
              )}
            </span>
          );
        })}
      </button>
      <span className="ml-auto flex items-center gap-3">
        {/* an optional CLI that is not installed only shows when an account needs it */}
        {clis.filter((c) => c.path || c.provider === "claude" || c.provider === "codex" || accounts.some((a) => a.provider === c.provider)).map((c) => (
          <span key={c.provider} title={c.path ?? t("nicht gefunden", "not found")} className={c.path ? "" : "text-err"}>
            {c.provider} {c.version ? c.version.replace(/\s*\(.*\)/, "").replace(/^codex-cli /, "") : t("fehlt", "missing")}
          </span>
        ))}
        <DevServerChip t={t} />
        <span>{running} {t("laufen", "running")}</span>
        <button className="rounded px-1 hover:bg-hover hover:text-fg" title={t("Tasten- und Sprachbefehle (F1). Das Cockpit sendet keine Telemetrie.", "Keyboard & voice shortcuts (F1). The cockpit sends no telemetry.")} onClick={() => useApp.getState().setCheatsheet(true)}>F1 ?</button>
      </span>
    </footer>
  );
}
