import type { EventClearView, PlayerClears } from "@/api/eventClears";
import { NO_CLEARS } from "@/api/eventClears";
import {
  SECOND_CANNON_TIER,
  SPURTZ_CANNON_LIMIT,
  SPURTZ_TIER_NAMES,
  SPURTZ_TOP_TIER,
  UPGRADE_ORDER,
  spurtzCannonsOf,
  spurtzTypeForTier,
} from "@/game/yard/spurtzReward";

/**
 * The battle event clears whose prize waits for the player's pick (beta 10,
 * owner 30 Nov 2026; `api/eventClears.ts`): the list the Events button last
 * read, and a request from a battle that just cleared a run (Brukkarg War's
 * 5th yard, a WMI wave 30) for the pick pop-up once the list knows the clear.
 * Lives as long as the page.
 */

let clears: PlayerClears = NO_CLEARS;
let requested = false;
const listeners = new Set<() => void>();
const requestListeners = new Set<() => void>();

/** Takes the clears the Events button just read. */
export const setClears = (next: PlayerClears | null | undefined): void => {
  clears = next ?? NO_CLEARS;
  for (const listener of listeners) listener();
};

/** The clears last read. */
export const currentClears = (): PlayerClears => clears;

/** The prizes waiting, oldest first. */
export const waitingClears = (): readonly EventClearView[] => clears.waiting;

/** Calls `listener` whenever the clears change; returns the unsubscribe. */
export const onClearsChange = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** A battle just cleared a run: the pick pop-up opens once the Events list has read it. */
export const requestClearPick = (): void => {
  requested = true;
  for (const listener of requestListeners) listener();
};

/** Whether a pick was requested since the last take; takes it. */
export const takeClearPickRequest = (): boolean => {
  const was = requested;
  requested = false;
  return was;
};

/** Calls `listener` on each {@link requestClearPick}; returns the unsubscribe. */
export const onClearPickRequest = (listener: () => void): (() => void) => {
  requestListeners.add(listener);
  return () => requestListeners.delete(listener);
};

/** For tests: nothing read, nothing requested. */
export const resetClears = (): void => {
  clears = NO_CLEARS;
  requested = false;
};

/** The event a clear was of, by name. */
export const clearEventName = (event: string): string =>
  ({
    brukwar: "Brukkarg War",
    wmi1: "Wild Monster Invasion",
    wmi2: "Wild Monster Invasion 2",
    "monster-madness": "Monster Madness",
    blitzkrieg: "Monster Blitzkrieg",
  })[event] ?? "Event";

/** A standing cannon, as the pop-up shows it. */
export interface StandingCannon {
  readonly id: number;
  readonly type: number;
  readonly level: number;
}

/** What the cannon prizes would do for this yard now (the server's `cannonOfferOf`). */
export interface CannonOffer {
  /** The cannons won, as tiers. */
  readonly cannons: readonly number[];
  /** One more cannon (fewer than two won): its tier, type and name; null at two. */
  readonly add: { readonly tier: number; readonly type: number; readonly name: string } | null;
  /**
   * A tier up (a cannon won below Black): the cannon raised from and to, how
   * many go up (two with `UPGRADE_ORDER` "both"), and the one standing in the
   * yard that turns, or null when it is not built yet.
   */
  readonly upgrade: {
    readonly from: number;
    readonly to: number;
    readonly fromType: number;
    readonly toType: number;
    readonly name: string;
    readonly count: number;
    readonly placed: StandingCannon | null;
  } | null;
}

/** The cannon prizes for a yard with these `rewards` and buildings. */
export const cannonOffer = (rewards: unknown, buildings: readonly StandingCannon[]): CannonOffer => {
  const cannons = spurtzCannonsOf(rewards);
  const addTier =
    cannons.length >= SPURTZ_CANNON_LIMIT ? null : cannons.length === 0 || SECOND_CANNON_TIER === "plain" ? 1 : cannons[0]!;
  const below = cannons.filter((tier) => tier < SPURTZ_TOP_TIER);
  const from = below.length > 0 ? Math.min(...below) : null;
  const fromType = from === null ? null : spurtzTypeForTier(from);
  const standing = fromType === null ? undefined : buildings.filter((one) => one.type === fromType).sort((a, b) => b.level - a.level)[0];
  return {
    cannons,
    add: addTier === null ? null : { tier: addTier, type: spurtzTypeForTier(addTier)!, name: SPURTZ_TIER_NAMES[addTier - 1]! },
    upgrade:
      from === null
        ? null
        : {
            from,
            to: from + 1,
            fromType: fromType!,
            toType: spurtzTypeForTier(from + 1)!,
            name: SPURTZ_TIER_NAMES[from]!,
            count: UPGRADE_ORDER === "both" ? below.length : 1,
            placed: standing ? { id: standing.id, type: standing.type, level: Math.max(1, standing.level) } : null,
          },
  };
};

/** Whether a clear's prize can only be the crystal: two cannons won, both Black. */
export const crystalOnly = (offer: CannonOffer): boolean => offer.add === null && offer.upgrade === null;
