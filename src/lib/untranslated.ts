// Plan step 0.9 „Deutsch überall“: a search for text the user reads that is fixed in English — JSX
// text and the attributes they see (label, title, placeholder, hint) written as plain strings instead
// of going through the language (`t("…", "…")`, `en ? … : …`). german.test.ts (here and in Pro)
// lists the parts of the app that speak German; one after the other joins.

/** English words that give a fixed English text away (names of products and files do not count). */
export const ENGLISH = /\b(the|your|you|and|with|no|not|yet|new|open|save|cancel|delete|edit|upload|remove|listen|default|choose|same|role|goal|account|accounts|model|project|projects|session|sessions|autonomy|supervisor|character|colour|color|voice|create|talk|works?|ready|waiting|stuck|thinking|unnamed|home|folder|rounds|send|copy|report|asks?|asleep|message|running|settings|usage|history|security|search|show|hide|add|check|run|turn|key|link|install|log|logs|login|data|none|off|on|when|after|every|only)\b/i;

/** Cut the English branch of `en ? ( … ) : (` and `en ? <> … </> : <>` (meant to be English). */
function withoutEnglishBranches(source: string): string {
  let src = source;
  for (const [open, close] of [["en ? (", ") : ("], ["en ? <>", "</> : <>"]] as const) {
    for (let a = src.indexOf(open); a >= 0; a = src.indexOf(open, a + 1)) {
      const b = src.indexOf(close, a);
      if (b < 0) break;
      src = src.slice(0, a) + src.slice(b);
    }
  }
  return src;
}

/** Fixed English texts in a piece of TSX source: JSX text and the attributes the user reads. */
export function untranslated(source: string): string[] {
  const out: string[] = [];
  const src = withoutEnglishBranches(source);
  // JSX text between tags (not expressions); code lines start with an identifier or a bracket
  for (const m of src.matchAll(/>([^<>{}]*[A-Za-z][^<>{}]*)</g)) {
    const text = m[1].trim();
    if (!text || /[;=()]|=>|&&|\|\|/.test(text)) continue;
    // what stands in <code> is a command or a file name, not words
    if (src.slice(src.lastIndexOf("<", m.index), m.index).startsWith("<code")) continue;
    if (ENGLISH.test(text)) out.push(text);
  }
  for (const m of src.matchAll(/\b(label|title|placeholder|hint|aria-label)="([^"]*[A-Za-z][^"]*)"/g)) {
    if (ENGLISH.test(m[2])) out.push(`${m[1]}="${m[2]}"`);
  }
  return out;
}
