import { post } from "./http";
import { RULES_STAMP, startStamped } from "./rulesStamp";
import type { ApiEnvelope, BaseLoadResponse } from "./types";

/**
 * A Frozen Wasteland attack (Frostmaw, server `controllers/wasteland/wastelandAttack.ts`):
 *
 *   POST /api/:apiVersion/bm/wasteland/attack/start  { baseid, owner?, rules }
 *
 * starts it on one of the 43 yards of the player's own map, or of a friend's
 * who called for help (`owner`); `/base/save` lands it, answering with a
 * `wasteland` block ({@link WastelandLanded}). Refusals are 409s with the
 * map's plain words (`reason`: `ringLocked`, `busy`, `notFriend`, ...).
 */
export interface WastelandAttackStart extends ApiEnvelope {
  readonly kind: "wasteland";
  readonly attackid: number;
  /** The yard, as an attack load serves one, with `frostmaw: true`. */
  readonly base: Partial<BaseLoadResponse>;
  readonly defenderforces: unknown;
  readonly attackerbrains?: unknown;
  readonly attackerhealth?: unknown;
  readonly attackeracademy?: unknown;
  readonly attackerranks?: unknown;
  /** What one fling may carry (the main yard's Flinger). */
  readonly flingercapacity?: number;
  /** The attack's start, unix seconds: the server session's clock. */
  readonly currenttime?: number;
  /** Whose map: null for the player's own. */
  readonly owner: number | null;
  /** A help: the caller's player name, as the Friends list shows it; absent on the own map or from an older server. */
  readonly ownerName?: string;
  /** The Ice Throne: its Krampus defends from the Throne. */
  readonly throne: boolean;
  /**
   * Frostmaw is angry (the player's trash talk after their last battle): this
   * yard's towers stand a level higher and its loot pays 25% more. Sent only when true.
   */
  readonly angry?: boolean;
}

/** The landing's word on the yard, the `wasteland` of the `/base/save` answer that ends the attack. */
export interface WastelandLanded {
  readonly baseid: string;
  readonly owner: number | null;
  /** The yard's damage now, 0-100, with what earlier attacks left. */
  readonly damage: number;
  /**
   * A friend's help went past 89%: the yard is held at 89% (`damage`) for its
   * owner to finish (owner, 13 Dec 2026). Sent only when true.
   */
  readonly capped?: boolean;
  /** This attack cleared the yard: only ever the map's owner's. */
  readonly cleared: boolean;
  readonly throneCleared: boolean;
  /** The yard's ring, 0 (Drift) to 4 (the Ice Throne); absent from an older server. */
  readonly ring?: number;
  /** This attack cleared the map's last yard (all 43 cleared); sent only when true. */
  readonly mapCleared?: boolean;
  /** Shiny paid for helping on a friend's yard (20 points of damage of the attack's own). */
  readonly helperShiny: number;
  /** The clear's prize on the player's own map (owner, 11 Dec 2026): Glimmers on Drift and Gate, Shiny further in. */
  readonly prize?: { readonly glimmers: number; readonly shiny: number };
  /** The Krampus Skull Shrine the fallen Throne paid (its building type); sent only when paid. */
  readonly decoration?: number;
  /** The yard was angry: its loot paid 25% more. Sent only when true. */
  readonly angry?: boolean;
  /** The attack this landed: the player's answer to Frostmaw names it ({@link answerFrostmaw}). */
  readonly attackid?: number;
}

export const startWastelandAttack = (baseid: string, owner: number | null): Promise<WastelandAttackStart> =>
  startStamped(
    post<WastelandAttackStart>("/api/:apiVersion/bm/wasteland/attack/start", {
      baseid,
      ...(owner !== null && { owner }),
      rules: RULES_STAMP,
    }),
  );

/** The server's word on the player's answer: whether the next Wasteland yard is angry now. */
export interface FrostmawAnswerResult extends ApiEnvelope {
  readonly answer: "trash" | "polite";
  readonly angry: boolean;
}

/**
 * The player's answer to Frostmaw after Wasteland attack `attackid` on
 * `baseid` (owner, 13 Dec 2026), once it has landed:
 *
 *   POST /api/:apiVersion/bm/wasteland/answer  { baseid, attackid, answer }
 *
 * The server decides and keeps it: the trash talk makes the next Wasteland
 * attack's yard angry (towers +1 level, loot +25%); the polite answer changes nothing.
 */
export const answerFrostmaw = (baseid: string, attackid: number, answer: "trash" | "polite"): Promise<FrostmawAnswerResult> =>
  post<FrostmawAnswerResult>("/api/:apiVersion/bm/wasteland/answer", { baseid, attackid, answer });

/** The start answer as the attack scene reads an attack load: the yard with the fight's own fields beside it. */
export const wastelandAttackLoad = (start: WastelandAttackStart): BaseLoadResponse =>
  ({
    ...start.base,
    frostmaw: true,
    attackid: start.attackid,
    defenderforces: start.defenderforces,
    ...(start.attackerbrains === undefined ? {} : { attackerbrains: start.attackerbrains }),
    ...(start.attackerhealth === undefined ? {} : { attackerhealth: start.attackerhealth }),
    ...(start.attackeracademy === undefined ? {} : { attackeracademy: start.attackeracademy }),
    ...(start.attackerranks === undefined ? {} : { attackerranks: start.attackerranks }),
    ...(typeof start.currenttime === "number" ? { currenttime: start.currenttime } : {}),
    // The Flinger room the server holds every fling to (`requireFlingsInRoom`),
    // where the attack scene reads it (`AttackSession.flingRoom`). Without it the
    // page filled 2,250 whatever the Flinger's level, and a level 1-3 Flinger's
    // attack was refused whole (jhin, 16 Dec 2026).
    ...(typeof start.flingercapacity === "number" ? { flingroom: start.flingercapacity } : {}),
  }) as BaseLoadResponse;

/** The `wasteland` block of a save's answer, or null. */
export const wastelandLandedOf = (response: unknown): WastelandLanded | null => {
  const value = (response as { wasteland?: unknown } | null)?.wasteland;
  if (!value || typeof value !== "object") return null;
  const landed = value as Partial<WastelandLanded>;
  return typeof landed.baseid === "string" && typeof landed.damage === "number" && typeof landed.cleared === "boolean"
    ? (landed as WastelandLanded)
    : null;
};
