import { useApp } from "../store";
import { DEFAULT_FOCUSED_HOTKEY, DEFAULT_STOP_HOTKEY, paneModifier, prettyHotkey } from "../lib/voice";
import { Kbd, Modal } from "./ui";

/** F1: every shortcut at a glance, including the voice shortcuts configured right now. */
export function Cheatsheet() {
  const open = useApp((s) => s.cheatsheetOpen);
  const settings = useApp((s) => s.settings);
  const sessions = useApp((s) => s.sessions);
  if (!open) return null;
  const main = typeof settings.voiceHotkeyFocused === "string" ? settings.voiceHotkeyFocused : DEFAULT_FOCUSED_HOTKEY;
  const stop = typeof settings.voiceStopHotkey === "string" ? settings.voiceStopHotkey : DEFAULT_STOP_HOTKEY;
  const mod = paneModifier(settings);
  const perSession = Object.values(sessions).filter((s) => s.voiceHotkey);
  const rows: [string, string][] = [
    ["Ctrl N", "New session"],
    ["Ctrl Shift N", "New session in an extra pane"],
    ["Ctrl 1 … 8", "Focus pane 1 … 8"],
    ["Ctrl 0", "Overview ↔ workspace"],
    ["Ctrl Shift F", "Focus mode: only the focused pane (again: all)"],
    ["Ctrl W", "Close the focused session"],
    ["Ctrl P", "Command palette"],
    ["Ctrl Shift C / V", "Copy / paste in a terminal"],
    ["F1", "This overview"],
  ];
  // the board (Pro): its help line is gone, the gestures live here
  const board: [string, string][] = [
    ["Pinch / spread", "Zoom around the fingers (also Ctrl or Alt + wheel)"],
    ["Two fingers · wheel", "Move the board (Shift + wheel: sideways); with “Mouse wheel zooms” (Ctrl K) the wheel zooms"],
    ["+ / − · 0", "Zoom · show everything"],
    ["Double-click", "Empty spot: a note · text card: edit it (Space: read large) · other card: open it"],
    ["Drag text or a link in", "From a browser onto the board: a note, a web card or a picture"],
    ["Right-click · Ctrl K", "Add something · board commands"],
    ["Shift + drag", "Selection rectangle (empty spot) · Ctrl A selects all"],
    ["Middle button + drag", "Move the board"],
    ["Ctrl D", "Duplicate the selected cards"],
    ["Ctrl C / V", "Copy / paste cards (at the pointer)"],
    ["Alt + arrows", "Nudge the selection by 8 (with Shift: 40)"],
    ["Ctrl ] / Ctrl [", "Bring the selection to front / send it to back"],
    ["Ctrl Shift L", "Lock / unlock the selected cards (right-click: align, colour)"],
    ["Alt + drag", "Move a card without snapping to the guides"],
  ];
  const voice: [string, string][] = [
    ["Ctrl Shift M", "Stumm / Ton an — the voice only, the microphone keeps working"],
    ...(stop ? [[prettyHotkey(stop), "Stopp, in any program: silence everything (nothing running: mute / unmute)"] as [string, string]] : []),
    ...(main ? [[prettyHotkey(main), "Dictate (tap = start/stop, hold = push-to-talk)"] as [string, string]] : []),
    ...(mod ? [[`${prettyHotkey(mod)} + 1 … 8`, "Dictate into pane 1 … 8"] as [string, string]] : []),
    ...(settings.voicePickWhileRecording !== false ? [["1 … 8 · ← →", "While recording: switch the target"] as [string, string], ["Enter / Esc", "While recording: send / cancel"] as [string, string]] : []),
    ...perSession.map((s) => [prettyHotkey(s.voiceHotkey), `Dictate into “${s.name}”`] as [string, string]),
  ];
  const spoken = [
    "“Claude B, …” — to a session by name",
    "“Status” · “Was ist los?” — spoken report of all agents",
    "“Fenster 2 vorlesen” · “Fenster 2 weiter” · “Fenster 3 stopp”",
    "“Fenster 2 groß” · “alle Fenster” · “Alle weiter” · “Neuer Agent”",
    "“Zeig die Übersicht” · “Zeig Aufgaben” · “Zeig Sprache”",
    "“Sprich erstmal nicht” · “Psst” · “Sprich wieder” — mute / unmute the voice",
    "“Sprich weniger” · “Sag mir alles” · “Lies alles vor” — how much it talks",
    "“Tschüss” ends a conversation",
    "“…, absenden” at the end sends at once",
  ];
  const section = (title: string, list: [string, string][]) => (
    <div>
      <div className="mb-1 text-[11px] font-semibold tracking-wider text-muted uppercase">{title}</div>
      <table className="w-full text-[12.5px]">
        <tbody>
          {list.map(([k, v]) => (
            <tr key={k + v}>
              <td className="w-[46%] py-0.5 pr-2"><Kbd>{k}</Kbd></td>
              <td className="py-0.5 text-muted">{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <Modal title="Keyboard & voice shortcuts" onClose={() => useApp.getState().setCheatsheet(false)} width={640}>
      <div className="grid grid-cols-2 gap-5">
        <div className="space-y-4">
          {section("Keyboard", rows)}
          {section("Board", board)}
        </div>
        <div className="space-y-4">
          {section("Voice", voice)}
          <div>
            <div className="mb-1 text-[11px] font-semibold tracking-wider text-muted uppercase">Say</div>
            <ul className="space-y-0.5 text-[12.5px] text-muted">{spoken.map((s) => <li key={s}>{s}</li>)}</ul>
          </div>
        </div>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <p className="flex-1 text-[11px] text-faint">Mouse: drag sessions from the bar at the bottom onto panes · double-click a pane header for focus mode.</p>
        <button className="rounded border border-accent/60 px-2 py-0.5 text-[11.5px] text-accent hover:bg-accent/10" onClick={() => useApp.getState().setTourOpen(true)}>Start the tour</button>
      </div>
    </Modal>
  );
}
