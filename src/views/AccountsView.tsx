import { useCallback, useEffect, useMemo, useState } from "react";
import { confirmDialog } from "../lib/confirm";
import { open as openDialog, ask } from "@tauri-apps/plugin-dialog";
import { FolderOpen, KeyRound, LogIn, Plus, RefreshCw, Terminal, Trash2, Wand2 } from "lucide-react";
import { useApp } from "../store";
import { api, errMsg, type Account, type Provider, type QuotaWindow, type UsageSummary } from "../lib/api";
import { ago, agoDe, compact, quotaDe, resetLabel } from "../lib/format";
import { planOf, sameLogin, windowInfos } from "../lib/accountInfo";
import { Badge, Button, Card, Field, FreeBadge, IconButton, Input, Meter, Modal, ProviderMark, SectionTitle, cx } from "../components/ui";
import { AGENT_PROVIDERS, PROVIDERS, isFreeTier, providerInfo } from "../lib/providers";
import { AccountHealth } from "./AccountHealth";
import { LoginDialog } from "../components/LoginDialog";
import { useT } from "../lib/lang";

const AUTH: Record<string, { label: string; de: string; tone: "ok" | "warn" | "err" | "neutral" }> = {
  connected: { label: "Connected", de: "Verbunden", tone: "ok" },
  "connected-api": { label: "API login", de: "API-Anmeldung", tone: "warn" },
  "logged-out": { label: "Logged out", de: "Abgemeldet", tone: "err" },
  expired: { label: "Login expired", de: "Anmeldung abgelaufen", tone: "err" },
  error: { label: "Error", de: "Fehler", tone: "err" },
  unknown: { label: "Not checked", de: "Nicht geprüft", tone: "neutral" },
};

