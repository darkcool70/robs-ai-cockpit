import { describe, expect, it } from "vitest";
import { isNoise } from "./noise";
import { closingRemark } from "./talkFlow";

const names = ["Jana", "Atlas"];
const noise = (t: string) => isNoise(t, { inConversation: true, names }).noise;

describe("noise the microphone caught", () => {
  it("real examples from the owner's sessions", () => {
    for (const t of ["der zieht die", "Der zieht die.", "Hmm.", "Hm", "Ähm...", "mhm"]) expect(noise(t), t).toBe(true);
  });

  it("empty and punctuation only", () => {
    for (const t of ["", "   ", "...", "…", "?!", "- -", "()"]) expect(noise(t), t).toBe(true);
  });

  it("Whisper hallucinations, German", () => {
    for (const t of [
      "Untertitel der Amara.org-Community", "Untertitel im Auftrag des ZDF", "Untertitel im Auftrag des ZDF, 2020", "Untertitelung des ZDF",
      "Danke fürs Zuschauen.", "Danke fürs Zuschauen!", "Vielen Dank fürs Zuschauen.", "Bis zum nächsten Mal.", "Musik", "Musik.", "[Musik]", "*Musik*", "(Applaus)", "[Applaus]", "♪", "♪♪", "Musik Musik",
    ]) expect(noise(t), t).toBe(true);
  });

  it("Whisper hallucinations, English", () => {
    for (const t of ["Thanks for watching!", "you", "You.", "Bye.", "[BLANK_AUDIO]", "(silence)", "[silence]", "Thank you for watching."]) expect(noise(t), t).toBe(true);
  });

  it("a name in front of or after the noise does not rescue it", () => {
    expect(noise("Jana, hmm")).toBe(true);
    expect(noise("Jana der zieht die")).toBe(true);
  });

  it("cut-off fragments end on article / preposition / conjunction", () => {
    for (const t of ["und dann mit", "ich hab die", "das ist ein", "the cat and", "wir müssen zu"]) expect(noise(t), t).toBe(true);
  });

  it("gives a reason", () => {
    expect(isNoise("Hmm.").why).toBe("filler sound");
    expect(isNoise("").why).toBe("empty");
  });
});

describe("real answers and commands pass through", () => {
  it("short answers", () => {
    for (const t of ["Ja.", "Ja?", "Nein.", "Okay.", "Ok", "Weiter.", "Stopp.", "Codex.", "Codex", "Atlas", "Jana", "Passt so.", "Danke, das war's.", "Yes", "No.", "Go on."]) expect(noise(t), t).toBe(false);
  });

  it("commands and requests", () => {
    for (const t of ["Mach die Karte kleiner.", "Zeig alles.", "Mach das zu", "Zeig mir die", "Öffne den Ordner", "Fenster drei stopp", "Zeig die Übersicht", "Was ist mit dem Build?", "Hast du das gesehen", "Sag mir den Status", "Close the window"]) expect(noise(t), t).toBe(false);
  });

  it("a longer sentence is never judged by its last word", () => {
    expect(noise("Ich möchte dass du die Datei mit dem")).toBe(false);
    expect(noise("Wie läuft der Test von gestern und")).toBe(false);
  });

  it("a real sentence that merely contains a hallucination phrase stays", () => {
    expect(noise("Ja, bis zum nächsten Mal dann")).toBe(false);
    expect(noise("Danke, bis zum nächsten Mal")).toBe(false);
  });

  it("thanks and goodbye are closing remarks, not noise", () => {
    for (const t of ["Danke.", "Vielen Dank.", "Danke dir", "Thank you.", "Tschüss.", "Fertig.", "Das war's."]) {
      expect(noise(t), t).toBe(false);
      expect(closingRemark(t, names), t).toBe(true);
    }
  });

  it("nothing the speech controls, pause / resume or closing remarks handle is noise", () => {
    for (const t of ["sei still", "sprich wieder", "stopp", "weiter", "warte", "moment", "pause", "ne, das passt so", "nein", "ja", "gut", "fertig", "alles klar", "mach weiter", "halt", "wait", "hold on"]) expect(noise(t), t).toBe(false);
  });
});
