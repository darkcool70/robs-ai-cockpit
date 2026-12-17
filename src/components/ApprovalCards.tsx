import { useEffect, useState } from "react";
import { ShieldAlert, ShieldCheck, ShieldQuestion, SquareTerminal } from "lucide-react";
import { decideApproval, useApprovals, type ApprovalAsk } from "../lib/approvals";
import { useApp } from "../store";
import { useT } from "../lib/lang";
import { Button } from "./ui";

const left = (deadline: number, now: number) => {
  const s = Math.max(0, Math.round((deadline - now) / 1000));
  return s >= 60 ? `${Math.ceil(s / 60)} min` : `${s} s`;
};

/**
 * Approvals as cards (plan 1.8): what an agent wants, why, how risky – answered here, by J / N,
 * by voice („ja“, „nein“, „immer“) or on the phone; „Im Terminal“ leaves it to the CLI's own dialog.
 */
export function ApprovalCards() {
  const { t } = useT();
  const asks = useApprovals((s) => s.asks);
  const sessions = useApp((s) => s.sessions);
  const [, tick] = useState(0);
  const now = Date.now();
  useEffect(() => {
    if (!asks.length) return;
    const i = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(i);
  }, [asks.length]);
  // J / N answer the oldest request – not while typing somewhere
  useEffect(() => {
    if (!asks.length) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.closest(".xterm"))) return;
      const k = e.key.toLowerCase();
      if (k !== "j" && k !== "y" && k !== "n") return;
      e.preventDefault();
      void decideApproval(asks[0].id, k === "n" ? "no" : "once", "keys");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [asks]);
  if (!asks.length) return null;
  const risk = { low: t("liest nur", "reads only"), mid: t("ändert etwas", "changes something"), high: t("riskant", "risky") };
  const icon = (a: ApprovalAsk) => (a.risk === "high" ? <ShieldAlert size={15} className="text-err" /> : a.risk === "low" ? <ShieldCheck size={15} className="text-ok" /> : <ShieldQuestion size={15} className="text-warn" />);
  const ruleWord = (a: ApprovalAsk) => a.rule.replace(/^(Bash|PowerShell):/, "").replace(/^WebFetch:/, "") || a.tool;
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(420px,calc(100vw-2rem))] flex-col gap-2" aria-live="polite">
      {asks.slice(0, 3).map((a, i) => (
        <div key={a.id} role="alertdialog" aria-label={t("Freigabe", "Approval")} data-approval={a.id} className={`pointer-events-auto rounded-lg border bg-raised p-3 text-[12.5px] shadow-xl ${a.risk === "high" ? "border-err/60" : "border-warn/50"}`}>
          <div className="mb-1 flex items-center gap-2">
            {icon(a)}
            <b className="min-w-0 flex-1 truncate">{t(`${a.name || sessions[a.session]?.name || "Ein Agent"} möchte`, `${a.name || sessions[a.session]?.name || "An agent"} wants to`)}</b>
            <span className="rounded-full bg-hover px-2 py-0.5 text-[11px] text-muted">{risk[a.risk]}</span>
            <span className="text-[11px] text-faint" title={t("Ohne Antwort wird es dann abgelehnt", "Refused without an answer then")}>{left(a.deadline, now)}</span>
          </div>
          <div className="break-words font-mono text-[12px] text-fg">{a.what}</div>
          {a.detail && <div className="mt-0.5 text-muted">{a.detail}</div>}
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Button size="sm" variant="primary" onClick={() => void decideApproval(a.id, "once")}>{t("Einmal", "Once")}{i === 0 && <kbd className="ml-1 opacity-60">J</kbd>}</Button>
            <Button size="sm" onClick={() => void decideApproval(a.id, "session")} title={t(`„${ruleWord(a)}“ für diese Sitzung erlauben`, `Allow „${ruleWord(a)}“ for this session`)}>{t("Diese Sitzung", "This session")}</Button>
            <Button size="sm" onClick={() => void decideApproval(a.id, "room")} title={t(`„${ruleWord(a)}“ in ${a.room} immer erlauben`, `Always allow „${ruleWord(a)}“ in ${a.room}`)}>{t("Immer in diesem Raum", "Always in this room")}</Button>
            <Button size="sm" variant="danger" onClick={() => void decideApproval(a.id, "no")}>{t("Nein", "No")}{i === 0 && <kbd className="ml-1 opacity-60">N</kbd>}</Button>
            <Button
              size="sm"
              variant="ghost"
              title={t("Die Frage im Terminal der Sitzung beantworten", "Answer the question in the session's terminal")}
              onClick={() => {
                void decideApproval(a.id, "terminal");
                useApp.getState().showSession(a.session);
              }}
            >
              <SquareTerminal size={12} /> {t("Im Terminal", "In the terminal")}
            </Button>
          </div>
        </div>
      ))}
      {asks.length > 3 && <div className="pointer-events-auto self-end rounded-full bg-raised px-2 py-0.5 text-[11px] text-muted">{t(`+${asks.length - 3} weitere`, `+${asks.length - 3} more`)}</div>}
    </div>
  );
}
