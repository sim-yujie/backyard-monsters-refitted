import type { WaveResult } from "@/api/waves";

/**
 * EVERY LINE BRUKKARG SAYS between his waves (owner, 24 Dec 2026, beta 13).
 * This file is the only place his words and the player's answers live: change
 * one here and every screen changes with it. When he speaks is decided by the
 * server (`services/events/waves/waveTalk.ts`): after waves 5, 10, 15 and 20
 * are beaten, and after a harder wave is lost. The trash talk makes the waves
 * until his next talk harder and pays nothing extra, so no line may promise a
 * reward.
 */

/** What he says, and the player's two answers: `trash` for harder waves, `polite` for normal ones. */
export interface BrukkargTalk {
  readonly line: string;
  readonly trash: string;
  readonly polite: string;
}

/** After a beaten wave, by its number. His catapult really does join from wave 11. */
export const BRUKKARG_BEATEN: Readonly<Record<number, BrukkargTalk>> = {
  5: { line: "Five waves? That was my warm-up.", trash: "Send the real ones!", polite: "Good warm-up." },
  10: { line: "Still standing? Fine. I'm getting my catapult.", trash: "You'll miss!", polite: "Uh oh." },
  15: { line: "My swamp has swallowed bigger yards than yours.", trash: "Your swamp stinks!", polite: "Nice swamp." },
  20: { line: "Playtime is over. Here come my best.", trash: "Is that all?", polite: "I'm ready." },
};

/** After a harder wave is lost: keep the harder waves (`trash`), or back to normal (`polite`). */
export const BRUKKARG_LOST_HARDER: BrukkargTalk = {
  line: "All that talk, and look at your yard!",
  trash: "Bring it on!",
  polite: "Go easy on me",
};

/** On a lost normal wave's result, over its usual Retry. */
export const BRUKKARG_LOST = "Squashed! Want another go?";

/** After the last wave: his goodbye, one button. */
export const BRUKKARG_GOODBYE = { line: "All of them? You'd make a fine swamp monster.", reply: "Good fight, Brukkarg." } as const;

/** Kept on one line: a phone broke it after "No". */
const NO_PRIZE = "No\u00a0extra\u00a0prize.";
/** Under his words: what the red answer does. */
export const beatenNote = (wave: number): string => `Trash talk: waves ${wave + 1} to ${wave + TALK_EVERY} get harder. ${NO_PRIZE}`;
export const lostNote = (wave: number): string => `“Bring it on!”: ${lower(harderUntil(wave))}. ${NO_PRIZE}`;
const lower = (words: string): string => words.charAt(0).toLowerCase() + words.slice(1);

/** He talks after every this many waves. */
export const TALK_EVERY = 5;

/** The mark where the next wave is offered while the waves are harder. */
export const HARDER_MARK = "Harder";
/** The same with its end: "Harder until wave 10". */
export const harderUntil = (next: number): string => `Harder until wave ${Math.ceil(next / TALK_EVERY) * TALK_EVERY}`;

/** The answer did not reach the server. */
export const ANSWER_FAILED = "Brukkarg did not hear you. The waves stay normal.";

export const BRUKKARG_EVENT = "brukwar";

/** The talk that waits for an answer after this wave, or null. */
export const talkOf = (wave: Pick<WaveResult, "event" | "wave" | "talk">): (BrukkargTalk & { readonly note: string }) | null => {
  if (wave.event !== BRUKKARG_EVENT || !wave.talk) return null;
  if (wave.talk === "lost") return { ...BRUKKARG_LOST_HARDER, note: lostNote(wave.wave) };
  const talk = BRUKKARG_BEATEN[wave.wave];
  return talk ? { ...talk, note: beatenNote(wave.wave) } : null;
};

/** The last wave is beaten: he says goodbye. */
export const saysGoodbye = (wave: Pick<WaveResult, "event" | "beaten" | "wave" | "waves">): boolean =>
  wave.event === BRUKKARG_EVENT && wave.beaten && wave.wave === wave.waves;

/** A normal wave is lost: he gloats on its result. After a lost harder one he has already spoken. */
export const gloats = (wave: Pick<WaveResult, "event" | "beaten" | "talk">): boolean =>
  wave.event === BRUKKARG_EVENT && !wave.beaten && wave.talk !== "lost";
