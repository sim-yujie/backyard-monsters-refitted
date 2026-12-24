import { answerWaveTalk, type WaveAnswer, type WaveResult } from "@/api/waves";
import { brukkargPicture } from "@/game/maproom/tribeAvatars";
import { ANSWER_FAILED, BRUKKARG_GOODBYE, saysGoodbye, talkOf } from "@/game/waves/brukkargLines";
import { noteWaveStatus } from "@/game/waves/waveFeed";
import { talkAnswers } from "@/ui/frostmaw/frostmawDialogue";
import { speakerDialogue } from "@/ui/inferno/DescentScreens";

/**
 * Brukkarg's talk after a wave (owner, 24 Dec 2026), in the speaker popup
 * Moloch and Frostmaw talk in. It comes BEFORE the wave's result: the result's
 * buttons (View yards, Start wave, Retry) all lead away, so it stays the last
 * window, and it can already say whether the next wave is harder.
 *
 * The page only reports the answer; the server decides. Closed without one,
 * nothing is sent and the waves are normal.
 */
export interface BrukkargTalkDeps {
  readonly answer?: typeof answerWaveTalk;
  /** Says a failed send on the yard. */
  readonly notice?: ((message: string) => void) | undefined;
}

const CLASS = "inferno-popup--brukkarg";
const NAME = "Brukkarg";

/** Shows what he has to say after `wave`, if anything; resolves, once it is closed, with whether the next wave is harder. */
export const brukkargTalks = async (host: HTMLElement, wave: WaveResult, deps: BrukkargTalkDeps = {}): Promise<boolean> => {
  const harder = wave.nextHarder === true;
  if (saysGoodbye(wave)) {
    await new Promise<void>((resolve) => {
      speakerDialogue(host, { name: NAME, portrait: brukkargPicture(), words: [BRUKKARG_GOODBYE.line], reply: BRUKKARG_GOODBYE.reply, className: CLASS }, resolve);
    });
    return harder;
  }
  const talk = talkOf(wave);
  if (!talk) return harder;
  let pick: WaveAnswer | null = null;
  await new Promise<void>((resolve) => {
    speakerDialogue(
      host,
      {
        name: NAME,
        portrait: brukkargPicture(),
        words: [talk.line],
        note: talk.note,
        reply: talkAnswers(talk, (answer) => (pick = answer)),
        className: CLASS,
      },
      resolve,
    );
  });
  if (pick === null) return harder;
  try {
    // Waited for: the next wave must not start before the server has the answer.
    const answered = await (deps.answer ?? answerWaveTalk)(wave.run, wave.wave, pick);
    noteWaveStatus(answered.wave);
    return answered.wave.harder === true;
  } catch (err) {
    console.warn("Brukkarg's answer was not sent", err);
    if (pick === "trash") deps.notice?.(ANSWER_FAILED);
    return harder;
  }
};
