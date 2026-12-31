import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { listen } from "@tauri-apps/api/event";
import { AudioLines, Mic, Play, Radio, Sparkles, Volume2, VolumeX, Waves } from "lucide-react";
import { useApp } from "../store";
import { api, errMsg, type TtsStatus } from "../lib/api";
import { DEFAULT_FOCUSED_HOTKEY, prettyHotkey, statusReport, talkToOperator, wantsOperator } from "../lib/voice";
import { PITCHES, PITCH_DE, callout, neuralVoice, phrase, refreshNeural, speak, startTalk, voices, type VoiceFx } from "../lib/tts";
import { playSfx, type Sfx } from "../lib/sfx";
import { voiceHooks } from "../lib/hooks";
import { useVoiceLog } from "../lib/voicelog";
import { speakModeOf } from "../lib/speakPolicy";
import { useWake, wakeWords } from "../lib/wake";
import { followUpMs } from "../lib/talkFlow";
import { ago, agoDe } from "../lib/format";
import { Badge, Button, Card, Field, Kbd, Meter, SectionTitle, Select, cx } from "../components/ui";
import { VoiceSettings } from "./VoiceSettings";
import { VoiceEngines } from "./VoiceEngines";
import { assistantName } from "../lib/mute";
import { muteTitle } from "../components/MuteButton";
import { useT } from "../lib/lang";
import { EdgeSoundCard } from "@pro/EdgeSoundCard";
import { LookCard } from "@pro/LookCard";
import { DeptVoicesCard } from "@pro/DeptVoicesCard";
import { catalogDe } from "../lib/catalogDe";
import { PACES, paceOf } from "../lib/voicePace";

const SAMPLE = {
  de: "Guten Abend. Alle Systeme laufen. Agent zwei ist fertig, die Tests sind grün. Soll ich die Änderungen zusammenführen?",
  en: "Good evening. All systems are online. Agent two has finished and the tests are green. Shall I merge the changes?",
};

const FX: [VoiceFx, string, string, string, string][] = [
  ["natural", "Natural", "The voice as it is", "Natürlich", "Die Stimme, wie sie ist"],
  ["jarvis", "Jarvis", "Crisp, with a little room: an AI in the walls", "Jarvis", "Klar, mit etwas Raum: eine KI in den Wänden"],
  ["robot", "Robot", "Ring-modulated sci-fi machine voice", "Roboter", "Ringmodulierte Science-Fiction-Maschinenstimme"],
];

const SOUNDS: [Sfx, string, string][] = [
  ["start", "Listening", "Hört zu"],
  ["stop", "Stop", "Stopp"],
  ["send", "Send", "Senden"],
  ["done", "Agent done", "Agent fertig"],
  ["attention", "Needs you", "Braucht dich"],
  ["standby", "Standby", "Bereitschaft"],
  ["error", "Error", "Fehler"],
];

const COMMANDS: [string, string, string][] = [
  ["Status · Lagebericht · Was ist los?", "Instant spoken report of all agents", "Sofortiger gesprochener Bericht aller Agenten"],
  ["Claude B, …  ·  Fenster 3, …", "Talk to a session by name or pane number", "Eine Sitzung per Name oder Fensternummer ansprechen"],
  ["Fenster 2 vorlesen", "Read that agent's last answer aloud", "Die letzte Antwort dieses Agenten vorlesen"],
  ["Fenster 2 weiter  ·  Alle weiter", "Continue one / every waiting agent", "Einen / jeden wartenden Agenten weitermachen lassen"],
  ["Fenster 3 stopp", "Stop an agent", "Einen Agenten stoppen"],
  ["Fenster 2 groß  ·  Alle Fenster", "Focus a pane / show all", "Ein Fenster groß / alle zeigen"],
  ["Zeig Übersicht · Aufgaben · Review", "Switch the view", "Die Ansicht wechseln"],
  ["Neuer Agent", "Open the new-agent dialog", "Den Dialog für einen neuen Agenten öffnen"],
  ["Antworten aus · Antworten an", "Mute / unmute spoken answers", "Gesprochene Antworten stumm / an"],
  ["…, absenden", "Ending with it sends at once", "Am Ende gesagt, geht es sofort raus"],
  ["Warte · Moment  →  Weiter", "Interrupt an answer and it waits; “weiter” continues from the sentence it stopped in", "Unterbrich eine Antwort und sie wartet; „weiter“ macht bei dem Satz weiter, bei dem sie aufgehört hat"],
  ["Präsentier das Board", "Slides (Pro): then “weiter”, “zurück”, “nochmal”, “tiefer”, “von vorne”, “Ende”", "Folien (Pro): dann „weiter“, „zurück“, „nochmal“, „tiefer“, „von vorne“, „Ende“"],
  ["Gespräch beenden · Tschüss", "End the conversation", "Das Gespräch beenden"],
];

function Toggle({ on, onChange, children, hint }: { on: boolean; onChange: (v: boolean) => void; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="mt-0.5" />
      <span>
        {children}
        {hint && <span className="block text-[11.5px] text-faint">{hint}</span>}
      </span>
    </label>
  );
}

