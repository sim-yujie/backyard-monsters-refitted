import type { EntityManager } from "@mikro-orm/core";
import type { EntityManager as SqlEntityManager } from "@mikro-orm/postgresql";

import { dayOf } from "../../config/FrostmawDevClock.js";
import { Status } from "../../enums/StatusCodes.js";
import {
  WASTELAND_CLEAR_PRIZES,
  WASTELAND_HELPER_MIN_DAMAGE,
  WASTELAND_HELPER_SHINY,
  WASTELAND_HELPS_PER_DAY,
  WASTELAND_LOOT_EACH,
  WASTELAND_LOOT_GOO,
  WASTELAND_RING_DAYS,
  type WastelandClearPrize,
} from "../../game-data/events/wastelandNumbers.js";
import { wastelandSlotOf, type WastelandSlot } from "../../game-data/events/wastelandMap.js";
import type { ResourceAmounts } from "../../game-rules/combat/index.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { redis } from "../../server.js";
import type { SaveData } from "../../types/EntityData.js";
import { ATTACK_SESSION_TTL } from "../base/attackSession.js";
import { coinStore } from "../events/eventCoins.js";
import { gameSchedule } from "../events/eventSchedule/scheduleCache.js";
import type { FrostWindow } from "../events/eventSchedule/scheduleGame.js";
import { mayVisit } from "../friends/friendFlags.js";
import { everydayMap, everydayMapWindow, everydayRefusal, openedChain } from "./everyday/everyday.js";
import { lockEveryday, readEveryday, writeEverydayMap } from "./everyday/everydayStore.js";
import { everydayOn } from "./everyday/everydaySwitch.js";
import { payFrostPrize, readFrostChain } from "../raids/frostChainStore.js";
import { frostWindowAt } from "../raids/frostRaid.js";
import {
  HELPER_MAX_DAMAGE,
  WASTELAND_REFUSAL_WORDS,
  helperAddedDamage,
  helperShinyFor,
  wastelandAfter,
  wastelandInRun,
  wastelandRefusal,
  wastelandViewRefusal,
  yardStatus,
  type WastelandAttackFacts,
  type WastelandRefusal,
  type WastelandYardState,
  type WastelandYardStatus,
} from "./wasteland.js";
import { wastelandYardOf } from "./wastelandLayouts.js";
import { ringPayout } from "./wastelandLoot.js";
import {
  addShinyToMainYard,
  helperPaidFacts,
  lockWasteland,
  readWasteland,
  recordHelp,
  recordUnpaidHelp,
  writeWasteland,
} from "./wastelandStore.js";

/**
 * The two calls the Wasteland's fights make (agreed with wasteland-fights,
 * 8 Dec 2026). The fight itself (the attack session and its landing, the
 * frost defences, the throne's boss Krampus) is theirs; the map's rules and
 * what a yard keeps are these.
 *
 * - {@link wastelandAttackGate} at the attack's start: may it start, the
 *   yard to serve (fresh layout and loot) and what the yard kept from
 *   earlier attacks. It takes the yard's lock: one attack at a time on one
 *   yard of one map, the owner's or a helping friend's.
 * - {@link landWastelandYard} in the landing's own transaction: writes what
 *   the yard keeps, or clears it (the owner only: a helping friend's attack
 *   stops at 89%); pays a helping friend's Shiny; marks the throne. Then
 *   lets the yard's lock go.
 * - {@link releaseWastelandYard} when an attack ends without landing (called
 *   off in its warning, the session lapsed).
 *
 * With no Frostmaw run on, the same calls serve the everyday Wasteland
 * (`everyday/`) while the owner has it switched on: the player's own map
 * only, in its own table. An attack carries which of the two it is
 * (`everyday`), so it lands on the map it started on whatever has begun or
 * ended meanwhile.
 */

