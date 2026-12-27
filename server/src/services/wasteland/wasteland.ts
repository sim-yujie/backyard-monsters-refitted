import { dayOf } from "../../config/FrostmawDevClock.js";
import { WASTELAND_CLEAR_DAMAGE, WASTELAND_RINGS } from "../../game-data/events/wastelandNumbers.js";
import {
  THRONE_BASEID,
  WASTELAND_SLOTS,
  wastelandSlotOf,
  type WastelandSlot,
} from "../../game-data/events/wastelandMap.js";
import { RESOURCE_KEYS, type ResourceAmounts } from "../../game-rules/combat/index.js";
import type { FrostWindow } from "../events/eventSchedule/scheduleGame.js";
import { chainDone, chainInRun, type FrostChainRecord } from "../raids/frostChain.js";

/**
 * The Frozen Wasteland's rules (owner's grilling, 8 Dec 2026; the map is
 * `game-data/events/wastelandMap.ts`). Pure; the store is
 * `wastelandStore.ts`, the routes `controllers/wasteland/`.
 *
 * - The Frozen Rift opens in a player's yard once their chain's step 5 has
 *   landed in the run on now, won or lost (`frostChain.ts`). It closes with
 *   the run: the Wasteland belongs to its run, as the chain does.
 * - A ring opens on its day of the run (the dashboard's `ringDays`), and a
 *   yard of it only once every yard feeding it is cleared.
 * - Damage stays: an attack that does not clear a yard leaves it as the
 *   fight left it (its buildings' health, its defenders, what it has given
 *   up), and the next attack, the player's or a friend's, goes on from
 *   there (the Descent's rule, `inferno/descent.ts`). A yard is cleared at
 *   90% damage, once; then it is done for the run.
 * - Call for help: a player names one open yard; their friends may attack
 *   that yard of the player's map. A friend's attack takes it to 89% damage
 *   at most ({@link HELPER_MAX_DAMAGE}): only the map's owner clears a yard,
 *   so the ring's prize, Frostmaw's answers and the Krampus claim are always
 *   theirs (owner, 13 Dec 2026). A friend whose attack deals at least 20
 *   points of its damage itself earns a little Shiny (once per yard, a few a
 *   day). Anyone may solo any yard.
 * - The Ice Throne cleared: the player may claim an owned Krampus at level 1.
 */

/** What one yard keeps between attacks: the Descent's shape (`DescentYardState`). */
export interface WastelandYardState {
  /** Its `buildinghealthdata` after the last attack. */
  readonly health: Readonly<Record<string, number>>;
  /** What it has given up so far. */
  readonly looted: Readonly<ResourceAmounts>;
  /** The defenders its last attack left; absent while none is kept (the layout's). */
  readonly monsters?: Readonly<Record<string, number>>;
  /** The yard's damage after the last attack, 0-100, for the map (written here, not by the fight). */
  readonly damage?: number;
}

/** A player's Wasteland as `bym.frostmaw_wasteland` keeps it; times in unix seconds. */
export interface WastelandRecord {
  /** The run it belongs to: its start. Null: none yet. */
  readonly runStart: number | null;
  /** The yards cleared, by base id: when. */
  readonly cleared: Readonly<Record<string, number>>;
  /** The yards attacked but not cleared, by base id: what they kept. */
  readonly yards: Readonly<Record<string, WastelandYardState>>;
  /** The throne cleared: the Krampus is the player's to claim. */
  readonly throneClearedAt: number | null;
  /** The Krampus claimed (once ever, not per run). */
  readonly krampusClaimedAt: number | null;
  /** The yard the player has called their friends to, and when; null for none. */
  readonly call: { readonly baseid: string; readonly at: number } | null;
}

export const NO_WASTELAND: WastelandRecord = {
  runStart: null,
  cleared: {},
  yards: {},
  throneClearedAt: null,
  krampusClaimedAt: null,
  call: null,
};

/** The Wasteland in the run `window`: the record's own, or a fresh map when the record is another run's (the Krampus claim is kept). */
export const wastelandInRun = (record: WastelandRecord, window: Pick<FrostWindow, "startsAt">): WastelandRecord =>
  record.runStart === window.startsAt
    ? record
    : { ...NO_WASTELAND, runStart: window.startsAt, krampusClaimedAt: record.krampusClaimedAt };

/** Whether the Frostmaw run `window` is on at `now`. */
export const runOn = (window: FrostWindow | null, now: number): window is FrostWindow =>
  window !== null && now >= window.startsAt && now < window.endsAt;

