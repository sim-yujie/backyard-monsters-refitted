import { forgetOwnShield } from "@/game/attack/ownShield";
import type { SavedPlan } from "@/game/autoAttack/rules/verdict";
import { get, post } from "./http";
import { RULES_STAMP, startStamped } from "./rulesStamp";
import type { ApiEnvelope, BaseLoadResponse } from "./types";

/**
 * Auto-attack on a Map Room 2 wild monster camp (issue #221,
 * `server/src/services/base/autoAttack/autoAttack.ts`).
 *
 * The client names the camp and nothing else: the server finds the plan (the
 * player's last attack played by hand on a camp of the same tribe and level),
 * checks the army, fights the battle and lands it.
 */

/** Something the repeated attack used that the player lacks now. */
export type PlanShortfall =
  | { readonly kind: "monster"; readonly id: string; readonly need: number; readonly have: number }
  | { readonly kind: "champion"; readonly t: number; readonly reason: "none" | "hurt" | "away" }
  | { readonly kind: "bomb"; readonly id: string; readonly reason: "catapult" | "cost" | "unknown" }
  /** Not enough putty for Repeat attack's fee and the Catapult's putty shots together. */
  | { readonly kind: "fee"; readonly need: number; readonly have: number };

/** The attack a camp would repeat. */
export interface PlanSummary {
  readonly tribe: string;
  readonly level: number;
  /** The camp it was played on. */
  readonly recordedOn: { readonly baseid: string; readonly x: number; readonly y: number };
  /** Unix seconds. */
  readonly recordedAt: number;
  readonly monsters: Readonly<Record<string, number>>;
  /**
   * Each champion it flings, at the level and power level it fights at now,
   * with its health now and at full. Health is absent from an older server and
   * for a champion the player no longer has.
   */
  readonly champions: readonly {
    readonly t: number;
    readonly l: number;
    readonly pl?: number;
    readonly hp?: number;
    readonly max?: number;
  }[];
  /** Bomb ids, in order. */
  readonly bombs: readonly string[];
  /** It used siege weapons, which are not repeated. */
  readonly siege: boolean;
}

/** Monsters moved from one of the player's yards to a yard in range (Smart Repeat attack). */
export interface YardMove {
  readonly from: string;
  readonly to: string;
  readonly monsters: Readonly<Record<string, number>>;
}

/** Where one of the player's yards sits, so a move can name it. */
export interface YardLabel {
  readonly main: boolean;
  readonly x: number;
  readonly y: number;
}

/**
 * A shielded outpost in reach (desk card pvp-war1): where it sits and when
 * its shield ends, server seconds.
 */
export interface ShieldedYard {
  readonly baseid: string;
  readonly x: number;
  readonly y: number;
  readonly ends: number;
}

/** No room in range for the monsters that would have to move in. */
export interface NoRoom {
  /** Housing space they take. */
  readonly need: number;
  /** Free housing in each yard in range that could take them. */
  readonly free: readonly { readonly baseid: string; readonly free: number }[];
}

export interface AutoAttackPlanResponse extends ApiEnvelope {
  readonly baseid: string;
  readonly plan: PlanSummary | null;
  /** What the player lacks, counting every yard they could move monsters from. */
  readonly missing: readonly PlanShortfall[];
  /**
   * Smart Repeat attack (owner, 16 Nov 2026): monsters to move into the yards
   * in range first; empty when those yards hold the army already. Absent from
   * an older server.
   */
  readonly moves?: readonly YardMove[];
  /** Sent back with "Move and attack"; null without moves. */
  readonly movesKey?: string | null;
  /** The army could be gathered, but the yards in range cannot house it. */
  readonly noRoom?: NoRoom | null;
  /** Where each yard `moves` and `noRoom` name sits. */
  readonly yards?: Readonly<Record<string, YardLabel>>;
  /**
   * Only the shielded outposts in reach could fling the army (desk card
   * pvp-war1): Repeat attack refuses, it never ends a shield. Empty or
   * absent otherwise.
   */
  readonly shielded?: readonly ShieldedYard[];
  readonly outOfRange: boolean;
  readonly underAttack: boolean;
  /** The camp's damage now, whole. */
  readonly damage: number;
  /**
   * The camp has no damaged building, so a hand attack with monsters would
   * save a Repeat plan (patch 8.3). A camp scratched below 1% reads `damage`
   * 0 but is not fresh. Absent from an older server: read as fresh.
   */
  readonly fresh?: boolean;
  /**
   * Repeat attack's putty fee for this camp, burned before the attack starts
   * (owner, 20 Nov 2026). Absent from an older server.
   */
  readonly fee?: number;
  /**
   * The plan's biggest fling (champion included) is more than the Flinger in
   * range holds now (patch 10.1): the plan cannot run; play the camp once by
   * hand to record a new one. Null or absent when it fits.
   */
  readonly overRoom?: { readonly biggest: number; readonly room: number } | null;
  /**
   * The player's Repeat attacks left in the rolling 23 hours (beta 12, server
   * `repeatCap.ts`); absent from an older server. At 0 a Repeat is refused.
   */
  readonly repeats?: RepeatAllowance;
}

/** Repeat attack's cap (owner, beta 12): 100 in any rolling 23 hours, each back 23 hours after it was used. */
export interface RepeatAllowance {
  /** Repeat attacks the player may still start now. */
  readonly left: number;
  /** The cap (100). */
  readonly cap: number;
  /** Unix seconds when the next one comes back; null when none is used. */
  readonly nextBackAt: number | null;
  /** Monster Dominion: the day's attacks, by hand and repeated, which all come back together at `nextBackAt`. */
  readonly daily?: true;
}

