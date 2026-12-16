import { useApp } from "../store";
import { cx } from "./ui";
import { currentWindows, resetLabel } from "../lib/format";
import { openOnboarding, setupCount, setupDone, useOnboardingState } from "../lib/onboarding";

const AUTH_DOT: Record<string, string> = {
  connected: "bg-ok",
  "connected-api": "bg-warn",
  "logged-out": "bg-err",
  expired: "bg-err",
  error: "bg-err",
  unknown: "bg-faint",
};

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
  const en = useApp((s) => s.settings.voiceLanguage === "en");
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
        <span>{running} {t("laufen", "running")}</span>
        <button className="rounded px-1 hover:bg-hover hover:text-fg" title={t("Tasten- und Sprachbefehle (F1). Das Cockpit sendet keine Telemetrie.", "Keyboard & voice shortcuts (F1). The cockpit sends no telemetry.")} onClick={() => useApp.getState().setCheatsheet(true)}>F1 ?</button>
      </span>
    </footer>
  );
}
