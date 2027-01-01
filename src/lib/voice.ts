// Dictation: global shortcuts (one per session + "focused pane") → record → local Whisper →
// text typed into the target session. Tap = start/stop, hold = push-to-talk.
import { register, unregister, unregisterAll, type ShortcutEvent } from "@tauri-apps/plugin-global-shortcut";
import { listen } from "@tauri-apps/api/event";
import { api, errMsg } from "./api";
import { useApp } from "../store";
import { playSfx, type Sfx } from "./sfx";
import { voiceHooks } from "./hooks";
import { assistantOf } from "./assistants";
import { acknowledge, dropHeldSpeech, hasHeldSpeech, resumeSpeech, neuralVoice, outputLevel, sayingNow, phrase, signal, speak, stopSpeaking, summarize } from "./tts";
import { logVoice } from "./voicelog";
import { stopFillers } from "./fillers";
import { noteVoiceTurn } from "./speakTurn";
import { applySpeechControl, isMuted, spokenSpeechControl } from "./mute";
import { DEFAULT_STOP_HOTKEY, stopActions } from "./stopKey";
import { closingRemark } from "./talkFlow";
import { isNoise } from "./noise";
import { FALSE_ALARMS, MORE_MS, afterInterruption } from "./interrupt";
import { isChatSession } from "./chatModel";
import { cantAnswer, cantAnswerSpeech, continueLabel, failoverHooks, holdsMessages } from "./cantAnswer";
import { uiEn } from "./uiLang";
import { answerApprovalBySpeech } from "./approvals";

// Ctrl+Alt+Space is often taken (IMEs, overlays); Alt+Shift+Space is free and clashes with no editor.
export const DEFAULT_FOCUSED_HOTKEY = "Alt+Shift+Space";
/** Global "Stopp" key (setting `voiceStopHotkey`, empty = off): silences everything from any program. */
export { DEFAULT_STOP_HOTKEY };
/** Modifiers for "dictate into pane N" (N = 1…8); same as the main shortcut so one hand does both. */
export const DEFAULT_PANE_MODIFIER = "Alt+Shift";
export const PANE_MODIFIERS: { value: string; label: string }[] = [
  { value: "Alt+Shift", label: "Alt + Shift + 1…8" },
  { value: "Control+Shift", label: "Ctrl + Shift + 1…8" },
  { value: "Control+Alt+Shift", label: "Ctrl + Alt + Shift + 1…8" },
  { value: "", label: "Off" },
];
export type VoiceTargetDefault = "focused" | "waiting" | "last";

/** On German (and many other) layouts Ctrl+Alt+key is AltGr+key: stealing it breaks typing. */
const ALTGR_CHARS: Record<string, string> = {
  Digit2: "²", Digit3: "³", Digit7: "{", Digit8: "[", Digit9: "]", Digit0: "}", KeyQ: "@", KeyE: "€", KeyM: "µ",
  Minus: "\\", BracketRight: "~", IntlBackslash: "|",
};
export function altGrConflict(h: string | null | undefined): string | null {
  if (!h) return null;
  const parts = h.split("+");
  if (!parts.includes("Control") || !parts.includes("Alt") || parts.includes("Shift")) return null;
  return ALTGR_CHARS[parts[parts.length - 1]] ?? null;
}
const TAP_MS = 350;

/** Keys a system-wide shortcut would take away from every program (typing, copy/paste…). */
const EDITING_KEYS = new Set(["KeyA", "KeyC", "KeyV", "KeyX", "KeyZ", "KeyY", "KeyS", "KeyF", "KeyN", "KeyT", "KeyW", "KeyP", "KeyO", "KeyR"]);

/** Why a shortcut is a bad idea, or null. Voice shortcuts work system-wide, in every program. */
export function hotkeyProblem(h: string | null | undefined, de = false): string | null {
  if (!h) return null;
  const parts = h.split("+");
  const key = parts[parts.length - 1];
  const mods = parts.slice(0, -1);
  const pretty = prettyHotkey(h);
  const ch = altGrConflict(h);
  if (ch) return de ? `${pretty} ist auf einer deutschen Tastatur AltGr+${pretty.split(" + ").pop()} („${ch}“): du könntest es nicht mehr tippen. Wähl eine andere.` : `${pretty} is AltGr+${pretty.split(" + ").pop()} on a German keyboard ("${ch}"): you could no longer type it. Choose another.`;
  const typing = /^(Key[A-Z]|Digit\d|Minus|Equal|Bracket\w+|Semicolon|Quote|Backquote|Backslash|Comma|Period|Slash|IntlBackslash|Space)$/.test(key);
  if (typing && mods.every((m) => m === "Shift")) return de ? `${pretty} würde dich in jedem Programm daran hindern, „${pretty.split(" + ").pop()}“ zu tippen. Nimm Strg oder Alt dazu.` : `${pretty} would stop you from typing "${pretty.split(" + ").pop()}" in every program. Add Ctrl or Alt.`;
  if (mods.length === 1 && mods[0] === "Control" && EDITING_KEYS.has(key)) {
    if (de) return `${pretty} ist ein Standardkürzel (alles markieren, kopieren, einfügen, speichern …) und würde in jedem Programm nicht mehr gehen. Versuch Alt + Shift + Space oder Strg + Alt + Space.`;
    return `${pretty} is a standard shortcut (select all, copy, paste, save…) and would stop working in every program. Try Alt + Shift + Space or Ctrl + Alt + Space.`;
  }
  return null;
}

/**
 * Notices the end of speech from the level meter (one RMS value every ~80 ms): learns the room's
 * noise floor, waits until you have spoken, then reports true after `silenceMs` of quiet.
 */
export function silenceDetector(silenceMs = 1500, frameMs = 80, noSpeechMs = 0, knownFloor?: number) {
  // With a known room level (barge-in: you are already talking) there is nothing to calibrate.
  let frames = knownFloor !== undefined ? 5 : 0;
  let floor = knownFloor ?? Infinity;
  let spoken = 0;
  let quiet = 0;
  /** true: you finished speaking · "timeout": nobody spoke for `noSpeechMs` · false: keep listening */
  return (level: number): boolean | "timeout" => {
    frames++;
    if (frames <= 5) floor = Math.min(floor, level); // first ~0.4 s: background noise
    const threshold = Math.max(0.012, (Number.isFinite(floor) ? floor : 0) * 3);
    if (level >= threshold) {
      spoken++;
      quiet = 0;
    } else if (spoken >= 3) {
      quiet++;
    }
    if (noSpeechMs > 0 && spoken < 3 && frames * frameMs >= noSpeechMs) return "timeout";
    return spoken >= 3 && quiet * frameMs >= silenceMs;
  };
}

export type VoiceState = "idle" | "recording" | "transcribing" | "sending";
export interface Voice {
  state: VoiceState;
  target: string | null;
  level: number;
  /** "sending": the recognised text, sent at `until` unless you stop it. */
  text?: string;
  until?: number;
  /** Recording that belongs to a voice conversation (answers are read, then it listens again). */
  conversation?: boolean;
}

/** A session you can switch the dictation to while recording (number = pane number). */
export interface VoiceChoice {
  n: number;
  id: string;
  name: string;
  status: string;
}

let current = ""; // serialised shortcut → target map that is registered right now
let paused = false;
let pressedAt = 0;
let listening = false;
let lastTarget: string | null = null;
/** Session that received the last dictation (read-aloud "only for the session I talk to"). */
export function lastDictatedTarget(): string | null {
  return lastTarget;
}
let hotkeysDirty = false;

/** How Whisper tends to write spoken names and numbers. */
const WORD_VARIANTS: Record<string, string> = {
  claude: "claude|cloud|clod|klod|claud|klaud|clode",
  codex: "codex|kodex|codecs|kodecs|co-dex",
  pane: "pane|fenster|terminal|session",
  "1": "1|eins|one",
  "2": "2|zwei|two",
  "3": "3|drei|three",
  "4": "4|vier|four",
  "5": "5|fünf|fuenf|five",
  "6": "6|sechs|six",
  "7": "7|sieben|seven",
  "8": "8|acht|eight",
  a: "a|ah",
  b: "b|be|bee",
  c: "c|ce|see",
};

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export interface RouteCandidate {
  id: string;
  names: string[];
}

