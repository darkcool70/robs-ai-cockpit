// Is what the microphone caught really a message? Pure (unit tested).
//
// Rob, 27.11.2026: room noise, the TV and Whisper's own inventions on silence ("Untertitel der
// Amara.org-Community", "Vielen Dank.", "der zieht die") each started an expensive model turn, and
// the assistant answered something odd. This runs last, right before a conversation sentence is
// sent: closing remarks, speech controls and commands have already had their say, so nothing they
// handle can be swallowed here. Conservative on purpose — a lost real answer is worse than one
// wasted turn, so single words are noise only when they are filler sounds.

export interface NoiseContext {
  /** Open voice conversation (a single dictation into a pane is never filtered by the caller). */
  inConversation?: boolean;
  /** Names the user calls the assistants by — a name in front of or after the text is not part of it. */
  names?: string[];
}

export interface NoiseVerdict {
  noise: boolean;
  why?: string;
}

/** Lower case, no punctuation or brackets, single spaces. */
function plain(text: string): string {
  return text
    .toLowerCase()
    .replace(/^\s*🎙\s*/u, "")
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stripNames(t: string, names: string[]): string {
  let out = t;
  for (const n of names.map(plain).filter(Boolean)) {
    if (out === n) return "";
    if (out.startsWith(`${n} `)) out = out.slice(n.length + 1);
    if (out.endsWith(` ${n}`)) out = out.slice(0, -n.length - 1);
  }
  return out;
}

// What Whisper writes for silence and noise (compared after `plain`). "danke" / "vielen dank" /
// "tschüss" / "thank you" are NOT here on purpose: in a conversation they are closing remarks
// (talkFlow) and end it quietly, which is harmless — but they must never be eaten as noise first.
const HALLUCINATIONS = new Set([
  "musik", "music", "applaus", "applause", "lachen", "laughter", "stille", "silence", "ruhe",
  "blank audio", "blankaudio", "no speech", "inaudible", "unverständlich", "geräusche", "noise",
  "danke fürs zuschauen", "vielen dank fürs zuschauen", "danke fürs zuhören", "vielen dank fürs zuhören",
  "bis zum nächsten mal", "bis zum nächsten video", "bis bald", "und tschüss",
  "thanks for watching", "thank you for watching", "thanks for listening", "thank you for listening", "see you next time", "see you in the next video",
  "you", "bye", "bye bye",
  "abonniert den kanal", "vergesst nicht zu abonnieren", "like and subscribe",
]);

// single sounds that are no answer to anything
const FILLERS = new Set([
  "hm", "hmm", "hmmm", "mm", "mmm", "mh", "mhm", "mhmm", "hmhm", "äh", "ähm", "äähm", "ähh", "öh", "öhm", "ööhm", "eh", "ehm", "uh", "uhm", "um", "umm", "ah", "ahm", "oh", "ohm", "pff", "tsk", "huh",
]);

// a sentence that stops on one of these was cut off ("der zieht die", "und dann mit")
const DANGLING = new Set(["der", "die", "das", "den", "dem", "des", "ein", "eine", "einen", "einem", "einer", "und", "oder", "aber", "mit", "zu", "von", "the", "a", "an", "and", "or", "to", "of", "with"]);

// imperatives that make a short utterance a command ("mach das zu" ends in "zu" and is complete)
const COMMAND_VERBS = new Set([
  "mach", "mache", "zeig", "zeige", "öffne", "schließ", "schließe", "schliess", "starte", "start", "stopp", "stoppe", "stop", "lies", "lese", "sag", "sage", "such", "suche", "geh", "gehe", "wechsel", "wechsle",
  "spiel", "spiele", "lösch", "lösche", "nimm", "gib", "schreib", "schreibe", "bring", "hol", "lass", "ruf", "find", "finde", "stell", "stelle", "setz", "setze", "leg", "lege", "schick", "schicke",
  "show", "open", "close", "make", "go", "read", "tell", "play", "delete", "send", "put", "set", "run", "give", "switch", "turn",
]);

/** Only punctuation or bracketed / starred stage directions: "[Musik]", "*Musik*", "(Applaus)", "♪". */
function bracketsOnly(raw: string): boolean {
  const t = raw.trim().replace(/^🎙\s*/u, "");
  return /^(?:[[(*♪♫]+[^\])*]*[\])*♪♫]+\s*)+$/u.test(t) || /^[♪♫\s]+$/u.test(t);
}

export function isNoise(text: string, ctx: NoiseContext = {}): NoiseVerdict {
  const raw = (text ?? "").trim();
  const t = plain(raw);
  if (!t) return { noise: true, why: raw ? "only punctuation" : "empty" };
  if (bracketsOnly(raw)) return { noise: true, why: "stage direction in brackets" };

  // Only the assistant's name is "listen" (handled by the caller), never noise.
  const body = stripNames(t, ctx.names ?? []);
  if (!body) return { noise: false };

  // Whisper's subtitle credits, however they are worded
  if (/^untertitel(?:ung)?\b/.test(body) || /\bamara org\b/.test(body) || /\buntertitel\b.*\b(?:zdf|ard|swr|orf|auftrag)\b/.test(body)) {
    return { noise: true, why: "subtitle credit (Whisper hallucination)" };
  }
  if (/^(?:subtitles?|captions?|transcribed)\b.*\b(?:by|amara|community)\b/.test(body)) return { noise: true, why: "subtitle credit (Whisper hallucination)" };
  if (HALLUCINATIONS.has(body)) return { noise: true, why: "Whisper hallucination" };
  // small variations: "Musik Musik" — a real sentence that merely contains such a phrase stays
  const words = body.split(" ");
  if (words.length <= 3 && words.every((w) => HALLUCINATIONS.has(w) && w === words[0])) return { noise: true, why: "Whisper hallucination" };

  if (words.every((w) => FILLERS.has(w))) return { noise: true, why: "filler sound" };

  // cut-off fragment: 2-3 words, ends on an article / preposition / conjunction, no command verb
  if (words.length >= 2 && words.length <= 3 && DANGLING.has(words[words.length - 1]) && !words.some((w) => COMMAND_VERBS.has(w))) {
    return { noise: true, why: "cut-off fragment" };
  }
  return { noise: false };
}
