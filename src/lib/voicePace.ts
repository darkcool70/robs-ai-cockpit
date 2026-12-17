/** The five pause settings of the voice as one choice (AL.7): calm, normal, fast. "Only type,
 *  I press Enter" (voiceAutoSend false) is left as it is. */
export type Pace = "calm" | "normal" | "fast";

export const PACES: Record<Pace, Record<string, number>> = {
  calm: { voiceSendDelayMs: 2000, voiceSilenceMs: 2000, voiceTalkSilenceMs: 1200, voiceStandbyMs: 12000, voiceFollowUpMs: 10000 },
  normal: { voiceSendDelayMs: 1200, voiceSilenceMs: 1500, voiceTalkSilenceMs: 900, voiceStandbyMs: 8000, voiceFollowUpMs: 5000 },
  fast: { voiceSendDelayMs: 800, voiceSilenceMs: 1200, voiceTalkSilenceMs: 750, voiceStandbyMs: 5000, voiceFollowUpMs: 3000 },
};

/** Which preset the settings are (unset values count as their default = normal), or null when
 *  someone tuned them by hand. */
export function paceOf(settings: Record<string, unknown>): Pace | null {
  for (const p of ["normal", "calm", "fast"] as Pace[]) {
    if (Object.entries(PACES[p]).every(([k, v]) => Number(settings[k] ?? PACES.normal[k]) === v)) return p;
  }
  return null;
}
