import { getSession } from "@/api/auth";
import type { AttackTarget, AttackTargetKind } from "@/game/attack/attackTarget";

/**
 * The player's own shield (damage protection on their main yard), as the
 * last own-yard answer had it, for the "Attacking will end your shield"
 * confirm (`friends/attackWarning.ts`, owner 14 Dec 2026).
 *
 * Noted from every own main yard load (`loadOwnYard`) and every load handed
 * to a map (`primeOwnYard`, which carries the yard's latest server save, so a
 * shield bought in the yard counts). An attack the server started that ends
 * the shield (`loadAttack`, the server's `damageProtection`) forgets it. Kept
 * per account: another account's note reads as no shield.
 */

interface Note {
  readonly userId: number | null;
  /** When the shield ends, unix seconds on the server's clock. */
  readonly until: number;
  /** Server clock minus this page's clock, seconds. */
  readonly offset: number;
}

let note: Note | null = null;

const num = (value: unknown): number => {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
};

/** Notes the shield from an own main yard answer (`protected`, `currenttime`). */
export const noteOwnShield = (save: { protected?: unknown; currenttime?: unknown }, nowMs = Date.now()): void => {
  const serverNow = num(save.currenttime);
  note = {
    userId: getSession()?.userId ?? null,
    until: Math.max(0, num(save.protected)),
    offset: serverNow > 0 ? serverNow - nowMs / 1000 : 0,
  };
};

/** The shield is gone: an attack that ends it has started. */
export const forgetOwnShield = (): void => {
  note = null;
};

/** Seconds of shield left now; 0 without one or when not known. */
export const ownShieldLeft = (nowMs = Date.now()): number => {
  if (!note || note.userId !== (getSession()?.userId ?? null)) return 0;
  return Math.max(0, Math.floor(note.until - (nowMs / 1000 + note.offset)));
};

/**
 * Whether starting an attack load (`/base/load`, `attack` or `wmattack`) on a
 * target of this kind ends the player's own shield, as the server's
 * `baseModeAttack` does: every target but a Map Room 1 tribe (`mapversion`
 * 1), so a player's yard on either Map Room, a Map Room 2 outpost and a Map
 * Room 2 wild camp (owner, 15 Dec 2026: "warn for camps too").
 */
export const loadEndsShield = (kind: AttackTargetKind | undefined, mapversion: number | undefined): boolean =>
  kind !== "wild" || mapversion !== 1;

/**
 * Whether attacking `target` ends the player's own shield (server:
 * `baseModeAttack.ts`, `damageProtection(userSave, ATTACK)`). True for a
 * player's yard (Map Room 1 or 2), a Map Room 2 outpost and a Map Room 2 wild
 * camp, whether hand-played, smart-moved or a Repeat attack. False for a Map
 * Room 1 tribe, a Brukkarg event yard (the server starts it before any shield
 * rule), and targets that never touch the shield: a Frozen Wasteland yard
 * (`/bm/wasteland/attack/start`) and anything from the Inferno map (its own
 * routes; attacking an Inferno player ends only the Inferno yard's
 * protection).
 */
export const attackEndsShield = (
  target: Partial<
    Pick<
      AttackTarget,
      "kind" | "mapversion" | "eventYard" | "wasteland" | "frostmaw" | "infernoTribe" | "infernoPlayer" | "infernoRaid" | "descentYard" | "pitFloor"
    >
  >,
): boolean => {
  if (target.eventYard || target.wasteland || target.frostmaw) return false;
  if (target.infernoTribe || target.infernoPlayer || target.infernoRaid) return false;
  if (target.descentYard !== undefined || target.pitFloor !== undefined) return false;
  return loadEndsShield(target.kind, target.mapversion);
};
