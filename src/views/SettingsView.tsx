import { useEffect, useState } from "react";
import { AudioLines, ChevronDown, ChevronRight, Plus, Trash2 } from "lucide-react";
import { MAX_PANES, maxPanes, useApp } from "../store";
import { api, errMsg, type Price } from "../lib/api";
import { setFont } from "../lib/terminals";
import { pushHooks } from "../lib/notify";
import { Button, Card, Field, IconButton, Input, SectionTitle, Select } from "../components/ui";
import { AUTONOMY } from "../lib/models";
import { PROVIDERS } from "../lib/providers";
import { ProSettings } from "@pro/ProSettings";
import { useT } from "../lib/lang";
import { assistantName } from "../lib/mute";
import { AppearanceSettings, ApprovalSettings, ReleaseSettings, BudgetSettings, RemoteSettings, TestsSettings, UpdateSettings } from "./SettingsExtras";

let jump: string | null = null;

/** Open the settings at a section that is folded under „Erweitert“ (it unfolds). */
export function showSettings(section?: "prices") {
  if (section) { localStorage.setItem("settingsAdvanced", "1"); jump = section; }
  useApp.getState().setView("settings");
}

export function SettingsView() {
  const toast = useApp((s) => s.toast);
  const refreshClis = useApp((s) => s.refreshClis);
  const clis = useApp((s) => s.clis);
  const { en, t } = useT();
  const [settings, setSettings] = useState<Record<string, unknown>>({});
  const [prices, setPrices] = useState<Price[]>([]);
  const [dirty, setDirty] = useState(false);
  const [pathOpen, setPathOpen] = useState<Record<string, boolean>>({});
  // AL.7: what everyone needs on top, the rest folded (remembered on this computer)
  const [advanced, setAdvancedState] = useState(() => localStorage.getItem("settingsAdvanced") === "1");
  const setAdvanced = (on: boolean) => { setAdvancedState(on); localStorage.setItem("settingsAdvanced", on ? "1" : "0"); };

  useEffect(() => {
    const to = jump;
    jump = null;
    if (to) window.setTimeout(() => document.getElementById(`settings-${to}`)?.scrollIntoView({ block: "start", behavior: "smooth" }), 150);
  }, []);

  useEffect(() => {
    api.settingsGet().then(setSettings).catch(() => {});
    api.pricesGet().then(setPrices).catch(() => {});
  }, []);

  const projects = useApp((s) => s.projects);
  const put = async (key: string, value: unknown) => {
    try {
      await api.settingsSet(key, value);
      setSettings((s) => ({ ...s, [key]: value }));
      useApp.setState((st) => ({ settings: { ...st.settings, [key]: value } }));
      if (key.endsWith("Path")) await refreshClis();
      if (key === "terminalFontSize") setFont(Number(value) || 13);
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  const bool = (k: string, d = true) => (typeof settings[k] === "boolean" ? (settings[k] as boolean) : d);

  const savePrices = async () => {
    try {
      await api.pricesSave(prices.filter((p) => p.modelPattern.trim()));
      setDirty(false);
      toast(t("Preise gespeichert", "Prices saved"), "ok");
      useApp.setState((s) => ({ usageVersion: s.usageVersion + 1 }));
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  const setPrice = (i: number, patch: Partial<Price>) => {
    setPrices((ps) => ps.map((p, j) => (j === i ? { ...p, ...patch } : p)));
    setDirty(true);
  };

  return (
    <div className="h-full overflow-auto">
      <div className="mx-auto max-w-[900px] space-y-4 p-5">
        <h1 className="text-[16px] font-semibold">{t("Einstellungen", "Settings")}</h1>

        <AppearanceSettings settings={settings} put={put} />

        <Card className="space-y-2 p-3">
          <SectionTitle>{t("KI-Programme", "AI programs")}</SectionTitle>
          {(["claude", "codex", "copilot", "antigravity"] as const).map((p) => {
            const info = clis.find((c) => c.provider === p);
            const found = !!info?.path;
            return (
              <div key={p} className="space-y-1.5 text-[12.5px]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="w-28 shrink-0 font-medium">{PROVIDERS[p].label}</span>
                  {found ? (
                    <span className="text-ok" title={`${info.path} (${info.source})`}>✓ {t("gefunden", "found")}</span>
                  ) : (
                    <>
                      <span className="text-err">✗ {t("nicht gefunden", "not found")}</span>
                      <code className="truncate text-[11.5px] text-faint">{PROVIDERS[p].install}</code>
                    </>
                  )}
                  <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setPathOpen((o) => ({ ...o, [p]: !o[p] }))}>
                    {t("Pfad ändern", "Change path")}
                  </Button>
                </div>
                {pathOpen[p] && (
                  <Field label={t(`Pfad zu ${PROVIDERS[p].label}`, `${PROVIDERS[p].label} path`)} hint={found ? `${t("Gefunden", "Detected")}: ${info.path} (${info.source})` : t("Nicht gefunden", "Not found")}>
                    <Input
                      className="font-mono"
                      defaultValue={(settings[`${p}Path`] as string) ?? ""}
                      placeholder={t("automatisch suchen (PATH und bekannte Installationsorte)", "auto-detect (PATH and known install locations)")}
                      onBlur={(e) => void put(`${p}Path`, e.target.value.trim())}
                    />
                  </Field>
                )}
              </div>
            );
          })}
        </Card>

        <Card className="flex items-center gap-3 p-3 text-[12.5px]">
          <AudioLines size={18} className="shrink-0 text-accent" />
          <span className="flex-1">
            {en ? <><b>Voice</b> — dictation, spoken answers, the AI's voice, sounds and shortcuts have their own tab now.</> : <><b>Stimme</b> – Diktat, gesprochene Antworten, die Stimme der KI, Töne und Kurzbefehle haben jetzt eine eigene Seite.</>}
          </span>
          <Button size="sm" onClick={() => useApp.getState().setView("voice")}>{t("Stimme öffnen", "Open Voice")}</Button>
        </Card>

        <Card className="space-y-3 p-3 text-[12.5px]">
          <SectionTitle>{t("Meldungen & Aktivität", "Notifications & activity")}</SectionTitle>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={bool("notifyPopup")} onChange={(e) => void put("notifyPopup", e.target.checked)} className="mt-0.5" />
            <span>
              {t("Fenster unten rechts, wenn ein Agent fertig ist oder etwas braucht", "Pop-up bottom right when an agent is done or needs input")}
              <span className="block text-[11.5px] text-faint">{t("Zeigt die letzte Antwort des Agenten; direkt daraus antworten, diktieren oder zur Sitzung springen. Bleibt über anderen Programmen und nimmt nie die Tastatur.", "Shows the agent's last answer; reply, dictate or jump to the session right from the pop-up. Stays on top of other programs and never takes the keyboard focus.")}</span>
            </span>
          </label>
          <div className="grid grid-cols-3 gap-3 pl-5">
            <Field label={t("Fenster zeigen", "Show pop-ups")}>
              <Select value={(settings.notifyWhen as string) || "offscreen"} onChange={(e) => void put("notifyWhen", e.target.value)}>
                <option value="offscreen">{t("Wenn die Sitzung nicht sichtbar ist", "When the session isn't on screen")}</option>
                <option value="always">{t("Immer", "Always")}</option>
              </Select>
            </Field>
            <Field label={t("Ausblenden nach (Sekunden)", "Hide after (seconds)")}>
              <Input type="number" min={5} max={600} defaultValue={(settings.notifyTimeoutSec as number) ?? 20} onBlur={(e) => void put("notifyTimeoutSec", Math.max(5, Math.min(600, Number(e.target.value) || 20)))} />
            </Field>
            <label className="flex items-center gap-2 pt-5">
              <input type="checkbox" checked={bool("notifySound")} onChange={(e) => void put("notifySound", e.target.checked)} /> {t("Ton", "Sound")}
            </label>
          </div>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={bool("activityDetails")} onChange={(e) => void put("activityDetails", e.target.checked)} className="mt-0.5" />
            <span>
              {t("Aktivitäten genauer aufzeichnen (Dateipfade, kurze Auszüge aus Befehlen und Eingaben)", "Record activity details (file paths, short command and prompt excerpts)")}
              <span className="block text-[11.5px] text-faint">{t("Dafür gibt es „Was macht der Agent“, zuletzt geänderte Dateien und den Zeitstrahl. Bleibt in der lokalen Datenbank; Werkzeug-Ausgaben werden nie aufgezeichnet. Gilt für neu gestartete Claude-Sitzungen.", "Powers “what is the agent doing”, recently changed files and the timeline. Stays in the local database; tool output is never recorded. Applies to newly started Claude sessions.")}</span>
            </span>
          </label>
          <Field label={t("Editor für „Datei öffnen“", "Editor for “open file”")} hint={t("Befehl im PATH, z. B. cursor oder code. Leer: Cursor, dann VS Code, sonst der Systemstandard.", "Command in PATH, e.g. cursor or code. Empty: Cursor, then VS Code, else the system default.")}>
            <Input className="font-mono" defaultValue={(settings.editorCommand as string) ?? ""} placeholder={t("automatisch", "auto")} onBlur={(e) => void put("editorCommand", e.target.value.trim())} />
          </Field>
        </Card>

        <ReleaseSettings settings={settings} put={put} />
        <ApprovalSettings settings={settings} put={put} />

        <UpdateSettings />

        <ProSettings />

        <button
          className="flex w-full items-center gap-2 rounded-lg border border-line px-3 py-2 text-left text-[12.5px] text-muted hover:bg-hover/60 hover:text-fg"
          aria-expanded={advanced}
          onClick={() => setAdvanced(!advanced)}
        >
          {advanced ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <b className="font-semibold text-fg">{t("Erweitert", "Advanced")}</b>
          {!advanced && <span className="min-w-0 truncate text-faint">{t("Automatik, Arbeitsbereich, Wächter, Whiteboard, Push aufs Handy, Fernsteuerung, Tests, Budget, Anbindung an Claude Code, Terminal, API-Preise", "Automation, workspace, watchdogs, whiteboard, phone push, remote, tests, budget, Claude Code integration, terminal, API prices")}</span>}
        </button>

        {advanced && (
          <>
            <Card className="space-y-3 p-3 text-[12.5px]">
              <SectionTitle>{t("Automatik", "Automation")}</SectionTitle>
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={bool("autoContinueDefault")} onChange={(e) => void put("autoContinueDefault", e.target.checked)} className="mt-0.5" />
                <span>
                  {t("Nach einem Limit automatisch weitermachen", "Continue automatically after usage limits")} <span className="text-faint">{t("(Standard für neue Sitzungen)", "(default for new sessions)")}</span>
                  <span className="block text-[11.5px] text-faint">
                    {t(
                      "Meldet ein CLI ein Limit, wartet das Cockpit bis zur angegebenen Zeit (oder laut Kontingent-Daten, sonst versucht es regelmäßig) und tippt dann die Nachricht unten. Ist der Prozess beendet, wird er zuerst fortgesetzt. Pro Sitzung umschaltbar mit dem Uhr-Symbol im Fensterkopf.",
                      "When a CLI reports a limit, the cockpit waits for the reset time it printed (or the quota data, else retries periodically) and then types the message below. If the process has exited it is resumed first. Toggle per session with the timer icon in the pane header.",
                    )}
                  </span>
                </span>
              </label>
              <div className="grid grid-cols-[1fr_160px] gap-3 pl-5">
                <Field label={t("Nachricht zum Weitermachen", "Message sent to continue")}>
                  <Input defaultValue={(settings.autoContinueMessage as string) ?? ""} placeholder="continue" onBlur={(e) => void put("autoContinueMessage", e.target.value.trim())} />
                </Field>
                <Field label={t("Erneut versuchen alle (Minuten)", "Retry every (minutes)")} hint={t("Wenn keine Zeit bekannt ist.", "If no reset time is known.")}>
                  <Input type="number" min={1} max={240} defaultValue={(settings.autoContinueRetryMin as number) ?? 15} onBlur={(e) => void put("autoContinueRetryMin", Math.max(1, Math.min(240, Number(e.target.value) || 15)))} />
                </Field>
              </div>
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={bool("autoFailover", false)} onChange={(e) => void put("autoFailover", e.target.checked)} className="mt-0.5" />
                <span>
                  {t("Statt zu warten auf ein anderes Konto wechseln", "Switch to another account instead of waiting")}
                  <span className="block text-[11.5px] text-faint">
                    {t(
                      "Für Sitzungen mit automatischem Weitermachen: Erreicht ein Konto sein Limit, wird das Gespräch lokal in ein anderes angemeldetes Konto desselben Anbieters mit freiem Kontingent kopiert und dort fortgesetzt. Ohne das bietet das Cockpit den Wechsel nur als Knopf an.",
                      "For sessions with auto-continue: when an account hits its limit, the conversation is copied locally into another logged-in account of the same provider with free quota and continued there. Without this, the cockpit only offers the switch as a button.",
                    )}
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={bool("notifyOnWaiting")} onChange={(e) => void put("notifyOnWaiting", e.target.checked)} className="mt-0.5" />
                <span>
                  {t("Melden, wenn ein Agent fertig ist und auf Eingabe wartet", "Notify when an agent finishes and waits for input")}
                  <span className="block text-[11.5px] text-faint">{t("Lässt das Taskleisten-Symbol blinken, wenn das Cockpit im Hintergrund ist, und zeigt eine Meldung für Sitzungen, die nicht sichtbar sind.", "Flashes the taskbar icon when the cockpit is in the background, and shows a toast for sessions not on screen.")}</span>
                </span>
              </label>
              <div className="grid grid-cols-2 gap-3">
                <Field label={t("Selbstständigkeit neuer Sitzungen", "Default autonomy for new sessions")} hint={t("Projekte können das ändern (Häkchen im Dialog „Neue Sitzung“).", "Projects can override this (checkbox in the new-session dialog).")}>
                  <Select value={(settings.defaultAutonomy as string) ?? ""} onChange={(e) => void put("defaultAutonomy", e.target.value)}>
                    {AUTONOMY.map((a) => <option key={a.value || "d"} value={a.value}>{en ? a.label : a.de}</option>)}
                  </Select>
                </Field>
                <Field label={t("Projekt beim Start", "Project selected at startup")}>
                  <Select value={(settings.defaultProjectId as string) ?? ""} onChange={(e) => void put("defaultProjectId", e.target.value)}>
                    <option value="">{t("Zuletzt genutztes", "Most recently used")}</option>
                    {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </Select>
                </Field>
              </div>
            </Card>

            <Card className="space-y-3 p-3 text-[12.5px]">
              <SectionTitle>{t("Arbeitsbereich", "Workspace")}</SectionTitle>
              <div className="grid grid-cols-2 gap-3">
                <Field label={t("Bis zu (Fenster)", "Grow up to (panes)")} hint={t("Neue Sitzungen öffnen ein neues Fenster, bis so viele zu sehen sind (höchstens 8).", "New sessions open in a new pane until this many are shown (max 8).")}>
                  <Select value={String(maxPanes(settings))} onChange={(e) => void put("maxPanes", Number(e.target.value))}>
                    {Array.from({ length: MAX_PANES }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
                  </Select>
                </Field>
                <Field label={t("Wenn alle Fenster belegt sind", "When all panes are taken")} hint={t("Die Sitzung, die Platz macht, läuft in der Leiste unten weiter.", "The session that makes room keeps running in the bar at the bottom.")}>
                  <Select value={(settings.whenFull as string) || "ask"} onChange={(e) => void put("whenFull", e.target.value)}>
                    <option value="ask">{t("Fragen, welches Fenster Platz macht", "Ask me which pane makes room")}</option>
                    <option value="replace">{t("Das aktive Fenster ersetzen", "Replace the focused pane")}</option>
                  </Select>
                </Field>
              </div>
              <p className="text-[11.5px] text-faint">
                {t(
                  "Jederzeit umstellen: Zieh eine Sitzung aus der Leiste unten, der Seitenleiste oder einem Fensterkopf (⠿) auf ein Fenster – zwei sichtbare Sitzungen tauschen die Plätze.",
                  "Rearrange anytime: drag a session from the bar at the bottom, the sidebar or a pane header (⠿) onto a pane — two shown sessions swap places.",
                )}
              </p>
            </Card>

            <Card className="space-y-3 p-3 text-[12.5px]">
              <SectionTitle>{t("Wächter", "Watchdogs")}</SectionTitle>
              <div className="grid grid-cols-[1fr_160px] items-start gap-3">
                <span>
                  {en ? <>Suggest <code>/compact</code> when an agent's context is this full</> : <><code>/compact</code> vorschlagen, wenn der Kontext eines Agenten so voll ist (%)</>}
                  <span className="block text-[11.5px] text-faint">{t("Ein fast voller Kontext macht Antworten schlechter und teurer. Ein Hinweis pro Sitzung, mit einem Knopf, der /compact schickt. 0 = aus.", "A nearly full context makes answers worse and costs more. One hint per session, with a button that sends /compact. 0 = off.")}</span>
                </span>
                <Input type="number" min={0} max={99} defaultValue={(settings.contextWarnPercent as number) ?? 85} onBlur={(e) => void put("contextWarnPercent", Math.max(0, Math.min(99, Number(e.target.value) || 0)))} />
              </div>
              <div className="grid grid-cols-[1fr_160px] items-start gap-3">
                <span>
                  {t("Warnen, wenn ein Agent so viele Minuten ohne sichtbaren Fortschritt arbeitet", "Warn when an agent works this many minutes without visible progress")}
                  <span className="block text-[11.5px] text-faint">{t("Kein neuer Werkzeugaufruf, keine Datei, keine Nachricht in einem Durchgang – er hängt vielleicht. Der Hinweis bietet an, ihn zu unterbrechen (Esc). 0 = aus.", "No new tool call, file or message during a turn — it may hang. The hint offers to interrupt it (Esc). 0 = off.")}</span>
                </span>
                <Input type="number" min={0} max={240} defaultValue={(settings.hangMinutes as number) ?? 15} onBlur={(e) => void put("hangMinutes", Math.max(0, Math.min(240, Number(e.target.value) || 0)))} />
              </div>
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={bool("conflictWarn")} onChange={(e) => void put("conflictWarn", e.target.checked)} className="mt-0.5" />
                <span>
                  {t("Warnen, wenn zwei Agenten dieselbe Datei ändern", "Warn when two agents edit the same file")}
                  <span className="block text-[11.5px] text-faint">{t("Innerhalb von 15 Minuten – sie würden sich gegenseitig die Arbeit überschreiben. Tipp: eigene Git-Worktrees pro Agent (Team-Dialog).", "Within 15 minutes of each other — they would overwrite each other's work. Tip: separate git worktrees per agent (Team dialog).")}</span>
                </span>
              </label>
            </Card>

            {__PRO__ && (
              <Card className="space-y-3 p-3 text-[12.5px]">
                <SectionTitle>Whiteboard</SectionTitle>
                <label className="flex items-start gap-2">
                  <input type="checkbox" checked={bool("boardWheelZoom", false)} onChange={(e) => void put("boardWheelZoom", e.target.checked)} className="mt-0.5" />
                  <span>
                    {t("Mausrad zoomt das Board (wie Miro)", "Mouse wheel zooms the board (like Miro)")}
                    <span className="block text-[11.5px] text-faint">{t("Aus: Das Rad schiebt das Board, Strg + Rad zoomt. An: Das Rad zoomt um den Zeiger, Umschalt + Rad schiebt seitwärts.", "Off: the wheel moves the board and Ctrl + wheel zooms. On: the wheel zooms around the pointer and Shift + wheel moves sideways.")}</span>
                  </span>
                </label>
              </Card>
            )}

            <PushSettings settings={settings} put={put} bool={bool} />

            <RemoteSettings settings={settings} put={put} />

            <TestsSettings settings={settings} put={put} />

            <BudgetSettings settings={settings} put={put} />

            <Card className="space-y-2 p-3 text-[12.5px]">
              <SectionTitle>{t("Anbindung an Claude Code", "Claude Code integration")}</SectionTitle>
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={bool("claudeHooks")} onChange={(e) => void put("claudeHooks", e.target.checked)} className="mt-0.5" />
                <span>
                  {t("Zustand der Sitzung über Hooks", "Session state via hooks")} <span className="text-faint">{t("(empfohlen)", "(recommended)")}</span>
                  <span className="block text-[11.5px] text-faint">{t("Erkennt verlässlich „arbeitet“ und „wartet auf Eingabe“ über dokumentierte Hooks, die mit", "Reliable working / waiting-for-input detection using documented hooks passed with")} <code>--settings</code> {t("übergeben werden. Gilt für neu gestartete Sitzungen.", "Applies to newly started sessions.")}</span>
                </span>
              </label>
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={bool("claudeStatusLine")} disabled={!bool("claudeHooks")} onChange={(e) => void put("claudeStatusLine", e.target.checked)} className="mt-0.5" />
                <span>
                  {t("Kontingent und Modell über die statusLine", "Quota + model via statusLine")}
                  <span className="block text-[11.5px] text-faint">{t("Holt die Prozente für 5 Stunden und die Woche aus Claude Code. Ersetzt deine eigene statusLine nur in Cockpit-Sitzungen.", "Receives 5-hour / weekly usage percentages from Claude Code. Replaces your own statusLine for cockpit sessions only.")}</span>
                </span>
              </label>
            </Card>

            <Card className="grid grid-cols-2 gap-3 p-3">
              <SectionTitle>{t("Terminal & Einlesen", "Terminal & indexing")}</SectionTitle>
              <span />
              <Field label={t("Schriftgröße im Terminal", "Terminal font size")}>
                <Input type="number" min={9} max={24} defaultValue={(settings.terminalFontSize as number) ?? 13} onBlur={(e) => void put("terminalFontSize", Number(e.target.value))} />
              </Field>
              <Field label={t("Protokolle einlesen alle (Sekunden)", "Log index interval (seconds)")} hint={t("Schrittweise; nur geänderte Dateien werden gelesen.", "Incremental; only changed files are read.")}>
                <Input type="number" min={15} max={3600} defaultValue={(settings.indexIntervalSec as number) ?? 60} onBlur={(e) => void put("indexIntervalSec", Number(e.target.value))} />
              </Field>
            </Card>

            <div id="settings-prices" className="scroll-mt-3"><Card className="p-3">
              <SectionTitle
                right={
                  <div className="flex gap-1.5">
                    <Button size="sm" onClick={() => { setPrices((p) => [...p, { modelPattern: "", inputPerMtok: 0, outputPerMtok: 0, cacheReadPerMtok: 0, cacheWritePerMtok: 0 }]); setDirty(true); }}>
                      <Plus size={12} /> {t("Modellpreis hinzufügen", "Add model price")}
                    </Button>
                    <Button size="sm" variant="primary" disabled={!dirty} onClick={savePrices}>{t("Preise speichern", "Save prices")}</Button>
                  </div>
                }
              >
                {t("API-Preise für den „Gegenwert in API-Preisen“ (USD pro 1 Mio. Tokens)", 'API prices for "API-equivalent value" (USD per 1M tokens)')}
              </SectionTitle>
              <p className="mb-2 text-[11.5px] text-faint">
                {en ? (
                  <>
                    Enter current public API list prices yourself — nothing is hard-coded. A pattern matches model names case-insensitively as a substring;
                    the longest matching pattern wins (e.g. <code>claude-opus</code> beats <code>claude</code>). This is only used to estimate what your subscription usage
                    would have cost via the API.
                  </>
                ) : (
                  <>
                    Trag die aktuellen öffentlichen API-Listenpreise selbst ein – nichts ist fest eingebaut. Ein Muster passt auf Modellnamen als Teilstück, ohne auf
                    Groß- und Kleinschreibung zu achten; das längste passende Muster gewinnt (z. B. schlägt <code>claude-opus</code> das Muster <code>claude</code>). Das dient nur zur
                    Schätzung, was dein Abo-Verbrauch über die API gekostet hätte.
                  </>
                )}
              </p>
              <table className="w-full text-[12px]">
                <thead className="text-left text-[11px] text-faint">
                  <tr><th className="font-medium">{t("Modellmuster", "Model pattern")}</th><th className="font-medium">{t("Eingabe", "Input")}</th><th className="font-medium">{t("Ausgabe", "Output")}</th><th className="font-medium">{t("Cache gelesen", "Cache read")}</th><th className="font-medium">{t("Cache geschrieben", "Cache write")}</th><th /></tr>
                </thead>
                <tbody>
                  {prices.map((p, i) => (
                    <tr key={i}>
                      <td className="py-0.5 pr-1"><Input className="w-full font-mono" value={p.modelPattern} onChange={(e) => setPrice(i, { modelPattern: e.target.value })} placeholder="claude-opus" /></td>
                      {(["inputPerMtok", "outputPerMtok", "cacheReadPerMtok", "cacheWritePerMtok"] as const).map((k) => (
                        <td key={k} className="pr-1"><Input type="number" step="0.01" min={0} className="w-24" value={p[k]} onChange={(e) => setPrice(i, { [k]: Number(e.target.value) } as Partial<Price>)} /></td>
                      ))}
                      <td><IconButton title={t("Entfernen", "Remove")} onClick={() => { setPrices((ps) => ps.filter((_, j) => j !== i)); setDirty(true); }}><Trash2 size={12} /></IconButton></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {prices.length === 0 && <p className="py-2 text-[12px] text-faint">{t("Keine Preise eingetragen – der Gegenwert zeigt 0 $ und nennt die Modelle ohne Preis.", "No prices configured — API-equivalent value shows $0 and lists unpriced models.")}</p>}
            </Card></div>
          </>
        )}
      </div>
    </div>
  );
}

/** Phone push via ntfy (or any service that accepts a plain HTTPS POST). */
function PushSettings({ settings, put, bool }: { settings: Record<string, unknown>; put: (k: string, v: unknown) => Promise<void>; bool: (k: string, d?: boolean) => boolean }) {
  const toast = useApp((s) => s.toast);
  const { en, t } = useT();
  useApp((st) => st.assistants);
  const name = assistantName();
  const url = typeof settings.pushUrl === "string" ? settings.pushUrl : "";
  const test = async () => {
    try {
      await api.pushSend(url, "Robs AI Cockpit", t("Test: Push-Nachrichten funktionieren.", "Test: push notifications work."));
      toast(t("Test-Push gesendet – sieh aufs Handy", "Test push sent — check your phone"), "ok");
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  return (
    <Card className="space-y-3 p-3 text-[12.5px]">
      <SectionTitle>{t("Push aufs Handy", "Push to your phone")}</SectionTitle>
      <p className="text-[11.5px] text-faint">
        {en ? (
          <>
            Install the free <b className="text-muted">ntfy</b> app, subscribe to a topic with a long random name, and enter its address here (e.g.{" "}
            <code>https://ntfy.sh/my-cockpit-&lt;random&gt;</code>). Only the agent's name and a short excerpt of its answer are sent — nothing else leaves the computer.
          </>
        ) : (
          <>
            Installiere die kostenlose App <b className="text-muted">ntfy</b>, abonniere ein Thema mit langem Zufallsnamen und trag seine Adresse hier ein (z. B.{" "}
            <code>https://ntfy.sh/mein-cockpit-&lt;zufall&gt;</code>). Gesendet werden nur der Name des Agenten und ein kurzer Auszug seiner Antwort – sonst verlässt nichts den Rechner.
          </>
        )}
      </p>
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <Input className="font-mono" defaultValue={url} placeholder={t("https://ntfy.sh/dein-thema", "https://ntfy.sh/your-topic")} onBlur={(e) => void put("pushUrl", e.target.value.trim())} />
        <Button disabled={!url} onClick={() => void test()}>{t("Test senden", "Send test")}</Button>
      </div>
      <div className="grid grid-cols-[1fr_160px] items-start gap-3">
        <span>
          {t("Push, wenn ein Agent länger als so viele Minuten auf dich wartet", "Push when an agent has been waiting for you longer than (minutes)")}
          <span className="block text-[11.5px] text-faint">{t("Nur solange das Cockpit nicht das aktive Fenster ist. 0 = aus.", "Only while the cockpit is not the active window. 0 = off.")}</span>
        </span>
        <Input type="number" min={0} max={240} defaultValue={(settings.pushAfterMin as number) ?? 5} onBlur={(e) => void put("pushAfterMin", Math.max(0, Math.min(240, Number(e.target.value) || 0)))} />
      </div>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={bool("pushOnLimit")} onChange={(e) => void put("pushOnLimit", e.target.checked)} /> {t("Push, wenn ein Konto sein Limit erreicht", "Push when an account hits its usage limit")}
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={bool("pushOnFailed")} onChange={(e) => void put("pushOnFailed", e.target.checked)} /> {t("Push, wenn eine Sitzung mit einem Fehler endet", "Push when a session ends with an error")}
      </label>
      {pushHooks.ownsWaiting && <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-0.5" checked={bool("pushAway")} onChange={(e) => void put("pushAway", e.target.checked)} />
        <span>
          {t(
            `Eine kurze Zusammenfassung, solange du weg bist („${name} ist fertig“, „Crew fertig – 2 Änderungen warten auf dich“, rote Tests, eine wartende Frage)`,
            `One short digest while you are away („${name} ist fertig“, „Crew fertig – 2 Änderungen warten auf dich“, red tests, a question waiting)`,
          )}
          <span className="block text-[11.5px] text-faint">{t("Nach den Minuten oben ohne Cockpit; höchstens ein Push alle 8 Minuten, jedes Ding einmal. Ersetzt den Warte-Push.", "After the minutes above away from the cockpit; at most one push every 8 minutes, each thing once. Replaces the waiting push.")}</span>
        </span>
      </label>}
    </Card>
  );
}
