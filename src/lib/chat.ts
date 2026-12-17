// The simple chat: conversations, sending, answers, and the bridge to the quick-chat bar
// (#bar window, components/ChatBar.tsx). Runs in the main window; the bar only sends events.
// Rules without side effects live in chatModel.ts.

import { create } from "zustand";
import { emitTo, listen } from "@tauri-apps/api/event";
import { api, errMsg, type TimelineItem } from "./api";
import { useApp } from "../store";
import { arrived, chatAccount, chatMessages, chatModelFor, chatNotice, chatStyle, readPrefs, readThreads, shortSpoken, speakable, titleFrom, withFiles, withStyle, type ChatMsg, type Thread } from "./chatModel";
import { speak } from "./tts";
import { markChatUsed } from "./onboarding";
import { dictateToChat } from "./voice";
import { answerDialog, isTrustDialog } from "./dialogKeys";
import { uiEn } from "./uiLang";

interface Pending {
  text: string;
  ts: number;
}

interface ChatState {
  current: string | null;
  items: Record<string, TimelineItem[]>;
  pending: Record<string, Pending[]>;
  /** a new conversation is being set up (account, folder, CLI start) */
  starting: boolean;
}

export const useChat = create<ChatState>(() => ({ current: null, items: {}, pending: {}, starting: false }));

const en = () => uiEn(useApp.getState().settings);
const say = (de: string, english: string) => (en() ? english : de);

export function threads(): Thread[] {
  return readThreads(useApp.getState().settings.chatThreads);
}

function saveThreads(list: Thread[]) {
  void useApp.getState().setSetting("chatThreads", list.slice(0, 200));
}

/** The conversation's messages (timeline + what is on its way). */
export function messagesOf(id: string | null): ChatMsg[] {
  if (!id) return [];
  const st = useChat.getState();
  return chatMessages(st.items[id] ?? [], st.pending[id] ?? []);
}

export async function refresh(id: string | null = useChat.getState().current) {
  if (!id) return;
  try {
    const items = await api.timeline(id, 400);
    useChat.setState((s) => {
      const left = (s.pending[id] ?? []).filter((p) => !arrived(items, [p]).length);
      return { items: { ...s.items, [id]: items }, pending: { ...s.pending, [id]: left } };
    });
  } catch {
    /* the timeline is not there yet */
  }
}

export function openThread(id: string | null) {
  useChat.setState({ current: id });
  if (id) void refresh(id);
  pushBar();
}

export function newChat() {
  openThread(null);
}

/** A new conversation: a session of its own on the chat's account, in ~/.ai-cockpit/chat. */
async function createThread(first: string): Promise<{ id: string; firstStyle: string | null } | null> {
  const app = useApp.getState();
  const acc = chatAccount(app.accounts, app.settings.chatAccountId);
  if (!acc) {
    app.toast(say("Für den Chat fehlt ein angemeldetes Claude- oder Codex-Konto.", "The chat needs a logged-in Claude or Codex account."), "warn", {
      label: say("Konto anmelden", "Log in an account"),
      run: () => useApp.getState().setView("accounts"),
    });
    return null;
  }
  const prefs = readPrefs(app.settings);
  const style = chatStyle(prefs);
  const claude = acc.provider === "claude";
  const mf = chatModelFor(acc.provider, prefs.speed);
  const cwd = await api.chatDir();
  const title = titleFrom(first, prefs.en);
  const s = await api.sessionCreate({
    accountId: acc.id,
    cwd,
    name: `Chat · ${title}`.slice(0, 60),
    ...(mf.model ? { model: mf.model } : {}),
    options: {
      autonomy: "",
      effort: mf.effort ?? null,
      appendSystemPrompt: claude ? style : null,
      // looking things up on the web needs no OK; everything else still asks
      ...(claude ? { webFree: true } : { webSearch: true }),
    },
  });
  // a chat is no pane and no sidebar entry (store.ts init keeps it that way after a restart)
  useApp.getState().upsertSession(s);
  saveThreads([{ id: s.id, title, at: Date.now(), provider: acc.provider }, ...threads()]);
  return { id: s.id, firstStyle: claude ? null : style };
}

