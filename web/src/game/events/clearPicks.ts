import type { EventClearView, PlayerClears } from "@/api/eventClears";
import { NO_CLEARS } from "@/api/eventClears";
import {
  SECOND_CANNON_TIER,
  SPURTZ_CANNON_LIMIT,
  SPURTZ_TOP_TIER,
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

/** A building as the pop-up reads it. */
export interface StandingBuilding {
  readonly id: number;
  readonly type: number;
  readonly level: number;
}

/** One cannon won and the building in the yard that stands for it, if built (the server's `matchCannons`). */
export interface CannonSlot {
  readonly slot: number;
  readonly tier: number;
  readonly building: { readonly id: number; readonly level: number } | null;
}

/**
 * Each cannon won, in the order won, with the standing cannon of its tier
 * that stands for it: for each in turn, the highest-level one of that type
 * not taken yet (the lowest id on a tie). The server's `matchCannons`
 * (`services/events/clearPrize.ts`) is the same rule, and refuses a pick
 * whose building differs from its own match.
 */
export const cannonSlots = (cannons: readonly number[], buildings: readonly StandingBuilding[]): CannonSlot[] => {
  const standing = [...buildings].sort((a, b) => b.level - a.level || a.id - b.id);
  const taken = new Set<number>();
  return cannons.map((tier, slot) => {
    const type = spurtzTypeForTier(tier);
    const one = standing.find((building) => building.type === type && !taken.has(building.id));
    if (one) taken.add(one.id);
    return { slot, tier, building: one ? { id: one.id, level: Math.max(0, one.level) } : null };
  });
};

/**
 * One of the pop-up's two cannon cards (owner, 30 Nov 2026: always three
 * cards, cannon 1, cannon 2, the crystal):
 * - `build`: win a cannon (the first, or another while one is won);
 * - `upgrade`: the cannon in `slot` up a tier, standing as `building`;
 * - `top`: that cannon is Black, shown but not selectable;
 * - `needsFirst`: the 2nd cannon's card before any is won, not selectable.
 */
export type CannonCard =
  | { readonly kind: "build"; readonly tier: number; readonly type: number; readonly nth: number }
  | {
      readonly kind: "upgrade";
      readonly slot: number;
      readonly from: number;
      readonly to: number;
      readonly building: CannonSlot["building"];
    }
  | { readonly kind: "top"; readonly slot: number; readonly building: CannonSlot["building"] }
  | { readonly kind: "needsFirst" };

/** The cannon prizes for a yard with these `rewards` and buildings. */
export interface CannonOffer {
  /** The cannons won, as tiers. */
  readonly cannons: readonly number[];
  /** Cannon 1's card and cannon 2's. */
  readonly cards: readonly [CannonCard, CannonCard];
}

const slotCard = (one: CannonSlot): CannonCard =>
  one.tier >= SPURTZ_TOP_TIER
    ? { kind: "top", slot: one.slot, building: one.building }
    : { kind: "upgrade", slot: one.slot, from: one.tier, to: one.tier + 1, building: one.building };

/** The two cannon cards for a yard with these `rewards` and buildings. */
export const cannonOffer = (rewards: unknown, buildings: readonly StandingBuilding[]): CannonOffer => {
  const cannons = spurtzCannonsOf(rewards);
  const slots = cannonSlots(cannons, buildings);
  const addTier = cannons.length >= SPURTZ_CANNON_LIMIT ? null : cannons.length === 0 || SECOND_CANNON_TIER === "plain" ? 1 : cannons[0]!;
  const build = (nth: number): CannonCard => ({ kind: "build", tier: addTier!, type: spurtzTypeForTier(addTier!)!, nth });
  if (cannons.length === 0) return { cannons, cards: [build(1), { kind: "needsFirst" }] };
  if (cannons.length === 1) return { cannons, cards: [slotCard(slots[0]!), build(2)] };
  return { cannons, cards: [slotCard(slots[0]!), slotCard(slots[1]!)] };
};

/** Whether a clear's prize can only be the crystal: neither cannon card can be picked. */
export const crystalOnly = (offer: CannonOffer): boolean =>
  offer.cards.every((card) => card.kind === "top" || card.kind === "needsFirst");
