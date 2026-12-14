import type { AttackTarget } from "@/game/attack/attackTarget";
import { friendsStore } from "@/game/friends/friendsStore";
import { confirmAttackOnFriend } from "@/ui/friends/AttackFriendWarning";
import { confirmAttackOnMate, type MateAlliance } from "@/ui/alliance/AttackMateWarning";
import { confirmAttackEndsShield } from "@/ui/attack/AttackShieldWarning";
import { attackEndsShield, ownShieldLeft } from "@/game/attack/ownShield";

/** What the warning needs: whether a player is a friend, and how to ask. */
export interface AttackWarningDeps {
  readonly isFriend: (userid: number) => boolean;
  readonly confirm: (container: HTMLElement, name: string) => Promise<boolean>;
  /** Asks before an attack on an alliance mate (beta 7). */
  readonly confirmMate?: (container: HTMLElement, name: string, alliance: MateAlliance) => Promise<boolean>;
  /** Makes sure the friends list has been fetched (a map screen may not have started the store). */
  readonly ready?: () => Promise<void>;
  /** Seconds of the player's own shield left (`ownShield.ts`); 0 for none. */
  readonly shieldLeft?: () => number;
  /** Asks before an attack that ends that shield (owner, 14 Dec 2026). */
  readonly confirmShield?: (container: HTMLElement, secondsLeft: number) => Promise<boolean>;
}

const DEFAULTS: AttackWarningDeps = {
  isFriend: (userid) => friendsStore.isFriend(userid),
  confirm: confirmAttackOnFriend,
  confirmMate: confirmAttackOnMate,
  ready: async () => {
    if (!friendsStore.snapshot.loaded) await friendsStore.refresh().catch(() => undefined);
  },
  shieldLeft: () => ownShieldLeft(),
  confirmShield: confirmAttackEndsShield,
};

/**
 * Runs `proceed` once the player is happy to attack `target`: at once for a
 * stranger or a wild camp, after an "are you sure?" for a friend (#377) or an
 * alliance mate (beta 7, Flash's "X is in your alliance, attack anyway?").
 * A mate who is also a friend is asked about once, as a mate. Every place
 * that starts an attack on another player's yard goes through this.
 *
 * Then, on any target whose attack ends the player's own shield while it
 * runs (`attackEndsShield`: a player's yard, a Map Room 2 outpost or wild
 * camp; not a Map Room 1 tribe): "Attacking will end your shield. Attack
 * anyway?" (owner, 14 Dec 2026; camps too, 15 Dec 2026). Flash's rule stays,
 * the attack ends the shield; the game asks first.
 */
export const attackWithFriendWarning = async (
  target: Pick<AttackTarget, "owner" | "name" | "ally"> & Parameters<typeof attackEndsShield>[0],
  container: HTMLElement,
  proceed: () => void | Promise<void>,
  deps: AttackWarningDeps = DEFAULTS,
): Promise<void> => {
  if (target.ally && deps.confirmMate) {
    if (!(await deps.confirmMate(container, target.name, target.ally))) return;
  } else {
    if (target.owner !== undefined) await deps.ready?.();
    if (target.owner !== undefined && deps.isFriend(target.owner)) {
      if (!(await deps.confirm(container, target.name))) return;
    }
  }
  if (attackEndsShield(target) && deps.confirmShield) {
    const left = deps.shieldLeft?.() ?? 0;
    if (left > 0 && !(await deps.confirmShield(container, left))) return;
  }
  await proceed();
};
