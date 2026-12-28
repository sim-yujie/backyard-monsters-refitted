import { redis } from "../../server.js";
import { logger } from "../../utils/logger.js";
import type { ResourceAmounts } from "../../game-rules/combat/index.js";
import type { AttackCheckpoint } from "./attackCheckpoint.js";
import { flungOf, type AbandonedOutcome } from "./combat/abandonedAttack.js";
import { LANDED_RESULT_TTL, submittedAttackId } from "./landedResult.js";

/**
 * What the server's battle did in an attack it landed from its checkpoint,
 * for the attacker's own page should it come back too late (owner, 28 Dec
 * 2026): that page played on, or lost its connection, and shows a battle that
 * is not the one that counted. Its late save is answered with this
 * (`landedbattle` in `/base/save`'s answer), and the end panel shows it.
 *
 * One small key per attack, for every kind of yard alike.
 */
export interface LandedBattle {
  /** The yard's damage as the attack left it; absent when no battle was fought ({@link calledoff}). */
  readonly damage?: number;
  /** Buildings brought down. */
  readonly felled: number;
  /** Monsters sent, born on the field, and lost; champions left out. */
  readonly sent: number;
  readonly born: number;
  readonly lost: number;
  /** Each champion sent, and its health afterwards. */
  readonly champions: readonly { readonly t: number; readonly hp: number }[];
  /** What the battle took, before the storage cap. */
  readonly loot: ResourceAmounts;
  /** 1 when the server could not work the battle out: nothing was won, the monsters sent are spent. */
  readonly calledoff?: 1;
  /** 1 when it is the page's own finished battle, sent in time and only landed later (`deferredSave.ts`). */
  readonly saved?: 1;
}

export const landedBattleKey = (userid: number, attackid: number) => `attack-landed-battle:${userid}:${attackid}`;

/** The landed battle in short; with none fought, only what was sent, all of it spent. */
export const landedBattleOf = (battle: AbandonedOutcome | null, checkpoint: Pick<AttackCheckpoint, "flinglog" | "saved">): LandedBattle => {
  const sent = Object.values(flungOf(checkpoint.flinglog.events)).reduce((sum, count) => sum + count, 0);
  if (!battle) {
    return { felled: 0, sent, born: 0, lost: sent, champions: [], loot: { r1: 0, r2: 0, r3: 0, r4: 0 }, calledoff: 1 };
  }
  const monsters = (battle.attackers ?? []).filter((row) => !row.champion);
  const sum = (field: "spawned" | "lost") => monsters.reduce((total, row) => total + row[field], 0);
  return {
    damage: battle.damage,
    felled: battle.felled ?? 0,
    // The log's own count: a battle that stops as a fling is in the air has none of it on the field yet, and it is spent.
    sent,
    born: sum("spawned"),
    lost: sum("lost"),
    champions: battle.championsFlung.map((t) => ({
      t,
      hp: battle.attackerchampion?.find((champion) => champion.t === t)?.hp ?? 0,
    })),
    loot: battle.attackloot,
    ...(checkpoint.saved && { saved: 1 as const }),
  };
};

/** Keeps it. Before the landing writes, so an answer never goes out without it. Never throws. */
export const noteLandedBattle = async (
  checkpoint: Pick<AttackCheckpoint, "attackerid" | "attackid" | "flinglog" | "saved">,
  battle: AbandonedOutcome | null
): Promise<void> => {
  try {
    await redis.setex(
      landedBattleKey(checkpoint.attackerid, checkpoint.attackid),
      LANDED_RESULT_TTL,
      JSON.stringify(landedBattleOf(battle, checkpoint))
    );
  } catch (err) {
    logger.warn(`The landed battle of attack ${checkpoint.attackid} was not kept: ${err}`);
  }
};

/** The answer's `landedbattle`, for a late save of an attack landed from its checkpoint; nothing otherwise. Never throws. */
export const landedBattleField = async (userid: number, attackid: unknown): Promise<{ landedbattle?: LandedBattle }> => {
  const submitted = submittedAttackId(attackid);
  if (submitted === undefined) return {};
  try {
    const raw = await redis.get(landedBattleKey(userid, submitted));
    return raw ? { landedbattle: JSON.parse(raw) as LandedBattle } : {};
  } catch {
    return {};
  }
};
