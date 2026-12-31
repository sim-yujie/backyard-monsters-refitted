import type { EntityManager } from "@mikro-orm/core";

import type { Save } from "../../../database/models/save.model.js";
import { logger } from "../../../utils/logger.js";
import { isAttackActive } from "../../base/isAttackActive.js";
import { frostChainDueCheck, isRaidStep, type FrostChainNotDue } from "../../raids/frostChain.js";
import { frostChainLoadState, type FrostChainLoadState, type FrostChainOnLoad } from "../../raids/frostChainOnLoad.js";
import { openFrostChainRaid } from "../../raids/raidFlow.js";
import { readOpenRaid } from "../../raids/raidStore.js";
import {
  everydayChain,
  everydayChainWindow,
  everydayLeaving,
  eventStepsCount,
} from "./everyday.js";
import { everydayPlaying } from "./everydayPlaying.js";
import { markEverydayStep, readEveryday, takeOverEventSteps } from "./everydayStore.js";

/**
 * The everyday Frozen Wasteland on the owner's build-mode load of their main
 * yard, as Moloch's emergence plays (`inferno/emergenceOnLoad.ts`): no timer
 * and no polling. A finished Town Hall 7 with the switch on plays Frostmaw's
 * next step when it is due, by the event chain's own rules but for its level
 * gate. Nothing while a real Frostmaw run is on: the event goes first, and
 * this waits as it stands.
 */

export interface EverydayOnLoad extends FrostChainOnLoad {
  /** The storm that takes the portal plays on this visit ({@link everydayLeaving}). */
  readonly leaving: boolean;
}

/** The load hook; undefined when the load says nothing of it. The arguments are `frostChainOnLoad`'s. */
export const everydayOnLoad = async (
  em: EntityManager,
  userid: number,
  save: Save,
  now: number,
  screen: "yard" | "map" | "unknown",
  quiet: boolean
): Promise<EverydayOnLoad | undefined> => {
  let player = await everydayPlaying(em, userid, save, now);
  if (!player) return undefined;
  if (!quiet && screen !== "map" && eventStepsCount(player)) {
    await takeOverEventSteps(em, userid, player.past, now);
    player = await readEveryday(em, userid);
    logger.info("Everyday Wasteland for userid {userid}: {step} steps taken over from the event", {
      event: "everyday-wasteland-takeover",
      userid,
      step: player.record.step,
    });
  }
  const window = everydayChainWindow();
  const chain = everydayChain(player.record);
  const answer = (notDue: FrostChainOnLoad["notDue"]): EverydayOnLoad => ({
    window,
    chain,
    played: null,
    raidStep: null,
    notDue,
    leaving: !quiet && everydayLeaving(player.record),
  });
  if (quiet) return answer("quiet");
  const notDue: FrostChainNotDue | null = frostChainDueCheck({
    window,
    save,
    chain,
    now,
    screen,
    underAttack: isAttackActive(save),
    raidOpen: (await readOpenRaid(userid)) !== null,
    mayStart: true,
  });
  if (notDue !== null) return answer(notDue);
  const step = chain.step + 1;
  if (isRaidStep(step)) {
    const raid = await openFrostChainRaid(em, userid, save, step, window.startsAt, now);
    return raid ? { ...answer(null), raidStep: step } : answer("noRaid");
  }
  if (!(await markEverydayStep(em, userid, step, now))) return answer("race");
  logger.info("Everyday Wasteland for userid {userid}: step {step} played", { event: "everyday-wasteland-step", userid, step, screen });
  return { ...answer(null), chain: { ...chain, step, lastAt: now, seenStep: null }, played: step };
};

/** The load answer's `frostchain` for it: the event's, marked `everyday`. */
export const everydayLoadState = (found: EverydayOnLoad): FrostChainLoadState => ({
  ...frostChainLoadState(found),
  everyday: true,
  ...(found.leaving && { leaving: true as const }),
});
