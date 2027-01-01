// The simple chat: talk to Claude or Codex like in any AI chat app — no sessions, projects or
// boards to understand. Each conversation is a CLI session of its own (lib/chat.ts).

import { useEffect, useMemo, useRef, useState } from "react";
import { confirmDialog } from "../lib/confirm";
import { open } from "@tauri-apps/plugin-dialog";
import { MessageCirclePlus, Mic, Paperclip, PanelBottom, Pencil, Send, Settings2, Square, Trash2, X } from "lucide-react";
import { useApp } from "../store";
import { useT } from "../lib/lang";
import { cx, Button, Field, Select } from "../components/ui";
import { DialogCard } from "../components/DialogCard";
import { stuckOf } from "../lib/cliDialog";
import { ChatBubble, NoticeCard, ThinkingBubble } from "../components/ChatParts";
import { HotkeyCapture } from "../components/HotkeyDialog";
import { answerNotice, chatStatus, messagesOf, newChat, openThread, removeThread, renameThread, send, showTerminal, stopAnswer, threads, useChat } from "../lib/chat";
import { chatAccount, readPrefs, speakable } from "../lib/chatModel";
import { DEFAULT_BAR_HOTKEY, dictateToChat } from "../lib/voice";
import { speak } from "../lib/tts";
import { api } from "../lib/api";
import { addDropTarget } from "../lib/filedrop";

