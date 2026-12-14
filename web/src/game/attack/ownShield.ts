import { getSession } from "@/api/auth";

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
