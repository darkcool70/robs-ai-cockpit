import { describe, expect, it, vi } from "vitest";

// like the real one: a key that is registered already is refused, and every call takes a moment
const keys = new Set<string>(), tick = () => new Promise((r) => setTimeout(r, 1));
vi.mock("@tauri-apps/plugin-global-shortcut", () => ({
  register: async (k: string) => { await tick(); if (keys.has(k)) throw new Error("already registered"); keys.add(k); },
  unregisterAll: async () => { await tick(); keys.clear(); },
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));
vi.mock("./api", () => ({ api: {}, errMsg: String }));
const toast = vi.fn();
vi.mock("../store", () => ({ useApp: { getState: () => ({ settings: {}, order: [], sessions: {}, voice: { state: "idle" }, toast }), subscribe: vi.fn() } }));
vi.mock("./tts", () => ({ phrase: String, signal: vi.fn(), speak: vi.fn(), stopSpeaking: vi.fn(), summarize: String, acknowledge: vi.fn(), dropHeldSpeech: vi.fn(), hasHeldSpeech: () => false, resumeSpeech: vi.fn(), callout: vi.fn(), neuralVoice: vi.fn(), outputLevel: vi.fn() }));
vi.mock("./sfx", () => ({ playSfx: vi.fn() }));

const { syncHotkeys } = await import("./voice");

describe("registering the shortcuts", () => {
  it("two runs at once do not call each other's keys taken", async () => {
    vi.stubGlobal("window", {});
    await Promise.all([syncHotkeys(true), syncHotkeys(true), syncHotkeys(true)]);
    expect(toast).not.toHaveBeenCalled();
    expect(keys.has("Alt+Shift+Space")).toBe(true);
  });
  it("a silent test instance takes no keys", async () => {
    keys.clear();
    vi.stubGlobal("window", { __quiet: true });
    await syncHotkeys(true);
    expect(keys.size).toBe(0);
  });
});