/** A refused Wasteland attack or call: 409, its reason and plain words. */
export const wastelandRefusedErr = (reason: WastelandRefusal | string, detail: object = {}) =>
  new ClientSafeError({
    message: (WASTELAND_REFUSAL_WORDS as Record<string, string>)[reason] ?? "That cannot be done in the Frozen Wasteland now.",
    status: Status.CONFLICT,
    data: { reason, ...detail },
    isClientFriendly: true,
  });

/** The yard lock's key: one attack at a time on one yard of one player's map. */
export const wastelandYardLockKey = (ownerId: number, baseid: string): string => `wasteland-yard:${ownerId}:${baseid}`;

/** The run's numbers when the run that started at `runStart` is no longer in the schedule (it ended, or was moved). */
const DEFAULT_NUMBERS = {
  ringDays: WASTELAND_RING_DAYS,
  lootEach: WASTELAND_LOOT_EACH,
  lootGoo: WASTELAND_LOOT_GOO,
  helperShiny: WASTELAND_HELPER_SHINY,
  helpsPerDay: WASTELAND_HELPS_PER_DAY,
  helperMinDamage: WASTELAND_HELPER_MIN_DAMAGE,
};

/** The Frostmaw run that started at `runStart`, from the stored schedule. */
export const frostRunOf = (runStart: number, windows: readonly FrostWindow[] = gameSchedule().frost): FrostWindow | null =>
  windows.find((window) => window.startsAt === runStart) ?? null;

/** What the start gets back. */
export interface WastelandAttackGrant {
  readonly slot: WastelandSlot;
  /** The run the attack belongs to: pass it back to {@link landWastelandYard}. */
  readonly runStart: number;
  /** The yard fresh: its layout under its base id, with its ring's loot (`resources`). Put the frost defences on it. */
  readonly yard: SaveData;
  /** The everyday Wasteland's yard, not a run's: pass it back too. */
  readonly everyday?: true;
  /** What it kept from earlier attacks on this map; undefined: fresh. Apply as Descent does (`servedDescentYard`). */
  readonly kept: WastelandYardState | undefined;
}

/**
 * At an attack's start: may `attackerId` attack `baseid` of `ownerId`'s map
 * now (`wasteland.ts` `wastelandRefusal`)? Takes the yard's lock for the
 * attack session's life.
 *
 * @param ownerId - Whose map: the attacker's own, or a friend's who called for help on this yard.
 * @param now - Unix seconds.
 * @throws {ClientSafeError} 409 `wastelandRefusedErr` when it may not.
 */
export const wastelandAttackGate = async (
  em: EntityManager,
  args: { attackerId: number; ownerId: number; baseid: string; now: number; window?: FrostWindow | null }
): Promise<WastelandAttackGrant> => {
  const { attackerId, ownerId, baseid } = args;
  const facts = await readGateFacts(em, args);
  const refusal = wastelandRefusal(facts);
  if (refusal) throw wastelandRefusedErr(refusal, { baseid });
  const slot = wastelandSlotOf(baseid)!;

  const key = wastelandYardLockKey(ownerId, slot.baseid);
  const took = await redis.set(key, String(attackerId), "EX", String(ATTACK_SESSION_TTL), "NX");
  if (took !== "OK") {
    const holder = await redis.get(key);
    if (holder !== String(attackerId)) throw wastelandRefusedErr("busy", { baseid });
    await redis.expire(key, ATTACK_SESSION_TTL);
  }

  return grantOf(facts, slot);
};

/** What the View gets back: the grant an attack would get now, and where the yard stands. */
export interface WastelandViewGrant extends WastelandAttackGrant {
  readonly status: WastelandYardStatus;
}

/**
 * A look at `baseid` of `ownerId`'s map (owner, 12 Dec 2026, the yard's
 * View): the same reads and the same yard as {@link wastelandAttackGate}
 * hands an attack starting now, so the two can never differ, with only the
 * look's own rules (`wastelandViewRefusal`: any yard of the own map but a
 * cleared one, a friend's only the yard they called for help on). Reads
 * only: no lock, nothing written.
 *
 * @throws {ClientSafeError} 409 `wastelandRefusedErr` when it may not.
 */
