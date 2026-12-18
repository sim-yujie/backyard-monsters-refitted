import type { User } from "../../database/models/user.model.js";
import { RESOURCE_KEYS, type ResourceAmounts } from "../../game-rules/combat/index.js";
import { logger } from "../../utils/logger.js";
import { logReport } from "./reportManager.js";

/**
 * Two cheat signals that used to reach only the server log, now also entries
 * on the dashboard's Flagged list (owner, desk card flag-review1, 17 Dec
 * 2026): a hand-made yard save the server refused (`ownerSave.ts`,
 * `owner-save-refused`) and an attack save that claimed more loot than the
 * server allows (`baseSave.ts`, `attack-loot-capped`).
 *
 * Each message ends with the same yard tag a fight entry carries ("[save
 * 1200]"), so the Flagged list (`admin/flaggedPlayers.ts`, which reads these
 * messages back) can name the yard and fold an entry with a fight entry on
 * the same yard minutes apart. Writing the entry can never be why a save
 * fails: a database problem is logged and swallowed, as `saveBattle.ts` does.
 */

const tagOf = (basesaveid: number | undefined): string => (basesaveid !== undefined ? ` [save ${basesaveid}]` : "");

/** "YARD SAVE REFUSED: a hand-made save of main base 1234 [save 9]". */
export const yardSaveMessage = (type: string, baseid: string, basesaveid?: number): string =>
  `YARD SAVE REFUSED: a hand-made save of ${type} base ${baseid}${tagOf(basesaveid)}`;

/**
 * "ATTACK LOOT CAPPED: base 1234, claimed r1 5000 of 3000, r4 20 of 0
 * (replay) [save 9]": each resource the save asked more of than it was
 * credited, as asked "of" credited, and how the cap was reached. Null when
 * nothing was asked over the credit (a line the log keeps for its basis
 * alone is not a claim over the limit).
 */
export const cappedLootMessage = (
  baseid: string,
  asked: ResourceAmounts,
  credited: ResourceAmounts,
  basis: string,
  basesaveid?: number
): string | null => {
  const over = RESOURCE_KEYS.filter((key) => asked[key] > credited[key]).map(
    (key) => `${key} ${asked[key]} of ${credited[key]}`
  );
  if (over.length === 0) return null;
  return `ATTACK LOOT CAPPED: base ${baseid}, claimed ${over.join(", ")} (${basis})${tagOf(basesaveid)}`;
};

/** Writes one Flagged entry for the player; never throws. */
export const reportFlag = async (user: User, message: string): Promise<void> => {
  try {
    await logReport(user, message);
  } catch (err) {
    logger.error("Could not write the Flagged entry for userid {userid}: {error}", {
      userid: user.userid,
      error: err,
    });
  }
};
