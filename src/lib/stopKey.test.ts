import { describe, expect, it } from "vitest";
import { DEFAULT_STOP_HOTKEY, stopActions, somethingGoingOn, type StopState } from "./stopKey";
import { hotkeyProblem } from "./voice";

const idle: StopState = { speaking: false, talking: false, voice: "idle" };

describe("stopActions", () => {
  it("toggles mute when nothing is happening", () => {
    expect(somethingGoingOn(idle)).toBe(false);
    expect(stopActions(idle)).toEqual(["toggleMute"]);
  });
  it("silences speech without ending anything else", () => {
    const a = stopActions({ ...idle, speaking: true });
    expect(a).toEqual(["stopFillers", "stopSpeaking", "dropHeldSpeech", "stopMonitor"]);
    expect(a).not.toContain("toggleMute");
    expect(a).not.toContain("endConversation");
  });
  it("ends a conversation that is only listening", () => {
    expect(stopActions({ ...idle, talking: true, voice: "recording" })).toEqual([
      "stopFillers", "stopSpeaking", "dropHeldSpeech", "stopMonitor", "cancelRecording", "endConversation",
    ]);
  });
  it("cancels a single dictation", () => {
    const a = stopActions({ ...idle, voice: "recording" });
    expect(a).toContain("cancelRecording");
    expect(a).not.toContain("endConversation");
  });
  it("drops a transcription in progress", () => {
    expect(stopActions({ ...idle, voice: "transcribing" })).toContain("discardTranscription");
  });
  it("holds a pending send countdown", () => {
    expect(stopActions({ ...idle, voice: "sending" })).toContain("holdSending");
  });
  it("conversation waiting between turns (idle, talking) still ends", () => {
    expect(stopActions({ ...idle, talking: true })).toContain("endConversation");
  });
});

describe("default stop key", () => {
  it("is a usable system-wide shortcut", () => {
    expect(hotkeyProblem(DEFAULT_STOP_HOTKEY)).toBeNull();
  });
});