export const wastelandViewGate = async (
  em: EntityManager,
  args: { viewerId: number; ownerId: number; baseid: string; now: number; window?: FrostWindow | null }
): Promise<WastelandViewGrant> => {
  const facts = await readGateFacts(em, { ...args, attackerId: args.viewerId });
  const refusal = wastelandViewRefusal(facts);
  if (refusal) throw wastelandRefusedErr(refusal, { baseid: args.baseid });
  const slot = wastelandSlotOf(args.baseid)!;
  return { ...grantOf(facts, slot), status: yardStatus(slot, facts.owner, facts.window!, facts.now) };
};

type GateFacts = WastelandAttackFacts & { readonly everyday?: true };

/**
 * What the attack's gate and the View read, read once: the run, the owner's
 * chain and map in it, the two being friends. With no run on, the everyday
 * Wasteland's while it is switched on, whose own refusals are thrown here.
 */
const readGateFacts = async (
  em: EntityManager,
  args: { attackerId: number; ownerId: number; baseid: string; now: number; window?: FrostWindow | null }
): Promise<GateFacts> => {
  const { attackerId, ownerId, baseid, now } = args;
  const window = args.window === undefined ? frostWindowAt(now) : args.window;
  if (args.window === undefined && window === null && (await everydayOn(em))) return everydayGateFacts(em, args);
  const [ownerChain, stored, friends] = await Promise.all([
    readFrostChain(em, ownerId),
    readWasteland(em, ownerId),
    attackerId === ownerId ? Promise.resolve(true) : mayVisit(em as SqlEntityManager, attackerId, ownerId),
  ]);
  const owner = window ? wastelandInRun(stored, window) : stored;
  return { window, now, baseid, attackerId, ownerId, ownerChain, owner, friends };
};

/** The everyday Wasteland's facts, in the event's shape: its own window, never a friend's map. */
const everydayGateFacts = async (
  em: EntityManager,
  { attackerId, ownerId, baseid, now }: { attackerId: number; ownerId: number; baseid: string; now: number }
): Promise<GateFacts> => {
  const player = await readEveryday(em, attackerId);
  const refusal = everydayRefusal(player, { attackerId, ownerId, baseid });
  if (refusal) throw wastelandRefusedErr(refusal, { baseid });
  const { record } = player;
  return {
    window: everydayMapWindow(record.openedAt!),
    now,
    baseid,
    attackerId,
    ownerId,
    ownerChain: openedChain(record),
    owner: everydayMap(record),
    friends: true,
    everyday: true,
  };
};

/** The yard both serve, once the rules passed (the run is on): its fresh layout and loot, and what it kept. */
const grantOf = (facts: GateFacts, slot: WastelandSlot): WastelandAttackGrant => {
  const window = facts.window!;
  return {
    slot,
    runStart: window.startsAt,
    // On Drift, Gate and Hollow the yard the map's owner is dealt (`wastelandYardPools.ts`).
    yard: wastelandYardOf(slot, ringPayout(window, slot.ring), facts.ownerId),
    kept: facts.owner.yards[slot.baseid],
    ...(facts.everyday && { everyday: true as const }),
  };
};

/** Lets the yard's lock go, if `attackerId` holds it. */
export const releaseWastelandYard = async (ownerId: number, baseid: string, attackerId: number): Promise<void> => {
  const key = wastelandYardLockKey(ownerId, baseid);
  if ((await redis.get(key)) === String(attackerId)) await redis.del(key);
};

