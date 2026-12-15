import { hasAnythingToSend } from "@/game/attack/attackEntry";
import type { AttackTarget } from "@/game/attack/attackTarget";
import { rosterKeepingShields, shieldedSources } from "@/game/attack/shieldedSources";
import { openAttackWindow, type AttackWindowOptions, type AttackWindowChoice } from "./AttackWindow";
import { confirmUseShieldedOutposts, shieldedOutpostsOf, type ShieldedOutpost } from "./ShieldedOutpostsWarning";

/** How the flow opens its windows; the real ones by default (tests stand in). */
export interface ShieldedAttackDeps {
  readonly window: (
    container: HTMLElement,
    target: AttackTarget,
    options: AttackWindowOptions,
  ) => Promise<AttackWindowChoice>;
  readonly warn: (container: HTMLElement, outposts: readonly ShieldedOutpost[]) => Promise<boolean>;
}

const DEPS: ShieldedAttackDeps = { window: openAttackWindow, warn: (container, outposts) => confirmUseShieldedOutposts(container, outposts) };

/**
 * The Attack window, with the player's shielded outposts in reach weighed
 * (owner, 15 Dec 2026, desk card pvp-war1, `game/attack/shieldedSources.ts`).
 * Resolves the attack to start, or null when the player backed out.
 *
 * - No shielded outpost in reach holds monsters: the window as before.
 * - The other yards in reach have something to send: the window shows the
 *   roster without the shielded outposts (they keep their shield) and a line
 *   saying so, with "Use them". Attack starts it that way; "Use them" asks
 *   the warning, whose yes starts the attack with every yard in reach and
 *   whose Cancel goes back to the window.
 * - Only the shielded outposts hold anything: the window with every yard in
 *   reach, and Attack asks the warning first.
 */
export const attackWindowWithShields = async (
  container: HTMLElement,
  attack: AttackTarget,
  options: Pick<AttackWindowOptions, "note"> = {},
  deps: ShieldedAttackDeps = DEPS,
): Promise<AttackTarget | null> => {
  const shielded = shieldedSources(attack.roster);
  if (shielded.length === 0) return (await deps.window(container, attack, options)) === "attack" ? attack : null;
  const outposts = shieldedOutpostsOf(shielded);

  const kept: AttackTarget = { ...attack, roster: rosterKeepingShields(attack.roster) };
  if (!hasAnythingToSend(kept.roster)) {
    if ((await deps.window(container, attack, options)) !== "attack") return null;
    return (await deps.warn(container, outposts)) ? attack : null;
  }

  for (;;) {
    const choice = await deps.window(container, kept, { ...options, shieldsKept: shielded.length });
    if (choice === "attack") return kept;
    if (choice === "cancel") return null;
    if (await deps.warn(container, outposts)) return attack;
  }
};