export function AccountsView() {
  const accounts = useApp((s) => s.accounts);
  const clis = useApp((s) => s.clis);
  const quota = useApp((s) => s.quota);
  const usageVersion = useApp((s) => s.usageVersion);
  const refreshAccounts = useApp((s) => s.refreshAccounts);
  const toast = useApp((s) => s.toast);
  const { en, t } = useT();
  const [adding, setAdding] = useState<Provider | null>(null);
  const [settingUp, setSettingUp] = useState(false);
  const [login, setLogin] = useState<{ account: Account; device: boolean } | null>(null);
  const closeLogin = useCallback(() => setLogin(null), []);
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [history, setHistory] = useState<Record<string, QuotaWindow[]>>({});

  useEffect(() => {
    api.usageSummary("all").then(setUsage).catch(() => {});
    api.quotaHistory(6).then(setHistory).catch(() => {});
  }, [usageVersion, accounts.length]);

  function countOf(p: Provider) {
    return accounts.filter((a) => a.provider === p).length;
  }
  function missingText() {
    const parts: string[] = [];
    const c = countOf("claude");
    if (c < 2) parts.push(`${2 - c}× Claude`);
    if (countOf("codex") < 1) parts.push("1× Codex");
    return t(`${parts.join(" + ")} anlegen`, `add ${parts.join(" + ")}`);
  }
  const quickSetup = async () => {
    setSettingUp(true);
    try {
      const letters = "ABCDEFGH";
      let c = countOf("claude");
      const names = new Set(accounts.map((a) => a.name.toLowerCase()));
      const fresh = (base: string) => {
        let n = base;
        for (let i = 2; names.has(n.toLowerCase()); i++) n = `${base} ${i}`;
        names.add(n.toLowerCase());
        return n;
      };
      while (c < 2) {
        await api.accountAdd({ provider: "claude", name: fresh(`Claude ${letters[c] ?? c + 1}`), mode: "managed" });
        c++;
      }
      if (countOf("codex") < 1) await api.accountAdd({ provider: "codex", name: fresh("Codex"), mode: "managed" });
      await refreshAccounts();
      toast(t("Profile angelegt. Melde jedes über seinen Anmelde-Knopf an.", "Profiles created. Log in to each one with its login button."), "ok");
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setSettingUp(false);
    }
  };

  // Check login state of every profile when the page opens.
  useEffect(() => {
    void Promise.all(accounts.map((a) => api.accountCheckAuth(a.id).catch(() => null))).then(() => refreshAccounts());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts.length]);

  return (
    <div className="h-full overflow-auto">
      <div className="mx-auto max-w-[1180px] space-y-6 p-5">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-[16px] font-semibold">{t("KI-Konten", "AI accounts")}</h1>
            <p className="text-[12px] text-muted">
              {t(
                "Die Anmeldung übernehmen die offiziellen CLIs. Das Cockpit speichert nur einen Spitznamen, den Konfigurationsordner und die Anmelde-E-Mail, die das CLI meldet – nie Passwörter oder Tokens.",
                "Logins are handled by the official CLIs. The cockpit stores only a nickname, the config directory and the login email the CLI reports — never passwords or tokens.",
              )}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {clis.map((c) => (
            <Card key={c.provider} className="flex items-center gap-3 px-3 py-2">
              <ProviderMark provider={c.provider} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[12.5px] font-medium">{(providerInfo(c.provider)?.label ?? c.provider).replace(/ CLI$/, "")} CLI <FreeBadge provider={c.provider} /></div>
                <div className="truncate text-[11px] text-faint" title={c.path ?? providerInfo(c.provider)?.install ?? ""}>
                  {c.path
                    ? `${c.version ?? t("Version unbekannt", "unknown version")} · ${c.source} · ${c.path}`
                    : isFreeTier(c.provider)
                      ? t(`Optional – installieren: ${providerInfo(c.provider)?.install}`, `Optional — install: ${providerInfo(c.provider)?.install}`)
                      : t("Nicht gefunden – installieren oder den Pfad in den Einstellungen setzen", "Not found — install it or set the path in Settings")}
                </div>
              </div>
              <Badge tone={c.path ? "ok" : isFreeTier(c.provider) ? "neutral" : "err"}>{c.path ? t("gefunden", "detected") : isFreeTier(c.provider) ? t("nicht installiert", "not installed") : t("fehlt", "missing")}</Badge>
            </Card>
          ))}
        </div>

        {(countOf("claude") < 2 || countOf("codex") < 1) && (
          <Card className="flex items-center gap-3 border-accent/30 px-3 py-2.5">
            <Wand2 size={16} className="text-accent" />
            <div className="flex-1 text-[12.5px]">
              {en ? (
                <>
                  <b>Quick setup:</b> {missingText()} — each account gets its own isolated profile, so all of them can log in with different
                  subscriptions and run in parallel.
                </>
              ) : (
                <>
                  <b>Schnell einrichten:</b> {missingText()} – jedes Konto bekommt sein eigenes Profil, so können sich alle mit verschiedenen
                  Abos anmelden und gleichzeitig laufen.
                </>
              )}
            </div>
            <Button variant="primary" disabled={settingUp} onClick={() => void quickSetup()}>{settingUp ? t("Lege an …", "Creating…") : t("Profile anlegen", "Create profiles")}</Button>
          </Card>
        )}

        {AGENT_PROVIDERS.map((prov) => {
          const list = accounts.filter((a) => a.provider === prov);
          const info = PROVIDERS[prov];
          const full = !!info.singleProfile && list.length > 0;
          return (
            <section key={prov} className="space-y-2">
              <SectionTitle
                right={full ? undefined : <Button size="sm" onClick={() => setAdding(prov)}><Plus size={12} /> {t(`${info.label}-Konto hinzufügen`, `Add ${info.label} account`)}</Button>}
              >
                <span className="flex items-center gap-2">
                  <ProviderMark provider={prov} /> {prov === "codex" ? t("Codex-Konten (ChatGPT)", "Codex accounts (ChatGPT)") : t(`${info.label}-Konten`, `${info.label} accounts`)} · {list.length} <FreeBadge provider={prov} />
                </span>
              </SectionTitle>
              {list.length === 0 ? (
                <Card className="p-4 text-[12.5px] text-muted">
                  {t(`Noch kein ${info.label}-Konto.`, `No ${info.label} account yet.`)}{" "}
                  <button className="text-accent hover:underline" onClick={() => setAdding(prov)}>{t("Eins hinzufügen", "Add one")}</button>
                  {prov === "codex" && t(" – Codex läuft neben deinen Claude-Sitzungen.", " — Codex runs side by side with your Claude sessions.")}
                  {info.tier === "free" && (
                    <span className="mt-1 block text-[11.5px] text-faint">
                      {en ? info.plan : info.planDe}. {t("Das Cockpit gibt ihm zuerst Recherche-Teams und einfache Aufgaben, so halten deine Abos länger.", "The cockpit gives it research crews and simple tasks first, so your subscriptions last longer.")}
                      {!clis.find((c) => c.provider === prov)?.path && <> {t("Zuerst installieren:", "Install first:")} <code>{info.install}</code></>}
                    </span>
                  )}
                </Card>
              ) : (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(360px,1fr))] gap-3">
                  {list.map((a) => (
                    <AccountCard key={a.id} account={a} quota={quota[a.id] ?? []} history={history[a.id] ?? []} tokens={usage?.byAccount.find((g) => g.key === a.id)?.totals.total ?? 0} onLogin={(acc, device) => setLogin({ account: acc, device })} />
                  ))}
                </div>
              )}
            </section>
          );
        })}

        <CustomClis />

        <Card className="p-3 text-[12px] text-muted">
          <SectionTitle>{t("Woher die Kontingent-Zahlen kommen", "How quota data is obtained")}</SectionTitle>
          {en ? (
          <ul className="list-disc space-y-1 pl-4">
            <li><b className="text-fg">Claude:</b> the documented statusLine JSON (<code>rate_limits.five_hour / seven_day</code>) delivered to the cockpit while a session runs. Only available for claude.ai subscribers and after the first response of a session.</li>
            <li><b className="text-fg">Codex:</b> the <code>rate_limits</code> recorded by Codex itself in its local session logs (primary/secondary windows).</li>
            <li><b className="text-fg">Copilot / Antigravity (free tiers):</b> neither CLI writes its remaining allowance anywhere the cockpit may read — type <code>/usage</code> in the CLI. When a free allowance runs out, the session turns “rate-limited” and the work can move to another account.</li>
            <li>No private web endpoints are called. If no reliable value exists, the card says so — open the official <code>/status</code> (or <code>/usage</code>) view instead.</li>
          </ul>
          ) : (
          <ul className="list-disc space-y-1 pl-4">
            <li><b className="text-fg">Claude:</b> das dokumentierte statusLine-JSON (<code>rate_limits.five_hour / seven_day</code>), das eine laufende Sitzung ans Cockpit liefert. Nur für claude.ai-Abos und erst nach der ersten Antwort einer Sitzung.</li>
            <li><b className="text-fg">Codex:</b> die <code>rate_limits</code>, die Codex selbst in seine lokalen Sitzungsprotokolle schreibt (erstes/zweites Fenster).</li>
            <li><b className="text-fg">Copilot / Antigravity (kostenlos):</b> keins der beiden CLIs schreibt sein Restkontingent dorthin, wo das Cockpit es lesen darf – tippe <code>/usage</code> im CLI. Ist das freie Kontingent aufgebraucht, meldet die Sitzung ein Limit, und die Arbeit kann zu einem anderen Konto wandern.</li>
            <li>Es werden keine privaten Web-Schnittstellen abgefragt. Gibt es keinen verlässlichen Wert, sagt die Karte das – öffne dann die offizielle Ansicht <code>/status</code> (oder <code>/usage</code>).</li>
          </ul>
          )}
        </Card>
      </div>
      {adding && <AddAccountDialog initialProvider={adding} onClose={() => setAdding(null)} onLogin={(acc) => setLogin({ account: acc, device: false })} />}
      {login && <LoginDialog key={login.account.id} account={login.account} device={login.device} onClose={closeLogin} />}
    </div>
  );
}

