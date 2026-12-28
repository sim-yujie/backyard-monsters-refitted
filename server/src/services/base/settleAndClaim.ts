import type { AttackDetails } from "../../controllers/base/load/modes/baseModeAttack.js";
import { catchUpLockedRow, settleLockedOutpost } from "../../controllers/yard/yardAction.js";
import type { Save } from "../../database/models/save.model.js";
import { BaseType } from "../../enums/Base.js";
import { baseUnderAttackErr } from "../../errors/errors.js";
import { postgres } from "../../server.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { builtEvents } from "../achievements/record.js";
import { recordAchievements } from "../achievements/record.js";
import { countAfterCommit } from "../alliance/allianceProgress.js";
import { tellFinished } from "../notifications/notifications.js";
import { raidFighting } from "../raids/raidLock.js";
import { landsOnClock } from "../yard/landOnClock.js";
import type { CompletedJob } from "../yard/catchUp.js";
import { isAttackActive } from "./isAttackActive.js";
import { lockYards, yardIdOf } from "./lockYards.js";

/**
 * How an attack takes a player's yard with `YARD_CLOCK_ATTACKS` on
 * (`docs/design/yard-clock.md` §4): brought up to this second, paid for, and
 * marked as under attack in one transaction, on the locked row.
 *
 * - **Nothing fits in between.** The yard the attacker is served, the one the
 *   landing starts from and the one marked are the same write. The owner's
 *   next action waits for the lock and then finds the yard under attack.
 * - **The row remembers it.** The attack's own entry in `attacks` carries
 *   `asof`, the second the yard was settled at. That entry, not the switch,
 *   says how the attack lands (`landOnClock.ts`), so turning the switch
 *   during a battle changes nothing for it.
 */

/** The rows {@link settleAndClaim} locks: the yard, and its owner's main yard, which is paid. */
export interface ClaimedYards {
  yardId: number;
  ownerMainId: number;
}

/** The rows to lock if this attack settles the yard it takes, or null for the old way (a camp, or an outpost nobody can be paid for). */
export const claimsOnClock = async (yard: Save): Promise<ClaimedYards | null> => {
  if (!landsOnClock(yard)) return null;
  const yardId = yard.basesaveid;
  if (yard.type === BaseType.MAIN) return { yardId, ownerMainId: yardId };
  const ownerMainId = await yardIdOf(postgres.em, { saveuserid: yard.saveuserid, type: BaseType.MAIN });
  return ownerMainId === null ? null : { yardId, ownerMainId };
};

/**
 * @param read - The yard as the attack load checked it: its owner and `attackid`.
 * @param attackid - The new attack's id (`mintAttackId`).
 * @param details - The attack's entry, its start and `asof` left to this.
 * @returns The yard as marked, caught up; the same entity where the request already held it.
 * @throws {ClientSafeError} `baseUnderAttackErr` when the yard was taken, attacked or protected since it was read.
 */
export const settleAndClaim = async (
  { yardId, ownerMainId }: ClaimedYards,
  read: { saveuserid: number; attackid: number },
  attackid: number,
  details: Omit<AttackDetails, "starttime">
): Promise<Save> =>
  countAfterCommit(() =>
    postgres.em.transactional(async (tx) => {
      const locked = await lockYards(tx, [yardId, ownerMainId]);
      const yard = locked.get(yardId);
      const main = locked.get(ownerMainId);
      const now = getCurrentDateTime();
      if (
        !yard ||
        !main ||
        yard.saveuserid !== read.saveuserid ||
        main.saveuserid !== read.saveuserid ||
        yard.attackid !== read.attackid ||
        isAttackActive(yard) ||
        yard.protected > now ||
        raidFighting(yard, now)
      )
        throw baseUnderAttackErr();

      let completed: CompletedJob[];
      if (yard === main) {
        completed = await catchUpLockedRow(tx, yard, now);
        await recordAchievements(tx, yard, now, builtEvents(completed));
      } else completed = await settleLockedOutpost(tx, main, yard, now);

      yard.attackid = attackid;
      yard.attacks = [...lastAttacks(yard.attacks), { ...details, starttime: now, asof: now }];
      await tx.flush();
      await tellFinished(tx, main.userid, yard === main ? null : String(yard.baseid), completed);
      return yard;
    })
  );

/** The attacks a row keeps when another is added. */
export const lastAttacks = <T>(attacks: T[]): T[] => (attacks.length > 3 ? attacks.slice(-2) : attacks);