/**
 * When ring `ring` opens, unix seconds: the start of its day of the run (day
 * 1 is the run's first 24 hours, or its first fast day on a dev server's
 * Frostmaw clock, `config/FrostmawDevClock.ts`), and never before the ring
 * outside it (a later ring set to an earlier day opens with the one before).
 */
export const ringOpensAt = (window: Pick<FrostWindow, "startsAt" | "ringDays" | "daySeconds">, ring: number): number => {
  const daySeconds = dayOf(window);
  let at = window.startsAt;
  for (let each = 0; each <= Math.min(ring, WASTELAND_RINGS - 1); each++) {
    const day = Math.max(1, Math.floor(window.ringDays[each] ?? 1));
    at = Math.max(at, window.startsAt + (day - 1) * daySeconds);
  }
  return at;
};

/** Whether the player's Frozen Rift is open in the run `window`: step 5 of their chain landed in it. */
export const riftOpen = (chain: FrostChainRecord, window: FrostWindow | null, now: number): boolean =>
  runOn(window, now) && chainDone(chainInRun(chain, window));

/** Where one yard of a player's map stands. */
export type WastelandYardStatus =
  /** Cleared this run. */
  | "cleared"
  /** May be attacked now. */
  | "open"
  /** Its ring's day has come, but a yard feeding it is not cleared yet. */
  | "locked"
  /** Its ring's day has not come yet ({@link ringOpensAt}). */
  | "waiting";

/** A yard's status on the map `record` (already {@link wastelandInRun}) at `now`. */
export const yardStatus = (slot: WastelandSlot, record: WastelandRecord, window: FrostWindow, now: number): WastelandYardStatus => {
  if (record.cleared[slot.baseid] !== undefined) return "cleared";
  if (now < ringOpensAt(window, slot.ring)) return "waiting";
  const fed = slot.fedBy.every((index) => record.cleared[WASTELAND_SLOTS[index]!.baseid] !== undefined);
  return fed ? "open" : "locked";
};

/** Why an attack on a Wasteland yard may not start; the gates in the order they are checked. */
export type WastelandRefusal =
  | "off"
  | "notWasteland"
  | "riftClosed"
  | "notFriend"
  | "noCall"
  | "cleared"
  | "waiting"
  | "locked"
  | "busy"
  /** The everyday Wasteland (`everyday/everyday.ts`): another player's map. */
  | "solo"
  /** The everyday Wasteland: cleared, and buried in the snow. */
  | "gone"
  /** The everyday Wasteland: its portal may not go before the Throne has fallen and Krampus is claimed. */
  | "notYet";

/** Everything the start's rule reads, read beforehand. */
export interface WastelandAttackFacts {
  readonly window: FrostWindow | null;
  readonly now: number;
  readonly baseid: unknown;
  readonly attackerId: number;
  /** Whose map the yard is on: the attacker's own, or a friend's who called for help. */
  readonly ownerId: number;
  /** The owner's chain (for the rift). */
  readonly ownerChain: FrostChainRecord;
  /** The owner's map, in the run on now. */
  readonly owner: WastelandRecord;
  /** For a help: the two are friends (`friendFlags.ts` `mayVisit`: no block, no ban). */
  readonly friends: boolean;
}

/**
 * Whether the attack may start, or why not:
 *
 * 1. The Frostmaw run is on (the Wasteland closes with it).
 * 2. The base is one of the 43.
 * 3. The owner's rift is open (step 5 landed in this run).
 * 4. A help: the two are friends, and the owner has called for help on
 *    exactly this yard.
 * 5. The yard is not cleared, its ring's day has come and every yard
 *    feeding it is cleared.
 *
 * One attack at a time on one yard of one map (`busy`) is the store's lock.
 */
export const wastelandRefusal = (facts: WastelandAttackFacts): WastelandRefusal | null => {
  const seen = wastelandViewRefusal(facts);
  if (seen) return seen;
  const status = yardStatus(wastelandSlotOf(facts.baseid)!, facts.owner, facts.window!, facts.now);
  return status === "open" ? null : status;
};

/** Why a look at a Wasteland yard (its View) is refused. */
export type WastelandViewRefusal = Extract<WastelandRefusal, "off" | "notWasteland" | "riftClosed" | "notFriend" | "noCall" | "cleared">;

