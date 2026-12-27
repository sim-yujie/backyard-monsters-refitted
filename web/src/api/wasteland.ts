import { get, postJson } from "./http";
import type { ApiEnvelope, BaseLoadResponse, YardResponse } from "./types";

/**
 * The Frozen Wasteland (Frostmaw's Christmas event, server `controllers/wasteland/`):
 *
 *   GET  /api/:apiVersion/bm/wasteland/state[?owner=]   the map: own, or a friend's who called for help
 *   POST /api/:apiVersion/bm/wasteland/help  baseid     Call for help on one open yard; null ends it
 *   POST /api/:apiVersion/bm/wasteland/helped/seen upTo  the "who helped" note shown (patch 11.9)
 *   POST /api/:apiVersion/bm/wasteland/thanks/seen upTo  the helper's thank-you note shown (patch 11.10)
 *   POST /api/:apiVersion/bm/wasteland/everyday/gone     the everyday portal is under the snow
 *   POST /api/:apiVersion/bm/yard/wasteland/krampus/claim  the Ice Throne's Krampus (a yard action)
 *   POST /api/:apiVersion/bm/wasteland/dev/attack       DEV only: a stand-in attack until the fight's route exists
 *
 * The attack itself (start and landing) is the fights' (wasteland-fights).
 */

export type WastelandKind = "leaf" | "junction" | "throne";
export type WastelandYardStatus = "cleared" | "open" | "locked" | "waiting";

export interface WastelandYard {
  readonly baseid: string;
  /** 0 outer leaves, 1 outer junctions, 2 inner leaves, 3 inner junctions, 4 the throne. */
  readonly ring: number;
  /** 0-5 clockwise from the top; null for the throne. */
  readonly arm: number | null;
  /** Its place among its arm's yards of its ring. */
  readonly place: number;
  readonly kind: WastelandKind;
  /** 1-5. */
  readonly toughness: number;
  readonly status: WastelandYardStatus;
  /** Damage earlier attacks left, 0-100; absent while fresh. */
  readonly damage?: number;
  readonly fedBy: readonly string[];
  /** The frost tower types it holds: its arm's one, none on arm 6 (walls and traps), all five on the throne. */
  readonly frostTowers?: readonly number[];
}

export interface WastelandRing {
  readonly ring: number;
  readonly name: string;
  /** Unix seconds. */
  readonly opensAt: number;
  /** What one of its yards beaten flat pays: each of Twigs, Pebbles and Putty, and Goo. */
  readonly loot?: { readonly each: number; readonly goo: number };
}

export interface WastelandFriendCall {
  readonly userid: number;
  readonly username: string;
  readonly baseid: string;
  readonly at: number;
}

/**
 * A friend's help on the player's own map (patch 11.9, owner 16 Dec 2026):
 * their name and the damage their attacks on the yard added, summed. From
 * patch 11.10 paid Shiny or not: every friend whose attacks on the yard added
 * up to `helperMinDamage` points. Also the player's own help on a friend's
 * yard, for the thank-you note (`thanks`), with the friend's name.
 */
export interface WastelandHelp {
  /** The friend who helped; in `thanks`, the friend helped. */
  readonly username: string;
  /** The friend who helped (beta 13); absent in `thanks` and from an older server. */
  readonly userid?: number;
  /** The player can give them fame now (beta 13): the note offers it. */
  readonly fame?: boolean;
  readonly baseid: string;
  /** Points of damage the friend's attacks on the yard added themselves, summed. */
  readonly damage: number;
  /** Unix seconds the latest of them landed. */
  readonly at: number;
  /** The "who helped" note has shown it (on any device). */
  readonly seen: boolean;
}

export interface WastelandState extends ApiEnvelope {
  readonly on: boolean;
  readonly riftOpen: boolean;
  /** The server's clock, unix seconds. */
  readonly now: number;
  /** The run's start: day 1 begins. */
  readonly startsAt: number | null;
  readonly endsAt: number | null;
  readonly rings: readonly WastelandRing[];
  readonly yards: readonly WastelandYard[];
  readonly call: { readonly baseid: string; readonly at: number } | null;
  /** Whose map: null for the player's own. */
  readonly owner: { readonly userid: number; readonly username: string } | null;
  readonly friendCalls: readonly WastelandFriendCall[];
  /** Who helped on the own map, newest first (patch 11.9); absent from a server before it. */
  readonly helped?: readonly WastelandHelp[];
  /** The player's own helps on friends' yards not thanked yet, newest first, on the own map (patch 11.10); absent from a server before it. */
  readonly thanks?: readonly WastelandHelp[];
  readonly throne: { readonly cleared: boolean; readonly claimed: boolean; readonly claimable: boolean };
  /** Shiny a friend earns for helping on a called yard: `helperMinDamage` points of damage of their own, or the clear. */
  readonly helperShiny: number;
  /** The damage, in points of the yard, a helper's attack must add itself to be paid without clearing it. */
  readonly helperMinDamage: number;
  /** Helps the player was paid for today (UTC) and how many a day pay (patch 13.4); absent from an older server. */
  readonly helpsPaidToday?: number;
  readonly helpsPerDay?: number;
  /** Real seconds in one of the run's days: only on a dev server's fast Frostmaw clock; absent, a real day. */
  readonly daySeconds?: number;
  /** The everyday Frozen Wasteland (server `services/wasteland/everyday/`): solo, no end, a ring a day from the player's own portal. */
  readonly everyday?: true;
  /** Everyday only: over for this player, buried in the snow. */
  readonly gone?: true;
}

