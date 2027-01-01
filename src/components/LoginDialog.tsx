import { useCallback, useEffect, useRef, useState } from "react";
import { Check, CheckCircle2, ChevronRight, Copy, ExternalLink, KeyRound, RotateCw, X } from "lucide-react";
import { useApp } from "../store";
import { api, type Account } from "../lib/api";
import { planOf } from "../lib/accountInfo";
import { providerInfo } from "../lib/providers";
import { STEP_LABELS, STEP_LABELS_DE, headlineDe, baselineOf, blockingSessions, confirmsByHand, flowView, stopTexts, hasDeviceLogin, isLoggedIn, loginInstruction, procState, type StepState } from "../lib/loginFlow";
import { arrowsTo, cleanCode, readLoginScreen } from "../lib/loginScreen";
import { uiEn } from "../lib/uiLang";
import { dialogOptions } from "../lib/dialogKeys";
import { Button, Input, ProviderMark, cx } from "./ui";
import { TerminalView } from "./TerminalView";
import { useT } from "../lib/lang";

const POLL_MS = 2500;
const CLOSE_AFTER_MS = 2500;
const SCREEN_MS = 700;
/** How long a handed-over code counts as "being checked" before the field opens again. */
const CODE_CHECK_MS = 6000;
const wait = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

function Step({ n, label, state }: { n: number; label: string; state: StepState }) {
  return (
    <div className={cx("flex items-center gap-1.5 text-[12px]", state === "pending" ? "text-faint" : state === "failed" ? "text-err" : state === "done" ? "text-ok" : "text-fg")}>
      <span
        className={cx(
          "flex h-[18px] w-[18px] items-center justify-center rounded-full border text-[10.5px] font-semibold",
          state === "done" && "border-ok bg-ok/15",
          state === "active" && "border-accent bg-accent/15 text-accent",
          state === "failed" && "border-err bg-err/15",
          state === "pending" && "border-line-strong",
        )}
      >
        {state === "done" ? <Check size={11} /> : state === "failed" ? <X size={11} /> : n}
      </span>
      <span className={cx(state === "active" && "font-medium")}>{label}</span>
    </div>
  );
}

/**
 * Guided login for one account, shown over the Accounts view. What the CLI shows or asks is read
 * from its screen and offered as a code, a field or a button; its terminal waits behind "Details".
 * The success is detected by polling the CLI's own status. The Workspace is never switched to.
 */
