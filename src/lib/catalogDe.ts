// Plan step 0.9: the voice and recognition catalogues come from the backend in English
// (src-tauri/src/tts.rs, stt.rs). Their labels and hints in German, for the rooms that speak German.

const EXACT: Record<string, string> = {
  "Base (fastest)": "Base (am schnellsten)",
  "Small (recommended)": "Small (empfohlen)",
  "Large v3 turbo (best, slow on CPU)": "Large v3 turbo (am besten, langsam auf der CPU)",
  "~60 MB · well under 1 s per command · occasional mistakes": "~60 MB · deutlich unter 1 s pro Befehl · ab und zu Fehler",
  "~190 MB · about 1 s per command · good with technical terms": "~190 MB · etwa 1 s pro Befehl · gut mit Fachbegriffen",
  "~550 MB · several seconds per command without a GPU": "~550 MB · mehrere Sekunden pro Befehl ohne Grafikkarte",
};

/** Words of the voice hints ("German · male · natural, calm and even (~117 Hz)"), longest first. */
const WORDS: [RegExp, string][] = [
  [/\bAmerican English\b/g, "Amerikanisches Englisch"],
  [/\bBritish English\b/g, "Britisches Englisch"],
  [/\bGerman\b(?! woman| voice)/g, "Deutsch"],
  [/\bthe clearest German woman\b/g, "die klarste deutsche Frauenstimme"],
  [/\bthe most natural German voice\b/g, "die natürlichste deutsche Stimme"],
  [/\bhigh quality\b/g, "hohe Qualität"],
  [/\blighter and bright\b/g, "eher hell und strahlend"],
  [/\bthe butler\b/g, "der Butler"],
  [/\bwith moods\b/g, "mit Stimmungen"],
  [/\bfemale\b/g, "weiblich"],
  [/\bmale\b/g, "männlich"],
  [/\bnatural\b/g, "natürlich"],
  [/\ba little muffled\b/g, "etwas dumpf"],
  [/\ba little breathy\b/g, "etwas hauchig"],
  [/\bsmall\b/g, "klein"],
  [/\bfriendly\b/g, "freundlich"],
  [/\bwhispering\b/g, "flüsternd"],
  [/\bsurprised\b/g, "überrascht"],
  [/\bunhurried\b/g, "gemächlich"],
  [/\blively\b/g, "lebhaft"],
  [/\bbrisk\b/g, "zügig"],
  [/\beven\b/g, "gleichmäßig"],
  [/\blighter\b/g, "heller"],
  [/\bbright\b/g, "hell"],
  [/\bclear\b/g, "klar"],
  [/\bcalm\b/g, "ruhig"],
  [/\bwarm\b/g, "warm"],
  [/\bdeep\b/g, "tief"],
  [/\bhigh\b/g, "hoch"],
  [/\blow\b/g, "tief"],
  [/\band\b/g, "und"],
];

/** A label or hint of the voice / recognition catalogue in German (unknown words stay). */
export function catalogDe(text: string): string {
  if (EXACT[text]) return EXACT[text];
  let out = text;
  for (const [re, de] of WORDS) out = out.replace(re, de);
  return out;
}