/** Send a message in the open conversation (a new one when none is open). */
export async function send(text: string, files: string[] = []): Promise<boolean> {
  const body = text.trim();
  if (!body && !files.length) return false;
  let id = useChat.getState().current;
  let style: string | null = null;
  if (!id || !useApp.getState().sessions[id]) {
    useChat.setState({ starting: true });
    pushBar();
    try {
      const made = await createThread(body || files[0]);
      if (!made) return false;
      id = made.id;
      style = made.firstStyle;
      useChat.setState({ current: id });
    } catch (e) {
      useApp.getState().toast(say(`Chat konnte nicht starten: ${errMsg(e)}`, `Chat could not start: ${errMsg(e)}`), "error");
      return false;
    } finally {
      useChat.setState({ starting: false });
    }
  }
  const visible = withFiles(body, files, en());
  useChat.setState((s) => ({ pending: { ...s.pending, [id!]: [...(s.pending[id!] ?? []), { text: visible, ts: Date.now() }] } }));
  pushBar();
  const app = useApp.getState();
  if (!app.sessions[id]?.runtime?.running) await app.startSession(id);
  const ok = await useApp.getState().queueInput(id, style ? withStyle(visible, style) : visible);
  if (!ok) {
    useChat.setState((s) => ({ pending: { ...s.pending, [id!]: (s.pending[id!] ?? []).filter((p) => p.text !== visible) } }));
    pushBar();
    return false;
  }
  saveThreads(threads().map((t) => (t.id === id ? { ...t, at: Date.now() } : t)));
  markChatUsed();
  return true;
}

/** Stop the answer being written (Esc in the CLI). */
export function stopAnswer(id = useChat.getState().current) {
  if (id) void api.ptyWrite(id, "\x1b").catch(() => {});
}

/** Answer the CLI's question (permission, trust): Enter takes its first choice ("Yes"), Esc says no. */
export function answerNotice(yes: boolean, id = useChat.getState().current) {
  // the dialog's own answer, picked with the arrows (Claude 2.1's trust dialog has the cursor on "No, exit")
  if (id) void answerDialog(id, yes).catch(() => {});
}

/** The chat's own folder is empty and the cockpit's: its "do you trust this folder" question is
 *  answered with yes once per start, so a first chat simply works. Other dialogs (login …) stay. */
const trusted = new Set<string>();
async function trustChatFolder(id: string, startedAt: number) {
  const key = `${id}|${startedAt}`;
  if (trusted.has(key)) return;
  trusted.add(key);
  // the dialog is drawn a moment after the notice
  for (let i = 0; i < 6; i++) {
    const screen = await api.ptyScreen(id).catch(() => "");
    if (isTrustDialog(screen)) {
      await answerDialog(id, true).catch(() => {});
      return;
    }
    await new Promise((ok) => setTimeout(ok, 500));
  }
}

/** Show the conversation's terminal in the workspace (everything the CLI shows). */
export function showTerminal(id = useChat.getState().current) {
  if (!id) return;
  useApp.getState().showSession(id);
}

export async function removeThread(id: string) {
  try {
    if (useApp.getState().sessions[id]?.runtime?.running) await api.sessionStop(id);
    await api.sessionClose(id);
  } catch {
    /* already gone */
  }
  saveThreads(threads().filter((t) => t.id !== id));
  if (useChat.getState().current === id) openThread(null);
}

export function renameThread(id: string, title: string) {
  const t = title.trim();
  if (!t) return;
  saveThreads(threads().map((x) => (x.id === id ? { ...x, title: t } : x)));
}

/** State of the open conversation for the views. */
export function chatStatus(id: string | null) {
  const s = id ? useApp.getState().sessions[id] : null;
  const rt = s?.runtime;
  const working = !!rt?.running && (rt.status === "working" || !!rt.pendingInput || (rt.inflight?.length ?? 0) > 0);
  return {
    working,
    interim: working ? rt?.interim ?? null : null,
    notice: chatNotice(rt?.notice, en()),
    starting: useChat.getState().starting || (!!id && !!useApp.getState().launching[id]),
  };
}

export function chatName(): string {
  const st = useApp.getState();
  const acc = chatAccount(st.accounts, st.settings.chatAccountId);
  return acc?.provider === "codex" ? "Codex" : "Claude";
}

// ---------------------------------------------------------------------------
// Quick-chat bar bridge (main window ⇄ #bar window)
// ---------------------------------------------------------------------------

export interface BarState {
  name: string;
  title: string | null;
  messages: ChatMsg[];
  working: boolean;
  interim: string | null;
  notice: { text: string; kind: "permission" | "dialog" } | null;
  starting: boolean;
  dictating: boolean;
  en: boolean;
  theme: unknown;
  /** answers to the bar are spoken short (AL.13) */
  speak: boolean;
  /** the conversations, newest first, for the bar's search */
  threads: { id: string; title: string; at: number }[];
  current: string | null;
}