/** What the landing gets back. */
export interface WastelandLandingReport {
  /** The yard's damage it keeps now, 0-100: a helper's held at `HELPER_MAX_DAMAGE`. */
  readonly damage: number;
  /** A helper's attack passed the cap: the yard is held at `HELPER_MAX_DAMAGE` for its owner to finish. */
  readonly capped: boolean;
  /** This attack cleared the yard (only ever the map's owner's). */
  readonly cleared: boolean;
  /** This attack cleared the Ice Throne: the owner may claim the Krampus. */
  readonly throneCleared: boolean;
  /** This attack cleared the map's last yard (all 43 cleared). */
  readonly mapCleared: boolean;
  /** Shiny paid to the helping attacker's main yard, cleared or not (already credited here: do not credit it again). */
  readonly helperShiny: number;
  /**
   * The clear's prize paid to the map's owner clearing their own yard
   * (`WASTELAND_CLEAR_PRIZES`; already paid here): Glimmers to the event coins,
   * Shiny to the main yard. Nothing for a helping friend.
   */
  readonly prize: WastelandClearPrize;
  /** The winter trophy the fallen Throne paid (already paid here), or null: no Throne, or had before. */
  readonly decoration: number | null;
}

const NO_PRIZE: WastelandClearPrize = { glimmers: 0, shiny: 0 };

/** The award key of a yard's clear prize: once per player, run and yard. */
export const wastelandPrizeKey = (runStart: number, baseid: string): string => `wasteland:${runStart}:${baseid}`;

/** The same on the everyday map: once per player and yard, ever (a yard cleared in the event pays again here). */
export const everydayPrizeKey = (baseid: string): string => `wasteland-everyday:${baseid}`;

/**
 * Pays `userid` the clear prize of `baseid`'s ring (`WASTELAND_CLEAR_PRIZES`):
 * Glimmers through the event coin store under an award key per run and yard
 * (a second call pays nothing), Shiny to the main yard. Called once per clear,
 * inside the landing's transaction, after the yard's clear was written.
 *
 * @param key - The award key: {@link wastelandPrizeKey} or {@link everydayPrizeKey}.
 */
export const payWastelandClearPrize = async (
  em: EntityManager,
  userid: number,
  key: string,
  baseid: string,
): Promise<WastelandClearPrize> => {
  const slot = wastelandSlotOf(baseid);
  const prize = slot ? (WASTELAND_CLEAR_PRIZES[slot.ring] ?? NO_PRIZE) : NO_PRIZE;
  let glimmers = 0;
  if (prize.glimmers > 0) {
    const paid = await coinStore().grant(em, userid, prize.glimmers, "wasteland-clear", key);
    if (paid !== null) glimmers = prize.glimmers;
  }
  if (prize.shiny > 0) await addShinyToMainYard(em, userid, prize.shiny);
  return { glimmers, shiny: prize.shiny };
};

/**
 * In an attack's landing, inside its transaction: what the fight left on the
 * yard (`wasteland.ts` `wastelandAfter`). A helping friend's attack never
 * clears it: the yard keeps at most `HELPER_MAX_DAMAGE` (owner, 13 Dec 2026),
 * so the clear, its prize and the Throne's Krampus are the owner's alone. A
 * helper whose attack added at least the run's `helperMinDamage` points of
 * damage itself (the fight's damage at its end, less what the yard kept from
 * earlier attacks) is paid the run's Shiny (`helperShinyFor`), credited to
 * their main yard here as an addition.
 *
 * @param damage - The yard's damage at the attack's end as the fight left it, 0-100, counting what earlier attacks left.
 * @param health - The yard's `buildinghealthdata` to keep: for a helper past the cap, already held back (`helperCap.ts`).
 * @param monsters - Its defenders left, or undefined to keep what it had.
 * @param loot - What this attack took.
 */