const PATH = "/api/:apiVersion/bm/wasteland";

/** The map: the player's own, or `owner`'s (a friend who called for help). */
export const wastelandState = (owner?: number): Promise<WastelandState> =>
  get<WastelandState>(`${PATH}/state`, owner === undefined ? {} : { owner: String(owner) });

/** Call for help on `baseid` (an open yard of the player's map); null ends the call. */
export const callForHelp = (baseid: string | null): Promise<ApiEnvelope & { readonly call: WastelandState["call"] }> =>
  postJson(`${PATH}/help`, { baseid });

/** The "who helped" note has shown the helps up to `upTo` (unix seconds): it does not come back on any device. */
export const markHelpedSeen = (upTo: number): Promise<ApiEnvelope & { readonly marked: number }> =>
  postJson(`${PATH}/helped/seen`, { upTo });

/** The thank-you note has shown the player's helps up to `upTo` (unix seconds): it does not come back on any device (patch 11.10). */
export const markThanksSeen = (upTo: number): Promise<ApiEnvelope & { readonly marked: number }> =>
  postJson(`${PATH}/thanks/seen`, { upTo });

/** What the claim reports: whether Krampus joined, and where (the cage, or frozen in the Chamber). */
export interface KrampusClaimReport {
  readonly added: boolean;
  readonly into: "cage" | "chamber" | null;
}

/**
 * The Ice Throne's Krampus into the yard's champions: into the cage, or frozen
 * in the Champion Chamber when the cage holds another champion. Refusals:
 * `krampusSoon`, `throneNotCleared`, `krampusClaimed`, `krampusNoRoom` (the
 * cage is full and there is no Chamber; the claim is kept).
 */
export const claimKrampus = (): Promise<YardResponse<KrampusClaimReport>> =>
  postJson<YardResponse<KrampusClaimReport>>("/api/:apiVersion/bm/yard/wasteland/krampus/claim", {});

/** "Krampus unlocked" was shown (patch 11.10): the main yard's load stops asking for it on any device. */
export const markKrampusSeen = (): Promise<ApiEnvelope & { readonly marked: boolean }> => postJson(`${PATH}/krampus/seen`, {});

/** The snow has covered the everyday portal: it is gone for good. Refused (`notYet`) until Krampus is claimed. */
export const markWastelandGone = (): Promise<ApiEnvelope & { readonly gone: boolean }> => postJson(`${PATH}/everyday/gone`, {});

/** DEV only: a stand-in attack on `baseid` doing `damage` (the fight's own route comes from wasteland-fights). */
export const devWastelandAttack = (
  baseid: string,
  damage: number,
  owner?: number,
): Promise<ApiEnvelope & { readonly cleared: boolean; readonly throneCleared: boolean; readonly helperShiny: number }> =>
  postJson(`${PATH}/dev/attack`, { baseid, damage, ...(owner !== undefined && { owner }) });

/**
 * A yard's View (owner, 12 Dec 2026), `GET /bm/wasteland/view?baseid=&owner=`
 * (server `controllers/wasteland/wastelandAttack.ts`): the yard as the next
 * attack would find it, damage kept, its bunkers' contents and traps left
 * out. Any yard of the own map but a cleared one; of a friend's (`owner`),
 * only the one they called for help on. Changes nothing on the server.
 */
export interface WastelandYardLook extends ApiEnvelope {
  readonly kind: "wastelandView";
  /** The yard, with `frostmaw: true` (drawn with the frost looks). */
  readonly base: Partial<BaseLoadResponse>;
  /** Whose map: null for the player's own. */
  readonly owner: number | null;
  readonly throne: boolean;
  readonly status: WastelandYardStatus;
  /** The damage earlier attacks left, 0-100. */
  readonly damage: number;
}

export const viewWastelandYard = (baseid: string, owner: number | null): Promise<WastelandYardLook> =>
  get<WastelandYardLook>(`${PATH}/view`, { baseid, ...(owner !== null && { owner: String(owner) }) });

/** The View's answer as the yard scene reads a view load. */
export const wastelandLookLoad = (look: WastelandYardLook): BaseLoadResponse =>
  ({ ...look.base, frostmaw: true }) as BaseLoadResponse;
