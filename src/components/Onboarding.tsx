import { useEffect, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { Check, Copy, FolderOpen, MessageCircle, RefreshCw, UserCheck } from "lucide-react";
import { useApp } from "../store";
import { api, errMsg } from "../lib/api";
import { PROVIDERS } from "../lib/providers";
import { useT } from "../lib/lang";
import {
  closeOnboarding, hideOnboarding, markChatUsed, onboardingVisible, openOnboarding, setupDone, setupSteps, snoozeOnboarding, useOnboardingState,
  type SetupInput, type SetupStep,
} from "../lib/onboarding";
import { Button, Card, cx } from "./ui";

export { openOnboarding };

/** The store data the three steps look at. */
export function useSetupInput(): SetupInput {
  const clis = useApp((s) => s.clis);
  const accounts = useApp((s) => s.accounts);
  const projects = useApp((s) => s.projects);
  return { clis, accounts, projects };
}

/** Pick a folder, add it as a project and show the workspace. */
export async function pickFolderAndStart(title: string) {
  try {
    const dir = await openDialog({ directory: true, title });
    if (typeof dir !== "string") return false;
    await useApp.getState().addProject(dir);
    useApp.getState().setView("workspace");
    return true;
  } catch (e) {
    useApp.getState().toast(errMsg(e), "error");
    return false;
  }
}

function useRescan() {
  const [busy, setBusy] = useState(false);
  const { t } = useT();
  const run = async () => {
    setBusy(true);
    try {
      const clis = await api.detectClis();
      useApp.setState({ clis });
      const found = clis.some((c) => (c.provider === "claude" || c.provider === "codex") && !!c.path);
      useApp.getState().toast(found ? t("KI-Programm gefunden", "AI tool found") : t("Noch nichts gefunden – starte das Cockpit nach der Installation einmal neu", "Nothing found yet — restart the cockpit once after installing"), found ? "ok" : "warn");
    } catch (e) {
      useApp.getState().toast(errMsg(e), "error");
    } finally {
      setBusy(false);
    }
  };
  /** the maker's own installer, then look again */
  const install = async (provider: "claude" | "codex") => {
    setBusy(true);
    try {
      await api.cliInstall(provider);
    } catch (e) {
      useApp.getState().toast(errMsg(e), "error");
      setBusy(false);
      return;
    }
    await run();
  };
  return { busy, run, install };
}

function CopyLine({ label, line }: { label: string; line: string }) {
  const { t } = useT();
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2 rounded border border-line bg-bg px-2 py-1">
      <span className="w-[74px] shrink-0 text-[11px] text-faint">{label}</span>
      <code className="min-w-0 flex-1 truncate text-[11.5px]" title={line}>{line}</code>
      <Button
        size="sm"
        title={t("Zeile kopieren", "Copy the line")}
        onClick={() => {
          void navigator.clipboard?.writeText(line).catch(() => {});
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? <Check size={11} /> : <Copy size={11} />} {copied ? t("Kopiert", "Copied") : t("Kopieren", "Copy")}
      </Button>
    </div>
  );
}

function StepRow({ n, step, title, text, children }: { n: number; step: SetupStep; title: string; text: string; children?: React.ReactNode }) {
  return (
    <div className={cx("flex gap-3 rounded-md border p-3", step.current ? "border-accent/50 bg-accent/5" : "border-line")}>
      <span className={cx("flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold", step.done ? "bg-ok/20 text-ok" : step.current ? "bg-accent/20 text-accent" : "bg-hover text-muted")}>
        {step.done ? <Check size={13} /> : n}
      </span>
      <div className="min-w-0 flex-1">
        <b className="text-[13px]">{title}</b>
        <p className="mt-0.5 text-[12px] leading-relaxed text-muted">{text}</p>
        {children && <div className="mt-2 space-y-1.5">{children}</div>}
      </div>
    </div>
  );
}

/** Guided first start: three steps, one action each. Shown until done, snoozed or hidden. */
export function Onboarding() {
  const { t } = useT();
  const input = useSetupInput();
  const st = useOnboardingState();
  const rescan = useRescan();
  const done = setupDone(input, st.chatUsed);
  const visible = onboardingVisible(st, done);
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      closeOnboarding();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [visible]);
  if (!visible) return null;
  const steps = setupSteps(input, st.chatUsed);
  const go = (view: "chat" | "accounts" | "workspace") => {
    closeOnboarding();
    useApp.getState().setView(view);
  };
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/55" role="dialog" aria-label={t("Los geht's – in drei Schritten", "Let's go — in three steps")}>
      <div className="max-h-[90vh] w-[560px] max-w-[94vw] overflow-auto rounded-lg border border-line-strong bg-panel shadow-2xl">
        <div className="border-b border-line px-5 py-4">
          <h2 className="text-[16px] font-semibold">{t("Los geht's – in drei Schritten", "Let's go — in three steps")}</h2>
          <p className="mt-1 text-[12px] text-muted">{t("Das Cockpit steuert KI-Programme, die auf deinem PC laufen. Dafür braucht es eins davon – und ein Konto.", "The cockpit drives AI tools that run on your PC. It needs one of them — and an account.")}</p>
        </div>
        <div className="space-y-2.5 px-5 py-4">
          <StepRow
            n={1}
            step={steps[0]}
            title={steps[0].done ? t("KI-Programm gefunden", "AI tool found") : t("KI-Programm installieren", "Install an AI tool")}
            text={steps[0].done ? t("Claude Code oder Codex ist auf diesem PC vorhanden.", "Claude Code or Codex is on this PC.") : t("Ein Klick genügt: Das Cockpit lädt das Installationsprogramm beim Hersteller (claude.ai, bei Codex npm) und führt es aus.", "One click is enough: the cockpit fetches the maker's installer (claude.ai, for Codex npm) and runs it.")}
          >
            {!steps[0].done && (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="primary" disabled={rescan.busy} onClick={() => void rescan.install("claude")}>{t("Claude Code installieren", "Install Claude Code")}</Button>
                  <Button size="sm" disabled={rescan.busy} onClick={() => void rescan.install("codex")}>{t("Codex installieren", "Install Codex")}</Button>
                  <Button size="sm" variant="ghost" disabled={rescan.busy} onClick={() => void rescan.run()}>
                    <RefreshCw size={11} className={rescan.busy ? "animate-spin" : ""} /> {rescan.busy ? t("Einen Moment …", "One moment…") : t("Erneut suchen", "Search again")}
                  </Button>
                </div>
                <details className="text-[11.5px] text-muted">
                  <summary className="cursor-pointer">{t("Lieber selbst installieren", "Rather install it yourself")}</summary>
                  <div className="mt-1.5 space-y-1.5">
                    <CopyLine label="Claude Code" line={PROVIDERS.claude.install} />
                    <CopyLine label="Codex" line={PROVIDERS.codex.install} />
                  </div>
                </details>
              </>
            )}
          </StepRow>
          <StepRow
            n={2}
            step={steps[1]}
            title={steps[1].done ? t("Konto angemeldet", "Account signed in") : t("Konto anmelden", "Sign in an account")}
            text={steps[1].done ? t("Mindestens ein Konto ist verbunden.", "At least one account is connected.") : t("Melde dich mit deinem Claude- oder ChatGPT-Abo an. Das geht auf der Seite „Konten“.", "Sign in with your Claude or ChatGPT subscription. You do that on the Accounts page.")}
          >
            {!steps[1].done && (
              <Button size="sm" variant={steps[1].current ? "primary" : "default"} onClick={() => go("accounts")}>
                <UserCheck size={11} /> {t("Konto anmelden", "Sign in an account")}
              </Button>
            )}
          </StepRow>
          <StepRow
            n={3}
            step={steps[2]}
            title={steps[2].done ? t("Loslegen – erledigt", "Get started — done") : t("Loslegen", "Get started")}
            text={t("Stell im Chat eine erste Frage – oder wähle einen Projektordner und lass einen Agenten darin arbeiten.", "Ask a first question in the chat — or pick a project folder and let an agent work in it.")}
          >
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant={steps[2].current ? "primary" : "default"}
                onClick={() => {
                  markChatUsed();
                  go("chat");
                }}
              >
                <MessageCircle size={11} /> {t("Im Chat fragen", "Ask in the chat")}
              </Button>
              <Button
                size="sm"
                onClick={async () => {
                  if (await pickFolderAndStart(t("Projektordner wählen", "Choose a project folder"))) closeOnboarding();
                }}
              >
                <FolderOpen size={11} /> {t("Ordner wählen und Agent starten", "Choose a folder and start an agent")}
              </Button>
            </div>
          </StepRow>
        </div>
        <div className="flex items-center gap-2 border-t border-line px-5 py-3">
          <Button variant="ghost" size="sm" onClick={hideOnboarding} title={t("Erscheint nicht mehr von allein; der Chip „Einrichtung“ unten öffnet es wieder", "Does not appear by itself any more; the “Setup” chip at the bottom opens it again")}>
            {t("Nicht mehr zeigen", "Don't show again")}
          </Button>
          <span className="ml-auto" />
          <Button size="sm" onClick={done ? closeOnboarding : snoozeOnboarding}>{done ? t("Schließen", "Close") : t("Später", "Later")}</Button>
        </div>
      </div>
    </div>
  );
}

