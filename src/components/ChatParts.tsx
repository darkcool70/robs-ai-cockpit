// Pieces of the simple chat shared by the Chat view and the quick-chat bar (#bar window).
// Props only, no store: the bar is a window of its own without the app's state.

import { useState } from "react";
import { Check, Copy, Loader2, ShieldQuestion, Volume2, Wrench } from "lucide-react";
import { Markdown } from "./Markdown";
import { cx } from "./ui";
import type { ChatMsg } from "../lib/chatModel";

export function ChatBubble({ m, en, onSpeak, compact = false }: { m: ChatMsg; en: boolean; onSpeak?: (text: string) => void; compact?: boolean }) {
  const [copied, setCopied] = useState(false);
  const t = (de: string, english: string) => (en ? english : de);
  if (m.who === "you") {
    return (
      <div className="flex justify-end">
        <div className={cx("max-w-[80%] rounded-2xl rounded-br-md bg-accent/15 px-3.5 py-2 text-[13px] leading-relaxed whitespace-pre-wrap text-fg", m.pending && "opacity-60")}>
          {m.text}
        </div>
      </div>
    );
  }
  return (
    <div className="group flex flex-col items-start gap-1">
      {m.steps?.length ? (
        <div className="flex items-center gap-1 text-[11px] text-faint" title={m.steps.join("\n")}>
          <Wrench size={11} /> {m.steps.slice(-3).join(" · ")}
        </div>
      ) : null}
      <div className={cx("max-w-[92%] rounded-2xl rounded-bl-md border border-line bg-panel px-3.5 py-2 text-[13px] leading-relaxed text-fg", compact && "max-h-64 overflow-y-auto")}>
        <Markdown text={m.text} />
      </div>
      <div className="flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
        <button
          className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted hover:bg-hover hover:text-fg"
          onClick={() => {
            void navigator.clipboard?.writeText(m.text);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1200);
          }}
        >
          {copied ? <Check size={11} /> : <Copy size={11} />} {copied ? t("Kopiert", "Copied") : t("Kopieren", "Copy")}
        </button>
        {onSpeak && (
          <button className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted hover:bg-hover hover:text-fg" onClick={() => onSpeak(m.text)}>
            <Volume2 size={11} /> {t("Vorlesen", "Read aloud")}
          </button>
        )}
      </div>
    </div>
  );
}

/** It is thinking: the text so far (before a tool call), else three dots. */
export function ThinkingBubble({ interim, starting, en }: { interim: string | null; starting: boolean; en: boolean }) {
  return (
    <div className="flex items-start">
      <div className="flex max-w-[92%] items-start gap-2 rounded-2xl rounded-bl-md border border-line bg-panel px-3.5 py-2 text-[13px] text-muted">
        <Loader2 size={14} className="mt-0.5 shrink-0 animate-spin text-accent" />
        <span className="line-clamp-4 whitespace-pre-wrap">{interim?.trim() || (starting ? (en ? "Starting the chat…" : "Chat startet …") : en ? "Thinking…" : "Denkt nach …")}</span>
      </div>
    </div>
  );
}

/** The CLI asks something (permission, trust): answer it here. */
export function NoticeCard({ notice, en, onAnswer, onShow }: { notice: { text: string; kind: string }; en: boolean; onAnswer: (yes: boolean) => void; onShow?: () => void }) {
  const t = (de: string, english: string) => (en ? english : de);
  return (
    <div className="flex items-center gap-2 rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-[12.5px] text-fg">
      <ShieldQuestion size={16} className="shrink-0 text-warn" />
      <span className="min-w-0 flex-1">{notice.text}</span>
      <button className="rounded-md border border-accent/60 bg-accent/15 px-2 py-0.5 text-[12px] font-medium text-accent hover:bg-accent/25" onClick={() => onAnswer(true)}>
        {t("Ja", "Yes")}
      </button>
      <button className="rounded-md border border-line-strong px-2 py-0.5 text-[12px] text-muted hover:bg-hover hover:text-fg" onClick={() => onAnswer(false)}>
        {t("Nein", "No")}
      </button>
      {onShow && (
        <button className="rounded-md px-1.5 py-0.5 text-[12px] text-muted underline-offset-2 hover:text-fg hover:underline" onClick={onShow}>
          {t("Ansehen", "Show")}
        </button>
      )}
    </div>
  );
}