export function LoginDialog({ account, device: initialDevice = false, onClose }: { account: Account; device?: boolean; onClose: () => void }) {
  const live = useApp((s) => s.accounts.find((a) => a.id === account.id)) ?? account;
  const byHand = confirmsByHand(account.provider);
  const baseline = useRef(byHand ? { ...baselineOf(account), status: "connected" as const } : baselineOf(account));
  const [device, setDevice] = useState(initialDevice);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const session = useApp((s) => (sessionId ? s.sessions[sessionId] : undefined));
  const [startError, setStartError] = useState(false);
  const [blocked, setBlocked] = useState<string[] | null>(null);
  const [stopping, setStopping] = useState(false);
  const [stopTimedOut, setStopTimedOut] = useState(false);
  const { en, t } = useT();
  const [screen, setScreen] = useState("");
  const [details, setDetails] = useState(false);
  const [pasted, setPasted] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [answering, setAnswering] = useState(false);
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [resumed, setResumed] = useState<string[]>([]);
  /** Sessions stopped for this login: they start again when it is over. */
  const stopped = useRef<string[]>([]);
  /** … of these, the ones whose last turn failed for want of a login: they go on where they were. */
  const failed = useRef<Set<string>>(new Set());
  const [polled, setPolled] = useState<Account | null>(null);
  const [finalChecked, setFinalChecked] = useState(false);
  const [now, setNow] = useState(Date.now());
  const startedAt = useRef(Date.now());
  const sessionRef = useRef<string | null>(null);
  const mounted = useRef(true);
  const began = useRef(false);
  const successHandled = useRef(false);
  const checking = useRef(false);
  const exitChecked = useRef<string | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const closeSessionNow = useCallback(async () => {
    const id = sessionRef.current;
    sessionRef.current = null;
    if (id) await useApp.getState().closeSession(id);
  }, []);

  // Without a working login from before, the stopped sessions would only fail after a cancel.
  const oldLoginWorks = () => !["logged-out", "expired"].includes(baseline.current.status);

  /** The login is over: close it, then start what was stopped for it. */
  const leave = useCallback(async (resume: boolean) => {
    const ids = resume ? stopped.current : [];
    stopped.current = [];
    await closeSessionNow();
    for (const id of ids) {
      const s = useApp.getState().sessions[id];
      if (s && !s.runtime?.running) await useApp.getState().startSession(id);
      if (successHandled.current && failed.current.has(id) && useApp.getState().sessions[id]?.runtime?.running) {
        await useApp.getState().queueInput(id, uiEn(useApp.getState().settings) ? "The account is signed in again. Please go on where you stopped." : "Das Konto ist wieder angemeldet. Mach bitte da weiter, wo du aufgehört hast.");
      }
    }
  }, [closeSessionNow]);

  const start = useCallback(async (dev: boolean) => {
    setStartError(false);
    setScreen("");
    setPasted("");
    setCodeSent(false);
    setFinalChecked(false);
    setPolled(null);
    exitChecked.current = null;
    await closeSessionNow();
    if (!mounted.current) return;
    setSessionId(null);
    setDevice(dev);
    const running = blockingSessions(useApp.getState().sessions, account.id);
    if (running.length) { setBlocked(running.map((r) => r.name)); return; }
    setBlocked(null);
    startedAt.current = Date.now();
    const s = await useApp.getState().openUtility(dev ? "login-device" : "login", account.id, { show: false });
    if (!mounted.current) {
      if (s) void useApp.getState().closeSession(s.id);
      return;
    }
    if (!s) {
      // The backend may have refused because sessions started in the meantime.
      const late = blockingSessions(useApp.getState().sessions, account.id);
      if (late.length) setBlocked(late.map((r) => r.name)); else setStartError(true);
      return;
    }
    sessionRef.current = s.id;
    setSessionId(s.id);
  }, [account.id, closeSessionNow]);

  const stopAndLogin = useCallback(async () => {
    setStopping(true);
    setStopTimedOut(false);
    const st = useApp.getState();
    const running = blockingSessions(st.sessions, account.id);
    stopped.current = [...new Set([...stopped.current, ...running.filter((r) => r.kind === "agent").map((r) => r.id)])];
    for (const r of running) if (r.runtime?.error?.kind === "auth") failed.current.add(r.id);
    await Promise.all(running.map((r) => st.stopSession(r.id)));
    const t0 = Date.now();
    while (mounted.current && blockingSessions(useApp.getState().sessions, account.id).length && Date.now() - t0 < 10000) {
      await wait(300);
    }
    if (!mounted.current) return;
    setStopping(false);
    if (blockingSessions(useApp.getState().sessions, account.id).length) { setStopTimedOut(true); return; }
    void start(device);
  }, [account.id, device, start]);

  // Start the login once; close the session when the dialog really goes away (a StrictMode
  // re-mount sets `mounted` again before the deferred check runs).
  useEffect(() => {
    mounted.current = true;
    if (!began.current) {
      began.current = true;
      void start(initialDevice);
    }
    return () => {
      mounted.current = false;
      window.setTimeout(() => { if (!mounted.current) void leave(successHandled.current || oldLoginWorks()); }, 0);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const proc = procState(session);
  const rt = session?.runtime;
  const cur = polled ?? live;
  const ok = (a: Account) => isLoggedIn({ baseline: baseline.current, status: a.authStatus, email: a.authEmail ?? null, proc, exitCode: session?.exitCode ?? null });
  const loggedIn = confirmed || ok(cur) || ok(live);
  const done = loggedIn ? (ok(cur) ? cur : live) : cur;

  const check = useCallback(async () => {
    if (checking.current) return;
    checking.current = true;
    try {
      const a = await api.accountCheckAuth(account.id, true);
      if (mounted.current) setPolled(a);
    } catch { /* the next poll tries again */ }
    finally { checking.current = false; }
  }, [account.id]);

  // Poll the CLI's own auth check while the login is open.
  useEffect(() => {
    if (!sessionId || loggedIn || startError) return;
    const t = window.setInterval(() => { void check(); setNow(Date.now()); }, POLL_MS);
    return () => window.clearInterval(t);
  }, [sessionId, loggedIn, startError, check]);

  // What the CLI shows or asks right now.
  useEffect(() => {
    if (!sessionId || proc !== "running" || loggedIn) return;
    let on = true;
    const read = () => void api.ptyScreen(sessionId).then((s) => { if (on) setScreen(s); }).catch(() => { /* not up yet, or just gone */ });
    read();
    const timer = window.setInterval(read, SCREEN_MS);
    return () => { on = false; window.clearInterval(timer); };
  }, [sessionId, proc, loggedIn]);

  // A code that led to nothing can be entered again.
  useEffect(() => {
    if (!codeSent) return;
    const timer = window.setTimeout(() => setCodeSent(false), CODE_CHECK_MS);
    return () => window.clearTimeout(timer);
  }, [codeSent]);

  // The process ended: one more check, then the result is final.
  useEffect(() => {
    if (!sessionId || proc !== "exited" || loggedIn || exitChecked.current === sessionId) return;
    exitChecked.current = sessionId;
    void check().then(() => { if (mounted.current) setFinalChecked(true); });
  }, [sessionId, proc, loggedIn, check]);

  // Success: tidy up the login session, show the result for a moment, then close.
  useEffect(() => {
    if (!loggedIn || successHandled.current) return;
    successHandled.current = true;
    void useApp.getState().refreshAccounts();
    setResumed(stopped.current.map((id) => useApp.getState().sessions[id]?.name).filter((n): n is string => !!n));
    window.setTimeout(() => void leave(true), 150);
    window.setTimeout(() => { if (mounted.current) onCloseRef.current(); }, CLOSE_AFTER_MS);
  }, [loggedIn, leave]);

  const cancel = useCallback(() => {
    void leave(oldLoginWorks());
    void useApp.getState().refreshAccounts();
    onClose();
  }, [leave, onClose]);

  // Esc cancels, but not while the terminal has focus (the CLI may need Esc).
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const el = e.target as HTMLElement | null;
      if (el?.closest?.(".xterm")) return;
      cancel();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [cancel]);

  const view = flowView({
    loggedIn,
    proc,
    hasLoginUrl: !!rt?.loginUrl,
    elapsedMs: now - startedAt.current,
    finalChecked,
    startError,
    codeSent,
  });
  const shown = readLoginScreen(proc === "running" ? screen : "");
  const ask = shown.ask;
  const problem = codeSent ? null : shown.problem;

  /** Run one answer to the CLI; no second click gets in between. */
  const answer = async (run: (id: string) => Promise<unknown>) => {
    if (!sessionId || answering) return false;
    setAnswering(true);
    try {
      await run(sessionId);
      return true;
    } catch {
      useApp.getState().toast(t("Das kam nicht an. Bitte versuche es noch einmal.", "That did not get through. Please try again."), "error");
      return false;
    } finally {
      if (mounted.current) setAnswering(false);
    }
  };
  // Text and Enter in one burst count as a paste: the CLI would not send it off.
  const typeLine = (text: string) => answer(async (id) => {
    await api.ptyWrite(id, text);
    await wait(150);
    await api.ptyWrite(id, "\r");
  });
  const sendCode = async () => {
    const code = cleanCode(pasted);
    if (!code) return;
    if (!(await typeLine(code))) return;
    setPasted("");
    setCodeSent(true);
  };
  const choose = (want: string, index: number, cursor: number) => answer(async (id) => {
    for (const k of arrowsTo(cursor, index)) {
      await api.ptyWrite(id, k);
      await wait(140);
    }
    // confirm only what the cursor really stands on
    const now = dialogOptions(await api.ptyScreen(id));
    if (!now || now.options[now.cursor] !== want) throw new Error("the menu moved");
    await api.ptyWrite(id, "\r");
  });
  const copy = (what: "code" | "link", text: string) => navigator.clipboard.writeText(text).then(() => {
    setCopied(what);
    window.setTimeout(() => { if (mounted.current) setCopied(null); }, 2000);
  }).catch(() => {});
  const openPage = async () => {
    if (!sessionId) return;
    if (shown.code) await copy("code", shown.code);
    await useApp.getState().openLoginPrivately(sessionId);
  };
  const tx = stopTexts(en, blocked ?? []);
  const info = providerInfo(account.provider);
  const plan = planOf(done);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-[8vh]">
      <div role="dialog" aria-label={en ? `Log in to ${account.name}` : `Bei ${account.name} anmelden`} className="flex max-h-[84vh] w-[760px] max-w-[96vw] flex-col rounded-md border border-line-strong bg-panel shadow-2xl">
        <div className="flex h-9 items-center gap-2 border-b border-line px-3">
          <ProviderMark provider={account.provider} />
          <span className="text-[13px] font-semibold">{en ? "Log in" : "Anmelden"} · {live.name}</span>
          <span className="text-[11.5px] text-faint">{info?.label ?? account.provider}</span>
        </div>

        <div className="space-y-3 overflow-auto p-3">
          <p className="text-[12px] text-muted">{loginInstruction(account.provider, live.name, device, !en)}</p>

          <div className="flex items-center gap-4">
            {view.steps.map((s, i) => <Step key={i} n={i + 1} label={(en ? STEP_LABELS : STEP_LABELS_DE)[i]} state={s} />)}
          </div>

          {blocked ? (
            <div className="space-y-2 rounded border border-line bg-bg px-3 py-3 text-[12.5px]" aria-live="polite">
              <div className="font-semibold">{tx.title}</div>
              <div className="text-muted">{tx.explain}</div>
              {stopping && <div className="text-muted">{tx.stopping}</div>}
              {stopTimedOut && <div className="text-err">{tx.timeout}</div>}
            </div>
          ) : view.phase === "success" ? (
            <div className="flex items-center gap-3 rounded border border-ok/40 bg-ok/8 px-3 py-4">
              <CheckCircle2 size={22} className="text-ok" />
              <div className="min-w-0 text-[12.5px]">
                <div className="font-semibold text-ok">{en ? "Logged in" : "Angemeldet"}</div>
                <div className="truncate text-muted">
                  {confirmed ? t("Du kannst jetzt mit diesem Konto arbeiten.", "You can work with this account now.") : done.authEmail ? <>{en ? "Signed in as" : "Angemeldet als"} <b className="text-fg">{done.authEmail}</b></> : done.authDetail ?? t("Das Konto ist verbunden.", "The account is connected.")}
                  {plan && <> · {en ? "plan" : "Tarif"} <b className="text-fg">{plan}</b></>}
                </div>
                {resumed.length > 0 && <div className="text-muted">{t("Startet wieder:", "Starting again:")} {resumed.join(", ")}</div>}
              </div>
            </div>
          ) : (
            <>
              {proc === "running" && shown.code && (
                <div className="space-y-2 rounded border border-accent/40 bg-accent/8 px-3 py-3 text-center">
                  <div className="text-[12px] text-muted">{t("Gib diesen Code auf der Anmeldeseite ein:", "Enter this code on the sign-in page:")}</div>
                  <div className="flex items-center justify-center gap-3">
                    <span className="select-all font-mono text-[28px] font-semibold tracking-[0.12em]">{shown.code}</span>
                    <Button onClick={() => void copy("code", shown.code!)}>
                      {copied === "code" ? <Check size={12} /> : <Copy size={12} />} {copied === "code" ? t("Kopiert", "Copied") : t("Kopieren", "Copy")}
                    </Button>
                  </div>
                </div>
              )}

              {proc === "running" && rt?.loginUrl && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="primary" onClick={() => void openPage()} title={t("Öffnet die offizielle Anmeldeseite in einem neuen privaten Browserfenster, damit du das richtige Konto wählen kannst", "Opens the official login page in a fresh private browser window, so you can pick the right account")}>
                    <ExternalLink size={12} /> {shown.code ? t("Code kopieren und Anmeldeseite öffnen", "Copy code and open the sign-in page") : t("Anmeldung im privaten Fenster öffnen", "Open login in private window")}
                  </Button>
                  <Button variant="ghost" onClick={() => void copy("link", rt.loginUrl!)} title={t("Für einen Browser deiner Wahl", "For a browser of your choice")}>
                    {copied === "link" ? <Check size={12} /> : <Copy size={12} />} {copied === "link" ? t("Kopiert", "Copied") : t("Link kopieren", "Copy link")}
                  </Button>
                </div>
              )}

              {ask?.kind === "paste" && (
                <form className="space-y-1.5" onSubmit={(e) => { e.preventDefault(); void sendCode(); }}>
                  <label htmlFor="login-code" className="block text-[12px] text-muted">{t("Zeigt dir der Browser einen Code? Dann füge ihn hier ein:", "Does the browser show you a code? Then paste it here:")}</label>
                  <div className="flex gap-2">
                    <Input id="login-code" className="min-w-0 flex-1 font-mono" value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder={t("Code aus dem Browser", "Code from the browser")} disabled={codeSent} autoComplete="off" spellCheck={false} autoFocus />
                    <Button type="submit" variant="primary" disabled={!cleanCode(pasted) || codeSent || answering}>{t("Bestätigen", "Confirm")}</Button>
                  </div>
                </form>
              )}

              {ask?.kind === "choice" && (
                <div className="space-y-2 rounded border border-line bg-bg px-3 py-3 text-[12.5px]">
                  <div className="whitespace-pre-line">{ask.question || t("Bitte wähle:", "Please choose:")}</div>
                  <div className="flex flex-wrap gap-2">
                    {ask.options.map((o, i) => <Button key={i} disabled={answering} onClick={() => void choose(o, i, ask.cursor)}>{o}</Button>)}
                  </div>
                </div>
              )}

              {ask?.kind === "yesno" && (
                <div className="space-y-2 rounded border border-line bg-bg px-3 py-3 text-[12.5px]">
                  <div>{ask.question}</div>
                  <div className="flex gap-2">
                    <Button disabled={answering} onClick={() => void typeLine("y")}>{t("Ja", "Yes")}</Button>
                    <Button disabled={answering} onClick={() => void typeLine("n")}>{t("Nein", "No")}</Button>
                  </div>
                </div>
              )}

              {ask?.kind === "enter" && (
                <Button variant={rt?.loginUrl ? "default" : "primary"} disabled={answering} onClick={() => void answer((id) => api.ptyWrite(id, "\r"))}>{t("Weiter", "Continue")}</Button>
              )}

              {problem && (
                <div className="text-[12px] text-err" role="alert">
                  {problem === "expired"
                    ? t("Der Code ist abgelaufen. Mit „Erneut versuchen“ bekommst du einen neuen.", "The code has expired. “Try again” gets you a new one.")
                    : t("Der Code wurde nicht angenommen. Kopiere ihn bitte noch einmal vollständig.", "The code was not accepted. Please copy it again in full.")}
                </div>
              )}

              <div className={cx("text-[12px]", view.phase === "failed" ? "text-err" : "text-muted")} aria-live="polite">{en ? view.headline : headlineDe(view.headline)}</div>

              {sessionId && (
                <div>
                  <button type="button" aria-expanded={details} onClick={() => setDetails(!details)} className="flex items-center gap-1 text-[11.5px] text-faint hover:text-fg">
                    <ChevronRight size={12} className={cx("transition-transform", details && "rotate-90")} /> {t("Details", "Details")}
                  </button>
                  {/* Closed it keeps its full size, only cut off: xterm measures it and the login process gets its width. */}
                  <div className={cx("overflow-hidden", details ? "mt-1.5" : "invisible h-0")} aria-hidden={!details}>
                    <div className="relative h-[300px] overflow-hidden rounded border border-line bg-bg">
                      <TerminalView id={sessionId} />
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-3 py-2">
          {blocked ? (
            <>
              <span className="flex-1" />
              <Button variant="ghost" onClick={cancel} disabled={stopping}>{tx.cancel}</Button>
              <Button variant="primary" onClick={() => void stopAndLogin()} disabled={stopping}>{tx.confirm}</Button>
            </>
          ) : view.phase !== "success" && (
            <>
              {byHand && proc === "running" && !ask && now - startedAt.current > 6000 && (
                <Button size="sm" variant="primary" onClick={() => setConfirmed(true)}><Check size={12} /> {t("Ich bin angemeldet", "I am signed in")}</Button>
              )}
              {hasDeviceLogin(account.provider) && (
                <Button size="sm" onClick={() => void start(!device)} title={en ? "Switch between the browser login and a short code you enter in any browser window" : "Zwischen Browser-Anmeldung und einem kurzen Code wechseln, den du in einem beliebigen Browserfenster eingibst"}>
                  <KeyRound size={12} /> {device ? (en ? "Use browser login" : "Browser-Anmeldung nutzen") : en ? "Device code login" : "Anmeldung per Gerätecode"}
                </Button>
              )}
              {(view.phase === "failed" || proc === "exited" || problem === "expired") && (
                <Button size="sm" onClick={() => void start(device)}><RotateCw size={12} /> {en ? "Try again" : "Erneut versuchen"}</Button>
              )}
              <span className="flex-1" />
            </>
          )}
          <Button variant={view.phase === "success" ? "primary" : "ghost"} onClick={view.phase === "success" ? onClose : cancel}>
            {view.phase === "success" ? (en ? "Close" : "Schließen") : en ? "Cancel" : "Abbrechen"}
          </Button>
        </div>
      </div>
    </div>
  );
}
