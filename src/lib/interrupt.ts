// Interrupting by word (plan SF.6): something loud while it speaks stops it at once – but only words
// keep it stopped. A cough, a door, the film next door or its own voice from the speakers: it goes on
// from the sentence it was in. Pure (unit tested).

const words = (s: string) => s.toLowerCase().replace(/\[\[[^\]]*\]\]/g, " ").split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Did the microphone catch what the cockpit itself was just saying? Three words and more, nearly all of them, in order. */
export function isEcho(heard: string, said: string): boolean {
  const a = words(heard), b = words(said);
  if (a.length < 3 || !b.length) return false;
  let row = new Array<number>(b.length + 1).fill(0);
  for (const w of a) {
    const next = [0];
    for (let j = 1; j <= b.length; j++) next.push(w === b[j - 1] ? row[j - 1] + 1 : Math.max(row[j], next[j - 1]));
    row = next;
  }
  return row[b.length] / a.length >= 0.8;
}

/** What to do with what was heard after an interruption: words count, everything else was none. */
export function afterInterruption(heard: string, noise: boolean, said: string): "words" | "goOn" {
  return !heard.trim() || noise || isEcho(heard, said) ? "goOn" : "words";
}

/** After this many false alarms in one answer it reads on without listening: a film would stop it again and again. */
export const FALSE_ALARMS = 2;
/** How long it waits for more words after it stopped (ms); a short „Stopp“ is over by then. */
export const MORE_MS = 1200;
