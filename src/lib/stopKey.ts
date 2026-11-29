// The global "Stopp" key: silences the assistant from any program. Pure: what one press does for a
// given state (voice.ts carries the actions out).
//
// Default Ctrl+Alt+Shift+Space: the dictation key (Alt+Shift+Space) plus Ctrl, so one hand finds it in a
// panic; it is AltGr+Shift+Space on a German keyboard (types nothing), clashes with no editor or Windows
// shortcut, and the pane keys (Ctrl+Alt+Shift+1…8) are digits, so they never meet.
export const DEFAULT_STOP_HOTKEY = "Control+Alt+Shift+Space";

export type StopAction =
  | "stopFillers" // waiting phrases
  | "stopSpeaking" // current speech and the queue
  | "dropHeldSpeech" // nothing to resume with "weiter"
  | "stopMonitor" // listening-while-speaking
  | "cancelRecording" // a running recording (conversation or single dictation): nothing is typed
  | "discardTranscription" // a recording that is being turned into text
  | "holdSending" // the send countdown: the text stays typed, unsent
  | "endConversation" // talkSession off, soft standby sound, no spoken "Standby."
  | "toggleMute"; // nothing was going on: the press only mutes / unmutes

export interface StopState {
  speaking: boolean;
  /** Voice conversation open (talkSession). */
  talking: boolean;
  voice: "idle" | "recording" | "transcribing" | "sending";
}

/** Is there anything to stop? */
export function somethingGoingOn(s: StopState): boolean {
  return s.speaking || s.talking || s.voice !== "idle";
}

/** What one press does, in order. */
export function stopActions(s: StopState): StopAction[] {
  if (!somethingGoingOn(s)) return ["toggleMute"];
  const out: StopAction[] = ["stopFillers", "stopSpeaking", "dropHeldSpeech", "stopMonitor"];
  if (s.voice === "recording") out.push("cancelRecording");
  if (s.voice === "transcribing") out.push("discardTranscription");
  if (s.voice === "sending") out.push("holdSending");
  if (s.talking) out.push("endConversation");
  return out;
}