const LOGIN_NOTE_DE: Partial<Record<Provider, (name: string) => string>> = {
  claude: (name) => `Die Anmeldung öffnet ein neues privates Browserfenster, damit du das Konto für ${name} wählen kannst.`,
  codex: () => `Codex öffnet deinen Standardbrowser. Ist dort das falsche ChatGPT-Konto angemeldet, nimm „Anmeldung im privaten Fenster öffnen“ oder die Anmeldung per Gerätecode.`,
  copilot: () => `Copilot zeigt einen Einmal-Code und github.com/login/device – öffne die Seite (oder „Anmeldung im privaten Fenster öffnen“) und melde dich mit deinem GitHub-Konto an. Copilot Free gehört zu jedem GitHub-Konto.`,
  antigravity: () => `Beim ersten Start fragt agy, wie du dich anmelden willst: Google-Anmeldung wählen, im Browser anmelden, den Code zurückkopieren, dann die Bedingungen und die Ordner-Frage bestätigen.`,
};

const LOGIN_NOTE: Partial<Record<Provider, (name: string) => string>> = {
  claude: (name) => `Login opens a fresh private browser window so you can choose the account for ${name}.`,
  codex: () => `Codex opens your default browser. If it is signed in to the wrong ChatGPT account, use "Open login in private window" in the login pane, or the device code login.`,
  copilot: () => `Copilot shows a one-time code and github.com/login/device — open it (or "Open login in private window") and sign in with your GitHub account. Copilot Free is included in every GitHub account.`,
  antigravity: () => `On its first start agy asks how to sign in: choose Google sign-in, log in in the browser, paste the code back, then accept its terms and the folder trust question.`,
};

