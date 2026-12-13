import {
  FROSTMAW_ANGRY_NOTE,
  FROSTMAW_ANSWERS,
  FROSTMAW_LOST_REPLY,
  FROSTMAW_START_REPLY,
  isClearMoment,
  type FrostmawAnswers,
  type WastelandEndMoment,
} from "@/game/raid/frostmawLines";
import type { FrostmawSaying } from "@/game/raid/frostmawVoice";
import { speakerDialogue } from "@/ui/inferno/DescentScreens";
import type { Popup } from "@/ui/Popup";
import { frostmawFace } from "./FrostmawSays";

/** Which of the two answers the player picked after a Wasteland battle. */
export type FrostmawAnswerPick = keyof FrostmawAnswers;

/**
 * Frostmaw's word after a Frozen Wasteland battle (owner, 12 Dec 2026: "after
 * a battle is completed just like moloch's lines in the descent yards"):
 * Moloch's Descent popup (`speakerDialogue`), with Frostmaw's face, name and
 * one or two lines. After a battle that cleared its yard, the player's two
 * answers under them (owner, 13 Dec 2026): the trash talk
 * ({@link FROSTMAW_ANSWERS}; the main button turned red, with a warning sign
 * and a glowing red edge), which makes the next Wasteland yard angry, and the
 * polite one, which changes nothing. After a loss, one OK: no answer, no
 * anger (owner, Patch 11.4 review). It opens over the attack's end panel once
 * the server has landed the attack (`attack/plugins/end.ts`), which reports
 * the pick.
 */
export const frostmawDialogue = (
  host: HTMLElement,
  saying: FrostmawSaying & { readonly moment: WastelandEndMoment },
  onAnswer: (pick: FrostmawAnswerPick) => void = () => {},
  onClose: () => void = () => {},
): Popup => {
  const moment = saying.moment;
  const reply = isClearMoment(moment)
    ? [
        {
          label: FROSTMAW_ANSWERS[moment].trash,
          icon: "warning" as const,
          className: "btn--primary frostmaw-answer frostmaw-answer--trash",
          onPick: () => onAnswer("trash"),
        },
        {
          label: FROSTMAW_ANSWERS[moment].polite,
          className: "btn--primary frostmaw-answer frostmaw-answer--polite",
          onPick: () => onAnswer("polite"),
        },
      ]
    : FROSTMAW_LOST_REPLY;
  return speakerDialogue(
    host,
    { name: saying.speaker, portrait: frostmawFace(saying.hidden), words: saying.lines, reply, className: "inferno-popup--frostmaw" },
    onClose,
  );
};

/**
 * Frostmaw's line as a Wasteland battle starts (owner, 13 Dec 2026), as
 * Moloch's taunt as a Descent yard opens: his face, "Welcome to my backyard",
 * and the player's one answer. On an angry yard (the player's trash talk
 * after their last battle) one more line says what it means.
 */
export const frostmawStartDialogue = (host: HTMLElement, saying: FrostmawSaying, angry: boolean, onClose: () => void = () => {}): Popup =>
  speakerDialogue(
    host,
    {
      name: saying.speaker,
      portrait: frostmawFace(saying.hidden),
      words: saying.lines,
      reply: FROSTMAW_START_REPLY,
      ...(angry && { note: FROSTMAW_ANGRY_NOTE }),
      className: `inferno-popup--frostmaw${angry ? " inferno-popup--frostmaw-angry" : ""}`,
    },
    onClose,
  );