export const landWastelandYard = async (
  em: EntityManager,
  args: {
    attackerId: number;
    ownerId: number;
    runStart: number;
    baseid: string;
    damage: number;
    health: Readonly<Record<string, number>>;
    monsters?: Readonly<Record<string, number>>;
    loot: ResourceAmounts;
    now: number;
    /** The attack's grant said so ({@link WastelandAttackGrant.everyday}): it lands on the everyday map. */
    everyday?: boolean;
  }
): Promise<WastelandLandingReport> => {
  const { attackerId, ownerId, runStart, baseid, now } = args;
  if (args.everyday) return landEverydayYard(em, args);
  const record = await lockWasteland(em, ownerId, runStart);
  // What earlier attacks left, for the helper's own share; null: cleared before this attack landed (a race).
  const damageBefore = record.cleared[baseid] !== undefined ? null : (record.yards[baseid]?.damage ?? 0);
  const help = attackerId !== ownerId;
  const landing = wastelandAfter(record, {
    baseid,
    help,
    damage: args.damage,
    health: args.health,
    loot: args.loot,
    now,
    ...(args.monsters && { monsters: args.monsters }),
  });
  if (landing.record !== record) await writeWasteland(em, ownerId, landing.record);

  let helperShiny = 0;
  if (help && damageBefore !== null) {
    const numbers = frostRunOf(runStart) ?? DEFAULT_NUMBERS;
    const facts = await helperPaidFacts(em, attackerId, ownerId, runStart, baseid, now, dayOf(frostRunOf(runStart)));
    const attack = { damageBefore, damageAfter: Math.max(0, Math.min(100, args.damage)) };
    const shiny = helperShinyFor(numbers, { isHelp: true, ...attack, ...facts });
    // The points the helper added are kept with the help, summed over their attacks on the yard: the caller is
    // shown them by the helper's name (patch 11.9), paid or not (patch 11.10). A help that paid nothing is kept
    // as such (`shiny` 0), and the Shiny's counts read paid rows only, so keeping it changes no payment.
    const added = helperAddedDamage(attack);
    if (shiny > 0 && (await recordHelp(em, attackerId, ownerId, runStart, baseid, shiny, now, added))) {
      await addShinyToMainYard(em, attackerId, shiny);
      helperShiny = shiny;
    } else {
      await recordUnpaidHelp(em, attackerId, ownerId, runStart, baseid, now, added);
    }
  }
  // The owner clearing their own yard: the ring's prize (a clear is written once, under the record's lock).
  const prize = attackerId === ownerId && landing.cleared ? await payWastelandClearPrize(em, ownerId, wastelandPrizeKey(runStart, baseid), baseid) : NO_PRIZE;
  const decoration = attackerId === ownerId && landing.throneCleared ? await payFrostPrize(em, ownerId, now) : null;
  await releaseWastelandYard(ownerId, baseid, attackerId);
  const fought = Math.max(0, Math.min(100, Math.floor(args.damage)));
  const capped = help && fought > HELPER_MAX_DAMAGE;
  return {
    damage: capped ? HELPER_MAX_DAMAGE : fought,
    capped,
    cleared: landing.cleared,
    throneCleared: landing.throneCleared,
    mapCleared: landing.mapCleared,
    helperShiny,
    prize,
    decoration,
  };
};

/**
 * The same on the everyday map: always the player's own, so no cap and no
 * helper. The clear pays the event's Glimmers and Shiny; the Throne pays no
 * trophy and no title, the event's marks (owner, 27 Dec 2026).
 */
const landEverydayYard = async (
  em: EntityManager,
  args: Parameters<typeof landWastelandYard>[1]
): Promise<WastelandLandingReport> => {
  const { attackerId, ownerId, baseid, now } = args;
  if (attackerId !== ownerId) throw wastelandRefusedErr("solo", { baseid });
  const map = everydayMap(await lockEveryday(em, ownerId));
  const landing = wastelandAfter(map, {
    baseid,
    damage: args.damage,
    health: args.health,
    loot: args.loot,
    now,
    ...(args.monsters && { monsters: args.monsters }),
  });
  if (landing.record !== map) await writeEverydayMap(em, ownerId, landing.record);
  const prize = landing.cleared ? await payWastelandClearPrize(em, ownerId, everydayPrizeKey(baseid), baseid) : NO_PRIZE;
  await releaseWastelandYard(ownerId, baseid, attackerId);
  return {
    damage: Math.max(0, Math.min(100, Math.floor(args.damage))),
    capped: false,
    cleared: landing.cleared,
    throneCleared: landing.throneCleared,
    mapCleared: landing.mapCleared,
    helperShiny: 0,
    prize,
    decoration: null,
  };
};
