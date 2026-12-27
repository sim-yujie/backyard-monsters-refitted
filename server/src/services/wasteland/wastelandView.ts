import { OWNED_KRAMPUS_READY, WASTELAND_RING_NAMES, WASTELAND_RINGS } from "../../game-data/events/wastelandNumbers.js";
import { frostTowersOf } from "../../game-data/events/wastelandArms.js";
import { WASTELAND_SLOTS, type WastelandKind } from "../../game-data/events/wastelandMap.js";
import type { FrostWindow } from "../events/eventSchedule/scheduleGame.js";
import type { FrostChainRecord } from "../raids/frostChain.js";
import { riftOpen, ringOpensAt, runOn, yardStatus, type WastelandRecord, type WastelandYardStatus } from "./wasteland.js";
import { ringPayout } from "./wastelandLoot.js";
import type { FriendCall, PaidHelp } from "./wastelandStore.js";

/**
 * The map screen's answer (`GET /bm/wasteland/state`): the player's own map,
 * or a friend's they were called to help on. Read once as the screen opens
 * and again after an attack lands; nothing polls it. Pure.
 */

export interface WastelandYardView {
  readonly baseid: string;
  readonly ring: number;
  readonly arm: number | null;
  readonly place: number;
  readonly kind: WastelandKind;
  readonly toughness: number;
  readonly status: WastelandYardStatus;
  /** Damage left by earlier attacks, 0-100; absent while fresh. */
  readonly damage?: number;
  /** The base ids that must be cleared first. */
  readonly fedBy: readonly string[];
  /** The frost tower types it holds: its arm's one, none on arm 6, all five on the throne (`wastelandArms.ts`). */
  readonly frostTowers: readonly number[];
}

export interface WastelandRingView {
  readonly ring: number;
  readonly name: string;
  /** Unix seconds the ring's day starts. */
  readonly opensAt: number;
  /** What one of its yards beaten flat pays: each of Twigs, Pebbles and Putty, and Goo (`wastelandLoot.ts`). */
  readonly loot: { readonly each: number; readonly goo: number };
}

export interface WastelandView {
  /** The Frostmaw run is on. */
  readonly on: boolean;
  /** The map's owner's Frozen Rift is open: the Wasteland may be played. */
  readonly riftOpen: boolean;
  readonly now: number;
  /** The run's start (day 1 begins), and its end; null while no run is on. */
  readonly startsAt: number | null;
  readonly endsAt: number | null;
  readonly rings: readonly WastelandRingView[];
  readonly yards: readonly WastelandYardView[];
  /** The owner's open call for help. */
  readonly call: { readonly baseid: string; readonly at: number } | null;
  /** Whose map: null for the player's own. */
  readonly owner: { readonly userid: number; readonly username: string } | null;
  /** The player's friends' open calls (own map only). */
  readonly friendCalls: readonly FriendCall[];
  /**
   * Who helped (patch 11.9, owner 16 Dec 2026), own map only: the friends
   * whose attacks on one of the player's yards this run added up to
   * `helperMinDamage` points or more, paid Shiny or not (patch 11.10), each
   * with the damage their attacks added, newest first; `seen` false until the "who helped"
   * note has shown (`POST /bm/wasteland/helped/seen`). Helps paid before the
   * patch (no damage kept) are left out. Absent from older servers.
   */
  readonly helped: readonly PaidHelp[];
  /**
   * The player's own thank-you notes not shown yet (patch 11.10, owner 16 Dec
   * 2026), on their own map only (patch 11.10: a helper is back on their
   * own map after a help; a friend's map is their called yard alone): their helps on friends' yards that added up to
   * `helperMinDamage` points or more, paid or not, each with the caller's
   * name (`POST /bm/wasteland/thanks/seen`). Absent from older servers.
   */
  readonly thanks: readonly PaidHelp[];
  /** The Ice Throne: cleared this run, the Krampus claimed, and whether a claim can be made yet. */
  readonly throne: { readonly cleared: boolean; readonly claimed: boolean; readonly claimable: boolean };
  /** Shiny a friend earns for helping on a called yard: at least `helperMinDamage` points of damage (a helper never clears). */
  readonly helperShiny: number;
  /** The damage, in points of the yard, a helper's attack must add itself to be paid. */
  readonly helperMinDamage: number;
  /** Helps the player was paid for today (UTC), and how many a day pay (patch 13.4). Absent from older servers. */
  readonly helpsPaidToday: number;
  readonly helpsPerDay: number;
  /** Real seconds in one of the run's days, only on a dev server's fast Frostmaw clock (`config/FrostmawDevClock.ts`); absent: a real day. */
  readonly daySeconds?: number;
  /** The everyday Wasteland (`everyday/`): solo, with no end, each ring's day counted from the player's own portal. */
  readonly everyday?: true;
  /** Everyday only: it is over for this player, buried in the snow (or its Throne fell in the event). */
  readonly gone?: true;
}