export interface ResourceAmounts {
  readonly r1: number;
  readonly r2: number;
  readonly r3: number;
  readonly r4: number;
}

export interface AutoAttackResponse extends ApiEnvelope {
  readonly baseid: string;
  readonly tribe: string;
  readonly level: number;
  readonly damageBefore: number;
  readonly damageAfter: number;
  readonly damageAdded: number;
  /** At or past 90%: the camp can be taken over. */
  readonly conquered: boolean;
  readonly destroyed: 0 | 1;
  /** What landed in the player's pool, and what their storage left behind. */
  readonly loot: ResourceAmounts;
  readonly lootLeft: ResourceAmounts;
  readonly flung: Readonly<Record<string, number>>;
  readonly champions: readonly { readonly t: number; readonly hp: number }[];
  readonly bombs: readonly string[];
  readonly report: string;
  readonly plan: PlanSummary;
  /** Monsters moved into the yards in range before the attack. */
  readonly moved?: readonly YardMove[];
  readonly yards?: Readonly<Record<string, YardLabel>>;
  /** The putty fee burned before the attack started. */
  readonly fee?: number;
  /** The Repeat attacks left after this one (beta 12); absent from an older server. */
  readonly repeats?: RepeatAllowance;
  /** When it started, unix seconds; absent from an older server. */
  readonly startedAt?: number;
}

/** The last auto-attack's battle, for Watch. */
export interface AutoAttackReplay {
  readonly baseid: string;
  readonly name: string;
  /** The camp as the battle found it, shaped as an attack load. */
  readonly load: BaseLoadResponse;
  readonly seed: number;
  readonly events: readonly unknown[];
  readonly tick: number;
  readonly levels: Readonly<Record<string, number>>;
  /** The attacker's Monster Lab ranks (issue #352); absent on a replay kept before them. */
  readonly ranks?: Readonly<Record<string, number>>;
  /** Declare War's longer countdown; only on a replay of an attack fought while the old alliance power-up ran. */
  readonly declareWar?: boolean;
}

export interface AutoAttackReplayResponse extends ApiEnvelope {
  readonly replay: AutoAttackReplay | null;
}

/** Every saved plan, as what it needs, and when the player's Repeat attacks started. */
export interface RepeatPlansResponse extends ApiEnvelope {
  readonly plans: readonly SavedPlan[];
  readonly starts: readonly number[];
  readonly stamp: readonly [recordedAt: number, startedAt: number];
}

/** `GET /worldmapv2/repeatplans`: asked once a session (`game/autoAttack/planBook.ts`). */
export const getRepeatPlans = (): Promise<RepeatPlansResponse> =>
  get<RepeatPlansResponse>("/worldmapv2/repeatplans");

/** `POST /worldmapv2/autoattackplan`: what a camp's Repeat attack would do. */
export const getAutoAttackPlan = (baseid: string): Promise<AutoAttackPlanResponse> =>
  post<AutoAttackPlanResponse>("/worldmapv2/autoattackplan", { baseid });

/**
 * What the window showed of the plan a Repeat runs on (patch 10.1): the
 * server refuses with `planChanged`, before anything is spent, when its plan
 * was recorded at another time or its fee is another.
 */
export interface ShownPlan {
  readonly recordedAt: number;
  /** Absent when the answer carried none (an older server). */
  readonly fee?: number;
}

/**
 * `POST /worldmapv2/autoattack`: one auto-attack, resolved at once. A refusal
 * is an `ApiError` whose `details.data` carries `reason` and, for `missing`,
 * the list. `movesKey` is the key of the moves the player agreed to (Smart
 * Repeat attack); the server makes them only when its own plan has the same
 * key, and otherwise refuses with `movesChanged`. `shown` is the plan the
 * player saw (`planChanged` when it is not the server's).
 */
export const runAutoAttack = async (
  baseid: string,
  movesKey?: string | null,
  shown?: ShownPlan | null,
): Promise<AutoAttackResponse> => {
  const result = await startStamped(
    post<AutoAttackResponse>("/worldmapv2/autoattack", {
      baseid,
      ...(movesKey ? { moves: movesKey } : {}),
      ...(shown ? { recordedAt: shown.recordedAt, ...(shown.fee === undefined ? {} : { fee: shown.fee }) } : {}),
      rules: RULES_STAMP,
    }),
  );
  // The Repeat attack started on a Map Room 2 camp, which ended the player's
  // own shield (the server's `baseModeAttack`).
  forgetOwnShield();
  return result;
};

/** The player's place in the battle line (patch 9.1). */
export interface AutoAttackQueueResponse extends ApiEnvelope {
  /** 1 = next; null when their Repeat attack is not waiting. */
  readonly place: number | null;
}

/**
 * `GET /worldmapv2/autoattackqueue`: where the player's Repeat attack waits
 * in the server's battle line, asked while it is out (the working bar).
 */
export const getAutoAttackQueue = (): Promise<AutoAttackQueueResponse> =>
  get<AutoAttackQueueResponse>("/worldmapv2/autoattackqueue");

/** `GET /worldmapv2/autoattackreplay`: the last auto-attack's battle. */
export const getAutoAttackReplay = (): Promise<AutoAttackReplayResponse> =>
  get<AutoAttackReplayResponse>("/worldmapv2/autoattackreplay");