/** The Voice tab: talk to your agents and your operator, pick the AI's voice, sounds and callouts. */
export function VoiceView() {
  const settings = useApp((s) => s.settings);
  const setSetting = useApp((s) => s.setSetting);
  const toast = useApp((s) => s.toast);
  const panes = useApp((s) => s.panes);
  const focused = useApp((s) => s.focused);
  const sessions = useApp((s) => s.sessions);
  const voiceState = useApp((s) => s.voice.state);
  const assistants = useApp((s) => s.assistants);
  const [tts, setTts] = useState<TtsStatus | null>(null);
  const [progress, setProgress] = useState<{ item: string | null; done: number; total: number } | null>(null);
  const [winVoices, setWinVoices] = useState(voices());
  const [stt, setStt] = useState<{ installed: boolean } | null>(null);
  const lang: "de" | "en" = settings.voiceLanguage === "en" ? "en" : "de";
  const { en, t } = useT();
  const put = (k: string, v: unknown) => void setSetting(k, v);

  const reload = async () => {
    setTts(await refreshNeural());
    const s = await api.sttStatus().catch(() => null);
    const model = (settings.voiceModel as string) || "small";
    setStt(s ? { installed: s.serverInstalled && !!s.models.find((m) => m.id === model)?.installed } : null);
  };
  useEffect(() => {
    void reload();
    const off = listen<{ item: string | null; done: number; total: number }>("tts-progress", (e) => setProgress(e.payload.item ? e.payload : null));
    try {
      window.speechSynthesis.onvoiceschanged = () => setWinVoices(voices());
    } catch {
      /* no speech synthesis */
    }
    return () => void off.then((f) => f());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const install = async (id: string) => {
    try {
      await api.ttsInstall(id);
      if (!settings.ttsNeuralVoice) await setSetting("ttsNeuralVoice", id);
      toast(t("Stimme installiert", "Voice installed"), "ok");
      await reload();
      speak(SAMPLE[tts?.voices.find((v) => v.id === id)?.lang ?? lang], { voice: id, name: tts?.voices.find((v) => v.id === id)?.label });
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setProgress(null);
    }
  };

  const active = neuralVoice();
  const activeLabel = active ? tts?.voices.find((v) => v.id === active)?.label : null;
  const hasOperator = !!voiceHooks.ensureOperator;
  const operator = assistants.find((a) => a.power === "operator");
  const hotkey = typeof settings.voiceHotkeyFocused === "string" ? settings.voiceHotkeyFocused : DEFAULT_FOCUSED_HOTKEY;
  const fx = ((settings.ttsFx as VoiceFx) || "natural") as VoiceFx;
  const calloutFx = ((settings.voiceCalloutFx as VoiceFx) || "robot") as VoiceFx;
  const delay = Number(settings.voiceSendDelayMs ?? 1200);
  const pace = paceOf(settings);
  // AL.7: the five pauses as one choice; the single values only when asked (or tuned by hand)
  const [tune, setTune] = useState(() => !paceOf(useApp.getState().settings));
  const speakWhen = speakModeOf(settings);
  const welcomeMin = Number(settings.voiceWelcomeMin ?? 10);
  const wake = useWake();

  const talkNow = () => {
    if (wantsOperator()) return void talkToOperator();
    const id = panes[focused] ?? Object.values(sessions).find((s) => s.kind === "agent" && s.runtime?.running)?.id;
    if (!id) return toast(t("Starte zuerst einen Agenten (oder wähl deinen Operator als Hauptziel)", "Start an agent first (or choose your operator as the main target)"), "warn");
    startTalk(id);
  };

  return (
    <div className="h-full overflow-auto">
      {settings.voiceMuted === true && (
        <div className="flex flex-wrap items-center gap-3 border-b border-warn/40 bg-warn/10 px-6 py-2 text-[12px]">
          <VolumeX size={14} className="text-warn" />
          <span className="flex-1">{t("Stumm – Antworten kommen nur als Text", "Muted — answers come as text only")}</span>
          <Button size="sm" onClick={() => put("voiceMuted", false)}>{t("Wieder sprechen", "Speak again")}</Button>
        </div>
      )}
      {/* Hero */}
      <div className="relative overflow-hidden border-b border-line px-6 py-6">
        <div className="pointer-events-none absolute inset-0 opacity-70" style={{ background: "radial-gradient(700px 220px at 120px 50%, rgba(56,189,248,0.16), transparent), radial-gradient(600px 200px at 85% 40%, rgba(167,139,250,0.13), transparent)" }} />
        <div className="relative flex flex-wrap items-center gap-6">
          <button
            onClick={talkNow}
            disabled={voiceState !== "idle"}
            className="group relative h-[112px] w-[112px] shrink-0 rounded-full disabled:opacity-70"
            title={t("Ein Sprachgespräch beginnen", "Start a voice conversation")}
            style={{ "--va": "#38bdf8", "--vb": "#a78bfa" } as CSSProperties}
          >
            <span className="voice-glow absolute inset-[-30%] rounded-full opacity-70 transition group-hover:opacity-100" />
            <span className="voice-wave absolute inset-0 rounded-full" />
            <span className="voice-ring absolute inset-0 rounded-full" />
            <span className="voice-core absolute inset-[12px] grid place-items-center rounded-full">
              <AudioLines size={36} className="text-white drop-shadow" />
            </span>
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="flex items-center gap-2 text-[20px] font-semibold"><Radio size={18} className="text-accent" /> {t("Sprachsteuerung", "Voice control")}</h1>
            <p className="mt-1 max-w-[680px] text-[12.5px] text-muted">
              {en ? (
                <>
                  Talk to your agents like to a crew: press <Kbd>{prettyHotkey(hotkey) || "—"}</Kbd> anywhere, speak, pause. Your words go out on their own, the answer
                  comes back as speech, and in a conversation the cockpit listens again. Everything runs on this computer — recognition with Whisper, speech with Supertonic or Piper (Azure cloud voices only if you add your own key).
                </>
              ) : (
                <>
                  Sprich mit deinen Agenten wie mit einer Crew: drück irgendwo <Kbd>{prettyHotkey(hotkey) || "—"}</Kbd>, sprich, mach eine Pause. Deine Worte gehen von selbst raus, die Antwort
                  kommt gesprochen zurück, und im Gespräch hört das Cockpit wieder zu. Alles läuft auf diesem Rechner – Erkennung mit Whisper, Sprache mit Supertonic oder Piper (Azure-Cloudstimmen nur mit deinem eigenen Schlüssel).
                </>
              )}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[11.5px]">
              <Badge tone={stt?.installed ? "ok" : "warn"}>{stt?.installed ? t("Hören: bereit", "Hearing: ready") : t("Hören: nicht installiert", "Hearing: not installed")}</Badge>
              <Badge tone={active ? "ok" : "neutral"}>{active ? `${t("Stimme", "Voice")}: ${activeLabel} (${t("neuronal", "neural")})` : t("Stimme: Windows", "Voice: Windows")}</Badge>
              <Badge tone={settings.ttsEnabled !== false ? "accent" : "neutral"}>{settings.ttsEnabled !== false ? t("Antworten laut", "Answers aloud") : t("Antworten stumm", "Answers muted")}</Badge>
              {hasOperator && <Badge tone={settings.voiceMainTarget === "operator" ? "accent" : "neutral"}>{settings.voiceMainTarget === "operator" ? `${t("Kürzel", "Shortcut")} → ${operator?.name ?? "Operator"}` : t("Kürzel → aktives Fenster", "Shortcut → focused pane")}</Badge>}
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Button variant="primary" onClick={talkNow} disabled={voiceState !== "idle"}><Mic size={13} /> {t("Jetzt sprechen", "Talk now")}</Button>
            <Button onClick={() => speak(statusReport(), { name: lang === "en" ? "Status" : "Lagebericht" })}><Volume2 size={13} /> {t("Lagebericht", "Status report")}</Button>
          </div>
        </div>
      </div>

      <div className="grid gap-4 p-5 xl:grid-cols-2">
        {/* How you talk */}
        <Card className="space-y-3 p-4 text-[12.5px]">
          <SectionTitle>{t("Wie du sprichst", "How you talk")}</SectionTitle>
          <Field label={en ? `Main shortcut ${prettyHotkey(hotkey) ? `(${prettyHotkey(hotkey)})` : ""} talks to` : `Hauptkürzel ${prettyHotkey(hotkey) ? `(${prettyHotkey(hotkey)})` : ""} spricht mit`}>
            <Select value={settings.voiceMainTarget === "operator" && hasOperator ? "operator" : "pane"} onChange={(e) => put("voiceMainTarget", e.target.value)}>
              <option value="pane">{t("dem aktiven Fenster (oder wie unten unter Erkennung eingestellt)", "the focused pane (or as set under Recognition below)")}</option>
              <option value="operator" disabled={!hasOperator}>
                {hasOperator ? `${t("meinem Operator", "my operator")}${operator ? ` — ${operator.name}` : t(" (unter Assistenten anlegen)", " (create one under Assistants)")}` : t("meinem Operator (Pro)", "my operator (Pro)")}
              </option>
            </Select>
          </Field>
          {hasOperator && settings.voiceMainTarget === "operator" && (
            <Toggle on={settings.voiceOperatorTalk !== false} onChange={(v) => put("voiceOperatorTalk", v)} hint={t("Antworten werden gesprochen und das Mikrofon geht wieder auf – ein echtes Hin und Her, bis du „Tschüss“ sagst, Esc drückst oder still bist.", "Answers are spoken and the microphone opens again — a real back and forth until you say “Tschüss”, press Esc or stay quiet.")}>
              {t("Freihändiges Gespräch mit dem Operator", "Hands-free conversation with the operator")}
            </Toggle>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12px] text-muted">{t("Tempo", "Pace")}</span>
            {(["calm", "normal", "fast"] as const).map((p) => (
              <button
                key={p}
                className={`rounded-full border px-3 py-0.5 text-[12px] ${pace === p ? "border-accent bg-accent/10 text-accent" : "border-line text-muted hover:text-fg"}`}
                title={t(p === "calm" ? "Längere Pausen: lässt dich ausreden, sendet nach 2 s" : p === "fast" ? "Kurze Pausen: sendet nach 0,8 s, Gespräch geht früher in Bereitschaft" : "Wie voreingestellt", p === "calm" ? "Longer pauses: lets you finish, sends after 2 s" : p === "fast" ? "Short pauses: sends after 0.8 s, the conversation rests sooner" : "As it comes")}
                onClick={() => { for (const [k, v] of Object.entries(PACES[p])) put(k, v); }}
              >
                {p === "calm" ? t("Ruhig", "Calm") : p === "fast" ? t("Schnell", "Fast") : t("Normal", "Normal")}
              </button>
            ))}
            {!pace && <span className="text-[11.5px] text-faint">{t("eigene Werte", "own values")}</span>}
            <button className="ml-auto text-[11.5px] text-accent hover:underline" aria-expanded={tune} onClick={() => setTune(!tune)}>
              {tune ? t("Feintuning zu", "Hide fine-tuning") : t("Feintuning", "Fine-tuning")}
            </button>
          </div>
          {tune && <div className="grid grid-cols-2 gap-3">
            <Field label={t("Wenn du aufhörst zu sprechen", "After you stop talking")}>
              <Select value={settings.voiceAutoSend === false ? "type" : String(delay)} onChange={(e) => {
                if (e.target.value === "type") put("voiceAutoSend", false);
                else { put("voiceAutoSend", true); put("voiceSendDelayMs", Number(e.target.value)); }
              }}>
                <option value="0">{t("sofort senden", "send at once")}</option>
                <option value="800">{t("nach 0,8 s senden (Esc behält es)", "send after 0.8 s (Esc keeps it)")}</option>
                <option value="1200">{t("nach 1,2 s senden (Esc behält es)", "send after 1.2 s (Esc keeps it)")}</option>
                <option value="2000">{t("nach 2 s senden (Esc behält es)", "send after 2 s (Esc keeps it)")}</option>
                <option value="type">{t("nur tippen, Enter drücke ich", "only type it, I press Enter")}</option>
              </Select>
            </Field>
            <Field label={t("Pause, die einen Satz beendet", "Pause that ends a sentence")}>
              <Select value={String(settings.voiceSilenceMs ?? 1500)} onChange={(e) => put("voiceSilenceMs", Number(e.target.value))}>
                {[900, 1200, 1500, 2000, 2500].map((ms) => <option key={ms} value={ms}>{(ms / 1000).toFixed(1)} s</option>)}
              </Select>
            </Field>
            <Field label={t("Pause, die im Gespräch einen Satz beendet", "Pause that ends a sentence in a conversation")}>
              <Select value={String(settings.voiceTalkSilenceMs ?? 900)} onChange={(e) => put("voiceTalkSilenceMs", Number(e.target.value))}>
                {[600, 750, 900, 1200, 1500].map((ms) => <option key={ms} value={ms}>{(ms / 1000).toFixed(2).replace(/0$/, "")} s{ms === 900 ? t(" (natürlich)", " (natural)") : ""}</option>)}
              </Select>
            </Field>
            <Field label={t("Gespräch geht in Bereitschaft nach", "Conversation goes to standby after")}>
              <Select value={String(settings.voiceStandbyMs ?? 8000)} onChange={(e) => put("voiceStandbyMs", Number(e.target.value))}>
                {[5000, 8000, 12000, 20000].map((ms) => <option key={ms} value={ms}>{ms / 1000} {t("s Stille", "s of silence")}</option>)}
              </Select>
            </Field>
            <Field label={t("Gespräch: Nachfrage nach einer Antwort ohne Frage", "Conversation: follow-up after an answer with no question")} hint={t("So lange bleibt das Mikrofon für eine Nachfrage offen; danach wartet es wieder auf den Namen.", "The microphone stays open this long for a follow-up; then it waits for the name again.")}>
              <Select value={String(followUpMs(settings.voiceFollowUpMs))} onChange={(e) => put("voiceFollowUpMs", Number(e.target.value))}>
                <option value="0">{t("Aus", "Off")}</option>
                <option value="3000">3 s</option>
                <option value="5000">{t("5 s (Standard)", "5 s (default)")}</option>
                <option value="10000">10 s</option>
                <option value="20000">20 s</option>
              </Select>
            </Field>
          </div>}
          <div className="rounded-lg border border-accent/30 bg-accent/5 p-2.5">
            <Toggle
              on={settings.voiceWakeWord === true}
              onChange={(v) => put("voiceWakeWord", v)}
              hint={
                <>
                  {en ? (
                    <>
                      Say <b>“{wakeWords()[0]}, …”</b> anywhere — no key. A light detector listens; only when someone speaks is the first moment checked by
                      the local Whisper. Nothing is recorded or sent anywhere; paused while the cockpit speaks or records. Uses some CPU while people talk in the room.
                    </>
                  ) : (
                    <>
                      Sag irgendwo <b>„{wakeWords()[0]}, …“</b> – ohne Taste. Ein leichter Detektor hört zu; erst wenn jemand spricht, prüft das lokale Whisper den
                      ersten Moment. Nichts wird aufgenommen oder verschickt; Pause, solange das Cockpit spricht oder aufnimmt. Braucht etwas Rechenleistung, während im Raum gesprochen wird.
                    </>
                  )}
                </>
              }
            >
              {t("Weckwort", "Wake word")}{" "}
              {wake.on ? <Badge tone="ok">{en ? <>listening for “{wakeWords().join("”, “")}”</> : <>hört auf „{wakeWords().join("“, „")}“</>}</Badge> : wake.error ? <Badge tone="err">{wake.error}</Badge> : null}
            </Toggle>
            {settings.voiceWakeWord === true && (
              <div className="mt-2 grid gap-2">
                <Field label={t("Weckwort", "Wake phrase")} hint={t(`Der Name, auf den es hört – „Hey“ / „Okay“ davor gehen auch. Mehrere durch Komma (z. B. „${[...new Set([assistantName(), "Jarvis", "Computer"])].join(", ")}“). Standard: der Name deines Operators – „Computer“ nur, wenn es keinen Operator gibt.`, `The name it answers to — “Hey” / “Okay” in front work too. Comma separated for several (e.g. “${[...new Set([assistantName(), "Jarvis", "Computer"])].join(", ")}”). Default: your operator's name — “Computer” only when there is no operator.`)}>
                  <input
                    defaultValue={(settings.voiceWakeWords as string) ?? ""}
                    placeholder={wakeWords().join(", ")}
                    onBlur={(e) => put("voiceWakeWords", e.target.value.trim())}
                    className="w-full rounded border border-line-strong bg-bg px-2 py-1 text-[12px] focus:border-accent focus:outline-none"
                  />
                </Field>
                <WakeTest />
              </div>
            )}
          </div>
          <Toggle on={settings.voiceBargeIn !== false} onChange={(v) => put("voiceBargeIn", v)} hint={t("Im Gespräch bleibt das Mikrofon offen, während es spricht: fang an zu reden, und es hört auf und hört zu. Am besten mit Kopfhörern; mit Lautsprechern wird die eigene Stimme herausgefiltert.", "In a conversation the microphone stays open while it speaks: start talking and it stops and listens. Works best with headphones; with speakers its own voice is filtered out.")}>
            {t("Durch Reden unterbrechen", "Interrupt it by talking")}
          </Toggle>
          <Toggle on={settings.voiceBackchannel !== false} onChange={(v) => put("voiceBackchannel", v)} hint={t("Sprichst du länger, zeigt ein leises Brummen in deinen Atempausen, dass es noch zuhört – wie ein Mensch, der „mhm“ sagt.", "When you talk for longer, a soft hum in your breath pauses shows it is still listening — like a person saying “mhm”.")}>
            {t("„Mhm“, während ich rede", "“Mhm” while I talk")}
          </Toggle>
          <Toggle on={settings.voiceAck !== false} onChange={(v) => put("voiceAck", v)} hint={t("„Okay.“, „Mach ich.“, „Gute Frage.“ – in der Stimme, die antwortet, sobald dein Satz rausgeht, damit es nie still wird. Passend zu Frage oder Auftrag und dazu, wie lange dieser Agent meist braucht.", "“Okay.”, “Mach ich.”, “Gute Frage.” — in the voice that answers, the moment your sentence goes out, so there is never dead air. Worded for a question or a task and for how long this agent usually takes.")}>
            {t("Sofortige Bestätigung im Gespräch", "Instant acknowledgement in conversations")}
          </Toggle>
          {settings.voiceAck !== false && (
            <Toggle on={settings.voiceFillers === true} onChange={(v) => put("voiceFillers", v)} hint={en ? "While a long answer is on its way it says what it is doing — “I'm searching the web.”, “I'm reading up on MDN.”, “I'm building the cards.” — at most every 6–8 seconds and never the same twice. Only with nothing to report, a short “Still on it.”" : "Dauert die Antwort, sagt es, was es gerade tut — „Ich suche kurz im Netz.“, „Ich lese gerade bei MDN nach.“, „Ich baue die Karten auf.“ —, höchstens alle 6–8 Sekunden und nie zweimal dasselbe. Nur wenn es nichts zu berichten gibt, ein kurzes „Ich bin noch dran.“"}>
              {t("Auf dem Laufenden halten, während es nachdenkt", "Keep me posted while it thinks")}
            </Toggle>
          )}
          <Toggle on={settings.voiceSpatial !== false} onChange={(v) => put("voiceSpatial", v)} hint={t("Spricht der Operator über eine Karte auf seinem Brett, kommt seine Stimme leise von dieser Seite des Bildschirms – am besten mit Kopfhörern (Pro).", "When the operator talks about a card on its board, its voice comes softly from that side of the screen — best with headphones (Pro).")}>
            {t("Stimme von der Seite der Karte", "Voice from the card's side")}
          </Toggle>
          <Toggle on={settings.boardSounds !== false} onChange={(v) => put("boardSounds", v)} hint={t("Leise Töne auf dem Brett des Operators: Karten landen, der Stift zeichnet, der Scheinwerfer, eine Seite blättert um (Pro).", "Soft sounds on the operator's board: cards landing, the pen drawing, the spotlight, a page turning (Pro).")}>
            {t("Brett-Töne", "Board sounds")}
          </Toggle>
          <Toggle on={settings.ambientOrb !== false} onChange={(v) => put("ambientOrb", v)} hint={t("Eine kleine leuchtende Kugel unten rechts, solange das Cockpit im Hintergrund ist: blau atmet sie, während Agenten arbeiten, bernsteinfarben pulsiert sie, wenn einer dich braucht, grün, wenn alle fertig sind. Darüberfahren zeigt die Liste, Klick öffnet; ihr kleines × blendet sie aus, bis sich etwas ändert.", "A small glowing orb bottom right while the cockpit is in the background: blue breathes while agents work, amber pulses when one needs you, green when all are done. Hover for the list, click to open; its small × hides it until something changes.")}>
            {t("Leuchtkugel", "Ambient orb")}
          </Toggle>
          <Toggle on={settings.voicePolite !== false} onChange={(v) => put("voicePolite", v)} hint={t("Meldungen außerhalb eines Gesprächs warten, bis du 3 Sekunden nicht tippst (in jedem Programm) – höchstens 45 Sekunden. Unterbrechungen in einer natürlichen Pause kosten am wenigsten Aufmerksamkeit.", "Reports outside a conversation wait until you stop typing for 3 seconds (in any program) — at the latest 45 seconds. Interruptions at a natural pause cost the least attention.")}>
            {t("Vor dem Melden auf eine Pause warten", "Wait for a pause before speaking up")}
          </Toggle>
          <Toggle on={settings.voiceWelcome !== false} onChange={(v) => put("voiceWelcome", v)} hint={welcomeMin >= 100000 ? t("Nie – kein Briefing, wenn du zurückkommst.", "Never — no briefing when you come back.") : t(`Nach ${welcomeMin} Minuten Abwesenheit ein kurzes gesprochenes Briefing, was die Agenten getan haben – nur wenn etwas passiert ist.`, `After ${welcomeMin} minutes away, a short spoken briefing of what the agents did — only if something happened.`)}>
            {t("Briefing „Willkommen zurück“", "“Welcome back” briefing")}
          </Toggle>
          <Field label={t("Mindestens weg seit", "Away for at least")}>
            <Select value={String(welcomeMin)} onChange={(e) => put("voiceWelcomeMin", Number(e.target.value))}>
              <option value="5">5 min</option>
              <option value="10">{t("10 min (Standard)", "10 min (default)")}</option>
              <option value="30">30 min</option>
              <option value="60">60 min</option>
              <option value="100000">{t("Nie", "Never")}</option>
            </Select>
          </Field>
          <Toggle on={settings.voiceStopOnSilence !== false} onChange={(v) => put("voiceStopOnSilence", v)} hint={t("Aus: zum Beenden das Kürzel noch mal antippen (oder loslassen).", "Off: tap the shortcut again (or release it) to finish.")}>
            {t("Beenden, wenn ich eine Pause mache", "Finish when I pause")}
          </Toggle>
          <Toggle on={settings.voiceShortAnswers !== false} onChange={(v) => put("voiceShortAnswers", v)} hint={t("Im Gespräch mit einem einfachen Agenten bittet die Nachricht um eine kurze gesprochene Antwort. Assistenten wissen das schon.", "In a conversation with a plain agent, the message asks for a short spoken answer. Assistants know it already.")}>
            {t("Agenten im Gespräch um kurze Antworten bitten", "Ask agents for short answers when we talk")}
          </Toggle>
        </Card>

        {/* Voice */}
        <Card className="space-y-3 p-4 text-[12.5px]">
          <SectionTitle right={<Button size="sm" onClick={() => speak(SAMPLE[lang], { name: activeLabel ?? t("Windows-Stimme", "Windows voice") })}><Play size={11} /> {t("Anhören", "Listen")}</Button>}>
            {t("Die Stimme der KI", "The AI's voice")}
          </SectionTitle>
          <div className="grid gap-1.5">
            <VoiceEngines tts={tts} active={active} busy={!!tts?.installing || !!progress} install={install} reload={reload} />
            {(() => {
              const v = tts?.voices.find((x) => x.id === active);
              if (!v?.styles?.length) return null;
              const STYLE_LABEL: Record<string, string> = en
                ? { auto: "Auto — whispers at night, friendly for good news", neutral: "Neutral", amused: "Friendly", cheerful: "Cheerful", whisper: "Whisper", surprised: "Surprised", sleepy: "Sleepy" }
                : { auto: "Automatisch – flüstert nachts, freundlich bei guten Nachrichten", neutral: "Neutral", amused: "Freundlich", cheerful: "Fröhlich", whisper: "Flüsternd", surprised: "Überrascht", sleepy: "Müde" };
              return (
                <label className="flex items-center gap-2 rounded border border-line px-2 py-1.5">
                  <span className="flex-1 text-[12px]">{t("Stimmung von", "Mood of")} {v.label}</span>
                  <Select
                    value={String(settings.ttsStyle ?? "auto")}
                    onChange={(e) => { put("ttsStyle", e.target.value); window.setTimeout(() => speak(SAMPLE[v.lang].split(". ")[0] + ".", { voice: v.id, name: v.label }), 50); }}
                    className="h-7 max-w-[300px] text-[11.5px]"
                  >
                    {["auto", "neutral", "amused", "cheerful", "whisper", "surprised", "sleepy"].filter((x) => x === "auto" || v.styles!.includes(x)).map((x) => <option key={x} value={x}>{STYLE_LABEL[x]}</option>)}
                  </Select>
                </label>
              );
            })()}
            {(() => {
              // An English voice (Amy) reads German with English sounds: German text goes to a German voice.
              const v = tts?.voices.find((x) => x.id === active);
              if (!v || v.lang === "de") return null;
              const german = (tts?.voices ?? []).filter((x) => x.lang === "de" && x.installed);
              const chosen = String(settings.ttsGermanVoice ?? "");
              const sample = () => window.setTimeout(() => speak(SAMPLE.de.split(". ").slice(0, 2).join(". ") + ".", { voice: v.id, name: v.label }), 50);
              return (
                <div className="space-y-2 rounded border border-line px-2 py-1.5">
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Deutsch spricht" hint={`${v.label} kann kein Deutsch: deutsche Sätze spricht eine deutsche Stimme, die ${v.label} nahekommt; Englisch bleibt bei ${v.label}.`}>
                      <Select
                        value={german.some((x) => x.id === chosen) ? chosen : ""}
                        onChange={(e) => {
                          put("ttsAutoLanguage", true);
                          put("ttsGermanVoice", e.target.value);
                          sample();
                        }}
                      >
                        <option value="">Automatisch (am nächsten an {v.label})</option>
                        {german.map((x) => <option key={x.id} value={x.id}>{x.label} — {en ? x.hint : catalogDe(x.hint)}</option>)}
                      </Select>
                    </Field>
                    <Field label={t("Ihre Tonhöhe", "Its pitch")}>
                      <Select value={String(settings.ttsGermanPitch ?? "auto")} onChange={(e) => { put("ttsGermanPitch", e.target.value === "auto" ? "auto" : Number(e.target.value)); sample(); }}>
                        <option value="auto">{t("Passend zu", "Matched to")} {v.label}</option>
                        {PITCHES.map(([label, p]) => <option key={p} value={p}>{en ? label : PITCH_DE[p] ?? label}</option>)}
                      </Select>
                    </Field>
                    {!german.length && <span className="col-span-2 text-[11px] text-warn">Noch keine deutsche Stimme – am natürlichsten klingt Supertonic (Stimmen-Engine oben), klein und schnell ist Kerstin (Piper).</span>}
                  </div>
                </div>
              );
            })()}
            {progress && (
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-muted">
                  <span>{t("Lade", "Downloading")} {progress.item} …</span>
                  <span className="tabular">{Math.round(progress.done / 1048576)} / {progress.total ? Math.round(progress.total / 1048576) : "?"} MB</span>
                </div>
                <Meter value={progress.total ? (progress.done / progress.total) * 100 : 5} tone="accent" />
              </div>
            )}
            <label className={cx("flex items-center gap-2 rounded border px-2 py-1.5", !active ? "border-accent bg-accent/5" : "border-line")}>
              <input type="radio" checked={!active} onChange={() => put("ttsEngine", "windows")} />
              <span className="flex-1">{t("Windows-Stimme", "Windows voice")} <span className="text-[11px] text-faint">{t("(älter, roboterhaft, immer da)", "(older, robotic, always available)")}</span></span>
              <Select value={(settings.ttsVoice as string) || ""} onChange={(e) => put("ttsVoice", e.target.value)} className="h-7 max-w-[210px] text-[11.5px]">
                <option value="">{t("Automatisch", "Automatic")}</option>
                {winVoices.map((v) => <option key={v.name} value={v.name}>{v.name}</option>)}
              </Select>
            </label>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Field label={t("Tempo", "Speed")}>
              <Select value={String(settings.ttsRate ?? 1.05)} onChange={(e) => put("ttsRate", Number(e.target.value))}>
                {[0.85, 1, 1.05, 1.15, 1.25, 1.4].map((r) => <option key={r} value={r}>{r}×</option>)}
              </Select>
            </Field>
            <Field label={t("Tonhöhe", "Pitch")}>
              <Select
                value={String(settings.ttsPitch ?? 1)}
                title={t("Höher oder tiefer, ohne das Tempo zu ändern (neuronale Stimmen)", "Higher or deeper without changing the speed (neural voices)")}
                onChange={(e) => { put("ttsPitch", Number(e.target.value)); window.setTimeout(() => speak(SAMPLE[lang].split(". ")[0] + ".", { name: t("Tonhöhe", "Pitch"), pitch: Number(e.target.value) }), 50); }}
              >
                {PITCHES.map(([label, v]) => <option key={v} value={v}>{en ? label : PITCH_DE[v] ?? label}</option>)}
              </Select>
            </Field>
            <Field label={t("Effekt", "Effect")}>
              <div className="flex gap-1">
                {FX.map(([id, enLabel, enHint, deLabel, deHint]) => { const label = en ? enLabel : deLabel; const hint = en ? enHint : deHint; return (
                  <button
                    key={id}
                    title={hint}
                    onClick={() => { put("ttsFx", id); window.setTimeout(() => speak(SAMPLE[lang].split(". ").slice(0, 2).join(". ") + ".", { fx: id, name: label }), 50); }}
                    className={cx("flex-1 rounded border px-2 py-1 text-[11.5px]", fx === id ? "border-accent bg-accent/10 text-fg" : "border-line text-muted hover:text-fg")}
                  >
                    {label}
                  </button>
                ); })}
              </div>
            </Field>
          </div>
        </Card>

        {/* Answers */}
        <Card className="space-y-3 p-4 text-[12.5px]">
          <SectionTitle>{t("Gesprochene Antworten", "Spoken answers")}</SectionTitle>
          <Toggle on={settings.voiceMuted === true} onChange={(v) => put("voiceMuted", v)} hint={muteTitle(settings.voiceMuted === true, en)}>
            {t("Stumm (nichts sprechen, alles als Text)", "Muted (speak nothing, everything as text)")}
          </Toggle>
          <Toggle on={settings.ttsEnabled !== false} onChange={(v) => put("ttsEnabled", v)} hint={t("Diktieren stoppt das Vorlesen sofort. Um eine Weile alles still zu haben: „sprich erstmal nicht“, „psst“ oder Strg+Umschalt+M – „sprich wieder“ holt die Stimme zurück.", "Dictating stops the reading at once. To silence everything for a while: „sprich erstmal nicht“, „psst“ or Ctrl+Shift+M — „sprich wieder“ brings the voice back.")}>
            {t("Antworten vorlesen", "Read answers aloud")}
          </Toggle>
          <Toggle on={settings.voiceBrief === true} onChange={(v) => put("voiceBrief", v)} hint={t("Gesprochene Antworten bleiben bei zwei Sätzen, und während es arbeitet, sagt es nur, was es tut – keine Füllsätze. Per Stimme: „sprich weniger“ / „nur das Wichtigste“ (zurück: „sag mir alles“).", "Spoken answers keep to two sentences, and while it works it only says what it is doing — no fillers. By voice: „sprich weniger“ / „nur das Wichtigste“ (back: „sag mir alles“).")}>
            {t("Kurz fassen", "Keep it short")}
          </Toggle>
          <Field
            label={`Wann spricht ${operator?.name ?? "das Cockpit"}?`}
            hint={
              speakWhen === "asked"
                ? "Antworten auf das, was du gesagt hast (Talk, Weckwort, Diktat). Braucht dich etwas – ein Agent fragt, ein Fehler, eine Frage wartet –, ein kurzer Satz, einmal. Alles andere bleibt stiller Text."
                : speakWhen === "important"
                  ? "Wie „Nur wenn ich frage“, dazu Ergebnisse der Agenten (fertig, Review, Crew) und „Als Nächstes“ in je einem Satz und das Willkommen-zurück-Briefing. Getippte Fragen bleiben still."
                  : "Alles wird vorgelesen: jede Antwort, auch auf Getipptes, und jede Meldung der Agenten."
            }
          >
            <Select value={speakWhen} onChange={(e) => put("voiceSpeakWhen", e.target.value)} disabled={settings.ttsEnabled === false}>
              <option value="asked">Nur wenn ich frage</option>
              <option value="important">Wichtiges auch melden</option>
              <option value="all">Alles vorlesen</option>
            </Select>
          </Field>
          <Toggle on={settings.voiceAnnounce === true} onChange={(v) => put("voiceAnnounce", v)} hint={t("Ein Klang plus ein kurzer gesprochener Satz: „Codex B ist fertig.“, „Claude A braucht dich.“", "A chime plus a short spoken line: “Codex B ist fertig.”, “Claude A braucht dich.”")}>
            {t("Die anderen Agenten ansagen, wenn sie fertig sind oder mich brauchen", "Announce the other agents when they finish or need me")}
          </Toggle>
        </Card>

        {/* Signals */}
        <Card className="space-y-3 p-4 text-[12.5px]">
          <SectionTitle>{t("Signale & Ansagen", "Signals & callouts")}</SectionTitle>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("Töne", "Sounds")}>
              <Select value={settings.voiceSounds === false ? "off" : (settings.voiceSoundStyle as string) || "scifi"} onChange={(e) => {
                if (e.target.value === "off") put("voiceSounds", false);
                else { put("voiceSounds", true); put("voiceSoundStyle", e.target.value); }
              }}>
                <option value="scifi">{t("Science-Fiction (Zirpen, Wusch, Klänge)", "Sci-fi (chirps, whoosh, chimes)")}</option>
                <option value="classic">{t("Klassische Pieptöne", "Classic beeps")}</option>
                <option value="off">{t("Aus", "Off")}</option>
              </Select>
            </Field>
            <Field label={t("Ansage-Stimme", "Callout voice")}>
              <Select value={calloutFx} onChange={(e) => { put("voiceCalloutFx", e.target.value); window.setTimeout(() => void callout(phrase("online"), true), 50); }}>
                <option value="robot">{t("Roboter", "Robot")}</option>
                <option value="jarvis">Jarvis</option>
                <option value="natural">{t("Natürlich", "Natural")}</option>
              </Select>
            </Field>
          </div>
          <div className="flex flex-wrap gap-1">
            {SOUNDS.map(([k, label, de]) => (
              <button key={k} onClick={() => playSfx(k)} className="inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-[11px] text-muted hover:border-accent/60 hover:text-fg">
                <Waves size={10} /> {en ? label : de}
              </button>
            ))}
          </div>
          <Toggle on={settings.voiceCallouts !== false} onChange={(v) => put("voiceCallouts", v)} hint={en ? <>Short spoken confirmations like “{phrase("sent")}”, “{phrase("standby")}”, “{phrase("muted")}”.</> : <>Kurze gesprochene Bestätigungen wie „{phrase("sent")}“, „{phrase("standby")}“, „{phrase("muted")}“.</>}>
            {t("Gesprochene Ansagen", "Spoken callouts")}
          </Toggle>
          <Button size="sm" onClick={() => void callout(phrase("online"), true)}><Sparkles size={11} /> {t("Ansage testen", "Test callout")}</Button>
        </Card>

        <DeptVoicesCard />
        <EdgeSoundCard />
        <LookCard />

        {/* Commands */}
        <Card className="space-y-2 p-4 text-[12.5px]">
          <SectionTitle>{t("Sag es", "Say it")}</SectionTitle>
          <p className="text-[11.5px] text-faint">{t("Kurze Sätze steuern das Cockpit direkt – sofort, ohne KI. Alles andere geht an den Agenten (oder deinen Operator).", "Short phrases steer the cockpit directly — instantly, no AI involved. Everything else goes to the agent (or your operator).")}</p>
          <div className="divide-y divide-line rounded border border-line">
            {COMMANDS.map(([say, does, doesDe]) => (
              <div key={say} className="flex items-center gap-3 px-2.5 py-1.5">
                <span className="w-[46%] shrink-0 font-medium">„{say}“</span>
                <span className="text-[11.5px] text-muted">{en ? does : doesDe}</span>
              </div>
            ))}
          </div>
          <Toggle on={settings.voiceCommands !== false} onChange={(v) => put("voiceCommands", v)}>{t("Gesprochene Befehle steuern das Cockpit", "Spoken commands steer the cockpit")}</Toggle>
        </Card>

        <VoiceLog />
      </div>

      <div className="px-5 pb-6">
        <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold tracking-wider text-muted uppercase"><Mic size={12} /> {t("Erkennung & Kürzel", "Recognition & shortcuts")}</div>
        <VoiceSettings />
      </div>
    </div>
  );
}

/** Hold, say the wake phrase with a command, release: shows whether it would wake and what it heard. */
function WakeTest() {
  const [state, setState] = useState<"idle" | "rec" | "busy">("idle");
  const [result, setResult] = useState<string | null>(null);
  const { t } = useT();
  const start = async () => {
    setResult(null);
    setState("rec");
    await api.wakeBusy(true).catch(() => {});
    await api.sttStart("__test__").catch((e) => { setState("idle"); setResult(String(e)); });
  };
  const stop = async () => {
    if (state !== "rec") return;
    setState("busy");
    try {
      const r = await api.sttStop();
      const cmd = r.text ? await api.wakeCheck(r.text, wakeWords()) : null;
      setResult(!r.text ? t("Nichts gehört", "Nothing heard") : cmd === null ? t(`✗ Würde nicht aufwachen – gehört: „${r.text}“`, `✗ Would not wake — heard “${r.text}”`) : `${t("✓ Wacht auf", "✓ Wakes it")}${cmd ? t(` – Befehl: „${cmd}“`, ` — command: “${cmd}”`) : t(" – und hört dann zu", " — and then listens")}`);
    } catch (e) {
      setResult(errMsg(e));
    } finally {
      setState("idle");
      await api.wakeBusy(false).catch(() => {});
    }
  };
  return (
    <div className="flex items-center gap-2">
      <Button size="sm" variant={state === "rec" ? "danger" : "default"} disabled={state === "busy"} onMouseDown={() => void start()} onMouseUp={() => void stop()} onMouseLeave={() => void stop()}>
        <Mic size={12} /> {state === "rec" ? t("Höre zu … loslassen", "Listening… release") : state === "busy" ? t("Prüfe …", "Checking…") : t("Halten und sagen", "Hold and say it")}
      </Button>
      {result && <span className={cx("text-[11.5px]", result.startsWith("✓") ? "text-ok" : "text-warn")}>{result}</span>}
    </div>
  );
}

function VoiceLog() {
  const events = useVoiceLog((s) => s.events);
  const { en, t } = useT();
  return (
    <Card className="space-y-2 p-4 text-[12.5px]">
      <SectionTitle>{t("Sprachprotokoll", "Voice log")}</SectionTitle>
      {events.length === 0 ? (
        <p className="text-[11.5px] text-faint">{t("Was du sagst und wohin es ging, erscheint hier.", "What you say and where it went shows up here.")}</p>
      ) : (
        <div className="max-h-[260px] space-y-1 overflow-auto">
          {events.map((e) => (
            <div key={e.ts + e.heard} className="flex items-start gap-2 rounded px-1.5 py-1 hover:bg-hover/50">
              <span className="w-14 shrink-0 text-[10.5px] text-faint">{en ? ago(e.ts) : agoDe(e.ts)}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate">“{e.heard}”</span>
                <span className="text-[11px] text-muted">→ {e.to} · {e.what}</span>
              </span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
