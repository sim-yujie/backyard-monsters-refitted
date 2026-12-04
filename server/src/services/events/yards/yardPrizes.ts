import type { EntityManager } from "@mikro-orm/core";

import type { YardEventDefinition, YardPrize } from "../../../game-data/events/yardEvents.js";
import type { JsonObject } from "../../../types/JsonObject.js";
import { coinStore } from "../eventCoins.js";
import { recordClear } from "../eventClears.js";
import { storedCount } from "../../yard/decor.js";
import { markPrizePaid } from "./yardStore.js";

/**
 * Paying a Brukkarg event's prizes (beta 10, bruk-port; the numbers are in
 * `game-data/events/yardEvents.ts`): each prize once per run, when the
 * player's count of yards beaten reaches it, inside the landing that beat the
 * yard. Glimmers go to the event coin balance (`eventCoins.ts`, award key
 * `yards:<run>:<count>` so a repeat pays nothing); a decoration into the
 * yard's storage; a clear (Brukkarg War's 5th yard, owner 30 Nov 2026) into
 * `bym.event_clear`, its prize waiting for the player's pick
 * (`eventClears.ts`): `markPrizePaid` is its first guard, the clear's own key
 * its second.
 */

/** What a landing paid, for the answer and the client's prize pop-up. */
export interface PaidPrize {
  readonly yards: number;
  readonly glimmers?: number;
  readonly decoration?: number;
  /** The run is cleared: a prize to pick waits (Events, the pick pop-up). */
  readonly clear?: true;
}

/** The yard save slices a prize changes. */
export interface PrizeSave {
  researchdata?: JsonObject | null;
}

/** The prizes due at `beaten` yards (every prize at or below it). */
export const prizesDue = (event: YardEventDefinition, beaten: number): YardPrize[] =>
  event.prizes.filter((prize) => prize.yards <= beaten);

/** The most yards an event's prizes count to: its last prize's, or its clear's. */
export const prizeYards = (event: YardEventDefinition): number =>
  event.prizes.reduce((top, prize) => Math.max(top, prize.yards), 0);

/**
 * Pays every prize due at `beaten` that is not paid yet for this run. The
 * caller holds the landing's transaction (`em`), after the main yard's row
 * lock, and writes `save` with it.
 */
export const payYardPrizes = async (
  em: EntityManager,
  userid: number,
  runId: string,
  event: YardEventDefinition,
  beaten: number,
  save: PrizeSave,
  now: number
): Promise<PaidPrize[]> => {
  const paid: PaidPrize[] = [];
  for (const prize of prizesDue(event, beaten)) {
    if (!(await markPrizePaid(em, userid, runId, prize.yards))) continue;
    if (prize.glimmers && prize.glimmers > 0) {
      await coinStore().grant(em, userid, prize.glimmers, `yards-${event.key}`, `yards:${runId}:${prize.yards}`);
    }
    if (prize.decoration) {
      const researchdata = { ...(save.researchdata ?? {}) };
      researchdata[`b${prize.decoration}`] = storedCount(researchdata, prize.decoration) + 1;
      save.researchdata = researchdata;
    }
    const cleared = prize.clear === true && (await recordClear(em, userid, runId, event.key, now));
    paid.push({
      yards: prize.yards,
      ...(prize.glimmers ? { glimmers: prize.glimmers } : {}),
      ...(prize.decoration ? { decoration: prize.decoration } : {}),
      ...(cleared ? { clear: true as const } : {}),
    });
  }
  return paid;
};
