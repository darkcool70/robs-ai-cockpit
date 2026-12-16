// The quick-chat bar (#bar window, chatbar.rs): a slim chat field over every program, bottom
// centre. Ctrl+Alt+Space shows and hides it. It has no store: it sends what is typed to the main
// window ("chat-bar") and shows the conversation it gets back ("chat-state", lib/chat.ts).

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ArrowUpRight, Maximize2, MessageCirclePlus, Mic, Minimize2, Send, Sparkles, Square, X } from "lucide-react";
import { api } from "../lib/api";
import type { BarAction, BarState } from "../lib/chat";
import { resolveTheme } from "../lib/hudModel";
import { ChatBubble, NoticeCard, ThinkingBubble } from "./ChatParts";
import { cx } from "./ui";

/** Logical width of the bar's window (the card plus its shadow margin). */
const WIDTH = 640;
const WIDE = 720;

const act = (a: BarAction) => void emit("chat-bar", a);

export function ChatBar() {
  const [state, setState] = useState<BarState | null>(null);
  const [text, setText] = useState("");
  const [big, setBig] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [tick, setTick] = useState(0);
  const en = !!state?.en;
  const t = (de: string, english: string) => (en ? english : de);

  // theme like the main window (its own webview: read once and with every state)
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: light)");
    const apply = (theme: unknown) => {
      document.documentElement.dataset.theme = resolveTheme(theme, !!mq?.matches);
    };
    void api.settingsGet().then((s) => apply(s.theme)).catch(() => apply("dark"));
    if (state) apply(state.theme);
  }, [state?.theme]);

  useEffect(() => {
    const offs = [
      listen<BarState>("chat-state", (e) => setState(e.payload)),
      listen<string>("chat-dictated", (e) => {
        setText((cur) => (cur.trim() ? `${cur.trimEnd()} ${e.payload}` : e.payload));
        input.current?.focus();
      }),
      getCurrentWindow().onFocusChanged(({ payload }) => {
        if (payload) input.current?.focus();
      }),
    ];
    act({ action: "hello" });
    return () => offs.forEach((p) => void p.then((f) => f()));
  }, []);

  const msgs = state?.messages ?? [];
  const last = msgs.length ? msgs[msgs.length - 1] : null;
  // compact: the last exchange; big: the whole conversation
  const shown = big ? msgs : last ? msgs.slice(last.who === "ai" ? -2 : -1) : [];
  const busy = !!state?.working || !!state?.starting;
  const hasPanel = big || shown.length > 0 || busy || !!state?.notice;

  useLayoutEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setTick((x) => x + 1));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // the window is exactly as big as the card: no invisible strip over other programs
  useLayoutEffect(() => {
    const h = box.current?.getBoundingClientRect().height ?? 72;
    void api.barLayout(big ? WIDE : WIDTH, Math.ceil(h)).catch(() => {});
  }, [tick, big, hasPanel, shown.length, busy]);
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [msgs.length, busy, big]);

  const submit = () => {
    if (!text.trim()) return;
    act({ action: "send", text });
    setText("");
  };

  return (
    <div
      ref={box}
      className="p-2.5"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          act({ action: "hide" });
        }
      }}
    >
      <div className="overflow-hidden rounded-2xl border border-line-strong bg-panel/95 shadow-[0_8px_28px_rgba(0,0,0,0.35)] backdrop-blur">
        {hasPanel && (
          <div ref={list} className={cx("flex flex-col gap-2.5 overflow-y-auto border-b border-line px-3.5 py-3", big ? "h-[460px]" : "max-h-[300px]")}>
            {big && msgs.length === 0 && !busy && <div className="py-10 text-center text-[12.5px] text-muted">{t("Frag einfach los.", "Just ask.")}</div>}
            {shown.map((m) => (
              <ChatBubble key={m.key} m={m} en={en} compact={!big} />
            ))}
            {busy && <ThinkingBubble interim={state?.interim ?? null} starting={!!state?.starting} en={en} />}
            {state?.notice && <NoticeCard notice={state.notice} en={en} onAnswer={(yes) => act({ action: "notice", yes })} />}
          </div>
        )}
        <div className="flex items-end gap-1.5 px-2.5 py-2" data-tauri-drag-region>
          <div className="mb-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent" title={state?.name ?? "Chat"} data-tauri-drag-region>
            <Sparkles size={14} />
          </div>
          <textarea
            ref={input}
            autoFocus
            value={text}
            rows={Math.min(4, Math.max(1, text.split("\n").length))}
            placeholder={state?.dictating ? t("Ich höre zu …", "Listening…") : t(`${state?.name ?? "KI"} fragen …`, `Ask ${state?.name ?? "the AI"}…`)}
            className="min-w-0 flex-1 resize-none bg-transparent py-1.5 text-[14px] leading-snug text-fg outline-none placeholder:text-faint"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
          />
          <BarButton title={state?.dictating ? t("Diktat beenden", "Stop dictation") : t("Diktieren", "Dictate")} onClick={() => act({ action: "dictate" })} className={state?.dictating ? "animate-pulse text-err" : undefined}>
            <Mic size={15} />
          </BarButton>
          {busy && !text.trim() ? (
            <BarButton title={t("Antwort stoppen", "Stop the answer")} onClick={() => act({ action: "stop" })}>
              <Square size={13} />
            </BarButton>
          ) : (
            <BarButton title={t("Senden (Enter)", "Send (Enter)")} onClick={submit} className={text.trim() ? "text-accent" : undefined}>
              <Send size={15} />
            </BarButton>
          )}
          <div className="mx-0.5 mb-1.5 h-5 w-px bg-line" />
          <BarButton title={t("Neue Unterhaltung", "New conversation")} onClick={() => act({ action: "new" })}>
            <MessageCirclePlus size={15} />
          </BarButton>
          <BarButton title={big ? t("Kleiner", "Smaller") : t("Größer (ganzer Verlauf)", "Bigger (whole conversation)")} onClick={() => setBig((b) => !b)}>
            {big ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </BarButton>
          <BarButton title={t("Im Cockpit öffnen", "Open in the cockpit")} onClick={() => act({ action: "open" })}>
            <ArrowUpRight size={15} />
          </BarButton>
          <BarButton title={t("Ausblenden (Esc)", "Hide (Esc)")} onClick={() => act({ action: "hide" })}>
            <X size={15} />
          </BarButton>
        </div>
      </div>
    </div>
  );
}

function BarButton({ title, onClick, className, children }: { title: string; onClick: () => void; className?: string; children: React.ReactNode }) {
  return (
    <button title={title} onClick={onClick} className={cx("mb-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-hover hover:text-fg", className)}>
      {children}
    </button>
  );
}
