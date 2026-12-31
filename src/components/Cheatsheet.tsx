import { useApp } from "../store";
import { DEFAULT_FOCUSED_HOTKEY, DEFAULT_STOP_HOTKEY, paneModifier, prettyHotkey } from "../lib/voice";
import { Kbd, Modal } from "./ui";
import { useT } from "../lib/lang";

/** F1: every shortcut at a glance, including the voice shortcuts configured right now. */
export function Cheatsheet() {
  const open = useApp((s) => s.cheatsheetOpen);
  const settings = useApp((s) => s.settings);
  const sessions = useApp((s) => s.sessions);
  const { en, t } = useT();
  if (!open) return null;
  // German keyboards say Strg and Umschalt.
  const key = (k: string) => (en ? k : k.replace(/\bCtrl\b/g, "Strg").replace(/\bShift\b/g, "Umschalt"));
  const main = typeof settings.voiceHotkeyFocused === "string" ? settings.voiceHotkeyFocused : DEFAULT_FOCUSED_HOTKEY;
  const stop = typeof settings.voiceStopHotkey === "string" ? settings.voiceStopHotkey : DEFAULT_STOP_HOTKEY;
  const mod = paneModifier(settings);
  const perSession = Object.values(sessions).filter((s) => s.voiceHotkey);
  const rows: [string, string][] = [
    ["Ctrl N", t("Neue Sitzung (im Terminal: Strg+Umschalt+N)", "New session (in a terminal: Ctrl+Shift+N)")],
    ["Ctrl Shift N", t("Neue Sitzung in einem zusätzlichen Fenster", "New session in an extra pane")],
    ["Ctrl 1 … 8", t("Fenster 1 … 8 wählen", "Focus pane 1 … 8")],
    ["Ctrl 0", t("Übersicht ↔ Arbeitsbereich", "Overview ↔ workspace")],
    ["Ctrl Shift F", t("Fokus: nur das aktive Fenster (noch mal: alle)", "Focus mode: only the focused pane (again: all)")],
    ["Ctrl W", t("Aktive Sitzung schließen (im Terminal: Strg+Umschalt+W)", "Close the focused session (in a terminal: Ctrl+Shift+W)")],
    ["Ctrl P", t("Befehlspalette (im Terminal: Strg+Umschalt+P)", "Command palette (in a terminal: Ctrl+Shift+P)")],
    ["Ctrl Shift C / V", t("Kopieren / Einfügen im Terminal", "Copy / paste in a terminal")],
    [t("Im Terminal", "In a terminal"), t("Strg+N, P, W, R, K … gehören der Shell – das Cockpit nimmt dort Strg+Umschalt", "Ctrl+N, P, W, R, K … belong to the shell — the cockpit uses Ctrl+Shift there")],
    ["F1", t("Diese Übersicht", "This overview")],
  ];
  // the board (Pro): its help line is gone, the gestures live here
  const board: [string, string][] = [
    [t("Zusammen- / auseinanderziehen", "Pinch / spread"), t("Um die Finger zoomen (auch Strg oder Alt + Mausrad)", "Zoom around the fingers (also Ctrl or Alt + wheel)")],
    [t("Zwei Finger · Mausrad", "Two fingers · wheel"), t("Brett verschieben (Umschalt + Rad: seitwärts); mit „Mausrad zoomt“ (Strg K) zoomt das Rad", "Move the board (Shift + wheel: sideways); with “Mouse wheel zooms” (Ctrl K) the wheel zooms")],
    ["+ / − · 0", t("Zoomen · alles zeigen", "Zoom · show everything")],
    [t("Doppelklick", "Double-click"), t("Leere Stelle: Notiz · Textkarte: bearbeiten (Leertaste: groß lesen) · andere Karte: öffnen", "Empty spot: a note · text card: edit it (Space: read large) · other card: open it")],
    [t("Text oder Link hineinziehen", "Drag text or a link in"), t("Aus dem Browser aufs Brett: Notiz, Webkarte oder Bild", "From a browser onto the board: a note, a web card or a picture")],
    [t("Rechtsklick · Strg K", "Right-click · Ctrl K"), t("Etwas hinzufügen · Brettbefehle", "Add something · board commands")],
    [t("Umschalt + ziehen", "Shift + drag"), t("Auswahlrechteck (leere Stelle) · Strg A wählt alles", "Selection rectangle (empty spot) · Ctrl A selects all")],
    [t("Mittlere Taste + ziehen", "Middle button + drag"), t("Brett verschieben", "Move the board")],
    [t("Stift · P", "Pen · P"), t("Einkreisen wählt · von Karte zu Karte verbindet · durchstreichen verwirft · alles andere ist eine Zeichnung. Ein Eingabestift zeichnet sofort.", "Circle to select · from card to card connects · strike out to discard · the rest is a drawing. A stylus draws at once.")],
    [t("Zwei Finger zur Seite schnippen", "Flick two fingers sideways"), t("Nächste Linse (Touchscreen)", "Next lens (touch screen)")],
    ["Ctrl D", t("Gewählte Karten verdoppeln", "Duplicate the selected cards")],
    ["Ctrl C / V", t("Karten kopieren / einfügen (am Zeiger)", "Copy / paste cards (at the pointer)")],
    [t("Alt + Pfeile", "Alt + arrows"), t("Auswahl um 8 schieben (mit Umschalt: 40)", "Nudge the selection by 8 (with Shift: 40)")],
    ["Ctrl ] / Ctrl [", t("Auswahl nach vorn / nach hinten", "Bring the selection to front / send it to back")],
    ["Ctrl Shift L", t("Gewählte Karten sperren / lösen (Rechtsklick: ausrichten, Farbe)", "Lock / unlock the selected cards (right-click: align, colour)")],
    [t("Alt + ziehen", "Alt + drag"), t("Karte ohne Einrasten an Hilfslinien bewegen", "Move a card without snapping to the guides")],
  ];
  const voice: [string, string][] = [
    ["Ctrl Shift M", t("Stumm / Ton an – nur die Stimme, das Mikrofon arbeitet weiter", "Mute / unmute — the voice only, the microphone keeps working")],
    ...(stop ? [[prettyHotkey(stop), t("Stopp, in jedem Programm: alles still (läuft nichts: stumm / Ton an)", "Stop, in any program: silence everything (nothing running: mute / unmute)")] as [string, string]] : []),
    ...(main ? [[prettyHotkey(main), t("Diktieren (antippen = Start/Stopp, halten = Sprechtaste)", "Dictate (tap = start/stop, hold = push-to-talk)")] as [string, string]] : []),
    ...(mod ? [[`${prettyHotkey(mod)} + 1 … 8`, t("In Fenster 1 … 8 diktieren", "Dictate into pane 1 … 8")] as [string, string]] : []),
    ...(settings.voicePickWhileRecording !== false ? [["1 … 8 · ← →", t("Während der Aufnahme: Ziel wechseln", "While recording: switch the target")] as [string, string], ["Enter / Esc", t("Während der Aufnahme: senden / abbrechen", "While recording: send / cancel")] as [string, string]] : []),
    ...perSession.map((s) => [prettyHotkey(s.voiceHotkey), t(`In „${s.name}“ diktieren`, `Dictate into “${s.name}”`)] as [string, string]),
  ];
  const spoken = [
    t("„Claude B, …“ – an eine Sitzung per Name", "“Claude B, …” — to a session by name"),
    t("„Status“ · „Was ist los?“ – gesprochener Bericht aller Agenten", "“Status” · “Was ist los?” — spoken report of all agents"),
    t("„Fenster 2 vorlesen“ · „Fenster 2 weiter“ · „Fenster 3 stopp“", "“Fenster 2 vorlesen” · “Fenster 2 weiter” · “Fenster 3 stopp”"),
    t("„Fenster 2 groß“ · „alle Fenster“ · „Alle weiter“ · „Neuer Agent“", "“Fenster 2 groß” · “alle Fenster” · “Alle weiter” · “Neuer Agent”"),
    t("„Zeig die Übersicht“ · „Zeig Aufgaben“ · „Zeig Sprache“", "“Zeig die Übersicht” · “Zeig Aufgaben” · “Zeig Sprache”"),
    t("„Sprich erstmal nicht“ · „Psst“ · „Sprich wieder“ – Stimme stumm / an", "“Sprich erstmal nicht” · “Psst” · “Sprich wieder” — mute / unmute the voice"),
    t("„Sprich weniger“ · „Sag mir alles“ · „Lies alles vor“ – wie viel sie redet", "“Sprich weniger” · “Sag mir alles” · “Lies alles vor” — how much it talks"),
    t("„Tschüss“ beendet ein Gespräch", "“Tschüss” ends a conversation"),
    t("„…, absenden“ am Ende schickt sofort ab", "“…, absenden” at the end sends at once"),
  ];
  const section = (title: string, list: [string, string][]) => (
    <div>
      <div className="mb-1 text-[11px] font-semibold tracking-wider text-muted uppercase">{title}</div>
      <table className="w-full text-[12.5px]">
        <tbody>
          {list.map(([k, v]) => (
            <tr key={k + v}>
              <td className="w-[46%] py-0.5 pr-2"><Kbd>{key(k)}</Kbd></td>
              <td className="py-0.5 text-muted">{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <Modal title={t("Tasten- & Sprachkürzel", "Keyboard & voice shortcuts")} onClose={() => useApp.getState().setCheatsheet(false)} width={640}>
      <div className="grid grid-cols-2 gap-5">
        <div className="space-y-4">
          {section(t("Tastatur", "Keyboard"), rows)}
          {section(t("Brett", "Board"), board)}
        </div>
        <div className="space-y-4">
          {section(t("Stimme", "Voice"), voice)}
          <div>
            <div className="mb-1 text-[11px] font-semibold tracking-wider text-muted uppercase">{t("Sagen", "Say")}</div>
            <ul className="space-y-0.5 text-[12.5px] text-muted">{spoken.map((s) => <li key={s}>{s}</li>)}</ul>
          </div>
        </div>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <p className="flex-1 text-[11px] text-faint">{t("Maus: Sitzungen aus der Leiste unten auf Fenster ziehen · Doppelklick auf einen Fensterkopf für den Fokus.", "Mouse: drag sessions from the bar at the bottom onto panes · double-click a pane header for focus mode.")}</p>
        <button className="rounded border border-accent/60 px-2 py-0.5 text-[11.5px] text-accent hover:bg-accent/10" onClick={() => useApp.getState().setTourOpen(true)}>{t("Tour starten", "Start the tour")}</button>
      </div>
    </Modal>
  );
}