/**
 * Whether `attackerId` (here the viewer) may LOOK at the yard (owner, 12 Dec
 * 2026, the yard's View): gates 1-4 of {@link wastelandRefusal}, the very
 * same, so a player sees exactly the yards they could attack or help on; of
 * gate 5 only a cleared yard is refused (a clear forgets what the yard kept,
 * so there is nothing left to show). Locked and waiting yards are seen
 * as they stand. A look takes no lock, so `busy` never refuses it.
 */
export const wastelandViewRefusal = (facts: WastelandAttackFacts): WastelandViewRefusal | null => {
  const { window, now } = facts;
  if (!runOn(window, now)) return "off";
  const slot = wastelandSlotOf(facts.baseid);
  if (!slot) return "notWasteland";
  if (!riftOpen(facts.ownerChain, window, now)) return "riftClosed";
  if (facts.attackerId !== facts.ownerId) {
    if (!facts.friends) return "notFriend";
    if (facts.owner.call?.baseid !== slot.baseid) return "noCall";
  }
  return facts.owner.cleared[slot.baseid] !== undefined ? "cleared" : null;
};

/** The refusals' plain words, for the 409 the client shows. */
export const WASTELAND_REFUSAL_WORDS: Readonly<Record<WastelandRefusal, string>> = {
  off: "The Frozen Wasteland is closed: the Frostmaw event is not running.",
  notWasteland: "That is not a Frozen Wasteland yard.",
  riftClosed: "The Frozen Rift has not opened yet.",
  notFriend: "You can only help friends.",
  noCall: "Your friend has not called for help on that yard.",
  cleared: "That yard is cleared already.",
  waiting: "That ring has not opened yet.",
  locked: "Clear the yards before it first.",
  busy: "Someone is attacking that yard right now.",
  solo: "You clear the Frozen Wasteland alone. Friends cannot help.",
  gone: "The Frozen Wasteland is gone, buried in the snow.",
  notYet: "The Frozen Rift stays until Krampus is yours.",
};

/**
 * The most damage a helping friend's attack may leave on a yard: one point
 * short of a clear (owner, 13 Dec 2026: "only the caller can clear it"). The
 * helper weakens the yard; the map's owner lands the final blow, and with it
 * the ring's prize, Frostmaw's two answers and, on the Ice Throne, the
 * Krampus claim. The landing also gives back enough of the yard's health that
 * what it keeps says the same (`helperCap.ts`).
 */
export const HELPER_MAX_DAMAGE = WASTELAND_CLEAR_DAMAGE - 1;

/** What an attack's end leaves on one yard, as the fight reports it. */
export interface WastelandResult {
  readonly baseid: string;
  /** A friend's attack on the owner's called yard: its damage stops at {@link HELPER_MAX_DAMAGE}, it never clears. */
  readonly help?: boolean;
  /** The yard's damage at the attack's end, 0-100 (with what earlier attacks left). */
  readonly damage: number;
  readonly health: Readonly<Record<string, number>>;
  /** The loot this attack took. */
  readonly loot: ResourceAmounts;
  /** The defenders the yard is left with, or undefined to keep what it had. */
  readonly monsters?: Readonly<Record<string, number>>;
  readonly now: number;
}

/** The map after an attack, and what it changed. */
export interface WastelandLanding {
  readonly record: WastelandRecord;
  /** This attack cleared the yard (the first to). */
  readonly cleared: boolean;
  /** This attack cleared the Ice Throne. */
  readonly throneCleared: boolean;
  /** This attack cleared the map's last yard: all 43 are cleared now (Frostmaw's word on it, owner 12 Dec 2026). */
  readonly mapCleared: boolean;
}

/**
 * The map after an attack on `result.baseid` (the Descent's rule): at 90%
 * damage or more the yard is cleared, forgets what it kept, and a call for
 * help on it ends; below, it keeps the fight's health and defenders and adds
 * the loot to what it has given up. A helping friend's attack never clears:
 * its damage stops at {@link HELPER_MAX_DAMAGE}. A yard already cleared (two
 * attacks raced) is left alone.
 */
