import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Keyboard, LayoutGrid, MessageCircle, Mic, Sparkles } from "lucide-react";
import { useApp, type View } from "../store";
import { useT } from "../lib/lang";
import { onboardingVisible, setupDone, useOnboardingState } from "../lib/onboarding";
import { Button, Kbd, cx } from "./ui";

/** Bump when the tour gains steps worth showing again after an update. */
export const TOUR_VERSION = 3;

interface Step {
  icon: typeof Keyboard;
  title: string;
  body: React.ReactNode;
  view?: View;
  cta?: string;
}

type T = (de: string, en: string) => string;

function buildSteps(t: T): Step[] {
  return [
    {
      icon: Sparkles,
      title: t("Willkommen – das brauchst du", "Welcome — what you need"),
      view: "chat",
      cta: t("Chat öffnen", "Open the chat"),
      body: (
        <>
          <p>{t("Das Cockpit steuert KI-Programme auf deinem PC. Du brauchst ein KI-Programm wie Claude Code oder Codex – installiert und mit deinem Konto angemeldet.", "The cockpit drives AI tools on your PC. You need an AI tool such as Claude Code or Codex — installed and signed in with your account.")}</p>
          <p className="mt-2 text-muted">{t("Danach: im Chat einfach fragen. Mit ← → blätterst du, Esc schließt die Tour.", "Then just ask in the chat. Use ← → to page, Esc closes the tour.")}</p>
        </>
      ),
    },
    {
      icon: LayoutGrid,
      title: t("Arbeitsbereich mit Sitzungen", "Workspace with sessions"),
      view: "workspace",
      body: (
        <ul className="list-disc space-y-1 pl-4">
          <li>{t("Wähle einen Projektordner und starte eine Sitzung: Ein Agent arbeitet dort in einem eigenen Fenster.", "Pick a project folder and start a session: an agent works there in its own pane.")}</li>
          <li>{t("Bis zu 8 Fenster nebeneinander; Sitzungen unten aus der Leiste auf ein Fenster ziehen.", "Up to 8 panes side by side; drag sessions from the bar below onto a pane.")}</li>
        </ul>
      ),
    },
    {
      icon: Keyboard,
      title: t("Befehlspalette", "Command palette"),
      body: (
        <p>
          <Kbd>{t("Strg", "Ctrl")} K</Kbd> {t("oder", "or")} <Kbd>{t("Strg", "Ctrl")} P</Kbd> {t("öffnet die Befehlspalette: tippen, was du willst – Ansichten, Sitzungen und Aktionen.", "opens the command palette: type what you want — views, sessions and actions.")}
        </p>
      ),
    },
    {
      icon: Mic,
      title: t("Stimme: sprechen statt tippen", "Voice: speak instead of typing"),
      view: "voice",
      cta: t("Stimme öffnen", "Open voice"),
      body: (
        <ul className="list-disc space-y-1 pl-4">
          <li>{t("Sprechen, kurz Pause – der Text geht von selbst raus, die Antwort wird vorgelesen.", "Speak, pause briefly — the text goes out by itself and the answer is read aloud.")}</li>
          <li>{t("„Status“ liefert einen gesprochenen Lagebericht aller Agenten.", "“Status” gives a spoken report on all agents.")}</li>
        </ul>
      ),
    },
    {
      icon: MessageCircle,
      title: t("Hilfe jederzeit: F1", "Help any time: F1"),
      body: (
        <>
          <p><Kbd>F1</Kbd> {t("zeigt alle Tasten- und Sprachkürzel; dort startest du auch diese Tour neu. Den Einstieg findest du unten links als Chip „Einrichtung“.", "shows all keyboard and voice shortcuts; you can restart this tour there too. The setup guide is the “Setup” chip at the bottom left.")}</p>
          <p className="mt-2 text-muted">{t("Viel Spaß beim Testen!", "Have fun!")}</p>
        </>
      ),
    },
  ];
}

/** First-start tour (and "what's new" after updates that bump TOUR_VERSION). */
export function Tour() {
  const { t } = useT();
  const STEPS = buildSteps(t);
  const tourOpen = useApp((s) => s.tourOpen);
  // The guided setup comes first: while it shows (or setup is still open and not dismissed), the tour waits.
  const setup = { clis: useApp((s) => s.clis), accounts: useApp((s) => s.accounts), projects: useApp((s) => s.projects) };
  const onb = useOnboardingState();
  const waitForSetup = onboardingVisible(onb, setupDone(setup, onb.chatUsed));
  const open = tourOpen && !waitForSetup;
  const [i, setI] = useState(0);
  const close = () => {
    useApp.getState().setTourOpen(false);
    void useApp.getState().setSetting("tourSeen", TOUR_VERSION);
    setI(0);
  };
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      // Typing in a terminal (xterm uses a textarea) or a field keeps its keys.
      const t = document.activeElement?.tagName;
      if (t === "TEXTAREA" || t === "INPUT" || t === "SELECT") return;
      if (e.key === "ArrowRight") setI((x) => Math.min(STEPS.length - 1, x + 1));
      else if (e.key === "ArrowLeft") setI((x) => Math.max(0, x - 1));
      else if (e.key === "Escape") close();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!open) return null;
  const step = STEPS[i];
  const Icon = step.icon;
  const last = i === STEPS.length - 1;
  return (
    // Bottom-right card, not a blocking modal: "Zeig mir" shows the real view behind it.
    <div className="fixed top-14 right-4 z-[75] w-[440px] rounded-lg border border-accent/50 bg-panel shadow-2xl">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-accent/15 text-accent"><Icon size={15} /></span>
        <b className="flex-1 text-[14px]">{step.title}</b>
        <span className="text-[11px] text-faint tabular">{i + 1}/{STEPS.length}</span>
      </div>
      <div className="px-4 py-3 text-[12.5px] leading-relaxed">{step.body}</div>
      <div className="flex items-center gap-1.5 border-t border-line px-4 py-2.5">
        <div className="mr-auto flex gap-1">
          {STEPS.map((_, k) => (
            <button key={k} onClick={() => setI(k)} className={cx("h-1.5 w-1.5 rounded-full", k === i ? "bg-accent" : "bg-line-strong hover:bg-muted")} title={STEPS[k].title} />
          ))}
        </div>
        {step.view && (
          <Button size="sm" onClick={() => useApp.getState().setView(step.view!)}>
            {step.cta ?? t("Zeig mir", "Show me")}
          </Button>
        )}
        <Button size="sm" variant="ghost" disabled={i === 0} onClick={() => setI(i - 1)}><ArrowLeft size={11} /></Button>
        {last ? (
          <Button size="sm" variant="primary" onClick={close}>{t("Los geht's", "Let's go")}</Button>
        ) : (
          <Button size="sm" variant="primary" onClick={() => setI(i + 1)}>{t("Weiter", "Next")} <ArrowRight size={11} /></Button>
        )}
        {!last && <Button size="sm" variant="ghost" onClick={close} title={t("Später über F1 wieder aufrufbar", "Reopen later with F1")}>{t("Überspringen", "Skip")}</Button>}
      </div>
    </div>
  );
}