/** Regex that matches a name as spoken at the start of the text, followed by , : ; . ! or a dash. */
function namePattern(name: string): RegExp | null {
  const words = name.toLowerCase().replace(/[#·()]/g, " ").split(/\s+/).filter(Boolean);
  if (!words.length || words.join("").length < 2) return null;
  const body = words.map((w) => `(?:${WORD_VARIANTS[w] ?? escapeRe(w)})`).join("[\\s-]+");
  return new RegExp(`^\\s*(?:(?:an|für|fur|to|hey|ok)\\s+)?${body}\\s*[,:;.!\\u2013-]+\\s*`, "iu");
}

/**
 * "Claude B, run the tests" → send "Run the tests" to the session called "Claude B".
 * Only a name at the very start followed by punctuation counts, so sentences that merely
 * mention a name are never rerouted. Longer names win ("Claude B #2" before "Claude B").
 */
export function routeSpoken(text: string, candidates: RouteCandidate[]): { id: string; text: string } | null {
  const options = candidates
    .flatMap((c) => c.names.map((n) => ({ id: c.id, name: n })))
    .sort((a, b) => b.name.length - a.name.length);
  for (const o of options) {
    const re = namePattern(o.name);
    const m = re ? text.match(re) : null;
    if (!m) continue;
    const rest = text.slice(m[0].length).trim();
    if (!rest) return null;
    return { id: o.id, text: rest.charAt(0).toUpperCase() + rest.slice(1) };
  }
  return null;
}

/** Name candidates for spoken routing: session names, unique account names, "pane N". */
export function routeCandidates(): RouteCandidate[] {
  const st = useApp.getState();
  const running = Object.values(st.sessions).filter((s) => s.kind === "agent" && !isChatSession(s) && s.runtime?.running);
  const accountCount = new Map<string, number>();
  for (const s of running) if (s.accountId) accountCount.set(s.accountId, (accountCount.get(s.accountId) ?? 0) + 1);
  return running.map((s) => {
    const names = [s.name];
    const acc = st.accounts.find((a) => a.id === s.accountId);
    if (acc && accountCount.get(acc.id) === 1) names.push(acc.name);
    const pane = st.panes.indexOf(s.id);
    if (pane >= 0) names.push(`pane ${pane + 1}`);
    return { id: s.id, names };
  });
}

export type ControlCommand =
  | { action: "stop" | "zoom" | "focus" | "read" | "continue"; pane: number }
  | { action: "view"; view: "overview" | "tasks" | "workspace" | "review" | "voice" | "assistants" }
  | { action: "continue-all" }
  | { action: "show-all" }
  | { action: "status" }
  | { action: "mute" | "unmute" }
  | { action: "new-agent" }
  | { action: "end-talk" }
  | { action: "undo" };

const NUMBER_WORDS: Record<string, number> = {
  eins: 1, ein: 1, one: 1, zwei: 2, two: 2, drei: 3, three: 3, vier: 4, four: 4,
  "fünf": 5, fuenf: 5, five: 5, sechs: 6, six: 6, sieben: 7, seven: 7, acht: 8, eight: 8,
};
function paneNumber(w: string): number | null {
  const n = /^[1-8]$/.test(w) ? Number(w) : NUMBER_WORDS[w];
  return n ?? null;
}

/**
 * Short spoken commands that steer the cockpit instead of being typed: "Fenster 3 stopp",
 * "Fenster zwei groß", "zeig Fenster 4", "zeig die Übersicht", "alle weiter", "alle Fenster".
 * Only whole, short utterances count — a sentence that merely contains the words is typed.
 */
export function parseControl(text: string): ControlCommand | null {
  const t = text.toLowerCase().replace(/[.,!?;:]+/g, " ").replace(/\bbitte\b/g, " ").replace(/\s+/g, " ").trim();
  if (!t || t.split(" ").length > 5) return null;
  const pane = "(?:fenster|pane|session|terminal)";
  const num = "([1-8]|eins|ein|one|zwei|two|drei|three|vier|four|fünf|fuenf|five|sechs|six|sieben|seven|acht|eight)";
  let m = t.match(new RegExp(`^${pane} ${num} (stopp|stop|stoppen|anhalten|beenden)$`));
  if (m) return { action: "stop", pane: paneNumber(m[1])! };
  m = t.match(new RegExp(`^${pane} ${num} (groß|gross|maximieren|maximiert|fokus|zoom|vollbild)$`));
  if (m) return { action: "zoom", pane: paneNumber(m[1])! };
  m = t.match(new RegExp(`^(?:zeig|zeige|öffne|oeffne|show|open|gehe zu|go to) ${pane} ${num}$`));
  if (m) return { action: "focus", pane: paneNumber(m[1])! };
  if (/^(?:zeig|zeige|öffne|oeffne|show|open) (?:die |the )?(?:übersicht|uebersicht|overview)$/.test(t)) return { action: "view", view: "overview" };
  if (/^(?:zeig|zeige|öffne|oeffne|show|open) (?:die |the )?(?:aufgaben|tasks|task board)$/.test(t)) return { action: "view", view: "tasks" };
  if (/^(?:zeig|zeige|öffne|oeffne|show|open) (?:das |den |the )?(?:review|änderungen|aenderungen|changes)$/.test(t)) return { action: "view", view: "review" };
  m = t.match(new RegExp(`^${pane} ${num} (weiter|weitermachen|fortsetzen|continue|go on)$`));
  if (m) return { action: "continue", pane: paneNumber(m[1])! };
  m = t.match(new RegExp(`^(?:(?:lies|lese|read)(?: mir| me)? )?${pane} ${num}(?: (?:vor|vorlesen|read|read aloud|aloud))?$`));
  if (m && /\b(lies|lese|read|vor|vorlesen|aloud)\b/.test(t)) return { action: "read", pane: paneNumber(m[1])! };
  if (/^(?:zeig|zeige|öffne|oeffne|show|open) (?:die |den |the )?(?:sprache|voice|sprachsteuerung|voice control)$/.test(t)) return { action: "view", view: "voice" };
  if (/^(?:zeig|zeige|öffne|oeffne|show|open) (?:die |the )?(?:assistenten|assistants)$/.test(t)) return { action: "view", view: "assistants" };
  if (/^(?:alle|all|everyone) (?:weiter|weitermachen|fortsetzen|continue)$/.test(t)) return { action: "continue-all" };
  if (/^(?:alle fenster|alle zeigen|alle anzeigen|show all|all panes)$/.test(t)) return { action: "show-all" };
  if (/^(?:status|statusbericht|lagebericht|lage|status report|report|sitrep|was ist los|wie ist der stand|wie ist die lage|wie sieht es aus|wie siehts aus|was machen die agenten|what's going on|whats going on|how are we doing)$/.test(t)) return { action: "status" };
  if (/^(?:antworten aus|vorlesen aus|stumm|stummschalten|ton aus|mute|answers off|be quiet)$/.test(t)) return { action: "mute" };
  if (/^(?:antworten an|vorlesen an|ton an|laut|unmute|answers on)$/.test(t)) return { action: "unmute" };
  if (/^(?:neuer agent|neuen agenten|neuen agent|neue session|new agent|new session)(?: starten| start| öffnen)?$/.test(t)) return { action: "new-agent" };
  if (/^(?:rückgängig|rueckgaengig|mach das rückgängig|mach rückgängig|undo|zurück|das war falsch)$/.test(t)) return { action: "undo" };
  if (/^(?:gespräch beenden|gespraech beenden|ende|beenden|tschüss|tschuess|danke das wars|danke das war's|that's all|end conversation|over and out)$/.test(t)) return { action: "end-talk" };
  return null;
}

/**
 * "Warte" / "weiter" while it speaks: interrupt and it waits, say "weiter" and it continues from the
 * sentence it was in. Whole short utterances only. Pure (unit tested).
 */
export function pauseOrResume(text: string): "pause" | "resume" | null {
  const t = text.toLowerCase().replace(/[.,!?;:…]+/g, " ").replace(/\bbitte\b/g, " ").replace(/\s+/g, " ").trim();
  if (/^(?:warte|wart|warte mal|wart mal|warte kurz|moment|einen moment|moment mal|sekunde|eine sekunde|kurz pause|pause|halt|stopp|stop|hold on|wait|wait a second|wait a moment|one sec|one second|hang on)$/.test(t)) return "pause";
  if (/^(?:weiter|mach weiter|weitermachen|fortfahren|erzähl weiter|erzaehl weiter|sprich weiter|ja weiter|okay weiter|ok weiter|und weiter|go on|continue|keep going|carry on|go ahead)$/.test(t)) return "resume";
  return null;
}

/** Spoken situation report of all agents (no AI needed, instant). */
export function statusReport(): string {
  const st = useApp.getState();
  const en = st.settings.voiceLanguage === "en";
  const agents = Object.values(st.sessions).filter((s) => s.kind === "agent" && !isChatSession(s) && s.runtime?.running);
  if (!agents.length) return en ? "No agent is running." : "Es läuft gerade kein Agent.";
  const working = agents.filter((s) => s.runtime?.status === "working");
  const waiting = agents.filter((s) => s.runtime?.status === "waiting-for-input" && s.runtime?.notice);
  const ready = agents.filter((s) => s.runtime?.status === "waiting-for-input" && !s.runtime?.notice);
  const limited = agents.filter((s) => s.runtime?.status === "rate-limited");
  const names = (l: typeof agents) => l.map((s) => s.name).join(en ? " and " : " und ");
  const out: string[] = [];
  out.push(en ? `${agents.length} agent${agents.length === 1 ? "" : "s"} running.` : `${agents.length} ${agents.length === 1 ? "Agent läuft" : "Agenten laufen"}.`);
  for (const s of working.slice(0, 4)) {
    const what = s.runtime?.currentActivity ? summarize(s.runtime.currentActivity, 60) : "";
    out.push(en ? `${s.name} is working${what ? `: ${what}` : ""}.` : `${s.name} arbeitet${what ? `: ${what}` : ""}.`);
  }
  if (working.length > 4) out.push(en ? `${working.length - 4} more are working.` : `${working.length - 4} weitere arbeiten.`);
  if (waiting.length) out.push(en ? `${names(waiting)} need${waiting.length === 1 ? "s" : ""} your decision.` : `${names(waiting)} ${waiting.length === 1 ? "braucht" : "brauchen"} deine Entscheidung.`);
  if (ready.length) out.push(en ? `${names(ready)} ${ready.length === 1 ? "is" : "are"} done and waiting.` : `${names(ready)} ${ready.length === 1 ? "ist fertig und wartet" : "sind fertig und warten"}.`);
  if (limited.length) out.push(en ? `${names(limited)} hit a usage limit.` : `${names(limited)} ${limited.length === 1 ? "hat" : "haben"} ein Limit erreicht.`);
  const review = st.tasks.filter((t) => t.status === "review").length;
  if (review) out.push(en ? `${review} task${review === 1 ? " is" : "s are"} ready for review.` : `${review} ${review === 1 ? "Aufgabe wartet" : "Aufgaben warten"} auf dein Review.`);
  return out.join(" ");
}

/**
 * Carry out a spoken control command; returns a short confirmation. `then` runs when it is done,
 * including anything it reads aloud (the conversation listens again afterwards).
 */
export async function runControl(cmd: ControlCommand, then?: () => void): Promise<string> {
  const st = useApp.getState();
  const en = st.settings.voiceLanguage === "en";
  const idAt = (n: number) => voiceChoices().find((c) => c.n === n)?.id ?? null;
  const after = () => window.setTimeout(() => then?.(), 300);
  switch (cmd.action) {
    case "status": {
      const report = statusReport();
      speak(report, { name: en ? "Status" : "Lagebericht", onEnd: then });
      return report;
    }
    case "read": {
      const id = idAt(cmd.pane);
      const s = id ? st.sessions[id] : undefined;
      const text = s?.runtime?.notice ?? s?.runtime?.lastMessage;
      if (!s || !text) {
        after();
        return `Pane ${cmd.pane}: ${en ? "nothing to read" : "nichts vorzulesen"}`;
      }
      speak(`${s.name}: ${summarize(text, 700)}`, { sessionId: s.id, name: s.name, onEnd: then });
      return `${s.name} 🔊`;
    }
    case "continue": {
      const id = idAt(cmd.pane);
      if (!id) {
        after();
        return `Pane ${cmd.pane} is empty`;
      }
      const msg = typeof st.settings.autoContinueMessage === "string" && st.settings.autoContinueMessage.trim() ? st.settings.autoContinueMessage : "weiter";
      await st.queueInput(id, msg);
      signal("send", phrase("sent"));
      after();
      return `"${msg}" → ${st.sessions[id]?.name}`;
    }
    case "mute":
    case "unmute": {
      // one mute for every spoken output (see mute.ts): „Antworten aus“ is „sei still“
      await applySpeechControl(cmd.action, { then });
      return cmd.action === "mute" ? (en ? "Muted" : "Stumm") : en ? "Speaking again" : "Spricht wieder";
    }
    case "new-agent":
      st.openNewSession(null);
      playSfx("confirm");
      return "New agent";
    case "undo": {
      const done = voiceHooks.undo?.() ?? null;
      if (done) signal("confirm", en ? "Undone." : "Rückgängig gemacht.");
      else playSfx("error");
      after();
      return done ?? (en ? "Nothing to undo" : "Nichts rückgängig zu machen");
    }
    case "end-talk":
      useApp.setState({ talkSession: null });
      signal("standby", phrase("standby"));
      return "Conversation ended";
    case "stop": {
      const id = idAt(cmd.pane);
      after();
      if (!id) return `Pane ${cmd.pane} is empty`;
      await st.stopSession(id);
      playSfx("confirm");
      return `Stopped ${st.sessions[id]?.name ?? `pane ${cmd.pane}`}`;
    }
    case "zoom":
      after();
      if (!st.panes[cmd.pane - 1]) return `Pane ${cmd.pane} is empty`;
      st.setZoom(cmd.pane - 1);
      return `Pane ${cmd.pane} in focus`;
    case "focus":
      after();
      st.focusPane(cmd.pane - 1);
      return `Pane ${cmd.pane}`;
    case "view":
      after();
      st.setView(cmd.view);
      return cmd.view;
    case "show-all":
      after();
      st.setZoom(null);
      return "All panes";
    case "continue-all": {
      after();
      const msg = typeof st.settings.autoContinueMessage === "string" && st.settings.autoContinueMessage.trim() ? st.settings.autoContinueMessage : "weiter";
      const waiting = Object.values(st.sessions).filter((s) => s.kind === "agent" && !isChatSession(s) && s.runtime?.running && s.runtime.status === "waiting-for-input");
      for (const s of waiting) await st.queueInput(s.id, msg);
      return waiting.length ? `"${msg}" → ${waiting.map((s) => s.name).join(", ")}` : "No agent is waiting";
    }
  }
}

/** Interface sound (style and on/off in the Voice tab). */
export function cue(kind: Sfx) {
  playSfx(kind);
}

/** "Control+Alt+Digit1" → "Ctrl + Alt + 1" */
export function prettyHotkey(h: string | null | undefined): string {
  if (!h) return "";
  return h
    .split("+")
    .map((p) =>
      p === "Control" ? "Ctrl" : p === "Super" ? "Win" : p.replace(/^Digit/, "").replace(/^Key/, "").replace(/^Numpad/, "Num "),
    )
    .join(" + ");
}

/** Accelerator from a keydown, or null while only modifiers are held. */
export function hotkeyFromEvent(e: Pick<KeyboardEvent, "ctrlKey" | "altKey" | "shiftKey" | "metaKey" | "code">): string | null {
  if (/^(Control|Alt|Shift|Meta|OS)(Left|Right)?$/.test(e.code) || !e.code) return null;
  const mods = [e.ctrlKey && "Control", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Super"].filter(Boolean) as string[];
  const fkey = /^F\d{1,2}$/.test(e.code);
  if (!mods.length && !fkey) return null;
  return [...mods, e.code].join("+");
}

function desired(): Map<string, string> {
  const st = useApp.getState();
  const map = new Map<string, string>();
  // The stop key works even with dictation off: the assistant can still talk.
  const stop = typeof st.settings.voiceStopHotkey === "string" ? st.settings.voiceStopHotkey : DEFAULT_STOP_HOTKEY;
  // the quick-chat bar over every program (chatbar.rs) works with dictation off too
  const bar = typeof st.settings.chatBarHotkey === "string" ? st.settings.chatBarHotkey : DEFAULT_BAR_HOTKEY;
  if (bar) map.set(bar, "bar");
  const look = typeof st.settings.lookHotkey === "string" ? st.settings.lookHotkey : DEFAULT_LOOK_HOTKEY;
  if (look && voiceHooks.look) map.set(look, "look");
  if (st.settings.voiceEnabled === false) {
    if (stop) map.set(stop, "stop");
    return map;
  }
  const focused = typeof st.settings.voiceHotkeyFocused === "string" ? st.settings.voiceHotkeyFocused : DEFAULT_FOCUSED_HOTKEY;
  if (focused) map.set(focused, "focused");
  const mod = paneModifier(st.settings);
  if (mod) for (let n = 1; n <= 8; n++) map.set(`${mod}+Digit${n}`, `pane:${n}`);
  for (const id of st.order) {
    const s = st.sessions[id];
    if (s?.voiceHotkey && !map.has(s.voiceHotkey)) map.set(s.voiceHotkey, id);
  }
  if (stop) map.set(stop, "stop"); // the panic key wins over any other use of the same keys
  return map;
}

let syncing: Promise<void> = Promise.resolve();
/** Register exactly the shortcuts that are configured. Cheap when nothing changed. One run after the other:
 *  two at once would each find the other's keys taken and call them not available. */
export function syncHotkeys(force = false): Promise<void> {
  return (syncing = syncing.then(() => registerHotkeys(force)).catch(() => {}));
}
async function registerHotkeys(force: boolean) {
  // a test instance must not take keys from the person at the computer (hud.rs `quiet`)
  if (paused || (window as { __quiet?: boolean }).__quiet) return;
  // Re-registering while a shortcut is held would lose its "released" event (push-to-talk).
  if (useApp.getState().voice.state !== "idle") {
    hotkeysDirty = true;
    return;
  }
  hotkeysDirty = false;
  const want = desired();
  const key = JSON.stringify([...want.entries()].sort());
  if (key === current && !force) return;
  current = key;
  try {
    await unregisterAll();
  } catch {
    /* plugin unavailable (tests) */
    return;
  }
  const failed: string[] = [];
  for (const [shortcut, target] of want) {
    try {
      await register(shortcut, (ev: ShortcutEvent) => void onShortcut(target, ev));
    } catch {
      failed.push(prettyHotkey(shortcut));
    }
  }
  if (failed.length) {
    useApp.getState().toast(`Shortcut not available (used by another program?): ${failed.join(", ")}`, "warn");
  }
}

/** While a hotkey is being recorded in a dialog, the old ones must not fire. */
export async function pauseHotkeys() {
  paused = true;
  await syncing;
  current = "";
  try {
    await unregisterAll();
  } catch {
    /* ignore */
  }
}
export async function resumeHotkeys() {
  paused = false;
  await syncHotkeys(true);
}

export function paneModifier(settings: Record<string, unknown>): string {
  return typeof settings.voicePaneModifier === "string" ? settings.voicePaneModifier : DEFAULT_PANE_MODIFIER;
}

/** Sessions numbered like the panes (tabs layout: running agents in order). */
export function voiceChoices(): VoiceChoice[] {
  const st = useApp.getState();
  const ids: (string | null)[] = st.mode === "tabs"
    ? st.order.filter((id) => st.sessions[id]?.kind === "agent" && st.sessions[id]?.runtime?.running)
    : st.panes;
  const out: VoiceChoice[] = [];
  ids.forEach((id, i) => {
    const s = id ? st.sessions[id] : undefined;
    if (s && i < 8) out.push({ n: i + 1, id: s.id, name: s.name, status: s.runtime?.status ?? s.status });
  });
  return out;
}

/** Dictation into a text field of the cockpit (task, chat, search…) instead of a terminal. */
export const FIELD_TARGET = "field";
/** Dictation for the chat (Chat view, quick-chat bar): the text goes to the chat's field, nothing is sent. */
export const CHAT_TARGET = "chat";
let chatSink: ((text: string) => void) | null = null;
/** The quick-chat bar's shortcut: Ctrl+Alt+Space (AltGr+Space on a German keyboard types nothing). */
export const DEFAULT_BAR_HOTKEY = "Control+Alt+Space";
/** „Schau mal“: show the assistant a part of the screen, from any program (Pro). */
export const DEFAULT_LOOK_HOTKEY = "Alt+Shift+KeyS";

/** Microphone of the chat: first call listens, the second (or silence) stops; the text goes to `sink`. */
export async function dictateToChat(sink: (text: string) => void) {
  const v = useApp.getState().voice;
  if (v.state === "recording" && v.target === CHAT_TARGET) {
    await stopDictation();
    return;
  }
  if (v.state !== "idle") return;
  chatSink = sink;
  pressedAt = 0;
  await startDictation(CHAT_TARGET);
}
let field: HTMLInputElement | HTMLTextAreaElement | HTMLElement | null = null;

/** A text field the user is typing in (not the terminal's hidden input). */
export function editableField(el: Element | null): HTMLInputElement | HTMLTextAreaElement | HTMLElement | null {
  if (!el) return null;
  if (el instanceof HTMLTextAreaElement) return el.classList.contains("xterm-helper-textarea") || el.readOnly || el.disabled ? null : el;
  if (el instanceof HTMLInputElement) return ["text", "search", "url", "email", ""].includes(el.type) && !el.readOnly && !el.disabled ? el : null;
  return el instanceof HTMLElement && el.isContentEditable ? el : null;
}

/** Type text into the field at the cursor, the way React sees it (undo works too). */
function typeIntoField(el: HTMLElement, text: string): boolean {
  el.focus();
  const before = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value : el.textContent;
  const sep = before && !/\s$/.test(before) ? " " : "";
  if (document.execCommand("insertText", false, sep + text)) return true;
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, el.value + sep + text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  }
  return false;
}

/** The main shortcut talks to the operator assistant (Voice tab → "Main shortcut talks to"). */
export function wantsOperator(): boolean {
  return useApp.getState().settings.voiceMainTarget === "operator" && !!voiceHooks.ensureOperator;
}

function fieldTarget(): boolean {
  if (!document.hasFocus()) return false;
  const el = editableField(document.activeElement);
  if (el) field = el;
  return !!el;
}

function resolveTarget(target: string): string | null {
  const st = useApp.getState();
  // Main shortcut while you are typing in a field of the cockpit: dictate into that field.
  if (target === "focused" && fieldTarget()) return FIELD_TARGET;
  if (target.startsWith("pane:")) {
    const n = Number(target.slice(5));
    return voiceChoices().find((c) => c.n === n)?.id ?? null;
  }
  if (target !== "focused") return st.sessions[target] ? target : null;
  const fallback = st.panes[st.focused] ?? voiceChoices()[0]?.id ?? null;
  const pref = st.settings.voiceTargetDefault as VoiceTargetDefault | undefined;
  if (pref === "last" && lastTarget && st.sessions[lastTarget]?.runtime?.running) return lastTarget;
  if (pref === "waiting") {
    // The agent that finished most recently is usually the one you want to answer.
    const waiting = Object.values(st.sessions)
      .filter((s) => s.kind === "agent" && !isChatSession(s) && s.runtime?.running && s.runtime.status === "waiting-for-input")
      .sort((a, b) => (b.runtime?.turnEndedAt ?? 0) - (a.runtime?.turnEndedAt ?? 0));
    if (waiting[0]) return waiting[0].id;
  }
  return fallback;
}

/** While recording: switch the target to pane `n`. */
export function retarget(n: number) {
  const st = useApp.getState();
  if (st.voice.state !== "recording") return;
  const c = voiceChoices().find((x) => x.n === n);
  if (!c || c.id === st.voice.target) return;
  st.setVoice({ ...st.voice, target: c.id });
  cue("switch");
}

/** While recording: next / previous session (arrow keys). */
export function cycleTarget(dir: 1 | -1) {
  const st = useApp.getState();
  if (st.voice.state !== "recording") return;
  const list = voiceChoices();
  if (list.length < 2) return;
  const i = list.findIndex((c) => c.id === st.voice.target);
  const next = list[(i + dir + list.length) % list.length];
  st.setVoice({ ...st.voice, target: next.id });
  cue("switch");
}

// Keys that exist only while recording: 1–8 / arrows switch the target, Enter sends, Esc cancels.
let pickerKeys: string[] = [];
let pickerGen = 0;
let pickerArming: Promise<void> = Promise.resolve();

export function pickerBindings(settings: Record<string, unknown>): [string, () => void][] {
  const main = typeof settings.voiceHotkeyFocused === "string" ? settings.voiceHotkeyFocused : DEFAULT_FOCUSED_HOTKEY;
  const mainMods = main ? main.split("+").slice(0, -1).join("+") : "";
  const paneMod = paneModifier(settings);
  const out: [string, () => void][] = [];
  // Bare keys (tap mode) and, for push-to-talk, the same keys with the held modifiers.
  const prefixes = ["", ...(mainMods ? [`${mainMods}+`] : [])];
  for (const pre of prefixes) {
    if (!(pre && mainMods === paneMod)) {
      // (with the pane modifier these digits are the pane shortcuts already)
      for (let n = 1; n <= 8; n++) out.push([`${pre}Digit${n}`, () => retarget(n)]);
    }
    if (!pre) for (let n = 1; n <= 8; n++) out.push([`Numpad${n}`, () => retarget(n)]);
    out.push([`${pre}ArrowRight`, () => cycleTarget(1)]);
    out.push([`${pre}ArrowLeft`, () => cycleTarget(-1)]);
  }
  out.push(["Enter", () => void stopDictation(true)]);
  out.push(["Escape", () => void cancelDictation()]);
  return out;
}

function armPicker() {
  const settings = useApp.getState().settings;
  if (settings.voicePickWhileRecording === false) return;
  const gen = ++pickerGen;
  pickerArming = (async () => {
    for (const [key, run] of pickerBindings(settings)) {
      if (gen !== pickerGen) return;
      try {
        await register(key, (ev: ShortcutEvent) => { if (ev.state === "Pressed") run(); });
      } catch {
        continue; // taken by another program: that key just doesn't switch
      }
      if (gen !== pickerGen) {
        await unregister(key).catch(() => {});
        return;
      }
      pickerKeys.push(key);
    }
  })();
}

async function disarmPicker() {
  pickerGen++;
  await pickerArming.catch(() => {});
  const keys = pickerKeys;
  pickerKeys = [];
  if (keys.length) await unregister(keys).catch(() => {});
}

/**
 * The Stopp key: everything quiet at once (speech, waiting phrases, recording, conversation, a pending
 * send is held — the text stays typed). Nothing going on: it toggles mute, with the usual toast.
 */
export async function stopEverything() {
  const st = useApp.getState();
  const actions = stopActions({ speaking: !!st.speaking, talking: !!st.talkSession, voice: st.voice.state });
  if (actions.includes("toggleMute")) {
    await applySpeechControl(isMuted() ? "unmute" : "mute", { quiet: true });
    return;
  }
  const talk = st.talkSession;
  for (const a of actions) {
    if (a === "stopFillers") stopFillers();
    else if (a === "stopSpeaking") stopSpeaking(); // no hold: "weiter" must not bring it back
    else if (a === "dropHeldSpeech") dropHeldSpeech();
    else if (a === "stopMonitor") await stopMonitor();
    else if (a === "cancelRecording") await cancelDictation();
    else if (a === "discardTranscription") discardTranscription();
    else if (a === "holdSending") holdSending();
    else if (a === "endConversation") {
      // Like "Tschüss", but only the soft standby sound — no spoken callout.
      useApp.setState({ talkSession: null });
      playSfx("standby");
      logVoice({ heard: "(stop key)", to: "Cockpit", what: "conversation closed" });
      if (talk) voiceHooks.onClosed?.(talk, "(stop key)");
    }
  }
}

async function onShortcut(target: string, ev: ShortcutEvent) {
  if (target === "bar") {
    if (ev.state === "Pressed") await api.barToggle().catch((e) => useApp.getState().toast(errMsg(e), "error"));
    return;
  }
  if (target === "look") {
    if (ev.state === "Pressed") voiceHooks.look?.();
    return;
  }
  if (target === "stop") {
    if (ev.state === "Pressed") await stopEverything();
    return;
  }
  const v = useApp.getState().voice;
  // A pane shortcut while recording switches the target instead of stopping.
  if (target.startsWith("pane:") && v.state === "recording") {
    if (ev.state === "Pressed") retarget(Number(target.slice(5)));
    return;
  }
  if (ev.state === "Pressed") {
    if (v.state === "sending") {
      // Pressed again while the countdown runs: send right now.
      sendNow();
      return;
    }
    if (v.state === "recording") {
      // Second press after a tap: stop.
      if (Date.now() - pressedAt > TAP_MS) await stopDictation();
      return;
    }
    if (v.state === "transcribing") return;
    pressedAt = Date.now();
    if (target === "focused" && wantsOperator() && !fieldTarget()) {
      await talkToOperator();
      return;
    }
    const id = resolveTarget(target);
    if (!id) {
      useApp.getState().toast(
        target === "focused" ? "No session in the focused pane" : target.startsWith("pane:") ? `Pane ${target.slice(5)} is empty` : "That session is closed",
        "warn",
      );
      return;
    }
    await startDictation(id);
  } else if (ev.state === "Released") {
    // Held longer than a tap: push-to-talk, release sends.
    if (v.state === "recording" && Date.now() - pressedAt > TAP_MS) await stopDictation();
  }
}

let endOfSpeech: ((level: number) => boolean | "timeout") | null = null;
/** The microphone is open only for a short follow-up (the answer asked nothing): no word → quiet standby, no „Standby.“ */
let followUp = false;

/**
 * M15 — backchannel: while you talk for longer, a soft "mhm" in a short breath pause shows that it
 * is listening (people do this every few seconds). Pure, unit tested.
 */
export function backchannelDetector(frameMs = 80, everyMs = 5000, pauseMs = 320, endMs = 900) {
  let talked = 0;
  let quiet = 0;
  let floor = Infinity;
  let frames = 0;
  return (level: number): boolean => {
    frames++;
    if (frames <= 5) floor = Math.min(floor, level);
    const speech = level >= Math.max(0.012, (Number.isFinite(floor) ? floor : 0) * 3);
    if (speech) {
      talked += frameMs;
      quiet = 0;
      return false;
    }
    quiet += frameMs;
    // a breath pause after enough talking — not the end of the sentence (that would cut in)
    if (talked >= everyMs && quiet >= pauseMs && quiet < endMs - frameMs) {
      talked = 0;
      return true;
    }
    return false;
  };
}
let backchannel: ((level: number) => boolean) | null = null;

// ---------------------------------------------------------------------------
// Full duplex: while the assistant speaks in a conversation, the microphone already records.
// When you start talking it stops at once and your words (from their first syllable) are the
// next message. The assistant's own voice reaches the mic as echo: the detector learns how loud
// that echo is during the first second and only reacts to clearly more.
// ---------------------------------------------------------------------------

interface Monitor {
  id: string;
  since: number;
  /** quietest mic level seen (the room), for the silence detector after a barge-in */
  floor: number;
}
let monitor: Monitor | null = null;

/** Echo-aware barge-in detector (pure, unit tested): feed mic and output levels every frame. */
export function bargeInDetector(calibrateMs = 1200, frameMs = 80) {
  let t = 0;
  const ratios: number[] = [];
  let k: number | null = null;
  let floor = Infinity;
  let hits = 0;
  return (mic: number, out: number): boolean => {
    t += frameMs;
    floor = Math.min(floor, mic);
    if (k === null) {
      if (out > 0.05) ratios.push(mic / out);
      if (t >= calibrateMs) {
        const r = [...ratios].sort((a, b) => a - b);
        k = r.length ? r[Math.floor((r.length - 1) * 0.9)] : 0.3;
      }
      return false;
    }
    const echo = k * out;
    const loud = mic > echo * 1.8 + Math.max(0.012, floor * 3);
    hits = loud ? hits + 1 : Math.max(0, hits - 1);
    return hits >= 4;
  };
}
let detect: ((mic: number, out: number) => boolean) | null = null;
/** What it was saying when something loud stopped it: only words keep it stopped (interrupt.ts). */
let cutOff: string | null = null;
let falseAlarms = 0;

/** It was no word (a cough, the film next door, its own voice): go on from the sentence it was in. */
function goOnSpeaking(id: string | null): boolean {
  cutOff = null;
  if (!hasHeldSpeech()) return false;
  falseAlarms++;
  logVoice({ heard: "(no words)", to: "Cockpit", what: "goes on" });
  resumeSpeech();
  if (id && falseAlarms < FALSE_ALARMS) void startMonitor(id);
  return true;
}

/** Start listening while the assistant speaks (conversations with a neural voice only). */
export async function startMonitor(id: string) {
  const st = useApp.getState();
  if (st.settings.voiceBargeIn === false || !neuralVoice() || monitor || st.voice.state !== "idle") return;
  try {
    await api.sttStart(id);
    monitor = { id, since: Date.now(), floor: Infinity };
    detect = bargeInDetector();
  } catch {
    monitor = null; // microphone busy: no barge-in this time
  }
}

export async function stopMonitor() {
  if (!monitor) return;
  monitor = null;
  detect = null;
  await api.sttCancel().catch(() => {});
}

/** The recording that was already running becomes the dictation (keeps the last `keepMs`). */
async function adopt(m: Monitor, keepMs: number, waitMs?: number) {
  const st = useApp.getState();
  await api.sttKeepRecent(keepMs).catch(() => {});
  const silence = Number(st.settings.voiceTalkSilenceMs ?? 900);
  followUp = waitMs != null;
  endOfSpeech = silenceDetector(silence > 0 ? silence : 900, 80, waitMs ?? Number(st.settings.voiceStandbyMs ?? 8000), Number.isFinite(m.floor) ? m.floor : 0.004);
  st.setVoice({ state: "recording", target: m.id, level: 0, conversation: true });
  backchannel = st.settings.voiceBackchannel !== false ? backchannelDetector() : null;
}

async function bargeIn() {
  const m = monitor;
  if (!m) return;
  monitor = null;
  detect = null;
  cutOff = sayingNow();
  stopSpeaking(true);
  playSfx("switch");
  await adopt(m, 450, MORE_MS);
  followUp = false;
  logVoice({ heard: "(interrupted)", to: useApp.getState().sessions[m.id]?.name ?? "?", what: "barge-in" });
}
/** Recognised nothing this many times in a row in a conversation → end it. */
let emptyTurns = 0;

/** Wake the operator (if needed) and start a conversation with it. */
export async function talkToOperator() {
  const st = useApp.getState();
  let op = voiceHooks.operatorSession?.() ?? null;
  if (!op && voiceHooks.ensureOperator) {
    playSfx("switch");
    op = await voiceHooks.ensureOperator();
  }
  if (!op) return;
  if (st.settings.voiceOperatorTalk !== false) useApp.setState({ talkSession: op });
  stopSpeaking();
  await startDictation(op, { conversation: st.settings.voiceOperatorTalk !== false });
}

/** `waitMs`: how long to wait for the first word (a short follow-up after an answer that asked nothing). */
export async function startDictation(id: string, opts: { conversation?: boolean; waitMs?: number } = {}) {
  const st = useApp.getState();
  if (st.voice.state !== "idle") return;
  // The microphone is already open (it listened while the answer was read): carry on with it.
  if (monitor) {
    const m = monitor;
    monitor = null;
    detect = null;
    if (m.id === id) {
      await adopt(m, 300, opts.waitMs);
      cue("start");
      return;
    }
    await api.sttCancel().catch(() => {});
  }
  const talking = st.talkSession === id || !!opts.conversation; // a conversation always ends a turn on silence
  // In a conversation a turn ends sooner: people take over after ~200 ms, 1.5 s feels robotic.
  const silence = talking ? Number(st.settings.voiceTalkSilenceMs ?? 900) : Number(st.settings.voiceSilenceMs ?? 1500);
  // Nobody speaks: a conversation goes to standby after a while, a single dictation stops later.
  const noSpeech = talking ? voiceHooks.listenTimeoutMs?.(id) ?? opts.waitMs ?? Number(st.settings.voiceStandbyMs ?? 8000) : 15000;
  followUp = talking && opts.waitMs != null;
  endOfSpeech = st.settings.voiceStopOnSilence === false && !talking ? null : silenceDetector(silence > 0 ? silence : 1500, 80, noSpeech);
  st.setVoice({ state: "recording", target: id, level: 0, conversation: talking });
  backchannel = talking && st.settings.voiceBackchannel !== false ? backchannelDetector() : null;
  try {
    await api.sttStart(id);
    cue("start");
    armPicker();
  } catch (e) {
    cue("error");
    st.setVoice({ state: "idle", target: null, level: 0 });
    const msg = errMsg(e);
    st.toast(msg, "error", /not installed/i.test(msg) ? { label: "Open voice settings", run: () => useApp.getState().setView("settings") } : undefined);
  }
}

export async function toggleDictation(id: string) {
  const v = useApp.getState().voice;
  if (v.state === "recording") await stopDictation();
  else if (v.state === "idle") {
    pressedAt = 0;
    await startDictation(id);
  }
}

export async function cancelDictation(endTalk = true) {
  const st = useApp.getState();
  if (endTalk) void stopMonitor();
  if (st.voice.state !== "recording") return;
  cutOff = null;
  await api.sttCancel().catch(() => {});
  st.setVoice({ state: "idle", target: null, level: 0 });
  if (endTalk && st.talkSession) useApp.setState({ talkSession: null }); // Esc ends a voice conversation
  await disarmPicker();
  if (hotkeysDirty) void syncHotkeys();
}

let transcription = 0; // id of the transcription in progress; Esc sets `discarded` to it
let discarded = -1;

/** Esc while transcribing: drop the result, nothing is typed. */
export function discardTranscription() {
  const st = useApp.getState();
  if (st.voice.state !== "transcribing") return;
  discarded = transcription;
  st.setVoice({ state: "idle", target: null, level: 0 });
  if (st.talkSession) useApp.setState({ talkSession: null });
  st.toast("🎤 Dictation discarded", "info");
  void unregister("Escape").catch(() => {});
  if (hotkeysDirty) void syncHotkeys();
}

/** `send`: press Enter afterwards (Enter pressed while recording). */
export async function stopDictation(send = false) {
  const st = useApp.getState();
  if (st.voice.state !== "recording") return;
  const job = ++transcription;
  // The target may have been switched while recording (1–8 / arrows).
  const chosen = st.voice.target;
  st.setVoice({ ...st.voice, state: "transcribing", level: 0 });
  cue("stop");
  // Esc stays armed while Whisper works, so you can still take it back (also from other programs).
  await disarmPicker();
  await register("Escape", (ev: ShortcutEvent) => { if (ev.state === "Pressed") discardTranscription(); }).catch(() => {});
  const inTalk = !!st.voice.conversation && !!chosen && useApp.getState().talkSession === chosen;
  /** Listen for the next sentence of the conversation. */
  const again = () => {
    const now = useApp.getState();
    if (inTalk && now.talkSession === chosen && now.voice.state === "idle") void startDictation(chosen!, { conversation: true });
  };
  try {
    const r = await api.sttStop();
    if (discarded === job) return;
    const interrupted = cutOff;
    cutOff = null;
    // noise heard in a conversation counts like silence (3 in a row: standby), so it must not reset the count
    const noisy = !!r.text && inTalk && isNoise(r.text, { inConversation: true, names: spokenNames() }).noise;
    if (interrupted !== null && inTalk && afterInterruption(r.text, noisy, interrupted) === "goOn") {
      // straight after this function has let go of the microphone
      window.setTimeout(() => { if (useApp.getState().voice.state === "idle" && useApp.getState().talkSession === chosen) goOnSpeaking(chosen); }, 40);
      return;
    }
    falseAlarms = 0;
    if (r.text && !noisy) emptyTurns = 0;
    if (chosen === CHAT_TARGET) {
      const sink = chatSink;
      chatSink = null;
      if (!r.text) useApp.getState().toast(!uiEn(useApp.getState().settings) ? "Nichts verstanden – nichts eingetragen" : "Didn't catch that — nothing was typed", "info");
      else sink?.(r.text);
      return;
    }
    if (chosen === FIELD_TARGET) {
      const el = field;
      field = null;
      if (!r.text) useApp.getState().toast("Didn't catch that — nothing was typed", "info");
      else if (!el || !el.isConnected || !typeIntoField(el, r.text)) {
        await navigator.clipboard?.writeText(r.text).catch(() => {});
        useApp.getState().toast("The text field is gone — text copied to the clipboard", "warn");
      }
      return;
    }
    const target = chosen && useApp.getState().sessions[chosen] ? chosen : r.target;
    if (!r.text && inTalk) {
      // Noise, a cough: listen once more, then go to standby.
      if (++emptyTurns >= 3 && !voiceHooks.stayOn?.()) {
        emptyTurns = 0;
        useApp.setState({ talkSession: null });
        signal("standby", phrase("standby"));
      } else {
        window.setTimeout(again, 200);
      }
      return;
    }
    const commands = useApp.getState().settings.voiceCommands !== false;
    // how much it talks, before everything else: „sprich erstmal nicht“, „sprich wieder“, „sprich weniger“ …
    const speech = r.text && commands ? spokenSpeechControl(r.text) : null;
    if (speech) {
      logVoice({ heard: r.text, to: "Cockpit", what: `speech: ${speech}` });
      await applySpeechControl(speech, { sessionId: chosen, then: inTalk ? again : undefined });
      return;
    }
    // „ja“ / „nein“ / „immer“ while an agent waits for an approval (plan 1.8)
    if (r.text && commands && !voiceHooks.onStage?.() && answerApprovalBySpeech(r.text)) {
      logVoice({ heard: r.text, to: "Cockpit", what: "approval" });
      if (inTalk) window.setTimeout(again, 200);
      return;
    }
    // the board's presentation ("weiter", "zurück", "tiefer") and other Pro commands
    if (r.text && commands && voiceHooks.spokenCommand?.(r.text, inTalk ? again : undefined)) {
      dropHeldSpeech();
      logVoice({ heard: r.text, to: "Cockpit", what: "command" });
      return;
    }
    // "warte" — it stopped and waits; "weiter" — it continues where it stopped
    const pr = r.text && commands ? pauseOrResume(r.text) : null;
    if (pr === "pause") {
      stopFillers();
      playSfx("standby");
      logVoice({ heard: r.text, to: "Cockpit", what: "paused" });
      useApp.getState().toast(uiEn(useApp.getState().settings) ? "⏸ Paused — say “go on” to continue" : "⏸ Pausiert — sag „weiter“, dann geht's weiter", "info");
      if (inTalk) window.setTimeout(again, 250);
      return;
    }
    if (pr === "resume" && hasHeldSpeech()) {
      logVoice({ heard: r.text, to: "Cockpit", what: "resumed" });
      resumeSpeech();
      if (inTalk && chosen) void startMonitor(chosen);
      return;
    }
    if (r.text) dropHeldSpeech();
    // „ne, das passt so“ / „fertig“ / „danke“: the user is done — nothing is sent, the conversation ends
    if (r.text && inTalk && chosen && closingRemark(r.text, spokenNames()) && !voiceHooks.awaitingAnswer?.(chosen)) {
      endConversation(chosen, r.text);
      return;
    }
    const control = r.text && commands ? parseControl(r.text) : null;
    if (control) {
      logVoice({ heard: r.text, to: "Cockpit", what: "command" });
      const done = await runControl(control, inTalk ? again : undefined);
      useApp.getState().toast(`🎤 Command: ${done}`, "ok");
      return;
    }
    // Room noise, the TV, Whisper's inventions on silence ("Untertitel der Amara.org-Community", "der zieht die"):
    // no model turn for that. Only inside a conversation — a single dictation into a pane is deliberate.
    if (noisy && chosen) {
      const v = isNoise(r.text, { inConversation: true, names: spokenNames() });
      logVoice({ heard: r.text, to: "Cockpit", what: `noise: ${v.why ?? "noise"}` });
      if (++emptyTurns >= 3) {
        emptyTurns = 0;
        useApp.setState({ talkSession: null });
        signal("standby", phrase("standby"));
      } else {
        window.setTimeout(again, 200);
      }
      return;
    }
    // somebody else has the floor („Marketing, …“ a moment ago): it goes there
    if (r.text && commands && voiceHooks.floor?.(r.text, inTalk ? again : undefined)) {
      logVoice({ heard: r.text, to: useApp.getState().talkName ?? "Cockpit", what: "conversation" });
      return;
    }
    const routed = r.text ? routeSpoken(r.text, routeCandidates()) : null;
    if (routed && routed.id !== target) {
      await deliver(routed.id, routed.text, r.send || send);
    } else {
      await deliver(target, routed?.text ?? r.text, r.send || send);
    }
  } catch (e) {
    useApp.getState().toast(`Dictation failed: ${errMsg(e)}`, "error");
  } finally {
    await unregister("Escape").catch(() => {});
    if (discarded !== job && useApp.getState().voice.state === "transcribing") {
      useApp.getState().setVoice({ state: "idle", target: null, level: 0 });
    }
    if (discarded !== job && hotkeysDirty) void syncHotkeys();
  }
}

/** The names the user calls the assistants by (in front of or after a sentence they are not part of it). */
export function spokenNames(): string[] {
  const st = useApp.getState();
  const custom = typeof st.settings.voiceWakeWords === "string" ? st.settings.voiceWakeWords.split(",").map((w) => w.trim()).filter(Boolean) : [];
  return [...new Set([...custom, ...st.assistants.map((a) => a.name), "Atlas"])];
}

/** The user closed the conversation: quiet at once, the microphone stays shut until the name or the key. */
export function endConversation(id: string | null, heard: string) {
  const st = useApp.getState();
  stopFillers();
  dropHeldSpeech();
  stopSpeaking(true);
  void stopMonitor();
  if (st.talkSession) useApp.setState({ talkSession: null });
  playSfx("standby");
  const name = spokenNames()[0];
  st.toast(uiEn(st.settings) ? `👋 Okay — say “${name}” when you need me` : `👋 Alles klar — sag „${name}“, wenn du mich brauchst`, "info");
  logVoice({ heard, to: "Cockpit", what: "conversation closed" });
  if (id) voiceHooks.onClosed?.(id, heard);
}

// Countdown before a dictation is sent: Esc keeps it typed but unsent, Enter or the shortcut sends now.
let countdown: { resolve: (go: boolean) => void; timer: number } | null = null;

export function sendNow() {
  const c = countdown;
  if (!c) return;
  countdown = null;
  window.clearTimeout(c.timer);
  c.resolve(true);
}
export function holdSending() {
  const c = countdown;
  if (!c) return;
  countdown = null;
  window.clearTimeout(c.timer);
  c.resolve(false);
}

async function waitToSend(id: string, text: string, ms: number): Promise<boolean> {
  const st = useApp.getState();
  st.setVoice({ state: "sending", target: id, level: 0, text, until: Date.now() + ms });
  const keys: [string, () => void][] = [["Escape", holdSending], ["Enter", sendNow]];
  for (const [k, run] of keys) await register(k, (ev: ShortcutEvent) => { if (ev.state === "Pressed") run(); }).catch(() => {});
  const go = await new Promise<boolean>((resolve) => {
    countdown = { resolve, timer: window.setTimeout(() => sendNow(), ms) };
  });
  await unregister(keys.map(([k]) => k)).catch(() => {});
  if (useApp.getState().voice.state === "sending") useApp.getState().setVoice({ state: "idle", target: null, level: 0 });
  if (hotkeysDirty) void syncHotkeys();
  return go;
}

/** Plain sessions don't know the 🎙 convention: ask them for a short answer. */
function shortAnswerHint(): string {
  if (useApp.getState().settings.voiceShortAnswers === false) return "";
  return useApp.getState().settings.voiceLanguage === "en"
    ? " (spoken — please answer in two to four short sentences, no code)"
    : " (gesprochen – bitte antworte kurz in zwei bis vier Sätzen, ohne Code)";
}

/**
 * Send the text to the session: at once in a conversation or when "…, absenden" was said, after a
 * short countdown when auto-send is on (default), else only typed for you to check.
 */
export async function deliver(id: string, text: string, send: boolean) {
  const st = useApp.getState();
  const s = st.sessions[id];
  if (!text) {
    st.toast("Didn't catch that — nothing was typed", "info");
    return;
  }
  if (s) lastTarget = id;
  if (!s?.runtime?.running && !(await st.wakeSession(id))) {
    await navigator.clipboard?.writeText(text).catch(() => {});
    st.toast(`"${s?.name ?? "Session"}" is not running — text copied to the clipboard`, "warn");
    logVoice({ heard: text, to: s?.name ?? "?", what: "not running" });
    return;
  }
  const talking = st.talkSession === id;
  // its usage limit is used up: the message would wait in the queue and be carried out hours later.
  // Say so in one sentence and end the conversation — nothing is sent, nobody is kept waiting.
  const trouble = cantAnswer(s);
  // …except the yes / no to the offer to go on with another account: that must reach the confirmation
  const answersOffer = trouble?.kind === "limit" && !!failoverHooks.answers?.(id, text);
  if (holdsMessages(trouble) && !answersOffer) {
    const isEn = st.settings.voiceLanguage === "en";
    const offer = trouble!.kind === "limit" ? failoverHooks.offer?.(id, trouble!, text) ?? null : null;
    const say = cantAnswerSpeech(trouble!, isEn, offer);
    stopFillers();
    void stopMonitor();
    if (talking) useApp.setState({ talkSession: null });
    st.toast(`${s.name}: ${say}`, "warn", offer ? { label: continueLabel(offer, isEn), run: offer.accept } : undefined);
    if (st.settings.voiceMuted !== true && st.settings.ttsEnabled !== false) speak(say, { sessionId: id, name: s.name });
    logVoice({ heard: text, to: s.name, what: "not sent — usage limit" });
    return;
  }
  let msg = text;
  if (voiceHooks.beforeSend) {
    const r = await voiceHooks.beforeSend(id, text, true);
    if (r === null) {
      logVoice({ heard: text, to: s.name, what: "handled" });
      return; // consumed, e.g. "yes" confirmed the operator's pending actions
    }
    msg = r;
  }
  // In a conversation the message is marked as spoken, so the answer is short and speakable.
  if (talking) msg = assistantOf(st.assistants, id) ? `🎙 ${msg}` : `🎙 ${msg}${shortAnswerHint()}`;
  // the answer to this turn was asked for by voice: it may be spoken (speakPolicy)
  noteVoiceTurn(id, text);
  if (msg !== text) noteVoiceTurn(id, msg); // e.g. "(The user declined …)" in front of the snapshot
  const auto = send || talking || st.settings.voiceAutoSend !== false;
  if (!auto) {
    await api.ptyWrite(id, msg);
    st.toast(`🎤 ${s.name}: ${text.length > 90 ? text.slice(0, 90) + "…" : text}`, "ok");
    logVoice({ heard: text, to: s.name, what: "typed" });
    return;
  }
  const delay = send || talking ? 0 : Math.max(0, Number(st.settings.voiceSendDelayMs ?? 1200) || 0);
  if (delay > 0 && !(await waitToSend(id, text, delay))) {
    await api.ptyWrite(id, msg); // typed, not sent: check or edit it in the terminal
    playSfx("switch");
    st.toast(uiEn(st.settings) ? `Not sent — the text waits at ${s.name}` : `Nicht gesendet – der Text steht bei ${s.name}`, "info", { label: uiEn(st.settings) ? "Send now" : "Jetzt senden", run: () => void api.ptyWrite(id, "\r").catch(() => {}) });
    logVoice({ heard: text, to: s.name, what: "held" });
    return;
  }
  if (!(await st.queueInput(id, msg))) return;
  if (talking) {
    // In a conversation: acknowledge at once, the answer takes a few seconds.
    playSfx("send");
    // "Okay." at once, then — if the answer takes a while — "Moment.", "Ich bin noch dran." …
    if (st.settings.voiceAck !== false) acknowledge(id, text, st.settings.voiceFillers === true); // keeping-posted lines: off unless switched on (AL.14, quieter by default)
  } else signal("send", phrase("sent"));
  st.toast(`🎤 ${s.name}: ${text.length > 90 ? text.slice(0, 90) + "…" : text} ⏎`, "ok");
  logVoice({ heard: text, to: s.name, what: talking ? "conversation" : "sent" });
}

/** Wire events once: level meter, Esc to cancel, keep shortcuts in sync with sessions/settings. */
export async function initVoice() {
  if (listening) return;
  listening = true;
  await listen<{ level: number }>("stt-level", (ev) => {
    if (monitor && detect) {
      monitor.floor = Math.min(monitor.floor, ev.payload.level);
      if (detect(ev.payload.level, outputLevel())) void bargeIn();
      return;
    }
    const v = useApp.getState().voice;
    if (v.state !== "recording") return;
    useApp.getState().setVoice({ ...v, level: ev.payload.level });
    if (v.conversation && backchannel?.(ev.payload.level)) playSfx("backchannel");
    // Finished speaking: stop by itself (and send, if "Press Enter after every dictation" is on).
    const end = endOfSpeech?.(ev.payload.level);
    if (end === "timeout") {
      // Nobody said anything: a conversation goes to standby, a single dictation is dropped.
      endOfSpeech = null;
      // it was interrupted: a short „Stopp“ may be all there was – listen to what was caught
      if (cutOff !== null) { void stopDictation(); return; }
      const talk = useApp.getState().talkSession;
      void cancelDictation(false).then(() => {
        // silence can mean something (a presentation goes on to the next slide)
        const listen = () => {
          if (useApp.getState().talkSession === talk && useApp.getState().voice.state === "idle") void startDictation(talk!, { conversation: true });
        };
        if (talk && voiceHooks.onSilence?.(talk, listen)) return;
        if (talk) {
          useApp.setState({ talkSession: null });
          // after a short follow-up window nothing needs saying: a soft sound, no „Standby.“
          if (followUp) playSfx("standby");
          else signal("standby", phrase("standby"));
        } else playSfx("stop");
      });
    } else if (end) {
      endOfSpeech = null;
      void stopDictation();
    }
  });
  window.addEventListener("keydown", (e) => {
    const state = useApp.getState().voice.state;
    if (e.key === "Escape" && state === "recording") {
      e.preventDefault();
      void cancelDictation();
    } else if (e.key === "Escape" && state === "transcribing") {
      e.preventDefault();
      discardTranscription();
    } else if (state === "sending" && (e.key === "Escape" || e.key === "Enter")) {
      e.preventDefault();
      if (e.key === "Escape") holdSending();
      else sendNow();
    }
  }, true);
  useApp.subscribe((st, prev) => {
    if (st.settings !== prev.settings || st.order !== prev.order || st.sessions !== prev.sessions) void syncHotkeys();
  });
  await syncHotkeys(true);
  // Load the model in the background when voice is set up, so the first command is quick.
  const status = await api.sttStatus().catch(() => null);
  const model = (useApp.getState().settings.voiceModel as string) || "small";
  if (status?.serverInstalled && status.models.find((m) => m.id === model)?.installed && useApp.getState().settings.voiceEnabled !== false) {
    void api.sttWarmup().catch(() => {});
  }
}