export const wastelandAfter = (record: WastelandRecord, result: WastelandResult): WastelandLanding => {
  if (record.cleared[result.baseid] !== undefined) return { record, cleared: false, throneCleared: false, mapCleared: false };
  const fought = Math.max(0, Math.min(100, Math.floor(result.damage)));
  const damage = result.help ? Math.min(fought, HELPER_MAX_DAMAGE) : fought;
  const yards: Record<string, WastelandYardState> = { ...record.yards };
  if (damage >= WASTELAND_CLEAR_DAMAGE) {
    delete yards[result.baseid];
    const throneCleared = result.baseid === THRONE_BASEID;
    const cleared = { ...record.cleared, [result.baseid]: result.now };
    return {
      record: {
        ...record,
        yards,
        cleared,
        throneClearedAt: throneCleared ? result.now : record.throneClearedAt,
        call: record.call?.baseid === result.baseid ? null : record.call,
      },
      cleared: true,
      throneCleared,
      mapCleared: WASTELAND_SLOTS.every((slot) => cleared[slot.baseid] !== undefined),
    };
  }
  const before = yards[result.baseid];
  const was = before?.looted;
  const looted = { r1: was?.r1 ?? 0, r2: was?.r2 ?? 0, r3: was?.r3 ?? 0, r4: was?.r4 ?? 0 };
  for (const key of RESOURCE_KEYS) looted[key] = (looted[key] ?? 0) + Math.max(0, Math.floor(result.loot[key] ?? 0));
  const monsters = result.monsters ?? before?.monsters;
  yards[result.baseid] = { health: { ...result.health }, looted, ...(monsters && { monsters: { ...monsters } }), damage };
  return { record: { ...record, yards }, cleared: false, throneCleared: false, mapCleared: false };
};

/** One helper's attack on a friend's yard, as {@link helperShinyFor} weighs it. */
export interface HelperAttack {
  /** The attack was on a friend's map (not the attacker's own). */
  readonly isHelp: boolean;
  /** The yard's damage before this attack (what earlier attacks left), 0-100. */
  readonly damageBefore: number;
  /** The yard's damage after it as the fight left it, 0-100: before {@link HELPER_MAX_DAMAGE} holds the yard back. */
  readonly damageAfter: number;
  /** The helper was paid for this yard before, this run. */
  readonly paidForYard: boolean;
  /** Helps the helper was paid for today. */
  readonly paidToday: number;
}

/**
 * The points of damage a helper's attack added itself: the fight's damage at
 * its end less what earlier attacks left, whole points, 0-100. What
 * {@link helperShinyFor} weighs, and what the caller is shown beside the
 * helper's name (owner, 16 Dec 2026: "Helped by Shiro (+34%)").
 */
export const helperAddedDamage = (help: Pick<HelperAttack, "damageBefore" | "damageAfter">): number =>
  Math.max(0, Math.min(100, Math.floor(help.damageAfter) - Math.floor(help.damageBefore)));

/**
 * The Shiny a helper earns for this attack (owner, 12 Dec 2026: "helpers earn
 * shiny if they deal at least 20% damage [...] Each yard pays a given helper
 * once. Yes max 25 shiny a day"): the run's `helperShiny` when the attack on
 * a friend's yard added at least `helperMinDamage` points of damage itself
 * (after less before), the helper was not paid for that yard before, and is
 * under the day's `helpsPerDay`; else 0. The clear no longer pays (owner, 13
 * Dec 2026: a helper cannot clear, {@link HELPER_MAX_DAMAGE}); the points
 * are the fight's own, so a helper who flattens a yard the cap holds at 89%
 * is paid for what they did.
 */
export const helperShinyFor = (
  window: Pick<FrostWindow, "helperShiny" | "helpsPerDay" | "helperMinDamage">,
  help: HelperAttack
): number => {
  if (!help.isHelp || help.paidForYard) return 0;
  const added = Math.floor(help.damageAfter) - Math.floor(help.damageBefore);
  if (added < Math.max(0, window.helperMinDamage)) return 0;
  if (help.paidToday >= Math.max(0, Math.floor(window.helpsPerDay))) return 0;
  return Math.max(0, Math.floor(window.helperShiny));
};

/** Why a call for help is refused. */
export type WastelandCallRefusal = "off" | "riftClosed" | "notWasteland" | "cleared" | "waiting" | "locked";

/** Whether the player may call for help on `baseid` now: an open yard of their own map. */
export const callRefusal = (
  window: FrostWindow | null,
  now: number,
  chain: FrostChainRecord,
  record: WastelandRecord,
  baseid: unknown
): WastelandCallRefusal | null => {
  if (!runOn(window, now)) return "off";
  if (!riftOpen(chain, window, now)) return "riftClosed";
  const slot = wastelandSlotOf(baseid);
  if (!slot) return "notWasteland";
  const status = yardStatus(slot, record, window, now);
  return status === "open" ? null : status;
};
