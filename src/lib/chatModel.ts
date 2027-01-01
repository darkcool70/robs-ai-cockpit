// The simple chat (Chat view, quick-chat bar): pure rules, unit tested. A conversation is a CLI
// session of its own (Claude Code or Codex) in ~/.ai-cockpit/chat; what was said comes from the
// session's timeline. Nothing here touches the store or Tauri.

import { isDialogNotice } from "./notices";
import type { Account, Provider, TimelineItem } from "./api";
import { uiEn } from "./uiLang";

export interface Thread {
  /** the session id */
  id: string;
  title: string;
  /** last use (ms) */
  at: number;
  provider: Provider;
}

export interface ChatMsg {
  key: string;
  who: "you" | "ai";
  text: string;
  ts: number;
  /** what it did on the way (tools, files): shown small */
  steps?: string[];
  /** sent, not seen in the transcript yet */
  pending?: boolean;
}

export type ChatSpeed = "fast" | "balanced" | "deep";
export type ChatLength = "short" | "normal" | "long";
export type ChatTone = "friendly" | "factual" | "playful";

export interface ChatPrefs {
  speed: ChatSpeed;
  length: ChatLength;
  tone: ChatTone;
  en: boolean;
}

/**
 * A conversation of the simple chat (lib/chat.ts makes them: "Chat · …" in the chat folder). They are
 * sessions, but not agents: no "done" pop-ups, callouts, tasks, tests or voice routing for them.
 */
export function isChatSession(s: { name?: string | null; cwd?: string | null } | null | undefined): boolean {
  return !!s && (s.name ?? "").startsWith("Chat · ") && /[\\/]chat[\\/]?$/i.test(s.cwd ?? "");
}

/** The marker in front of the first message on CLIs without a system prompt (Codex): hidden in the chat. */
export const STYLE_OPEN = "⟦";
export const STYLE_CLOSE = "⟧";

export function readThreads(v: unknown): Thread[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((t): t is Thread => !!t && typeof t === "object" && typeof (t as Thread).id === "string" && typeof (t as Thread).title === "string")
    .map((t) => ({ id: t.id, title: t.title, at: Number(t.at) || 0, provider: (t.provider ?? "claude") as Provider }))
    .sort((a, b) => b.at - a.at);
}

export function readPrefs(s: Record<string, unknown>): ChatPrefs {
  const pick = <T extends string>(v: unknown, ok: readonly T[], d: T): T => (ok.includes(v as T) ? (v as T) : d);
  return {
    speed: pick(s.chatModel, ["fast", "balanced", "deep"] as const, "balanced"),
    length: pick(s.chatLength, ["short", "normal", "long"] as const, "normal"),
    tone: pick(s.chatTone, ["friendly", "factual", "playful"] as const, "friendly"),
    en: uiEn(s),
  };
}

/** A title from the first message: its first line, ≤ 48 characters, cut at a word. */
export function titleFrom(text: string, en = false): string {
  const line = text.replace(/\s+/g, " ").trim();
  if (!line) return en ? "New chat" : "Neuer Chat";
  if (line.length <= 48) return line;
  const cut = line.slice(0, 48);
  const sp = cut.lastIndexOf(" ");
  return `${(sp > 24 ? cut.slice(0, sp) : cut).trim()}…`;
}

/**
 * The account a chat runs on: the chosen one when it is logged in, else the first logged-in Claude,
 * else Codex. Copilot / Antigravity / custom tools are terminal programs, not chat partners.
 */
export function chatAccount(accounts: Account[], chosen?: unknown): Account | null {
  const ready = accounts.filter((a) => a.authStatus === "connected" && (a.provider === "claude" || a.provider === "codex"));
  const own = typeof chosen === "string" ? ready.find((a) => a.id === chosen) : undefined;
  return own ?? ready.find((a) => a.provider === "claude") ?? ready.find((a) => a.provider === "codex") ?? null;
}

/** Model and effort for a speed: Claude by its aliases, Codex by its reasoning effort. */
export function chatModelFor(provider: Provider, speed: ChatSpeed): { model?: string; effort?: string } {
  if (provider === "claude") return { model: speed === "fast" ? "haiku" : speed === "deep" ? "opus" : "sonnet" };
  return { effort: speed === "fast" ? "low" : speed === "deep" ? "high" : "medium" };
}

/** How it should answer: the chat's system prompt (Claude) or the hidden first line (Codex). */
export function chatStyle(p: ChatPrefs): string {
  const length = p.length === "short" ? "Answer in one to three sentences unless asked for more." : p.length === "long" ? "Answer thoroughly, with structure (headings, lists) where it helps." : "Answer concisely; use a short list when it helps.";
  const tone = p.tone === "factual" ? "Be factual and neutral." : p.tone === "playful" ? "Be warm and a little playful, never silly." : "Be friendly and natural, like a helpful colleague.";
  const lang = p.en ? "Reply in English unless the user writes in another language." : "Antworte auf Deutsch, außer der Nutzer schreibt in einer anderen Sprache.";
  return [
    "You are the chat assistant of Robs AI Cockpit: the user chats with you like in a normal AI chat app.",
    "Answer directly in the chat. Do not create, change or delete files and do not run commands unless the user explicitly asks for it; then do it and say in one sentence what you did.",
    "When the user names files, read them.",
    length,
    tone,
    lang,
    "No closing question, no list of what you could also do.",
  ].join(" ");
}

