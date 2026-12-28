import type { EntityManager } from "@mikro-orm/core";

import type { Save } from "../../database/models/save.model.js";
import { logger } from "../../utils/logger.js";
import { isAttackActive } from "../base/isAttackActive.js";
import type { FrostWindow } from "../events/eventSchedule/scheduleGame.js";
import {
  chainDone,
  chainInRun,
  frostChainDueCheck,
  isRaidStep,
  nextStepAt,
  sceneSeen,
  type FrostChainNotDue,
  type FrostChainRecord,
} from "./frostChain.js";
import { markFrostStep, readFrostChain } from "./frostChainStore.js";
import { frostWindowAt } from "./frostRaid.js";
import { openFrostChainRaid } from "./raidFlow.js";
import { readOpenRaid, type OpenRaid } from "./raidStore.js";

/**
 * Frostmaw's Christmas chain on the owner's build-mode load of their main
 * yard (owner, 8 Dec 2026; the rules are `frostChain.ts`'s): reads the chain
 * and, when its next step is due, plays it. Steps 1 and 2 (the storm, the
 * watcher) are written done at once and told to the yard; a raid step's raid
 * is opened in its warning and counts when it lands (`raidFlow.ts`).
 *
 * Runs before Moloch's emergence: a load that plays a step holds the
 * emergence back to a later load (owner: Frostmaw goes first).
 */

/** What the load hook found. */
export interface FrostChainOnLoad {
  readonly window: FrostWindow;
  /** The chain after this load (in the run on now). */
  readonly chain: FrostChainRecord;
  /** Step 1 or 2 played by this load: the storm, and at 2 the watcher. */
  readonly played: number | null;
  /** A raid step whose raid this load opened (3-5). */
  readonly raidStep: number | null;
  /** Why nothing played; null when a step did. */
  readonly notDue: FrostChainNotDue | "race" | "quiet" | "noRaid" | null;
}

/** The chain's own raid, if `open` is one: its step. */
const chainStepOf = (open: OpenRaid | null): number | null => {
  const step = Number((open?.plan as { chainStep?: unknown } | null | undefined)?.chainStep);
  return Number.isInteger(step) ? step : null;
};

/**
 * The load hook. Undefined while no Frostmaw run is on: the load answers
 * nothing of it, and nothing is read.
 *
 * @param save - The main yard, caught up by this load.
 * @param now - Unix seconds.
 * @param screen - Which screen's load it was: a map's plays nothing.
 * @param quiet - The test server's `QUIET_LOGIN`: nothing plays, as for Moloch.
 */
export const frostChainOnLoad = async (
  em: EntityManager,
  userid: number,
  save: Save,
  now: number,
  screen: "yard" | "map" | "unknown",
  quiet: boolean,
  window: FrostWindow | null = frostWindowAt(now)
): Promise<FrostChainOnLoad | undefined> => {
  if (!window) return undefined;
  const chain = chainInRun(await readFrostChain(em, userid), window);
  const answer = (notDue: FrostChainOnLoad["notDue"]): FrostChainOnLoad => ({
    window,
    chain,
    played: null,
    raidStep: null,
    notDue,
  });
  if (quiet) return answer("quiet");
  const open = await readOpenRaid(userid);
  const notDue = frostChainDueCheck({
    window,
    save,
    chain,
    now,
    screen,
    underAttack: isAttackActive(save),
    raidOpen: open !== null,
  });
  if (notDue !== null) {
    if (notDue === "damaged" || notDue === "protected") {
      logger.info("Frostmaw chain for userid {userid}: step {step} waits ({why})", {
        event: "frost-chain-wait",
        userid,
        step: chain.step + 1,
        why: notDue,
        openStep: chainStepOf(open) ?? undefined,
      });
    }
    return answer(notDue);
  }
  const step = chain.step + 1;
  if (isRaidStep(step)) {
    const raid = await openFrostChainRaid(em, userid, save, step, window.startsAt, now);
    if (!raid) return answer("noRaid");
    return { window, chain, played: null, raidStep: step, notDue: null };
  }
  if (!(await markFrostStep(em, userid, window.startsAt, step, now))) return answer("race");
  logger.info("Frostmaw chain for userid {userid}: step {step} played", { event: "frost-chain-step", userid, step, screen });
  return { window, chain: { ...chain, step, lastAt: now, seenStep: null }, played: step, raidStep: null, notDue: null };
};

/** The load answer's `frostchain`: what the yard draws for the chain. */
export interface FrostChainLoadState {
  /** The last step done in the run on now, 0-5. */
  readonly step: number;
  /** Step 1 or 2 played on this load: the storm (and at 2 the watcher) for this visit. */
  readonly played: number | null;
  /** The watcher's footprints lie at the yard's north edge (step 2 done, step 3 not yet). */
  readonly footprints: boolean;
  /** Unix seconds the next step may come; null once all five are done. For the logs and tests. */
  readonly nextAt: number | null;
  /**
   * The Frozen Rift is open at the yard's north edge (step 5 landed in this
   * run, won or lost; `wasteland/wasteland.ts` `riftOpen`): tapping it opens
   * the Wasteland's map. Gone when the run ends, as the whole answer is.
   */
  readonly rift: boolean;
  /**
   * The player has seen the scene of the step done now (1 or 2) on some
   * device (patch 11.1, `POST /bm/raid/frostchain/seen`): it does not come
   * back. False on the load that plays the step, and from step 3 on. True
   * for every scene once the chain has stopped for the run's last days.
   */
  readonly seen: boolean;
  /** The everyday Wasteland's (`wasteland/everyday/everydayOnLoad.ts`), not the event's: the player's alone, no friend's help. */
  readonly everyday?: true;
  /** Everyday only: the Throne fell and Krampus is the player's; the snowstorm that takes the portal plays on this visit. */
  readonly leaving?: true;
}

/** The answer from the hook's result. Pure. */
export const frostChainLoadState = (found: FrostChainOnLoad): FrostChainLoadState => ({
  step: found.chain.step,
  played: found.played,
  footprints: found.chain.step === 2 && found.notDue !== "closing",
  nextAt: nextStepAt(found.chain, found.window),
  rift: chainDone(found.chain),
  seen: found.notDue === "closing" || (found.played === null && sceneSeen(found.chain)),
});
