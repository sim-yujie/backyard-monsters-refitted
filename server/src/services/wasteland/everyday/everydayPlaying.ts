import type { EntityManager } from "@mikro-orm/core";

import { chainDone, type FrostChainSave } from "../../raids/frostChain.js";
import { frostWindowAt } from "../../raids/frostRaid.js";
import { everydayOver, everydayReached, type EverydayPlayer } from "./everyday.js";
import { readEveryday } from "./everydayStore.js";
import { everydayOn } from "./everydaySwitch.js";

/** The player's everyday Wasteland, or null while it is not theirs: switched off, a real run on, the yard not there yet, or over. */
export const everydayPlaying = async (
  em: EntityManager,
  userid: number,
  save: FrostChainSave,
  now: number
): Promise<EverydayPlayer | null> => {
  if (frostWindowAt(now) || !everydayReached(save) || !(await everydayOn(em))) return null;
  const player = await readEveryday(em, userid);
  return everydayOver(player) ? null : player;
};

/**
 * Whether its five steps hold the player's wild monster raids back now, as
 * the event's chain and Moloch's emergence do.
 *
 * @param save - The main yard: `type`, `mapversion`, `tutorialstage`, `onboarding`, `thlevel`.
 */
export const everydayHoldsRaids = async (em: EntityManager, userid: number, save: FrostChainSave, now: number): Promise<boolean> => {
  const player = await everydayPlaying(em, userid, save, now);
  if (!player) return false;
  return !chainDone({ step: Math.max(player.record.step, player.past.step) });
};
