import type { EventClearView, PlayerClears } from "@/api/eventClears";
import { NO_CLEARS } from "@/api/eventClears";
import {
  SPURTZ_TIER_NAMES,
  SPURTZ_TOP_TIER,
  isSpurtzCannonType,
  spurtzTierOf,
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

/** What the cannon prize would do for this yard now. */
export interface CannonOffer {
  /** The tier now, 0-3. */
  readonly tier: number;
  /** The tier the cannon goes to, or null at the top (Black: crystal only). */
  readonly next: number | null;
  /** That tier's building type and name. */
  readonly nextType: number | null;
  readonly nextName: string | null;
  /** The cannon standing in the yard now (any tier), or null: then the tier waits for one to be built. */
  readonly placed: { readonly id: number; readonly type: number; readonly level: number } | null;
}

/** The cannon prize for a yard with these `rewards` and buildings. */
export const cannonOffer = (
  rewards: unknown,
  buildings: readonly { readonly id: number; readonly type: number; readonly level: number }[],
): CannonOffer => {
  const tier = spurtzTierOf(rewards);
  const next = tier < SPURTZ_TOP_TIER ? tier + 1 : null;
  const standing = buildings.filter((one) => isSpurtzCannonType(one.type)).sort((a, b) => b.level - a.level)[0];
  return {
    tier,
    next,
    nextType: next === null ? null : spurtzTypeForTier(next),
    nextName: next === null ? null : (SPURTZ_TIER_NAMES[next - 1] ?? null),
    placed: standing ? { id: standing.id, type: standing.type, level: Math.max(1, standing.level) } : null,
  };
};
