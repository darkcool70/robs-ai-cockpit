import { useState } from "react";
import { Send } from "lucide-react";
import { answersOf, decideApproval, replyApproval, type ApprovalAsk } from "../lib/approvals";
import { useT } from "../lib/lang";
import { Button, cx } from "./ui";
import { Markdown } from "./Markdown";

const field = "min-w-0 flex-1 rounded-md border border-line bg-bg px-2 py-1 text-[12px] text-fg outline-none focus:border-accent";

/** The buttons: on a card, where the form scrolls, they stay in sight at its lower edge. */
const row = (tight?: boolean) => cx("mt-2 flex flex-wrap gap-1.5", tight && "sticky bottom-0 rounded-md bg-raised py-1");

/**
 * An agent's question with its options, or its plan (plan 5.5): answered right here – in the corner, in the
 * inbox, in the chat and on the agent's own card on the board. The answer goes back word for word.
 */
export function AskForm({ ask, tight }: { ask: ApprovalAsk; tight?: boolean }) {
  return (
    // on the board neither the drag of a card nor its keys and wheel take what is meant for the form
    <div data-ask-form={ask.id} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()}>
      {ask.kind === "plan" ? <PlanForm ask={ask} tight={tight} /> : <QuestionForm ask={ask} tight={tight} />}
    </div>
  );
}

function PlanForm({ ask, tight }: { ask: ApprovalAsk; tight?: boolean }) {
  const { t } = useT();
  const [change, setChange] = useState("");
  const [open, setOpen] = useState(false);
  const send = () => (change.trim() ? void replyApproval(ask.id, { change: change.trim() }) : setOpen(true));
  return (
    <>
      <div className={cx("overflow-y-auto rounded-md border border-line bg-bg/60 px-2 py-1 text-[12px]", !tight && "max-h-[38vh]")} data-ask-plan>
        <Markdown text={ask.plan || ask.what} />
      </div>
      {open && (
        <input autoFocus className={cx(field, "mt-2 w-full")} data-ask-change value={change} placeholder={t("Was soll anders werden?", "What should be different?")} onChange={(e) => setChange(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && send()} />
      )}
      <div className={row(tight)}>
        <Button size="sm" variant="primary" data-ask-go onClick={() => void decideApproval(ask.id, "once")} title={t("Den Plan so ausführen", "Carry the plan out as it is")}>{t("Los", "Go")}</Button>
        <Button size="sm" data-ask-edit disabled={open && !change.trim()} onClick={send}>{open ? t("Änderung senden", "Send the change") : t("Ändern", "Change")}</Button>
        <Button size="sm" variant="danger" data-ask-no onClick={() => void decideApproval(ask.id, "no")}>{t("Nein", "No")}</Button>
      </div>
    </>
  );
}

function QuestionForm({ ask, tight }: { ask: ApprovalAsk; tight?: boolean }) {
  const { t } = useT();
  const qs = ask.questions ?? [];
  const [picks, setPicks] = useState<string[][]>(() => qs.map(() => []));
  const [texts, setTexts] = useState<string[]>(() => qs.map(() => ""));
  const send = (p = picks) => {
    const answers = answersOf(qs, p, texts);
    if (answers) void replyApproval(ask.id, { answers });
  };
  const pick = (i: number, label: string) => {
    const multi = qs[i].multi;
    const next = picks.map((p, k) => (k !== i ? p : !multi ? [label] : p.includes(label) ? p.filter((x) => x !== label) : [...p, label]));
    setPicks(next);
    // one question, one answer: the click is the answer
    if (qs.length === 1 && !multi) void replyApproval(ask.id, { answers: { [qs[0].question]: label } });
  };
  return (
    <div className={tight ? "" : "max-h-[46vh] overflow-y-auto"}>
      {qs.map((q, i) => (
        <div key={i} className={i ? "mt-2.5" : ""}>
          <div className="mb-1 break-words text-[12.5px] font-medium">
            {q.question}
            {q.multi && <span className="ml-1.5 font-normal text-faint">{t("mehrere möglich", "several possible")}</span>}
          </div>
          <div className={cx("flex gap-1", tight ? "flex-wrap" : "flex-col")} role={q.multi ? "group" : "radiogroup"}>
            {q.options.map((o) => {
              const on = picks[i].includes(o.label);
              return (
                <button
                  key={o.label}
                  role={q.multi ? "checkbox" : "radio"}
                  aria-checked={on}
                  data-ask-option={o.label}
                  title={o.description || undefined}
                  onClick={() => pick(i, o.label)}
                  className={cx("rounded-md border px-2 py-1 text-left text-[12px] text-fg", on ? "border-accent bg-accent/20" : "border-line bg-bg/60 hover:border-accent")}
                >
                  {o.label}
                  {!tight && o.description && <span className="block text-[11px] text-muted">{o.description}</span>}
                </button>
              );
            })}
          </div>
          <input
            className={cx(field, "mt-1 w-full")}
            data-ask-text={i}
            value={texts[i]}
            placeholder={t("Eigene Antwort …", "Your own answer …")}
            onChange={(e) => setTexts(texts.map((x, k) => (k === i ? e.target.value : x)))}
            onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && send()}
          />
        </div>
      ))}
      <div className={row(tight)}>
        <Button size="sm" variant="primary" data-ask-send disabled={!answersOf(qs, picks, texts)} onClick={() => send()}><Send size={12} /> {t("Antworten", "Answer")}</Button>
        <Button size="sm" data-ask-no onClick={() => void decideApproval(ask.id, "no")} title={t("Der Agent nimmt, was er empfiehlt, und sagt es dazu", "The agent takes what it recommends and says so")}>{t("Entscheide selbst", "Decide yourself")}</Button>
      </div>
    </div>
  );
}
