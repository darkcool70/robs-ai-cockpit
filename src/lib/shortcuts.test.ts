import { describe, expect, it } from "vitest";
import { appAction, type KeyLike } from "./shortcuts";

const ev = (key: string, mods: Partial<KeyLike> = {}): KeyLike => ({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods });
const ctrl = (key: string, mods: Partial<KeyLike> = {}) => ev(key, { ctrlKey: true, ...mods });

describe("appAction", () => {
  it("outside a terminal everything stays as it was", () => {
    expect(appAction(ctrl("n"), false)).toBe("new-session");
    expect(appAction(ctrl("p"), false)).toBe("palette");
    expect(appAction(ctrl("w"), false)).toBe("close");
    expect(appAction(ctrl("N", { shiftKey: true }), false)).toBe("new-pane");
    expect(appAction(ctrl("F", { shiftKey: true }), false)).toBe("zoom");
    expect(appAction(ctrl("M", { shiftKey: true }), false)).toBe("mute");
    expect(appAction(ctrl("0"), false)).toBe("overview");
    expect(appAction(ctrl("3"), false)).toBe("pane-2");
    expect(appAction(ev("F1"), false)).toBe("help");
    expect(appAction(ctrl("P", { shiftKey: true }), false)).toBeNull();
  });

  it("in a terminal the shell keeps Ctrl+N, Ctrl+P and Ctrl+W", () => {
    expect(appAction(ctrl("n"), true)).toBeNull();
    expect(appAction(ctrl("p"), true)).toBeNull();
    expect(appAction(ctrl("w"), true)).toBeNull();
  });

  it("in a terminal the cockpit is reachable with Ctrl+Shift", () => {
    expect(appAction(ctrl("P", { shiftKey: true }), true)).toBe("palette");
    expect(appAction(ctrl("W", { shiftKey: true }), true)).toBe("close");
    expect(appAction(ctrl("N", { shiftKey: true }), true)).toBe("new-pane");
  });

  it("readline keys are never taken", () => {
    for (const k of ["r", "l", "u", "k", "a", "e", "b", "f", "d", "c", "z", "t", "y"]) {
      expect(appAction(ctrl(k), true)).toBeNull();
      expect(appAction(ctrl(k), false)).toBeNull();
    }
  });

  it("keeps the pane keys, help and the zoom/mute chords in a terminal", () => {
    expect(appAction(ctrl("1"), true)).toBe("pane-0");
    expect(appAction(ctrl("0"), true)).toBe("overview");
    expect(appAction(ctrl("F", { shiftKey: true }), true)).toBe("zoom");
    expect(appAction(ctrl("M", { shiftKey: true }), true)).toBe("mute");
    expect(appAction(ev("F1"), true)).toBe("help");
  });

  it("leaves copy / paste and Alt chords alone", () => {
    expect(appAction(ctrl("C", { shiftKey: true }), true)).toBeNull();
    expect(appAction(ctrl("V", { shiftKey: true }), true)).toBeNull();
    expect(appAction(ctrl("n", { altKey: true }), false)).toBeNull();
  });
});