/** A friendly card for an empty workspace: the next open step instead of a dead end. */
export function SetupCard() {
  const { t } = useT();
  const input = useSetupInput();
  const st = useOnboardingState();
  const rescan = useRescan();
  const steps = setupSteps(input, st.chatUsed);
  const cur = steps.find((s) => s.current);
  if (!cur) return null;
  const n = steps.indexOf(cur) + 1;
  const texts = {
    cli: [t("Erst ein KI-Programm installieren", "First install an AI tool"), t("Das Cockpit braucht Claude Code oder Codex auf diesem PC.", "The cockpit needs Claude Code or Codex on this PC.")],
    account: [t("Als Nächstes: Konto anmelden", "Next: sign in an account"), t("Dein KI-Programm ist da – jetzt noch mit deinem Abo anmelden.", "Your AI tool is there — now sign in with your subscription.")],
    start: [t("Fast geschafft: Projektordner wählen", "Almost there: pick a project folder"), t("Wähle einen Ordner, dann startet hier ein Agent – oder frag einfach im Chat.", "Pick a folder and an agent starts here — or just ask in the chat.")],
  }[cur.id];
  return (
    <Card className="w-[340px] max-w-[90%] space-y-2 p-4 text-center">
      <span className="text-[11px] text-faint">{t("Einrichtung", "Setup")} {n}/3</span>
      <b className="block text-[13.5px]">{texts[0]}</b>
      <p className="text-[12px] text-muted">{texts[1]}</p>
      <div className="flex flex-wrap justify-center gap-2">
        {cur.id === "cli" && (
          <>
            <Button variant="primary" onClick={() => openOnboarding()}>{t("Anleitung öffnen", "Open the guide")}</Button>
            <Button disabled={rescan.busy} onClick={() => void rescan.run()}><RefreshCw size={12} /> {t("Erneut suchen", "Search again")}</Button>
          </>
        )}
        {cur.id === "account" && <Button variant="primary" onClick={() => useApp.getState().setView("accounts")}><UserCheck size={12} /> {t("Konto anmelden", "Sign in an account")}</Button>}
        {cur.id === "start" && (
          <>
            <Button variant="primary" onClick={() => void pickFolderAndStart(t("Projektordner wählen", "Choose a project folder"))}><FolderOpen size={12} /> {t("Ordner wählen", "Choose a folder")}</Button>
            <Button onClick={() => { markChatUsed(); useApp.getState().setView("chat"); }}><MessageCircle size={12} /> {t("Im Chat fragen", "Ask in the chat")}</Button>
          </>
        )}
      </div>
    </Card>
  );
}