function AccountCard({ account: a, quota, history, tokens, onLogin }: { account: Account; quota: QuotaWindow[]; history: QuotaWindow[]; tokens: number; onLogin: (a: Account, device: boolean) => void }) {
  const { openUtility, refreshAccounts, toast, createSession, activeProjectId } = useApp.getState();
  const accounts = useApp((st) => st.accounts);
  const { en, t } = useT();
  const twins = sameLogin(accounts, a);
  const running = useApp((st) => Object.values(st.sessions).filter((x) => x.kind === "agent" && !x.closed && x.accountId === a.id && x.runtime?.running).map((x) => x.name).join(", "));
  const [checking, setChecking] = useState(false);
  const login = (deviceAuth = false) => onLogin(a, deviceAuth);
  const auth = AUTH[a.authStatus] ?? AUTH.unknown;
  const info = providerInfo(a.provider);
  const free = isFreeTier(a.provider);
  const check = async () => {
    setChecking(true);
    try {
      await api.accountCheckAuth(a.id, true);
      await refreshAccounts();
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setChecking(false);
    }
  };
  const remove = async () => {
    const detach = await ask(
      t(`Profil „${a.name}“ aus dem Cockpit entfernen?\n\nDer Konfigurationsordner bleibt erhalten:\n${a.configDir}`, `Remove profile "${a.name}" from the cockpit?\n\nThe config directory is kept:\n${a.configDir}`),
      { title: t("Profil entfernen", "Remove profile"), kind: "warning", okLabel: t("Profil entfernen", "Remove profile"), cancelLabel: t("Abbrechen", "Cancel") },
    );
    if (!detach) return;
    let deleteFiles = false;
    if (a.managed) {
      deleteFiles = await ask(
        t(`Auch den verwalteten Ordner löschen (mit der Anmeldung des CLIs für dieses Profil)?\n\n${a.configDir}`, `Also delete the managed directory (including the CLI's login for this profile)?\n\n${a.configDir}`),
        { title: t("Lokale Profildaten löschen?", "Delete local profile data?"), kind: "warning", okLabel: t("Ordner löschen", "Delete directory"), cancelLabel: t("Ordner behalten", "Keep directory") },
      );
    }
    try {
      await api.accountRemove(a.id, deleteFiles);
      await refreshAccounts();
      toast(deleteFiles ? t("Profil und Ordner entfernt", "Profile and its directory removed") : t("Profil entfernt (Ordner bleibt)", "Profile removed (directory kept)"), "ok");
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  const ordered = windowInfos(quota, history);
  const captured = quota.length ? Math.max(...quota.map((q) => q.capturedAt)) : 0;
  const plan = planOf(a);
  const stale = ordered.length > 0 && Date.now() - captured > 6 * 3600_000;

  return (
    <Card className="flex flex-col">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <span className="h-2.5 w-2.5 rounded-full" style={{ background: a.color ?? info?.color ?? "var(--color-codex)" }} />
        <span className="min-w-0">
          <span className="block text-[13.5px] font-semibold">{a.name}</span>
          {a.authEmail && <span className="block truncate text-[11px] text-muted" title={a.authOrg ?? undefined}>{a.authEmail}</span>}
        </span>
        <ProviderMark provider={a.provider} />
        <FreeBadge provider={a.provider} />
        {plan && <Badge tone="accent" title={t("Vom CLI gemeldeter Tarif", "Plan reported by the CLI")}>{plan}</Badge>}
        <Badge tone={auth.tone} title={a.authDetail ?? ""}>● {en ? auth.label : auth.de}</Badge>
        <div className="ml-auto flex">
          <IconButton title={t("Anmeldung neu prüfen", "Re-check login status")} onClick={check} disabled={checking}>
            <RefreshCw size={12} className={cx(checking && "animate-spin")} />
          </IconButton>
          <IconButton title={t("Konfigurationsordner öffnen", "Open config directory")} onClick={() => void api.openKnownDir("account", a.id)}><FolderOpen size={13} /></IconButton>
          <IconButton title={t("Lokales Profil entfernen", "Remove local profile")} onClick={remove}><Trash2 size={12} /></IconButton>
        </div>
      </div>
      <div className="space-y-3 px-3 py-3">
        <AccountHealth account={a} />
        {twins.length > 0 && (
          <div className="rounded border border-warn/40 bg-warn/8 px-2 py-1.5 text-[11.5px]">
            <b className="text-warn">{t("Gleiche Anmeldung wie", "Same login as")} {twins.map((x) => x.name).join(", ")}.</b>{" "}
            <span className="text-muted">
              {t(
                `Beide Profile nutzen ${a.authEmail}, teilen sich also ein Abo und ein Kontingent. Melde dieses Profil mit einem anderen Konto an („Neu anmelden / Konto wechseln“ unten) oder entferne es.`,
                `Both profiles use ${a.authEmail}, so they share one subscription and one quota. Log this profile in with another account ("Log in again / switch account" below), or remove it.`,
              )}
            </span>
          </div>
        )}
        {ordered.length === 0 ? (
          <div className="rounded border border-dashed border-line-strong px-2 py-2 text-[12px] text-muted">
            {free ? <>{t("Freies Kontingent: tippe", "Free allowance: type")} <code>/usage</code> {t("im CLI", "in the CLI")}</> : <>{t("Kontingent-Details unter", "Quota details available in")} <code>/status</code></>}
            {a.provider === "claude" && <span className="text-faint">{t(" – genaue Werte stehen hier nach der ersten Antwort einer Cockpit-Sitzung.", " — exact values appear here after the first reply of a cockpit session.")}</span>}
            {free && <span className="text-faint">{t(" – das CLI meldet es nicht ans Cockpit; ein aufgebrauchtes Kontingent zeigt sich als Limit.", " — the CLI does not report it to the cockpit; a used-up allowance shows as “rate-limited”.")}</span>}
          </div>
        ) : (
          ordered.map((q) => (
            <div key={q.key}>
              <div className="mb-1 flex items-baseline justify-between text-[12px]">
                <span className="text-muted">{en ? q.label : quotaDe(q.label)}</span>
                <span className="tabular">
                  <b className="text-fg">{q.used.toFixed(0)}%</b> {t("verbraucht", "used")}
                  {q.resetsAt ? <span className="text-faint"> · {t("neu ab", "resets")} {resetLabel(q.resetsAt)} ({en ? q.until : quotaDe(q.until)})</span> : null}
                </span>
              </div>
              <Meter value={q.used} tone={q.runsOut ? "err" : undefined} />
              {q.runsOut && q.pace.fullAt && (
                <p className="mt-0.5 text-[11px] text-err">
                  {t(
                    `In diesem Tempo (+${q.pace.perHour?.toFixed(1)} %/h) ist es gegen ${new Date(q.pace.fullAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })} aufgebraucht, vor dem Neustart.`,
                    `At this pace (+${q.pace.perHour?.toFixed(1)}%/h) it runs out around ${new Date(q.pace.fullAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}, before the reset.`,
                  )}
                </p>
              )}
            </div>
          ))
        )}
        {ordered.length > 0 && (
          <p className="text-[10.5px] text-faint">
            {t("Quelle:", "Source:")} {quota[0]?.source === "claude-statusline" ? "Claude Code statusLine" : t("Codex-Sitzungsprotokoll", "Codex session log")} · {t("erfasst", "captured")} {en ? ago(captured) : agoDe(captured)}
            {stale && t(" · womöglich veraltet", " · may be outdated")}
          </p>
        )}
        <dl className="grid grid-cols-[110px_1fr] gap-y-1 text-[11.5px]">
          <dt className="text-faint">{t("Tokens (gesamt)", "Tokens (all time)")}</dt><dd className="tabular">{compact(tokens)} <span className="text-faint">{t("gemessen", "measured")}</span></dd>
          <dt className="text-faint">{t("Anmeldung", "Login")}</dt><dd className="truncate">{a.authDetail ?? t("nicht geprüft", "not checked")}{a.authCheckedAt && <span className="text-faint"> · {t("geprüft", "checked")} {en ? ago(a.authCheckedAt) : agoDe(a.authCheckedAt)}</span>}</dd>
          {a.provider !== "custom" && (
            <>
              <dt className="text-faint">{t("Angemeldet als", "Signed in as")}</dt>
              <dd className="truncate" title={a.authOrg ?? undefined}>
                {a.authEmail ? (
                  <>{a.authEmail}{a.authOrg && <span className="text-faint"> · {a.authOrg}</span>}</>
                ) : (
                  <span className="text-faint">
                    {a.provider === "codex" || a.provider === "antigravity" ? t(`von ${info?.label ?? "CLI"} nicht gemeldet`, `not reported by the ${info?.label ?? "CLI"}`) : a.authStatus === "logged-out" ? t("nicht angemeldet", "not logged in") : t("Anmeldung neu prüfen, um es zu zeigen", "re-check the login to show it")}
                  </span>
                )}
              </dd>
            </>
          )}
          <dt className="text-faint">{t("Ordner", "Config dir")}</dt><dd className="truncate font-mono text-[10.5px]" title={a.configDir}>{a.configDir}</dd>
          <dt className="text-faint">{t("Profil", "Profile")}</dt><dd>{a.managed ? t("Eigenes Cockpit-Profil", "Isolated cockpit profile") : t("Vorhandenes CLI-Profil (geteilt mit Terminals außerhalb)", "Existing CLI profile (shared with external terminals)")}</dd>
          <dt className="text-faint">{t("Zuletzt genutzt", "Last used")}</dt><dd>{en ? ago(a.lastUsedAt) : agoDe(a.lastUsedAt)}</dd>
          <dt className="text-faint">{t("Läuft gerade", "Running now")}</dt><dd className="truncate" title={running}>{running || <span className="text-faint">{t("keine Sitzung", "no session")}</span>}</dd>
        </dl>
      </div>
      <div className="mt-auto flex flex-wrap gap-1.5 border-t border-line px-3 py-2">
        <Button size="sm" variant={a.authStatus === "connected" ? "default" : "primary"} onClick={() => login()}>
          <LogIn size={12} /> {a.authStatus === "connected" ? (a.provider === "antigravity" ? t("agy öffnen (Anmeldung)", "Open agy (sign-in)") : t("Neu anmelden / Konto wechseln", "Log in again / switch account")) : en ? info?.loginLabel ?? "Log in" : t("Anmelden", "Log in")}
        </Button>
        {a.provider === "codex" && (
          <Button size="sm" onClick={() => login(true)} title={t("Zeigt einen kurzen Code; öffne den Link in einem beliebigen Browserfenster (z. B. privat) und melde dich mit dem gewünschten Konto an", "Shows a short code; open the link in any browser window (e.g. a private one) and sign in with the account you want")}>
            <KeyRound size={12} /> {t("Anmeldung per Gerätecode", "Device code login")}
          </Button>
        )}
        <Button size="sm" onClick={() => void openUtility("status", a.id)} title={info?.quotaHint}>
          <Terminal size={12} /> {free ? t("/usage öffnen", "Open /usage") : t("/status öffnen", "Open /status")}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => void createSession({ accountId: a.id, projectId: activeProjectId })}>
          <Plus size={12} /> {t("Neue Sitzung", "New session")}
        </Button>
      </div>
      <p className="px-3 pb-3 text-[11px] text-muted">
        {(en ? LOGIN_NOTE : LOGIN_NOTE_DE)[a.provider]?.(a.name)}{" "}
        {a.provider === "antigravity"
          ? t("agy hat eine Google-Anmeldung pro Windows-Benutzer (im Schlüsselbund des Systems) – Terminals außerhalb des Cockpits teilen sie.", "agy keeps one Google login per Windows user (in the system keyring) — terminals outside the cockpit share it.")
          : <>{t("Andere Profile behalten ihre eigene Anmeldung.", "Other profiles keep their own login.")}{a.managed ? "" : t(" Dieses Profil ist das globale des CLIs – Terminals außerhalb teilen seine Anmeldung.", " This profile is the CLI's global one — external terminals share its login.")}</>}
      </p>
    </Card>
  );
}

function AddAccountDialog({ onClose, onLogin, initialProvider }: { onClose: () => void; onLogin: (a: Account) => void; initialProvider: Provider }) {
  const { refreshAccounts, toast } = useApp.getState();
  const accounts = useApp((s) => s.accounts);
  const { en, t } = useT();
  const [provider, setProvider] = useState<Provider>(initialProvider);
  const [name, setName] = useState("");
  const [mode, setMode] = useState<"managed" | "existing">("managed");
  const [dir, setDir] = useState("");
  const [busy, setBusy] = useState(false);
  const info = PROVIDERS[provider as keyof typeof PROVIDERS];
  const single = !!info?.singleProfile;
  const suggested = provider === "claude"
    ? `Claude ${"ABCDEFGH"[accounts.filter((a) => a.provider === "claude").length] ?? ""}`.trim()
    : provider === "codex"
      ? accounts.some((a) => a.provider === "codex") ? "Codex 2" : "Codex"
      : provider === "copilot" ? "Copilot Free" : provider === "antigravity" ? "Antigravity" : "Agent";
  const taken = (p: Provider) => !!PROVIDERS[p as keyof typeof PROVIDERS]?.singleProfile && accounts.some((a) => a.provider === p);

  const submit = async (login: boolean) => {
    setBusy(true);
    try {
      const acc = await api.accountAdd({ provider, name: name.trim() || suggested, mode, configDir: mode === "existing" ? dir || undefined : undefined });
      await refreshAccounts();
      onClose();
      if (login) onLogin(acc);
      else {
        await api.accountCheckAuth(acc.id).catch(() => {});
        await refreshAccounts();
      }
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={t("Kontoprofil hinzufügen", "Add account profile")}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t("Abbrechen", "Cancel")}</Button>
          <Button onClick={() => submit(false)} disabled={busy}>{t("Nur hinzufügen", "Add only")}</Button>
          <Button variant="primary" onClick={() => submit(true)} disabled={busy}>
            <LogIn size={12} /> {en ? <>Add &amp; {provider === "codex" ? "Login with ChatGPT / Codex" : info?.loginLabel ?? "Log in"}</> : provider === "codex" ? "Hinzufügen und mit ChatGPT / Codex anmelden" : "Hinzufügen und anmelden"}
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label={t("Anbieter", "Provider")}>
          <div className="grid grid-cols-2 gap-2">
            {AGENT_PROVIDERS.map((p) => (
              <button
                key={p}
                type="button"
                disabled={taken(p)}
                title={taken(p) ? t("Dieses CLI hat eine Anmeldung pro Windows-Benutzer – sein Profil gibt es schon", "This CLI keeps one login per Windows user — its profile already exists") : undefined}
                onClick={() => setProvider(p)}
                className={cx(
                  "flex items-center gap-2 rounded border px-3 py-2 text-left disabled:opacity-40",
                  provider === p ? "border-accent bg-accent/10" : "border-line-strong hover:bg-hover",
                )}
              >
                <ProviderMark provider={p} />
                <span>
                  <span className="flex items-center gap-1.5 text-[12.5px] font-medium">{PROVIDERS[p].label} <FreeBadge provider={p} /></span>
                  <span className="block text-[11px] text-faint">{en ? PROVIDERS[p].plan : PROVIDERS[p].planDe}</span>
                </span>
              </button>
            ))}
          </div>
          {isFreeTier(provider) && (
            <p className="text-[11px] text-faint">
              {t(
                "Ein Konto pro Person, wie der Anbieter es vorsieht. Kostenlose Arbeit (Recherche-Teams, einfache Aufgaben) geht zuerst hierher; Prüfungen und schwierige Programmierarbeit bleiben bei deinen Abos.",
                "One account per person, as the provider intends. Free work (research crews, simple tasks) goes here first; reviews and hard coding stay on your subscriptions.",
              )}
            </p>
          )}
        </Field>
        <Field label={t("Spitzname", "Nickname")}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={suggested} autoFocus />
        </Field>
        {single ? (
          <Field label={t("Konfigurationsordner", "Configuration directory")}>
            <p className="text-[11.5px] text-faint">
              {info?.defaultDir} – {t(`${info?.label} hält seine Anmeldung im Schlüsselbund des Systems, also ein Profil pro Windows-Benutzer (keine eigene Kopie).`, `${info?.label} keeps its login in the system keyring, so there is one profile per Windows user (no isolated copy).`)}
            </p>
          </Field>
        ) : <Field label={t("Konfigurationsordner", "Configuration directory")}>
          <div className="grid gap-1.5">
            <label className="flex items-start gap-2 text-[12.5px]">
              <input type="radio" checked={mode === "managed"} onChange={() => setMode("managed")} className="mt-0.5" />
              <span>
                {t("Neues eigenes Profil", "New isolated profile")} <span className="text-faint">{t("(empfohlen)", "(recommended)")}</span>
                <span className="block text-[11px] text-faint">
                  ~/.ai-cockpit/profiles/{provider}/&lt;{t("spitzname", "nickname")}&gt; – {t(`genutzt als ${info?.configEnv}. Du meldest dich einmal mit dem offiziellen CLI an.`, `used as ${info?.configEnv}. You log in once with the official CLI.`)}
                </span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-[12.5px]">
              <input type="radio" checked={mode === "existing"} onChange={() => setMode("existing")} className="mt-0.5" />
              <span>
                {t("Vorhandenen Ordner nutzen", "Use an existing directory")}
                <span className="block text-[11px] text-faint">
                  {t(`Leer lassen für den Standard des CLIs (${info?.defaultDir}) – nutzt die Anmeldung, die du schon hast. Das Cockpit löscht ihn nie.`, `Leave empty for the CLI default (${info?.defaultDir}) — reuses the login you already have. Never deleted by the cockpit.`)}
                </span>
              </span>
            </label>
            {mode === "existing" && (
              <div className="flex gap-1.5 pl-5">
                <Input className="flex-1 font-mono" value={dir} onChange={(e) => setDir(e.target.value)} placeholder={`%USERPROFILE%${(info?.defaultDir ?? "~/.codex").slice(1).replace(/\//g, "\\")}`} />
                <Button
                  onClick={async () => {
                    const d = await openDialog({ directory: true, title: t("Konfigurationsordner wählen", "Choose config directory") });
                    if (typeof d === "string") setDir(d);
                  }}
                >
                  {t("Durchsuchen …", "Browse…")}
                </Button>
              </div>
            )}
          </div>
        </Field>}
      </div>
    </Modal>
  );
}


const CLI_PRESETS: { name: string; command: string; hint: string }[] = [
  // Their free Google / Qwen logins ended in 2026 (docs/PROVIDERS.md): they need an API key now.
  { name: "Gemini CLI", command: "gemini", hint: "npm i -g @google/gemini-cli — free Google login ended 18 Jun 2026: needs a Gemini API key (use Antigravity above for the free tier)" },
  { name: "Qwen Code", command: "qwen", hint: "npm i -g @qwen-code/qwen-code — free Qwen OAuth ended 15 Apr 2026: point it at an API key, e.g. OpenRouter's free models" },
  { name: "Aider", command: "aider", hint: "pip install aider-chat" },
  { name: "OpenCode", command: "opencode", hint: "npm i -g opencode-ai" },
  { name: "Ollama (local)", command: "ollama run qwen3", hint: "ollama.com — runs offline" },
];

/** Any other terminal CLI as an agent: started by its command line, status from its output. */
function CustomClis() {
  // Select the stable array, filter here: a filtering selector returns a new array on every
  // store read, which makes zustand re-render endlessly.
  const all = useApp((s) => s.accounts);
  const { t } = useT();
  const accounts = useMemo(() => all.filter((a) => a.provider === "custom"), [all]);
  const { refreshAccounts, toast, createSession, activeProjectId } = useApp.getState();
  const [name, setName] = useState("");
  const [command, setCommand] = useState("");
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setBusy(true);
    try {
      const acc = await api.accountAdd({ provider: "custom", name: name.trim() || command.trim().split(/\s+/)[0], mode: "managed", command: command.trim() });
      await api.accountCheckAuth(acc.id, true).catch(() => {});
      await refreshAccounts();
      setName("");
      setCommand("");
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(false);
    }
  };
  const check = async (id: string) => {
    await api.accountCheckAuth(id, true).catch((e) => toast(errMsg(e), "error"));
    await refreshAccounts();
  };
  const remove = async (a: Account) => {
    if (!(await confirmDialog({ title: t(`„${a.name}“ aus dem Cockpit entfernen?`, `Remove "${a.name}" from the cockpit?`), text: t("Das Werkzeug selbst bleibt installiert.", "The tool itself stays installed."), danger: true }))) return;
    try {
      await api.accountRemove(a.id, true);
      await refreshAccounts();
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  return (
    <section className="space-y-2">
      <SectionTitle>
        <span className="flex items-center gap-2"><ProviderMark provider="custom" /> {t("Andere CLIs", "Other CLIs")} · {accounts.length}</span>
      </SectionTitle>
      <Card className="space-y-2 p-3 text-[12.5px]">
        <p className="text-[11.5px] text-muted">
          {t(
            "Jedes andere KI-Werkzeug fürs Terminal läuft als Agent neben Claude und Codex – z. B. Gemini CLI, Qwen Code, Aider oder ein lokales Modell über Ollama. Das Cockpit startet den Befehl im Projektordner; Anmeldungen und API-Schlüssel bleiben im Werkzeug. Den Zustand liest es aus der Ausgabe, deshalb gibt es hier keine Kontingent- oder Token-Zahlen.",
            "Run any other terminal AI tool as an agent next to Claude and Codex — e.g. Gemini CLI, Qwen Code, Aider or a local model via Ollama. The cockpit starts the command in the project folder; logins and API keys stay inside the tool. Status comes from its output, so there is no quota or token data for these.",
          )}
        </p>
        <div className="flex flex-wrap gap-1">
          {CLI_PRESETS.map((p) => (
            <button key={p.name} title={p.hint} onClick={() => { setName(p.name); setCommand(p.command); }} className="rounded border border-line-strong px-2 py-0.5 text-[11.5px] text-muted hover:bg-hover hover:text-fg">
              {p.name}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-[180px_1fr_auto] gap-2">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("Name (z. B. Gemini)", "Name (e.g. Gemini)")} />
          <Input className="font-mono" value={command} onChange={(e) => setCommand(e.target.value)} placeholder={t("Befehl, z. B. gemini oder ollama run qwen3", "Command line, e.g. gemini or ollama run qwen3")} onKeyDown={(e) => { if (e.key === "Enter" && command.trim()) void add(); }} />
          <Button variant="primary" disabled={!command.trim() || busy} onClick={() => void add()}><Plus size={12} /> {t("Hinzufügen", "Add")}</Button>
        </div>
        {accounts.map((a) => (
          <div key={a.id} className="flex items-center gap-2 rounded border border-line px-2 py-1.5">
            <ProviderMark provider="custom" />
            <b className="min-w-0 truncate">{a.name}</b>
            <code className="min-w-0 flex-1 truncate text-[11.5px] text-muted">{a.command}</code>
            <span className={cx("shrink-0 text-[11px]", a.authStatus === "connected" ? "text-ok" : a.authStatus === "unknown" ? "text-faint" : "text-err")} title={a.authDetail ?? ""}>
              {a.authStatus === "connected" ? t("installiert", "installed") : a.authStatus === "unknown" ? t("nicht geprüft", "not checked") : t("nicht gefunden", "not found")}
            </span>
            <Button size="sm" variant="ghost" onClick={() => void check(a.id)}>{t("Prüfen", "Check")}</Button>
            <Button size="sm" onClick={() => void createSession({ accountId: a.id, projectId: activeProjectId })}><Plus size={12} /> {t("Sitzung", "Session")}</Button>
            <IconButton title={t("Entfernen", "Remove")} onClick={() => void remove(a)}><Trash2 size={12} /></IconButton>
          </div>
        ))}
      </Card>
    </section>
  );
}