/** The answer for `record` (already in the run, `wastelandInRun`). */
export const wastelandView = (args: {
  window: FrostWindow | null;
  now: number;
  chain: FrostChainRecord;
  record: WastelandRecord;
  owner: WastelandView["owner"];
  friendCalls: readonly FriendCall[];
  /** The owner's friends' helps (`wastelandStore.ts` `paidHelps`); ignored on a friend's map. */
  helped?: readonly PaidHelp[];
  /** The player's own unseen thank-you notes (`wastelandStore.ts` `helperThanks`); ignored on a friend's map. */
  thanks?: readonly PaidHelp[];
  /** Helps the player asking was paid for today (`wastelandStore.ts` `helpsPaidToday`). */
  helpsPaidToday?: number;
}): WastelandView => {
  const { window, now, record } = args;
  const on = runOn(window, now);
  const rings: WastelandRingView[] = on
    ? Array.from({ length: WASTELAND_RINGS }, (_, ring) => ({
        ring,
        name: WASTELAND_RING_NAMES[ring]!,
        opensAt: ringOpensAt(window, ring),
        loot: ringPayout(window, ring),
      }))
    : [];
  const yards: WastelandYardView[] = on
    ? WASTELAND_SLOTS.map((slot) => {
        const kept = record.yards[slot.baseid];
        return {
          baseid: slot.baseid,
          ring: slot.ring,
          arm: slot.arm,
          place: slot.place,
          kind: slot.kind,
          toughness: slot.toughness,
          status: yardStatus(slot, record, window, now),
          ...(kept?.damage !== undefined && { damage: kept.damage }),
          fedBy: slot.fedBy.map((index) => WASTELAND_SLOTS[index]!.baseid),
          frostTowers: frostTowersOf(slot),
        };
      })
    : [];
  const cleared = record.throneClearedAt !== null;
  return {
    on,
    riftOpen: riftOpen(args.chain, window, now),
    now,
    startsAt: on ? window.startsAt : null,
    endsAt: on ? window.endsAt : null,
    rings,
    yards,
    call: record.call,
    owner: args.owner,
    friendCalls: args.friendCalls,
    helped: on && args.owner === null ? (args.helped ?? []) : [],
    thanks: on && args.owner === null ? (args.thanks ?? []) : [],
    throne: {
      cleared,
      claimed: record.krampusClaimedAt !== null,
      claimable: OWNED_KRAMPUS_READY && cleared && record.krampusClaimedAt === null,
    },
    helperShiny: on ? window.helperShiny : 0,
    helperMinDamage: on ? window.helperMinDamage : 0,
    helpsPaidToday: on ? (args.helpsPaidToday ?? 0) : 0,
    helpsPerDay: on ? Math.max(0, Math.floor(window.helpsPerDay)) : 0,
    ...(on && window.daySeconds !== undefined && { daySeconds: window.daySeconds }),
  };
};