export function ChatView() {
  const { en, t } = useT();
  const settings = useApp((s) => s.settings);
  const accounts = useApp((s) => s.accounts);
  const sessions = useApp((s) => s.sessions);
  const voice = useApp((s) => s.voice);
  const current = useChat((s) => s.current);
  // re-render on new items / pending / starting
  useChat((s) => s.items);
  useChat((s) => s.pending);
  useChat((s) => s.starting);
  const list = useMemo(() => threads(), [settings.chatThreads]);
  const msgs = messagesOf(current);
  const status = chatStatus(current);
  const cur = useApp((s) => (current ? s.sessions[current] : undefined));
  const asks = stuckOf(cur) ? cur : undefined;
  void sessions; // chatStatus reads the sessions; this keeps the view in step with them
  const [text, setText] = useState("");
  const [files, setFiles] = useState<string[]>([]);
  const [showSettings, setShowSettings] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  const area = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const acc = chatAccount(accounts, settings.chatAccountId);
  const prefs = readPrefs(settings);
  const dictating = voice.state !== "idle" && voice.target === "chat";

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [msgs.length, status.working, status.interim]);
  useEffect(() => {
    input.current?.focus();
  }, [current]);

  const submit = async () => {
    if (!text.trim() && !files.length) return;
    const body = text;
    const f = files;
    setText("");
    setFiles([]);
    const ok = await send(body, f);
    if (!ok) {
      setText(body);
      setFiles(f);
    }
  };
  const attach = async () => {
    const picked = await open({ multiple: true, directory: false });
    const arr = Array.isArray(picked) ? picked : picked ? [picked] : [];
    if (arr.length) setFiles((f) => [...new Set([...f, ...arr.map(String)])]);
  };
  // Files dropped from Explorer onto the chat become attachments, like the paperclip.
  useEffect(
    () =>
      addDropTarget({
        el: () => area.current,
        onHover: setDropping,
        onDrop: (paths) => setFiles((f) => [...new Set([...f, ...paths])]),
      }),
    [],
  );
  const suggestions = en
    ? ["Explain this to me simply: ", "Write a friendly email to ", "Help me plan a small website for ", "Summarise this file"]
    : ["Erklär mir einfach: ", "Schreib eine freundliche E-Mail an ", "Hilf mir, eine kleine Website zu planen für ", "Fasse diese Datei zusammen"];
  const speed = { fast: t("Schnell", "Fast"), balanced: t("Ausgewogen", "Balanced"), deep: t("Gründlich", "Thorough") }[prefs.speed];

  return (
    <div className="flex h-full min-h-0">
      {/* conversations */}
      <aside className="flex w-56 shrink-0 flex-col border-r border-line bg-panel/50">
        <div className="p-2">
          <Button variant="primary" className="w-full justify-center" onClick={() => newChat()}>
            <MessageCirclePlus size={14} /> {t("Neuer Chat", "New chat")}
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
          {list.length === 0 && <div className="px-2 py-3 text-[11.5px] text-faint">{t("Deine Unterhaltungen erscheinen hier.", "Your conversations appear here.")}</div>}
          {list.map((th) => (
            <div key={th.id} className={cx("group flex items-center gap-1 rounded-md px-2 py-1.5 text-[12.5px]", th.id === current ? "bg-accent/12 text-fg" : "text-muted hover:bg-hover hover:text-fg")}>
              {editing === th.id ? (
                <input
                  autoFocus
                  defaultValue={th.title}
                  className="min-w-0 flex-1 rounded border border-line bg-bg px-1 text-[12.5px] text-fg outline-none"
                  onBlur={(e) => {
                    renameThread(th.id, e.currentTarget.value);
                    setEditing(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                    if (e.key === "Escape") setEditing(null);
                  }}
                />
              ) : (
                <button className="min-w-0 flex-1 truncate text-left" onClick={() => openThread(th.id)} title={th.title}>
                  {th.title}
                </button>
              )}
              <button className="hidden text-faint group-hover:block hover:text-fg" title={t("Umbenennen", "Rename")} onClick={() => setEditing(th.id)}>
                <Pencil size={12} />
              </button>
              <button
                className="hidden text-faint group-hover:block hover:text-err"
                title={t("Löschen", "Delete")}
                onClick={async () => {
                  if (await confirmDialog({ title: t(`„${th.title}“ löschen?`, `Delete “${th.title}”?`), danger: true })) void removeThread(th.id);
                }}
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))}
        </div>
      </aside>

      {/* conversation */}
      <section ref={area} className="relative flex min-w-0 flex-1 flex-col">
        <header className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-4">
          <div className="min-w-0 flex-1 truncate text-[13px] font-medium text-fg">{current ? list.find((x) => x.id === current)?.title ?? t("Chat", "Chat") : t("Neuer Chat", "New chat")}</div>
          <span className="text-[11.5px] text-faint">{acc ? `${acc.provider === "codex" ? "Codex" : "Claude"} · ${acc.name} · ${speed}` : t("kein Konto angemeldet", "no account logged in")}</span>
          <Button size="sm" variant="ghost" title={t("Chat-Leiste über allen Programmen", "Chat bar over every program")} onClick={() => void api.barShow(true)}>
            <PanelBottom size={13} /> {t("Leiste", "Bar")}
          </Button>
          <Button size="sm" variant={showSettings ? "primary" : "ghost"} onClick={() => setShowSettings((v) => !v)}>
            <Settings2 size={13} /> {t("Einstellungen", "Settings")}
          </Button>
        </header>

        <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex max-w-3xl flex-col gap-3 px-6 py-5">
            {msgs.length === 0 && !status.working && (
              <div className="mt-[12vh] flex flex-col items-center gap-4 text-center">
                <div className="text-[22px] font-semibold text-fg">{t("Worüber möchtest du reden?", "What would you like to talk about?")}</div>
                <div className="max-w-md text-[12.5px] text-muted">
                  {acc
                    ? t("Frag einfach los – tippen, diktieren oder Dateien anhängen. Mit Strg+Alt+Leertaste ist der Chat auch über jedem anderen Programm da.", "Just ask — type, dictate or attach files. Ctrl+Alt+Space brings the chat over any other program too.")
                    : t("Für den Chat brauchst du ein angemeldetes Claude- oder Codex-Konto.", "The chat needs a logged-in Claude or Codex account.")}
                </div>
                {!acc && (
                  <Button variant="primary" onClick={() => useApp.getState().setView("accounts")}>
                    {t("Konto anmelden", "Log in an account")}
                  </Button>
                )}
                {acc && (
                  <div className="flex max-w-xl flex-wrap justify-center gap-2">
                    {suggestions.map((s, i) => (
                      <button
                        key={s}
                        className="rounded-full border border-line bg-panel px-3 py-1.5 text-[12px] text-muted hover:border-accent/50 hover:text-fg"
                        onClick={() => {
                          if (i === 3) void attach();
                          setText(s);
                          input.current?.focus();
                        }}
                      >
                        {s.replace(/[: ]+$/, "")}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {msgs.map((m) => (
              <ChatBubble key={m.key} m={m} en={en} onSpeak={(x) => speak(speakable(x).slice(0, 900), { name: acc?.name })} />
            ))}
            {(status.working || status.starting) && <ThinkingBubble interim={status.interim} starting={status.starting} en={en} />}
            {asks ? <DialogCard s={asks} /> : status.notice && <NoticeCard notice={status.notice} en={en} onAnswer={(yes) => answerNotice(yes)} onShow={() => showTerminal()} />}
          </div>
        </div>

        {/* input */}
        <div className="shrink-0 px-6 pb-4">
          <div data-keep-clear className="mx-auto max-w-3xl rounded-2xl border border-line-strong bg-panel shadow-sm focus-within:border-accent/60">
            {files.length > 0 && (
              <div className="flex flex-wrap gap-1.5 px-3 pt-2">
                {files.map((f) => (
                  <span key={f} className="flex items-center gap-1 rounded-full bg-raised px-2 py-0.5 text-[11px] text-muted" title={f}>
                    <Paperclip size={10} /> {f.split(/[\\/]/).pop()}
                    <button className="hover:text-err" onClick={() => setFiles((x) => x.filter((y) => y !== f))}>
                      <X size={10} />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <textarea
              ref={input}
              value={text}
              rows={Math.min(8, Math.max(1, text.split("\n").length))}
              placeholder={dictating ? t("Ich höre zu …", "Listening…") : t("Nachricht schreiben …  (Enter senden, Umschalt+Enter neue Zeile)", "Write a message…  (Enter to send, Shift+Enter for a new line)")}
              className="block w-full resize-none bg-transparent px-4 pt-3 pb-1 text-[13.5px] text-fg outline-none placeholder:text-faint"
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void submit();
                }
              }}
            />
            <div className="flex items-center gap-1 px-2 pb-2">
              <button className="rounded-md p-1.5 text-muted hover:bg-hover hover:text-fg" title={t("Dateien anhängen", "Attach files")} onClick={() => void attach()}>
                <Paperclip size={15} />
              </button>
              <button
                className={cx("rounded-md p-1.5 hover:bg-hover", dictating ? "animate-pulse text-err" : "text-muted hover:text-fg")}
                title={dictating ? t("Diktat beenden", "Stop dictation") : t("Diktieren", "Dictate")}
                onClick={() => void dictateToChat((x) => setText((cur) => (cur.trim() ? `${cur.trimEnd()} ${x}` : x)))}
              >
                <Mic size={15} />
              </button>
              <div className="flex-1" />
              {status.working ? (
                <Button size="sm" variant="default" onClick={() => stopAnswer()}>
                  <Square size={11} /> {t("Stopp", "Stop")}
                </Button>
              ) : (
                <Button size="sm" variant="primary" disabled={!text.trim() && !files.length} onClick={() => void submit()}>
                  <Send size={12} /> {t("Senden", "Send")}
                </Button>
              )}
            </div>
          </div>
        </div>

        {dropping && (
          <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-bg/70 backdrop-blur-[2px]">
            <div className="flex items-center gap-2 rounded-2xl border border-dashed border-accent/60 bg-panel px-6 py-4 text-[14px] text-fg shadow-lg">
              <Paperclip size={16} className="text-accent" /> {t("Dateien hier ablegen", "Drop files here")}
            </div>
          </div>
        )}

        {showSettings && <ChatSettings onClose={() => setShowSettings(false)} />}
      </section>
    </div>
  );
}

function ChatSettings({ onClose }: { onClose: () => void }) {
  const { t } = useT();
  const settings = useApp((s) => s.settings);
  const accounts = useApp((s) => s.accounts);
  const setSetting = useApp((s) => s.setSetting);
  const prefs = readPrefs(settings);
  const ready = accounts.filter((a) => a.authStatus === "connected" && (a.provider === "claude" || a.provider === "codex"));
  const acc = chatAccount(accounts, settings.chatAccountId);
  return (
    <div className="absolute top-12 right-3 z-20 w-80 rounded-xl border border-line-strong bg-panel p-3 shadow-xl">
      <div className="mb-2 flex items-center">
        <div className="flex-1 text-[13px] font-semibold text-fg">{t("Chat-Einstellungen", "Chat settings")}</div>
        <button className="text-muted hover:text-fg" onClick={onClose}>
          <X size={14} />
        </button>
      </div>
      <div className="flex flex-col gap-2.5">
        <Field label={t("Konto", "Account")}>
          <Select value={acc?.id ?? ""} onChange={(e) => void setSetting("chatAccountId", e.target.value)}>
            {ready.length === 0 && <option value="">{t("keins angemeldet", "none logged in")}</option>}
            {ready.map((a) => (
              <option key={a.id} value={a.id}>
                {a.provider === "codex" ? "Codex" : "Claude"} · {a.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("Tempo", "Speed")}>
          <Select value={prefs.speed} onChange={(e) => void setSetting("chatModel", e.target.value)}>
            <option value="fast">{t("Schnell (kleines Modell)", "Fast (small model)")}</option>
            <option value="balanced">{t("Ausgewogen", "Balanced")}</option>
            <option value="deep">{t("Gründlich (größtes Modell, braucht mehr Kontingent)", "Thorough (largest model, uses more quota)")}</option>
          </Select>
        </Field>
        <Field label={t("Antwortlänge", "Answer length")}>
          <Select value={prefs.length} onChange={(e) => void setSetting("chatLength", e.target.value)}>
            <option value="short">{t("Kurz", "Short")}</option>
            <option value="normal">{t("Normal", "Normal")}</option>
            <option value="long">{t("Ausführlich", "Thorough")}</option>
          </Select>
        </Field>
        <Field label={t("Ton", "Tone")}>
          <Select value={prefs.tone} onChange={(e) => void setSetting("chatTone", e.target.value)}>
            <option value="friendly">{t("Freundlich", "Friendly")}</option>
            <option value="factual">{t("Sachlich", "Factual")}</option>
            <option value="playful">{t("Locker", "Relaxed")}</option>
          </Select>
        </Field>
        <div className="text-[11px] text-faint">{t("Tempo, Länge und Ton gelten für neue Unterhaltungen.", "Speed, length and tone apply to new conversations.")}</div>
        <label className="flex items-center gap-2 text-[12.5px] text-fg">
          <input type="checkbox" checked={settings.chatSpeak === true} onChange={(e) => void setSetting("chatSpeak", e.target.checked)} />
          {t("Antworten vorlesen", "Read answers aloud")}
        </label>
        <div className="mt-1 border-t border-line pt-2.5 text-[12px] font-medium text-fg">{t("Chat-Leiste über allen Programmen", "Chat bar over every program")}</div>
        <Field label={t("Tastenkürzel", "Shortcut")}>
          <HotkeyCapture value={typeof settings.chatBarHotkey === "string" ? settings.chatBarHotkey : DEFAULT_BAR_HOTKEY} onChange={(h) => void setSetting("chatBarHotkey", h ?? "")} />
        </Field>
        <label className="flex items-center gap-2 text-[12.5px] text-fg">
          <input type="checkbox" checked={settings.chatBarOnStart === true} onChange={(e) => void setSetting("chatBarOnStart", e.target.checked)} />
          {t("Leiste beim Start zeigen", "Show the bar at start")}
        </label>
        <Button size="sm" onClick={() => void api.barShow(true)}>
          <PanelBottom size={12} /> {t("Leiste jetzt zeigen", "Show the bar now")}
        </Button>
      </div>
    </div>
  );
}