/** The first message on a CLI without a system prompt: the style goes in front, hidden in the chat. */
export function withStyle(text: string, style: string): string {
  return `${STYLE_OPEN}${style}${STYLE_CLOSE}\n\n${text}`;
}

/** What the user wrote (the hidden style removed). */
export function stripStyle(text: string): string {
  const t = text.trimStart();
  if (!t.startsWith(STYLE_OPEN)) return text.trim();
  const end = t.indexOf(STYLE_CLOSE);
  return end < 0 ? text.trim() : t.slice(end + STYLE_CLOSE.length).trim();
}

/** Attached files go along as paths (both CLIs read files and images named in the message). */
export function withFiles(text: string, files: string[], en = false): string {
  if (!files.length) return text;
  const list = files.map((f) => (/\s/.test(f) ? `"${f}"` : f)).join("\n");
  return `${text.trim()}\n\n${en ? "Attached files" : "Angehängte Dateien"}:\n${list}`;
}

/**
 * The conversation from the session's timeline (newest first, as the timeline gives it):
 * your prompts and its answers, the tools in between as small steps. Pending messages (sent,
 * not in the transcript yet) stay at the end until the transcript has them.
 */
export function chatMessages(items: TimelineItem[], pending: { text: string; ts: number }[] = []): ChatMsg[] {
  const out: ChatMsg[] = [];
  let steps: string[] = [];
  for (const it of [...items].reverse()) {
    if (it.kind === "prompt") {
      const text = stripStyle(it.text.replace(/<\/?pasted_content[^>]*>/g, ""));
      if (!text) continue;
      out.push({ key: `p${it.ts}-${out.length}`, who: "you", text, ts: it.ts });
      steps = [];
    } else if (it.kind === "tool" || it.kind === "file") {
      if (it.text && !steps.includes(it.text)) steps.push(it.text);
    } else if (it.kind === "done") {
      if (!it.text.trim()) continue;
      out.push({ key: `d${it.ts}-${out.length}`, who: "ai", text: it.text.trim(), ts: it.ts, ...(steps.length ? { steps: steps.slice(-6) } : {}) });
      steps = [];
    }
  }
  const mine = out.filter((m) => m.who === "you");
  for (const p of pending) {
    const head = p.text.trim().slice(0, 40);
    const seen = mine.some((m) => m.ts >= p.ts - 5_000 && m.text.trim().startsWith(head));
    if (!seen) out.push({ key: `q${p.ts}`, who: "you", text: p.text, ts: p.ts, pending: true });
  }
  return out;
}

/** Pending messages that the transcript has by now (to drop them). */
export function arrived(items: TimelineItem[], pending: { text: string; ts: number }[]): { text: string; ts: number }[] {
  const prompts = items.filter((i) => i.kind === "prompt").map((i) => ({ ts: i.ts, text: stripStyle(i.text) }));
  return pending.filter((p) => prompts.some((m) => m.ts >= p.ts - 5_000 && m.text.startsWith(p.text.trim().slice(0, 40))));
}

/** A permission request or dialog of the CLI, in plain words, or null. */
export function chatNotice(notice: string | null | undefined, en = false): { text: string; kind: "permission" | "dialog" } | null {
  if (!notice) return null;
  const tool = /permission to use (.+)$/i.exec(notice)?.[1];
  if (tool) return { kind: "permission", text: en ? `It wants to use ${tool} and waits for your OK.` : `Es möchte ${tool} benutzen und wartet auf dein OK.` };
  if (isDialogNotice(notice) || /dialog|trust/i.test(notice)) return { kind: "dialog", text: en ? "The AI program asks something before it goes on." : "Das KI-Programm fragt etwas, bevor es weitergeht." };
  return null;
}

/** Plain text for reading aloud: no code blocks, no markdown marks. */
/** A short spoken answer for the quick-chat bar (AL.13): its first two sentences, at most about
 *  280 characters, cut at a word. */
export function shortSpoken(text: string): string {
  const s = speakable(text);
  const two = s.match(/^(.+?[.!?])(\s+.+?[.!?])?(\s|$)/)?.[0]?.trim() ?? s;
  if (two.length <= 280) return two;
  const cut = two.slice(0, 280);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 200))} …`;
}

/** The message for a question with copied text along (AL.13); no question → "Was ist das?". */
export function withCopied(question: string, copied: string | null, en: boolean): string {
  const q = question.trim() || (en ? "What is this?" : "Was ist das?");
  if (!copied?.trim()) return q;
  const fence = copied.includes("```") ? "~~~" : "```";
  return `${q}\n\n${en ? "Copied text:" : "Kopierter Text:"}\n${fence}\n${copied.trim()}\n${fence}`;
}

export function speakable(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^#+\s*/gm, "")
    .replace(/[*_>#|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
