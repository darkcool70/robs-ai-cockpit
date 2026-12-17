import { describe, expect, it } from "vitest";
import type { Account, TimelineItem } from "./api";
import { arrived, chatAccount, chatMessages, chatModelFor, chatNotice, chatStyle, readPrefs, readThreads, speakable, stripStyle, titleFrom, withFiles, withStyle } from "./chatModel";

const item = (ts: number, kind: TimelineItem["kind"], text: string): TimelineItem => ({ ts, kind, text, file: null, sessionId: "s", sessionName: null });
const acc = (id: string, provider: Account["provider"], authStatus: Account["authStatus"] = "connected") => ({ id, provider, authStatus, name: id }) as Account;

describe("chat model", () => {
  it("builds the conversation from the timeline, newest first in, oldest first out", () => {
    const items = [item(4, "done", "Paris."), item(3, "tool", "WebSearch"), item(2, "prompt", "Hauptstadt von Frankreich?"), item(1, "done", "Hallo!")];
    const m = chatMessages(items);
    expect(m.map((x) => [x.who, x.text])).toEqual([["ai", "Hallo!"], ["you", "Hauptstadt von Frankreich?"], ["ai", "Paris."]]);
    expect(m[2].steps).toEqual(["WebSearch"]);
  });

  it("hides the style line in front of the first message", () => {
    const sent = withStyle("Wie geht's?", "Be brief.");
    expect(stripStyle(sent)).toBe("Wie geht's?");
    expect(chatMessages([item(1, "prompt", sent)])[0].text).toBe("Wie geht's?");
    expect(stripStyle("  normal  ")).toBe("normal");
  });

  it("keeps a sent message until the transcript has it", () => {
    const pending = [{ text: "Erklär mir CSS", ts: 10_000 }];
    expect(chatMessages([], pending)).toMatchObject([{ who: "you", pending: true }]);
    const later = [item(10_500, "prompt", "Erklär mir CSS")];
    expect(chatMessages(later, pending).filter((m) => m.pending)).toHaveLength(0);
    expect(arrived(later, pending)).toHaveLength(1);
    expect(arrived([], pending)).toHaveLength(0);
  });

  it("chooses a logged-in Claude, then Codex, the chosen one first", () => {
    const list = [acc("x", "copilot"), acc("c1", "codex"), acc("a1", "claude", "expired"), acc("a2", "claude")];
    expect(chatAccount(list)?.id).toBe("a2");
    expect(chatAccount(list, "c1")?.id).toBe("c1");
    expect(chatAccount(list, "a1")?.id).toBe("a2"); // not logged in
    expect(chatAccount([acc("x", "copilot")])).toBeNull();
  });

  it("maps speed to model or effort", () => {
    expect(chatModelFor("claude", "fast")).toEqual({ model: "haiku" });
    expect(chatModelFor("claude", "deep")).toEqual({ model: "opus" });
    expect(chatModelFor("codex", "balanced")).toEqual({ effort: "medium" });
  });

  it("reads prefs with safe defaults and writes a short style", () => {
    const p = readPrefs({ chatModel: "nonsense", chatLength: "short", voiceLanguage: "de" });
    expect(p).toEqual({ speed: "balanced", length: "short", tone: "friendly", en: false });
    expect(chatStyle(p)).toContain("one to three sentences");
    expect(chatStyle(p)).toContain("Antworte auf Deutsch");
  });

  it("reads threads newest first and drops broken ones", () => {
    expect(readThreads([{ id: "a", title: "A", at: 1 }, { id: "b", title: "B", at: 5, provider: "codex" }, null, { title: "x" }]).map((t) => t.id)).toEqual(["b", "a"]);
    expect(readThreads("x")).toEqual([]);
  });

  it("titles, files, notices and speech", () => {
    expect(titleFrom("  Kurz  ")).toBe("Kurz");
    expect(titleFrom("Wie baue ich eine kleine Website mit HTML und CSS für meinen Verein?").endsWith("…")).toBe(true);
    expect(withFiles("Schau mal", ["C:\\A B\\x.png", "C:\\y.txt"])).toContain('"C:\\A B\\x.png"\nC:\\y.txt');
    expect(chatNotice("Claude needs your permission to use Bash")?.kind).toBe("permission");
    expect(chatNotice("Answer the dialog in the terminal (e.g. trust this folder) — your queued task is sent right after")?.kind).toBe("dialog");
    expect(chatNotice(null)).toBeNull();
    expect(speakable("## Titel\n**fett** `code` [Link](http://x)\n```\nx=1\n```")).toBe("Titel fett code Link");
  });
});

describe("chat sessions are not agents", () => {
  it("knows a chat by its name and folder", async () => {
    const { isChatSession } = await import("./chatModel");
    expect(isChatSession({ name: "Chat · Hallo", cwd: "C:\\Users\\x\\.ai-cockpit\\chat" })).toBe(true);
    expect(isChatSession({ name: "Chat · Hallo", cwd: "/home/x/.ai-cockpit/chat/" })).toBe(true);
    expect(isChatSession({ name: "Claude A", cwd: "C:\\Users\\x\\.ai-cockpit\\chat" })).toBe(false);
    expect(isChatSession({ name: "Chat · Hallo", cwd: "C:\\code\\chatbot" })).toBe(false);
    expect(isChatSession(null)).toBe(false);
  });
});

describe("the quick-chat bar (AL.13)", async () => {
  const { shortSpoken, withCopied } = await import("./chatModel");
  it("speaks the first two sentences of an answer", () => {
    expect(shortSpoken("Das ist **Rust**. Es ist schnell! Mehr dazu später. Und noch mehr.")).toBe("Das ist Rust. Es ist schnell!");
    expect(shortSpoken("Nur ein Satz ohne Punkt")).toBe("Nur ein Satz ohne Punkt");
    expect(shortSpoken(`${"wort ".repeat(80)}.`).length).toBeLessThanOrEqual(282);
  });
  it("puts copied text below the question, and asks what it is without one", () => {
    expect(withCopied("", "const x = 1", false)).toBe("Was ist das?\n\nKopierter Text:\n```\nconst x = 1\n```");
    expect(withCopied("Erklär das", null, false)).toBe("Erklär das");
    expect(withCopied("", "a ``` b", true)).toContain("~~~");
  });
});
