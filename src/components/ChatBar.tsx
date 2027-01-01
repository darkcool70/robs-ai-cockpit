// The quick-chat bar (#bar window, chatbar.rs): a slim chat field over every program, bottom
// centre. Ctrl+Alt+Space shows and hides it. It has no store: it sends what is typed to the main
// window ("chat-bar") and shows the conversation it gets back ("chat-state", lib/chat.ts).

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { ArrowUpRight, ClipboardPaste, Copy, FileText, Image as ImageIcon, Maximize2, MessageCirclePlus, Mic, Minimize2, Paperclip, Scissors, Search, Send, Sparkles, Square, Volume2, VolumeX, X } from "lucide-react";
import { withCopied } from "../lib/chatModel";
import { api } from "../lib/api";
import type { BarAction, BarState } from "../lib/chat";
import { resolveTheme } from "../lib/hudModel";
import { ChatBubble, NoticeCard, ThinkingBubble } from "./ChatParts";
import { Button, cx } from "./ui";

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
  // AL.13: what goes along – copied text, a picture (clipboard or snipped), dropped files
  const [clip, setClip] = useState<{ seq: number; text: string | null; chars: number; image: boolean } | null>(null);
  const [withText, setWithText] = useState(false);
  const [withImage, setWithImage] = useState(false);
  const [files, setFiles] = useState<string[]>([]);
  const [find, setFind] = useState<string | null>(null);
  const [pasted, setPasted] = useState<string | null>(null);
  const lookAtClipboard = async (snipped = false) => {
    const c = await api.barClipboard().catch(() => null);
    // only what was copied since the bar last used it
    if (!c || String(c.seq) === localStorage.getItem("barClipSeq")) { setClip(null); return; }
    setClip(c);
    if (snipped && c.image) setWithImage(true);
  };
  const usedClipboard = () => {
    if (clip) localStorage.setItem("barClipSeq", String(clip.seq));
    setClip(null);
    setWithText(false);
    setWithImage(false);
  };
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
        if (payload) {
          input.current?.focus();
          void lookAtClipboard();
        }
      }),
      listen<boolean>("bar-snipped", (e) => void lookAtClipboard(e.payload)),
      // files dropped on the bar go along with the next question
      getCurrentWebview().onDragDropEvent((e) => {
        if (e.payload.type !== "drop") return;
        const paths = e.payload.paths;
        if (paths.length) setFiles((f) => [...new Set([...f, ...paths])].slice(0, 8));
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
  const hasPanel = big || shown.length > 0 || busy || !!state?.notice || !!state?.ask || find !== null;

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
  }, [tick, big, hasPanel, shown.length, busy, clip, files.length, find, pasted]);
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [msgs.length, busy, big]);

  const attached = (withText && !!clip?.text) || (withImage && !!clip?.image) || files.length > 0;
  const submit = async () => {
    if (!text.trim() && !attached) return;
    const all = [...files];
    if (withImage && clip?.image) {
      const p = await api.barClipboardImage().catch(() => null);
      if (p) all.push(p);
    }
    act({ action: "send", text: withCopied(text, withText ? clip?.text ?? null : null, en), files: all });
    setText("");
    setFiles([]);
    if (withText || withImage) usedClipboard();
  };
  const lastAnswer = last?.who === "ai" ? last.text : null;
  const paste = async () => {
    if (!lastAnswer) return;
    const ok = await api.barPaste(lastAnswer).catch(() => false);
    if (!ok) { setPasted(t("Kopiert – mit Strg+V einfügen", "Copied — paste with Ctrl+V")); void api.barShow(true).catch(() => {}); }
  };
  const q = find?.trim().toLowerCase() ?? "";
  const found = find !== null ? (state?.threads ?? []).filter((x) => !q || x.title.toLowerCase().includes(q)).slice(0, 30) : [];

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
            {find !== null ? (
              <>
                <input
                  autoFocus
                  value={find}
                  onChange={(e) => setFind(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setFind(null); } }}
                  placeholder={t("Frühere Unterhaltungen durchsuchen …", "Search earlier conversations…")}
                  className="rounded-lg border border-line bg-transparent px-2.5 py-1.5 text-[13px] text-fg outline-none placeholder:text-faint focus:border-accent/60"
                />
                {found.length === 0 && <div className="py-4 text-center text-[12px] text-muted">{t("Nichts gefunden", "Nothing found")}</div>}
                {found.map((x) => (
                  <button key={x.id} className={cx("flex items-center gap-2 rounded-md px-2 py-1 text-left text-[12.5px] hover:bg-hover", x.id === state?.current ? "text-accent" : "text-fg")} onClick={() => { act({ action: "thread", id: x.id }); setFind(null); setBig(true); }}>
                    <span className="min-w-0 flex-1 truncate">{x.title}</span>
                    <span className="shrink-0 text-[11px] text-faint">{new Date(x.at).toLocaleDateString(en ? "en-GB" : "de-DE", { day: "numeric", month: "short" })}</span>
                  </button>
                ))}
              </>
            ) : (
              <>
                {big && msgs.length === 0 && !busy && <div className="py-10 text-center text-[12.5px] text-muted">{t("Frag einfach los.", "Just ask.")}</div>}
                {shown.map((m) => (
                  <ChatBubble key={m.key} m={m} en={en} compact={!big} />
                ))}
                {busy && <ThinkingBubble interim={state?.interim ?? null} starting={!!state?.starting} en={en} />}
                {state?.ask ? (
                  <div className="rounded-lg border border-accent/60 bg-raised p-3 text-[12.5px]" role="alertdialog" aria-label={state.ask.title} data-bar-ask>
                    <b>{state.ask.title}</b>
                    {state.ask.detail && <p className="mt-1 max-h-24 overflow-auto break-words text-muted">{state.ask.detail}</p>}
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {state.ask.options.map((o) => <Button key={o.n} size="sm" variant={o.tone === "yes" ? "primary" : o.tone === "no" ? "danger" : "default"} onClick={() => act({ action: "pick", n: o.n, all: state.ask!.all })}>{o.label}</Button>)}
                      {!state.ask.options.length && <Button size="sm" variant="primary" onClick={() => act({ action: "open" })}>{t("Ansehen", "Look")}</Button>}
                    </div>
                  </div>
                ) : state?.notice && <NoticeCard notice={state.notice} en={en} onAnswer={(yes) => act({ action: "notice", yes })} />}
                {lastAnswer && !busy && (
                  <div className="-mt-1 flex gap-1.5 pl-1">
                    <button className="flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-[11.5px] text-muted hover:border-accent/60 hover:text-fg" title={t("In das Programm einfügen, das vorher vorne war", "Paste into the program that was in front before")} onClick={() => void paste()}>
                      <ClipboardPaste size={11} /> {t("Einfügen", "Paste")}
                    </button>
                    <button className="flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-[11.5px] text-muted hover:text-fg" onClick={() => { void navigator.clipboard.writeText(lastAnswer).then(() => setPasted(t("Kopiert", "Copied"))); }}>
                      <Copy size={11} /> {t("Kopieren", "Copy")}
                    </button>
                    {pasted && <span className="self-center text-[11px] text-faint">{pasted}</span>}
                  </div>
                )}
              </>
            )}
          </div>
        )}
        {(clip?.text || clip?.image || files.length > 0) && (
          <div className="flex flex-wrap items-center gap-1.5 px-3 pt-2">
            {clip?.text && (
              <Chip on={withText} onClick={() => setWithText(!withText)} title={clip.text.slice(0, 400)}>
                <FileText size={11} /> {t(`Kopierten Text mitschicken · ${clip.chars} Zeichen`, `Send the copied text · ${clip.chars} characters`)}
              </Chip>
            )}
            {clip?.image && (
              <Chip on={withImage} onClick={() => setWithImage(!withImage)}>
                <ImageIcon size={11} /> {t("Bild aus der Zwischenablage mitschicken", "Send the picture from the clipboard")}
              </Chip>
            )}
            {files.map((f) => (
              <Chip key={f} on onClick={() => setFiles((x) => x.filter((y) => y !== f))} title={t(`${f} – Klick nimmt sie heraus`, `${f} — click removes it`)}>
                <Paperclip size={11} /> {f.split(/[\\/]/).pop()}
              </Chip>
            ))}
            {clip && (
              <button className="text-[11px] text-faint hover:text-fg" title={t("Nicht mehr anbieten", "Don't offer it again")} onClick={usedClipboard}>
                <X size={11} />
              </button>
            )}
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
                void submit();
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
            <BarButton title={t("Senden (Enter)", "Send (Enter)")} onClick={() => void submit()} className={text.trim() || attached ? "text-accent" : undefined}>
              <Send size={15} />
            </BarButton>
          )}
          <BarButton title={t("Bildschirmausschnitt mitschicken (Windows-Ausschneiden)", "Send a part of the screen (Windows snipping)")} onClick={() => void api.barSnip()}>
            <Scissors size={14} />
          </BarButton>
          <div className="mx-0.5 mb-1.5 h-5 w-px bg-line" />
          <BarButton title={state?.speak ? t("Antworten nicht mehr vorlesen", "Stop reading answers aloud") : t("Antworten kurz vorlesen", "Read answers aloud, short")} onClick={() => act({ action: "speak", on: !state?.speak })} className={state?.speak ? "text-accent" : undefined}>
            {state?.speak ? <Volume2 size={15} /> : <VolumeX size={15} />}
          </BarButton>
          <BarButton title={t("Frühere Unterhaltungen durchsuchen", "Search earlier conversations")} onClick={() => setFind(find === null ? "" : null)} className={find !== null ? "text-accent" : undefined}>
            <Search size={14} />
          </BarButton>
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

function Chip({ on, onClick, title, children }: { on: boolean; onClick: () => void; title?: string; children: React.ReactNode }) {
  return (
    <button title={title} onClick={onClick} className={cx("flex max-w-[300px] items-center gap-1 truncate rounded-full border px-2 py-0.5 text-[11.5px]", on ? "border-accent/70 bg-accent/10 text-accent" : "border-line text-muted hover:text-fg")}>
      {children}
    </button>
  );
}

function BarButton({ title, onClick, className, children }: { title: string; onClick: () => void; className?: string; children: React.ReactNode }) {
  return (
    <button title={title} onClick={onClick} className={cx("mb-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-hover hover:text-fg", className)}>
      {children}
    </button>
  );
}