export type BarAction =
  | { action: "hello" }
  | { action: "send"; text: string; files?: string[] }
  | { action: "speak"; on: boolean }
  | { action: "thread"; id: string }
  | { action: "new" }
  | { action: "stop" }
  | { action: "notice"; yes: boolean }
  | { action: "dictate" }
  | { action: "open" }
  | { action: "hide" };

let barTimer: number | null = null;
/** conversations whose next answer was asked for in the bar */
const fromBar = new Set<string>();

/** Tell the bar what to show (bundled: at most every 120 ms). */
export function pushBar() {
  if (barTimer != null) return;
  barTimer = window.setTimeout(() => {
    barTimer = null;
    const st = useApp.getState();
    const id = useChat.getState().current;
    const status = chatStatus(id);
    const state: BarState = {
      name: chatName(),
      title: id ? threads().find((t) => t.id === id)?.title ?? null : null,
      messages: messagesOf(id).slice(-30),
      working: status.working,
      interim: status.interim,
      notice: status.notice,
      starting: status.starting,
      dictating: st.voice.state !== "idle" && st.voice.target === "chat",
      en: en(),
      theme: st.settings.theme,
      speak: st.settings.barSpeak === true,
      threads: threads().slice().sort((a, b) => b.at - a.at).slice(0, 60).map((t) => ({ id: t.id, title: t.title, at: t.at })),
      current: id,
    };
    void emitTo("bar", "chat-state", state).catch(() => {});
  }, 120);
}

let started = false;
let lastTurn: Record<string, number> = {};

/** Once, in the main window: answers come in, the bar talks to the chat. */
export async function initChat() {
  if (started) return;
  started = true;
  // the open conversation's session changes → fetch what was said, read the answer aloud if wanted
  let prev: unknown = null;
  useApp.subscribe((st, before) => {
    // any chat (also one not open right now) that stops at the trust question of its own folder
    if (st.sessions !== before.sessions) {
      for (const t of threads()) {
        const r = st.sessions[t.id]?.runtime;
        if (r?.running && r.notice && chatNotice(r.notice)?.kind === "dialog") void trustChatFolder(t.id, r.pid ?? 0);
      }
    }
    const id = useChat.getState().current;
    const rt = id ? st.sessions[id]?.runtime : null;
    const sig = rt ? `${rt.status}|${rt.turnEndedAt}|${rt.lastMessage?.length}|${rt.interim?.length}|${rt.notice}|${rt.pendingInput}|${st.voice.state}` : null;
    if (sig === prev) return;
    prev = sig;
    if (id && rt) {
      void refresh(id);
      const ended = rt.turnEndedAt ?? 0;
      if (ended && ended !== lastTurn[id] && rt.status !== "working") {
        const first = lastTurn[id] === undefined;
        lastTurn[id] = ended;
        if (!first && st.settings.chatSpeak === true && rt.lastMessage) speak(speakable(rt.lastMessage).slice(0, 900), { sessionId: id, name: chatName(), polite: true });
        // an answer to the bar: short and spoken, when the bar's speaker is on (AL.13)
        else if (!first && fromBar.has(id) && st.settings.barSpeak === true && rt.lastMessage) speak(shortSpoken(rt.lastMessage), { sessionId: id, name: chatName(), polite: true });
        fromBar.delete(id);
      }
    }
    pushBar();
  });
  useChat.subscribe(() => pushBar());
  await listen<BarAction>("chat-bar", (ev) => {
    const a = ev.payload;
    switch (a.action) {
      case "hello":
        pushBar();
        break;
      case "send":
        void send(a.text, a.files ?? []).then((ok) => { const id = useChat.getState().current; if (ok && id) fromBar.add(id); });
        break;
      case "speak":
        void useApp.getState().setSetting("barSpeak", a.on).then(pushBar);
        break;
      case "thread":
        openThread(a.id);
        break;
      case "new":
        newChat();
        break;
      case "stop":
        stopAnswer();
        break;
      case "notice":
        answerNotice(a.yes);
        break;
      case "dictate":
        void dictateToChat((text) => void emitTo("bar", "chat-dictated", text).catch(() => {}));
        break;
      case "open":
        useApp.getState().setView("chat");
        void api.focusMain().catch(() => {});
        void api.barHide().catch(() => {});
        break;
      case "hide":
        void api.barHide().catch(() => {});
        break;
    }
  });
  // the bar at start, when chosen (without taking the focus)
  if (useApp.getState().settings.chatBarOnStart === true) void api.barShow(false).catch(() => {});
}
