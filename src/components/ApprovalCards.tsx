import { voiceHooks } from "../lib/hooks";
import { useEffect, useState } from "react";
import { ListChecks, MessageCircleQuestion, ShieldAlert, ShieldCheck, ShieldQuestion, SquareTerminal } from "lucide-react";
import { AskForm } from "./AskForm";
import { askable, decideApproval, guardLine, isPermit, useApprovals, type ApprovalAsk } from "../lib/approvals";
import { useApp } from "../store";
import { useT } from "../lib/lang";
import { DialogCard } from "./DialogCard";
import { stuckOf } from "../lib/cliDialog";
import { useClearBottom } from "../lib/keepClear";
import { Button } from "./ui";

const left = (deadline: number, now: number) => {
  const s = Math.max(0, Math.round((deadline - now) / 1000));
  return s >= 60 ? `${Math.ceil(s / 60)} min` : `${s} s`;
};

/**
 * Approvals as cards (plan 1.8): what an agent wants, why, how risky – answered here, by J / N,
 * by voice („ja“, „nein“, „immer“) or on the phone; „Im Terminal“ leaves it to the CLI's own dialog.
 * An agent's question with options and its plan are answered here as well (plan 5.5, AskForm).
 */
export function ApprovalCards() {
  const { t } = useT();
  const all = useApprovals((s) => s.asks), focus = useApp((s) => s.focusJob);
  const asks = askable(all, focus);
  const sessions = useApp((s) => s.sessions);
  // what a CLI asks on its own screen, and what else only the user can settle
  const stuck = Object.values(sessions).filter((s) => stuckOf(s) && !all.some((a) => a.session === s.id) && (!focus || focus.peek || focus.sid === s.id));
  const [, tick] = useState(0);
  const now = Date.now();
  useEffect(() => {
    if (!asks.length) return;
    const i = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(i);
  }, [asks.length]);
  // J / N answer the oldest request that takes a yes (a question does not) – not while typing somewhere
  const jn = asks.find((a) => a.kind !== "question")?.id;
  useEffect(() => {
    if (jn == null) return;
    const onKey = (e: KeyboardEvent) => {
      // (on stage the cards lie under the slides: a key there is no answer)
      if (e.ctrlKey || e.altKey || e.metaKey || e.repeat || voiceHooks.onStage?.()) return;
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.closest(".xterm"))) return;
      const k = e.key.toLowerCase();
      if (k !== "j" && k !== "y" && k !== "n") return;
      e.preventDefault();
      void decideApproval(jn, k === "n" ? "no" : "once", "keys");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [jn]);
  const bottom = useClearBottom(asks.length + stuck.length > 0, 440, 16);
  if (!asks.length && !stuck.length) return null;
  const risk = { low: t("liest nur", "reads only"), mid: t("ändert etwas", "changes something"), high: t("riskant", "risky") };
  const toTerminal = (a: ApprovalAsk) => {
    void decideApproval(a.id, "terminal");
    useApp.getState().showSession(a.session);
  };
  const icon = (a: ApprovalAsk) => (a.risk === "high" ? <ShieldAlert size={15} className="text-err" /> : a.risk === "low" ? <ShieldCheck size={15} className="text-ok" /> : <ShieldQuestion size={15} className="text-warn" />);
  const ruleWord = (a: ApprovalAsk) => a.rule.replace(/^(Bash|PowerShell):/, "").replace(/^WebFetch:/, "") || a.tool;
  return (
    <div style={{ bottom }} className="pointer-events-none fixed right-4 z-[60] flex w-[min(420px,calc(100vw-2rem))] flex-col gap-2" aria-live="polite">
      {asks.slice(0, 3).map((a) => !isPermit(a) ? (
        <div key={a.id} role="alertdialog" aria-label={a.kind === "plan" ? t("Plan", "Plan") : t("Frage", "Question")} data-approval={a.id} data-ask-kind={a.kind} className="pointer-events-auto rounded-lg border border-accent/60 bg-raised p-3 text-[12.5px] shadow-xl">
          <div className="mb-1.5 flex items-center gap-2">
            {a.kind === "plan" ? <ListChecks size={15} className="text-accent" /> : <MessageCircleQuestion size={15} className="text-accent" />}
            <b className="min-w-0 flex-1 truncate">{a.kind === "plan" ? t(`${a.name || "Ein Agent"} hat einen Plan`, `${a.name || "An agent"} has a plan`) : t(`${a.name || "Ein Agent"} fragt`, `${a.name || "An agent"} asks`)}</b>
            <span className="text-[11px] text-faint" title={a.kind === "plan" ? t("Ohne Antwort bleibt der Plan dann liegen", "Without an answer the plan is left then") : t("Ohne Antwort geht der Agent dann selbst weiter oder stellt die Frage am Ende", "Without an answer the agent then goes on by itself or asks again at the end")}>{left(a.deadline, now)}</span>
            <button className="text-faint hover:text-fg" aria-label={t("Im Terminal", "In the terminal")} title={t("Die Frage im Terminal der Sitzung beantworten", "Answer the question in the session's terminal")} onClick={() => toTerminal(a)}><SquareTerminal size={13} /></button>
          </div>
          <AskForm ask={a} />
        </div>
      ) : (
        <div key={a.id} role="alertdialog" aria-label={t("Freigabe", "Approval")} data-approval={a.id} className={`pointer-events-auto rounded-lg border bg-raised p-3 text-[12.5px] shadow-xl ${a.risk === "high" ? "border-err/60" : "border-warn/50"}`}>
          <div className="mb-1 flex items-center gap-2">
            {icon(a)}
            <b className="min-w-0 flex-1 truncate">{t(`${a.name || sessions[a.session]?.name || "Ein Agent"} möchte`, `${a.name || sessions[a.session]?.name || "An agent"} wants to`)}</b>
            <span className="rounded-full bg-hover px-2 py-0.5 text-[11px] text-muted">{risk[a.risk]}</span>
            <span className="text-[11px] text-faint" title={t("Ohne Antwort wird es dann abgelehnt", "Refused without an answer then")}>{left(a.deadline, now)}</span>
          </div>
          <div className="break-words font-mono text-[12px] text-fg">{a.what}</div>
          {a.detail && <div className="mt-0.5 text-muted">{a.detail}</div>}
          {a.guard && <div data-approval-guard="" className="mt-1 text-warn">{guardLine(a, t("de", "en") === "de")}</div>}
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Button size="sm" variant="primary" onClick={() => void decideApproval(a.id, "once")}>{t("Einmal", "Once")}{a.id === jn && <kbd className="ml-1 opacity-60">J</kbd>}</Button>
            {!a.guard && <Button size="sm" onClick={() => void decideApproval(a.id, "session")} title={t(`„${ruleWord(a)}“ für diese Sitzung erlauben`, `Allow „${ruleWord(a)}“ for this session`)}>{t("Diese Sitzung", "This session")}</Button>}
            {!a.guard && <Button size="sm" onClick={() => void decideApproval(a.id, "room")} title={t(`„${ruleWord(a)}“ in ${a.room} immer erlauben`, `Always allow „${ruleWord(a)}“ in ${a.room}`)}>{t("Immer in diesem Raum", "Always in this room")}</Button>}
            <Button size="sm" variant="danger" onClick={() => void decideApproval(a.id, "no")}>{t("Nein", "No")}{a.id === jn && <kbd className="ml-1 opacity-60">N</kbd>}</Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label={t("Im Terminal", "In the terminal")}
              title={t("Lieber im Terminal der Sitzung beantworten", "Rather answer it in the session's terminal")}
              onClick={() => toTerminal(a)}
            >
              <SquareTerminal size={12} />
            </Button>
          </div>
        </div>
      ))}
      {stuck.slice(0, Math.max(1, 3 - asks.length)).map((s) => <DialogCard key={s.id} s={s} className="pointer-events-auto shadow-xl" />)}
      {asks.length > 3 && <div className="pointer-events-auto self-end rounded-full bg-raised px-2 py-0.5 text-[11px] text-muted">{t(`+${asks.length - 3} weitere`, `+${asks.length - 3} more`)}</div>}
    </div>
  );
}
