import type { BrukkargPowers } from "../../../game-rules/combat/brukkarg.js";
import type { CombatTargetKind } from "../../../game-rules/combat/index.js";
import { TRAP_TYPES as RULES_TRAP_TYPES } from "../../../game-rules/combat/damagePercent.js";
import type { JsonObject } from "../../../types/JsonObject.js";
import { MAX_CHECKPOINT_TICK, parseFlingLog } from "../attackCheckpoint.js";
import type { AttackSession } from "../attackSession.js";
import type { AbandonedDefender, AbandonedInput, AbandonedOutcome } from "./abandonedAttack.js";
import {
  fightableLog,
  foughtAcademy,
  wholeAmounts,
  withFrozenChampions,
  type LootAttacker,
  type ReplayedLoot,
} from "./attackLoot.js";
import { fallenIn } from "./bunkerGarrison.js";
import { knowsBrukkargPowers, stampPlays } from "./rulesStamp.js";
import { FOMOR_STAYS_RULES } from "../../../game-rules/combat/rulesCompat.js";
import { RULES_VERSION } from "../../defences/rulesVersion.js";
import { dropCheckConfig } from "../../../config/CombatConfig.js";

/**
 * The battle an attack fought, as the server works it out (issue #23, C3).
 *
 * The attack save that ends an attack and the finaliser of one left without
 * a save both run the same replay: the fling log cut down to what the attacker
 * could have fought (`fightableLog`), over the pool and at the level the attack
 * load served (the session), up to the moment the attack ended, and derive
 * everything the battle changed from it: the defender's health, damage,
 * `destroyed` and fired traps, both sides' loot, the attacker's champions and
 * siege. The finaliser takes the moment from its checkpoint; the save from the
 * `tick` the client sends, its own battle clock, which bounds nothing more
 * than the attack's longest end already did.
 *
 * Pure: the callers read the rows and run the replay in a worker
 * (`replayRunner.ts`).
 */

/**
 * The tick a save's battle is replayed to: the client's clock, whole, never
 * past the attack's longest end (`MAX_CHECKPOINT_TICK`). A save without one is
 * replayed to that end, which is the most any battle could have done.
 *
 * @param sent - The save's `tick`, as parsed.
 */
export const battleTick = (sent: unknown): number => {
  const tick = Number(sent);
  return Number.isFinite(tick) && tick >= 0 ? Math.min(Math.floor(tick), MAX_CHECKPOINT_TICK) : MAX_CHECKPOINT_TICK;
};

/** The defender's row as the replay reads it, with the pool it draws from now. */
export interface BattleDefender {
  readonly type: string;
  readonly buildingdata: JsonObject | null | undefined;
  readonly buildinghealthdata: JsonObject | null | undefined;
  readonly resources: JsonObject | null | undefined;
  readonly height?: number;
  /** The engine's kind of yard, when the row's `type` does not say it (`AbandonedDefender.kind`). */
  readonly kind?: CombatTargetKind;
}

/** The attacker's main save as the replay reads it. */
export interface BattleAttacker extends LootAttacker {
  readonly siege?: JsonObject | null;
}

/**
 * The older rules versions that already keep health whole, as Flash's does
 * (player report, Reii, 25 Nov 2026): patch 8.7's, `92ea2dbbfe06531c`, and
 * beta 9's with it, `723a6cab98c42278`. Both fight Krallen by patch 8.6's
 * rules too. An attack started on 8.7 and landed after beta 9 went live, or
 * on beta 9 before main's 8.7 was merged back, keeps both. Beta 9 as it went
 * live, `15bf255b01aafabc`, keeps both too: an attack started on it and
 * landed after patch 9.1's twig and pebble blast or beta 10's rebalance moved
 * the version. 9.1's and 9.2's, `90eed38ba0369a60`, keep both: an attack
 * started on them and landed after patch 9.3 or beta 10 went live. Beta 10
 * before main's 9.1 was merged back, `a332754d0da35501`, keeps both too, and so
 * does patch 9.3 as it went live, `01545754b36f7e91` (Korath's habits): an
 * attack started on it and landed after patch 9.4 or beta 10 went live. Beta 10
 * before main's 9.3 was merged back, `0ef5e733bb9791ac`, keeps both too, and so
 * does beta 10 before main's 9.4 was merged back, `1fcca3d9e14dafab`. Patch 9.4
 * as it went live, `d84f0083e522b278` (whole zombie health), keeps both too: an
 * attack started on it and landed after beta 10 went live. Beta 10 after
 * main's 9.4 was merged back, `ec7a25ee8ac7348a`, keeps both too: an attack
 * started on it and landed after a caged champion's power cap was lifted.
 * So does beta 10 with the cap lifted, `ab679a9211344ade`: an attack started
 * on it and landed after the champion pentagon (1 Dec 2026) went in. Patch
 * 9.4's and 9.5's, `d84f0083e522b278`, keep both on main too, and so does
 * patch 9.6 as it went live, `8021e5803bbdf2e4` (powerless Korath): an attack
 * started on it and landed after beta 10 went live. So does beta 10 with the
 * champion pentagon, `82b85d011f8e0b63`: an attack started on it and landed
 * after main's 9.6 was merged back, or after the longer flyer reach (1 Dec
 * 2026) and the engine's end counts (2 Dec 2026) went in. And so does beta 10
 * after main's 9.6 was merged back, `3f7ffb103a0aa6d9`: an attack started on
 * it and landed after the longer flyer reach and the engine's end counts went
 * in. Beta 10 as it went live, `340b93ee964833b5`, and patch 10.1 as it went
 * live, `b084806ece6e0414`, keep both too: an attack started on either and
 * landed after Korath's Breath of Fire pace (5 Dec 2026) or patch 10.2's wall
 * rule (an attacker on foot keeps out of walls on a chase, 6 Dec 2026) went
 * live. So do patch 10.2 as it went live, `15009a6a1f6fa5ab` (the wall rule
 * without Korath's pace), and the next release's before main's 10.2 was merged
 * back, `6239b6e68dbf2598` (Korath's pace without the wall rule): an attack
 * started on either and landed after the two came together. So does the next
 * release's with the two together, `856092291f2922f3`: an attack started on
 * it and landed after the owner's footprint-cells fix (9 Dec 2026; creeps
 * keep out of walls anchored off the 10-unit lattice and never cut a wall's
 * corner) went in. So does the next release's with the footprint-cells fix,
 * `dfe1f6888b18c567`, and the same rules after the pathing flood's speed-up
 * (9 Dec 2026, no route moved), `cdae5a3832b6b6e9`: an attack started on
 * either and landed after the Frostmaw event (its frost defences and the
 * owned Krampus) was merged in. So does the Frostmaw merge's own,
 * `6c06b68b18898d29`: an attack started on it and landed after the
 * Wasteland's frost bunkers (12 Dec 2026) went in. So does patch 11.3 as it
 * went live, `3786c1502abf5f77` (the frost bunkers), in each list below: an
 * attack started on it and landed after patch 11.4's real "Aerial Defense
 * first" for Fomor went live, or after the bigger Inferno yard (beta 12: the
 * Under Hall's health at levels 7-10, the Compound's level 6 room at 1,500)
 * and beta 12's Brimstone runes went in. So do patch 11.4 as it went live,
 * `e44cabcd987c9e9c` (Fomor's "Aerial Defense first"), beta 12's before
 * main's 11.4 was merged back, `3337ce6a175ddb8c` (the bigger Inferno yard
 * and the Brimstone runes), Gobbard's (IC9, beta 12's Cinder Pit monster,
 * 13 Dec 2026), `e402ea236443c957`, Gobbard's with his range cut to 240
 * (owner, 13 Dec 2026), `860507092423084b`, and beta 12's after main's 11.4
 * was merged back, `70195a43d1495a5f`: an attack started on any of them and
 * landed after the Pit and 11.4 came together. Gobbard touches no older army.
 * So does beta 12's with the Pit and 11.4 together, `0f5a118e38298d87`: the
 * owner raised the version for Inferno monsters at their Inferno Academy level
 * on the main yard and outposts (14 Dec 2026, "Hide safe replay"), which
 * changes no rule, so an attack started on it and landed after keeps them all.
 */
const WHOLE_HEALTH_RULES_SINCE_8_7: readonly string[] = [
  "92ea2dbbfe06531c",
  "723a6cab98c42278",
  "15bf255b01aafabc",
  "90eed38ba0369a60",
  "a332754d0da35501",
  "01545754b36f7e91",
  "0ef5e733bb9791ac",
  "1fcca3d9e14dafab",
  "d84f0083e522b278",
  "ec7a25ee8ac7348a",
  "ab679a9211344ade",
  "8021e5803bbdf2e4",
  "82b85d011f8e0b63",
  "3f7ffb103a0aa6d9",
  "340b93ee964833b5",
  "b084806ece6e0414",
  "15009a6a1f6fa5ab",
  "6239b6e68dbf2598",
  "856092291f2922f3",
  "dfe1f6888b18c567",
  "cdae5a3832b6b6e9",
  "6c06b68b18898d29",
  "3786c1502abf5f77",
  "e44cabcd987c9e9c",
  "3337ce6a175ddb8c",
  "e402ea236443c957",
  "860507092423084b",
  "70195a43d1495a5f",
  "0f5a118e38298d87",
];

/**
 * The older rules versions that already raise a Rezghul's zombie on a whole
 * full health (patch 9.4, owner's option 1, 30 Nov 2026;
 * `BattleOptions.wholeZombieHealth`): patch 9.4's as it went live,
 * `d84f0083e522b278`, so an attack started on it and landed after beta 10
 * went live keeps it, and so does beta 10's after main's 9.4 was merged back,
 * `ec7a25ee8ac7348a`, which a caged champion's lifted power cap replaced,
 * and beta 10's with the cap lifted, `ab679a9211344ade`, which the champion
 * pentagon (1 Dec 2026) replaced. Patch 9.6's as it went live,
 * `8021e5803bbdf2e4`, keeps it too (an attack started on it and landed after
 * beta 10 went live), and so does beta 10's with the champion pentagon,
 * `82b85d011f8e0b63`, which main's 9.6 merged back (and, on its own branch,
 * the longer flyer reach and the engine's end counts) replaced, and beta 10's
 * after main's 9.6 was merged back, `3f7ffb103a0aa6d9`, which the longer
 * flyer reach (1 Dec 2026) and the engine's end counts (2 Dec 2026) replaced.
 * Beta 10's as it went live, `340b93ee964833b5`, and patch 10.1's,
 * `b084806ece6e0414`, keep it too: Korath's Breath of Fire pace (5 Dec 2026)
 * and patch 10.2's wall rule (6 Dec 2026) replaced them. So do patch 10.2's
 * as it went live, `15009a6a1f6fa5ab`, and the next release's before main's
 * 10.2 was merged back, `6239b6e68dbf2598`, which the two together replaced,
 * and the next release's with the two together, `856092291f2922f3`, which
 * the owner's footprint-cells fix (9 Dec 2026) replaced, and the next
 * release's with that fix, `dfe1f6888b18c567`, and the same after the
 * pathing flood's speed-up, `cdae5a3832b6b6e9`, which the Frostmaw event's
 * merge (9 Dec 2026) replaced, and the Frostmaw merge's own,
 * `6c06b68b18898d29`, which the Wasteland's frost bunkers (12 Dec 2026)
 * replaced, and patch 11.3's as it went live, `3786c1502abf5f77`, which
 * patch 11.4's real "Aerial Defense first" for Fomor and beta 12's Brimstone
 * runes replaced, and patch 11.4's as it went live, `e44cabcd987c9e9c`,
 * beta 12's before main's 11.4 was merged back, `3337ce6a175ddb8c`,
 * Gobbard's (IC9, 13 Dec 2026), `e402ea236443c957`, Gobbard's with his range
 * cut to 240, `860507092423084b`, and beta 12's after main's 11.4 was merged
 * back, `70195a43d1495a5f`, which the Pit and 11.4 together replaced, and
 * beta 12's with the two together, `0f5a118e38298d87`, which the owner's
 * version raise for Inferno monsters at their Inferno Academy level (14 Dec
 * 2026) replaced. Every older version raises on the fraction, beta 10's before main's 9.4 was
 * merged back (`1fcca3d9e14dafab`) too. When a later change moves the version
 * again, list the one it replaces here (and in
 * {@link WHOLE_HEALTH_RULES_SINCE_8_7}).
 */
const WHOLE_ZOMBIE_HEALTH_RULES_SINCE_9_4: readonly string[] = [
  "d84f0083e522b278",
  "ec7a25ee8ac7348a",
  "ab679a9211344ade",
  "8021e5803bbdf2e4",
  "82b85d011f8e0b63",
  "3f7ffb103a0aa6d9",
  "340b93ee964833b5",
  "b084806ece6e0414",
  "15009a6a1f6fa5ab",
  "6239b6e68dbf2598",
  "856092291f2922f3",
  "dfe1f6888b18c567",
  "cdae5a3832b6b6e9",
  "6c06b68b18898d29",
  "3786c1502abf5f77",
  "e44cabcd987c9e9c",
  "3337ce6a175ddb8c",
  "e402ea236443c957",
  "860507092423084b",
  "70195a43d1495a5f",
  "0f5a118e38298d87",
];

/**
 * The rules versions that fight Korath with no powers: patch 9.6's own,
 * `8021e5803bbdf2e4` (owner, 1 Dec 2026: "remove all abilities for korath in
 * BETA 9"; `BattleOptions.powerlessKorath`), and no other. Beta 10 gives his
 * powers back, unlocked with event gems, so its own rules fight him with the
 * powers his power level gives, as every version before 9.6 did; only an
 * attack started on 9.6 and landed after beta 10 went live replays him
 * powerless, as it was fought. Unlike the lists above, this one does not
 * grow when a later change moves the version: beta 10's own rules never
 * take his powers away.
 */
const POWERLESS_KORATH_RULES_9_6: readonly string[] = ["8021e5803bbdf2e4"];

/**
 * The older rules versions that already keep an attacker on foot out of a
 * standing wall on a chase (patch 10.2's wall rule, owner's fix B, desk
 * gorgo-wall, 6 Dec 2026; `BattleOptions.wallStopsChase`): patch 10.2's as it
 * went live, `15009a6a1f6fa5ab`, so an attack started on it and landed after
 * the next release goes live keeps it. Every other older version, this
 * branch's `6239b6e68dbf2598` (Korath's Breath of Fire pace before main's 10.2
 * was merged back) among them, replays with its attackers walking through
 * walls at a defender, as it was fought. The next release's with Korath's
 * pace and the wall rule together, `856092291f2922f3`, keeps it too: the
 * owner's footprint-cells fix (9 Dec 2026) replaced it. So does the next
 * release's with that fix, `dfe1f6888b18c567`, and the same after the
 * pathing flood's speed-up, `cdae5a3832b6b6e9`: the Frostmaw event's merge
 * (9 Dec 2026) replaced them, and the Frostmaw merge's own,
 * `6c06b68b18898d29`, which the Wasteland's frost bunkers (12 Dec 2026)
 * replaced, and patch 11.3's as it went live, `3786c1502abf5f77`, which
 * patch 11.4's real "Aerial Defense first" for Fomor and beta 12's Brimstone
 * runes replaced, and patch 11.4's as it went live, `e44cabcd987c9e9c`,
 * beta 12's before main's 11.4 was merged back, `3337ce6a175ddb8c`,
 * Gobbard's (IC9, 13 Dec 2026), `e402ea236443c957`, Gobbard's with his range
 * cut to 240, `860507092423084b`, and beta 12's after main's 11.4 was merged
 * back, `70195a43d1495a5f`, which the Pit and 11.4 together replaced, and
 * beta 12's with the two together, `0f5a118e38298d87`, which the owner's
 * version raise for Inferno monsters at their Inferno Academy level (14 Dec
 * 2026) replaced. When a later change moves the version again, list the one
 * it replaces here.
 */
const WALL_STOPS_CHASE_RULES_10_2: readonly string[] = [
  "15009a6a1f6fa5ab",
  "856092291f2922f3",
  "dfe1f6888b18c567",
  "cdae5a3832b6b6e9",
  "6c06b68b18898d29",
  "3786c1502abf5f77",
  "e44cabcd987c9e9c",
  "3337ce6a175ddb8c",
  "e402ea236443c957",
  "860507092423084b",
  "70195a43d1495a5f",
  "0f5a118e38298d87",
];

/**
 * The older rules versions that already lay each building's pathing cells out
 * from its footprint (the owner's footprint-cells fix, 9 Dec 2026;
 * `BattleOptions.footprintCells`): the next release's with that fix as it was
 * merged, `dfe1f6888b18c567`, and the same after the pathing flood's speed-up
 * (no route moved), `cdae5a3832b6b6e9`, which the Frostmaw event's merge
 * (9 Dec 2026) replaced, and the Frostmaw merge's own, `6c06b68b18898d29`,
 * which the Wasteland's frost bunkers (12 Dec 2026) replaced, and patch
 * 11.3's as it went live, `3786c1502abf5f77`, which patch 11.4's real
 * "Aerial Defense first" for Fomor and beta 12's Brimstone runes replaced, and
 * patch 11.4's as it went live, `e44cabcd987c9e9c`, beta 12's before main's
 * 11.4 was merged back, `3337ce6a175ddb8c`, Gobbard's (IC9, 13 Dec 2026),
 * `e402ea236443c957`, Gobbard's with his range cut to 240,
 * `860507092423084b`, and beta 12's after main's 11.4 was merged back,
 * `70195a43d1495a5f`, which the Pit and 11.4 together replaced, and beta
 * 12's with the two together, `0f5a118e38298d87`, which the owner's version
 * raise for Inferno monsters at their Inferno Academy level (14 Dec 2026)
 * replaced, so an attack started on any of them and landed after keeps it.
 * When a later change moves the version again, list the one it replaces here.
 */
const FOOTPRINT_CELLS_RULES: readonly string[] = [
  "dfe1f6888b18c567",
  "cdae5a3832b6b6e9",
  "6c06b68b18898d29",
  "3786c1502abf5f77",
  "e44cabcd987c9e9c",
  "3337ce6a175ddb8c",
  "e402ea236443c957",
  "860507092423084b",
  "70195a43d1495a5f",
  "0f5a118e38298d87",
];

/**
 * The older rules versions that already make Fomor's "Aerial Defense first"
 * habit real (patch 11.4, owner's pick A, 12 Dec 2026, reported by Nikoooo;
 * `BattleOptions.fomorAerialFirst`): patch 11.4's as it went live,
 * `e44cabcd987c9e9c`, which beta 12's Brimstone runes (merged with 11.4)
 * replaced, and beta 12's after main's 11.4 was merged back,
 * `70195a43d1495a5f`, which the Cinder Pit and Gobbard (IC9) merged with it
 * replaced, and beta 12's with the two together, `0f5a118e38298d87`, which the
 * owner's version raise for Inferno monsters at their Inferno Academy level
 * (14 Dec 2026) replaced. An attack started under any older rules, patch 11.3's
 * `3786c1502abf5f77`, beta 12's before main's 11.4 was merged back,
 * `3337ce6a175ddb8c`, and the Pit's before it, `e402ea236443c957` and
 * `860507092423084b`, among them, replays with the habit as the nudge it was,
 * as it was fought. When a later change moves the version again, list the one
 * it replaces here.
 */
const FOMOR_AERIAL_FIRST_RULES: readonly string[] = ["e44cabcd987c9e9c", "70195a43d1495a5f", "0f5a118e38298d87"];

/**
 * The older rules versions that already fight a player's own Krampus (G7)
 * with the abilities his Monster Madness crystals unlocked (owner, 20 Dec
 * 2026, patch 12.4; `BattleOptions.krampusCrystals`): 12.4's own,
 * `360e219400be7aa3`, which bug #103's fix replaced, and beta 12.5's and
 * 12.6's, `9a8915907a969c6d`, which the Goo Jam (beta 13) replaced, and
 * the Goo Jam's, `6911a2cd02932ea0`, which Brukkarg War's powers (beta 13)
 * replaced. An attack started under these rules or one listed here fights him by his crystal count; one started under any older rules (12.3's
 * `9f05c4c5b956e6fd` among them, though it is listed as compatible,
 * `rulesCompat.ts`) fights him by his level, as it was fought.
 *
 * Unlike the lists above, the gate does NOT read "these rules or a
 * compatible one" (`stampPlays`): 12.3's version stays compatible, so that
 * gate would let its attacks fight him by crystals. When a later change moves
 * the version again, list the one it replaces here.
 */
const KRAMPUS_CRYSTALS_RULES: readonly string[] = ["360e219400be7aa3", "9a8915907a969c6d", "6911a2cd02932ea0", "67961ef58a34fea3", "263b5454c9a18c59", "a5846452f7f1bcf1"];

/**
 * The older rules versions under which a Housing Bunker's defender that walks
 * back in already keeps its health (bug #103, `BattleOptions.housedWounds`).
 * Beta 12.5's and 12.6's, `9a8915907a969c6d`, the first, which the Goo Jam
 * (beta 13) replaced, and the Goo Jam's, `6911a2cd02932ea0`, which Brukkarg
 * War's powers replaced. An attack started under any older rules heals it there, as it was fought; like the list above, the gate does not
 * read "or a compatible one", since 12.3's and 12.4's stay compatible. When a
 * later change moves the version again, list the one it replaces here.
 */
const HOUSED_WOUNDS_RULES: readonly string[] = ["9a8915907a969c6d", "6911a2cd02932ea0", "67961ef58a34fea3", "263b5454c9a18c59", "a5846452f7f1bcf1"];

/**
 * The older rules versions under which an outpost already gives only what its
 * owner's bank holds (owner, 22 Dec 2026, `BattleOptions.outpostBank`).
 * Beta 12.5's and 12.6's, `9a8915907a969c6d`, the first, released with bug
 * #103's fix, which the Goo Jam (beta 13) replaced, and the Goo Jam's,
 * `6911a2cd02932ea0`, which Brukkarg War's powers replaced. An attack
 * started under any older rules pays out as it was fought. When a later
 * change moves the version again, list the one it replaces here.
 * `6911a2cd02932ea0`, in all three lists, is beta 13's before its Christmas
 * present's giants (`RaidEvent.giant`).
 * `263b5454c9a18c59`, in all three lists, is beta 13's to 13.2's, which a
 * Defensive Fomor staying with his group (patch 13.3) replaced;
 * `a5846452f7f1bcf1` is 13.3's to 13.12's, which beta 14's Compounds replaced.
 */
const OUTPOST_BANK_RULES: readonly string[] = ["9a8915907a969c6d", "6911a2cd02932ea0", "67961ef58a34fea3", "263b5454c9a18c59", "a5846452f7f1bcf1"];

/**
 * The older rules versions under which Brukkarg's traps already hold monsters
 * (`BrukkargPowers.rootTraps`, owner, 31 Dec 2026, beta 14). None yet: up to
 * 13.12's `a5846452f7f1bcf1` they only blast. When a later change moves the
 * version again, list the one it replaces here.
 */
const ROOT_TRAPS_RULES: readonly string[] = [];

/** Brukkarg's powers as an attack from before his traps held anyone fought them. */
const withoutRootTraps = ({ rootTraps: _later, ...powers }: BrukkargPowers): BrukkargPowers => powers;

/**
 * The older rules versions that already fight Krallen by patch 8.6's rules
 * (no Mode, Flash's route and turns): 8.6's own, `cf287596a22ae2e0`, and
 * beta 9's with them, `22d6196bc811ac42`, and every version that keeps
 * health whole ({@link WHOLE_HEALTH_RULES_SINCE_8_7}). A rule gate must not
 * read "these rules or not" once a later change moves the version again: an
 * attack started on 8.6 and landed after whole health went live keeps its
 * 8.6 Krallen, without whole health (player report, Reii).
 */
const KRALLEN_RULES_SINCE_8_6: readonly string[] = [
  "cf287596a22ae2e0",
  "22d6196bc811ac42",
  ...WHOLE_HEALTH_RULES_SINCE_8_7,
];

/**
 * What the replay of an attack is handed, as plain data, or null when there
 * is no usable fling log to replay.
 *
 * @param flinglog - The log: a save's `flinglog` or a checkpoint's.
 * @param session - What the attack load recorded: the roster, the pools, the level,
 *   the attacker's academy and, for an attack started before the alliance power-ups
 *   were removed, Declare War (issue #201), which win over the rows.
 * @param defender - The defender's row.
 * @param attacker - The attacker's main save.
 * @param tick - The tick the battle ended at.
 * @param left - Whether the report says the attacker left (`AbandonedInput.left`):
 *   always for the finaliser; for a save, when its `left` says so.
 */
export const battleReplayInput = ({
  flinglog,
  session,
  defender,
  attacker,
  tick,
  left,
  descentYard,
  frostmaw,
  brukkarg,
  fightOn,
  serverPlan,
}: {
  flinglog: unknown;
  session: AttackSession | null;
  defender: BattleDefender;
  attacker: BattleAttacker;
  tick: number;
  left?: boolean;
  /** The Descent yard fought, 1 to 13 (`AbandonedInput.descentYard`); absent outside the Descent. */
  descentYard?: number;
  /** A Frozen Wasteland yard (`AbandonedInput.frostmaw`): fought under the Frostmaw rules. */
  frostmaw?: boolean;
  /** What a Brukkarg War yard's towers can do (`AbandonedInput.brukkarg`). */
  brukkarg?: AbandonedInput["brukkarg"];
  /** A Repeat attack fights on past `tick` (`AbandonedInput.fightOn`, bug #77). */
  fightOn?: boolean;
  /**
   * The log is a Repeat attack's own plan, written by the server and held to
   * the drop rule before it ran (`planCheck.ts`): its drops are not checked
   * again (`AbandonedInput.checkDrops`).
   */
  serverPlan?: boolean;
}): AbandonedInput | null => {
  const log = parseFlingLog(flinglog);
  if (!log) return null;
  const academy = foughtAcademy(session, attacker.academy);
  // Krallen has no Mode in an attack started under these rules (patch 8.7,
  // `hasMode`); one started under older rules, or with none recorded,
  // replays with the Mode its log carries, as it was fought.
  const rulesNow = stampPlays(session?.rules);
  const stampIn = (versions: readonly string[]): boolean =>
    typeof session?.rules === "string" && versions.includes(session.rules);
  const modelessKrallen = rulesNow || stampIn(KRALLEN_RULES_SINCE_8_6);
  const wholeHealth = rulesNow || stampIn(WHOLE_HEALTH_RULES_SINCE_8_7);
  const wholeZombieHealth = rulesNow || stampIn(WHOLE_ZOMBIE_HEALTH_RULES_SINCE_9_4);
  const powerlessKorath = stampIn(POWERLESS_KORATH_RULES_9_6);
  const wallStopsChase = rulesNow || stampIn(WALL_STOPS_CHASE_RULES_10_2);
  // The owner's footprint-cells fix (9 Dec 2026): an attack started under these
  // rules or `FOOTPRINT_CELLS_RULES`; one started under any older ones replays
  // with the grid laid out from each building's anchor cell and creeps cutting
  // wall corners, as it was fought.
  const footprintCells = rulesNow || stampIn(FOOTPRINT_CELLS_RULES);
  // Fomor's "Aerial Defense first" made real (patch 11.4): an attack started
  // under these rules or `FOMOR_AERIAL_FIRST_RULES`; one started under any
  // older ones replays with the habit as the nudge it was.
  const fomorAerialFirst = rulesNow || stampIn(FOMOR_AERIAL_FIRST_RULES);
  // A Defensive Fomor stays with his group (patch 13.3): only an attack started
  // under exactly these rules or `FOMOR_STAYS_RULES`; any older one had him
  // pick his own building. When a later change moves the version again, list
  // the one it replaces there, as in the lists above.
  const fomorStays = session?.rules === RULES_VERSION || stampIn(FOMOR_STAYS_RULES);
  // A player's own Krampus by his crystals (patch 12.4): only an attack started
  // under exactly these rules or `KRAMPUS_CRYSTALS_RULES`; any other, 12.3's
  // compatible one included, fights him by his level, as it was fought.
  const krampusCrystals = session?.rules === RULES_VERSION || stampIn(KRAMPUS_CRYSTALS_RULES);
  // A Housing Bunker's hurt defender keeps its health at home (bug #103): only
  // an attack started under exactly these rules or `HOUSED_WOUNDS_RULES`.
  const housedWounds = session?.rules === RULES_VERSION || stampIn(HOUSED_WOUNDS_RULES);
  // An outpost gives only what its owner's bank holds: only an attack started
  // under exactly these rules or `OUTPOST_BANK_RULES`.
  const outpostBank = session?.rules === RULES_VERSION || stampIn(OUTPOST_BANK_RULES);
  // Brukkarg War's powers: only an attack started under exactly these rules or
  // `BRUKKARG_POWERS_RULES` (`rulesStamp.ts`).
  const brukkargPowers = knowsBrukkargPowers(session?.rules);
  const fighter: LootAttacker = {
    academy,
    champion: attacker.champion ?? null,
    catapult: attacker.catapult ?? null,
    buildingdata: attacker.buildingdata ?? null,
    resources: session?.attackerResources ?? null,
    brains: session?.championBrains ?? null,
    health: session?.championHealth ?? null,
    // Krallen's loot aura counts when it ran at the attack's start (owner,
    // 13 Nov 2026): a session without one gives her none.
    auraAt: session?.startedat ?? null,
    modelessKrallen,
  };
  return {
    defender: {
      type: defender.type,
      buildingdata: (defender.buildingdata ?? {}) as AbandonedDefender["buildingdata"],
      buildinghealthdata: (defender.buildinghealthdata ?? null) as AbandonedDefender["buildinghealthdata"],
      resources: session?.defenderResources ?? (defender.resources as AbandonedDefender["resources"]),
      ...(defender.height !== undefined && { height: defender.height }),
      ...(defender.kind !== undefined && { kind: defender.kind }),
    },
    attacker: {
      academy,
      champion: (attacker.champion ?? null) as AbandonedInput["attacker"]["champion"],
      siege: attacker.siege ?? null,
    },
    // Only what the attacker could have flung fights, as in the loot's own rule,
    // and each champion with the brain (#219) and health the attack froze,
    // never the log's.
    log: session?.entryHoused
      ? fightableLog(log, fighter, session.entryHoused)
      : withFrozenChampions(log, session?.championBrains, session?.championHealth, modelessKrallen),
    tick,
    // The countdown the client was served (issue #201): Declare War is gone, but
    // a session started while it ran still carries it.
    declareWar: session?.declareWar ?? false,
    ...(session?.attackerlevel !== undefined && { playerLevel: session.attackerlevel }),
    ...(left !== undefined && { left }),
    // The defence the attack load served (issue #195).
    ...(session?.defenderForces && { defence: session.defenderForces }),
    ...(descentYard !== undefined && { descentYard }),
    ...(frostmaw === true && { frostmaw: true }),
    // Brukkarg's towers and mist only in an attack started under these rules:
    // an older page's screen showed ordinary towers.
    // His traps hold monsters only under exactly these rules (31 Dec 2026).
    ...(brukkarg && brukkargPowers && {
      brukkarg: session?.rules === RULES_VERSION || stampIn(ROOT_TRAPS_RULES) ? brukkarg : withoutRootTraps(brukkarg),
    }),
    ...(fightOn === true && { fightOn: true }),
    // Krallen keeps her route and turns only on a defender that reaches or
    // hits her (patch 8.6) only in an attack started under these rules.
    flashKrallen: modelessKrallen,
    // A monster's health stays whole, as Flash's does (player report, Reii,
    // 25 Nov 2026), only in an attack started under these rules or ones that
    // already kept it.
    wholeHealth,
    // A Rezghul's zombie rises on a whole full health (patch 9.4) only in an
    // attack started under these rules; one started under older rules raises
    // it on the fraction, as it was fought.
    wholeZombieHealth,
    // Korath fights with no powers only in an attack started under patch
    // 9.6's rules, as it was fought; beta 10's own rules and every older
    // version fight him with the powers his power level gives.
    powerlessKorath,
    // An attacker on foot keeps out of walls on a chase (patch 10.2) only in
    // an attack started under these rules or 10.2's.
    wallStopsChase,
    // Creeps keep out of walls anchored off the 10-unit lattice and never cut
    // a wall's corner (owner, 9 Dec 2026) only in an attack started under
    // these rules.
    footprintCells,
    // Fomor goes for a standing Aerial Defense first when he has the habit
    // (patch 11.4) only in an attack started under these rules.
    fomorAerialFirst,
    // A Defensive Fomor stays with the biggest group while nobody is hurt
    // (patch 13.3) only in an attack started under these rules.
    fomorStays,
    // A player's own Krampus fights with the abilities his crystals unlocked
    // (patch 12.4) only in an attack started under these rules.
    krampusCrystals,
    // A Housing Bunker's hurt defender keeps its health at home (bug #103)
    // only in an attack started under these rules.
    housedWounds,
    // An outpost gives only what its owner's bank holds (owner, 22 Dec 2026)
    // only in an attack started under these rules.
    outpostBank,
    // Every drop is held to the game's drop rule at its own tick (patch 11.4,
    // sec-audit fix 1), and a refused one noted against the attacker, except
    // a Repeat's own plan, which `planCheck.ts` held to it before it ran, and
    // while `COMBAT_DROP_CHECK=off` (`CombatConfig.ts`).
    ...(dropCheckConfig.on &&
      serverPlan !== true && {
        checkDrops: true,
        ...(session && { dropsBy: { userid: session.attackerid, attackid: session.attackid } }),
      }),
  };
};

/**
 * A replayed battle as the loot rule takes it (`attackLootOf`'s `fought`): the
 * gain, the loss as amounts, and what fell.
 *
 * @param outcome - The replay's outcome.
 */
export const foughtLoot = (outcome: AbandonedOutcome): ReplayedLoot => ({
  attackloot: outcome.attackloot,
  defenderLoss: wholeAmounts(
    Object.fromEntries(Object.entries(outcome.defenderDelta).map(([key, value]) => [key, -value]))
  ),
  fallen: [...fallenIn(outcome.buildinghealthdata)].sort((one, other) => one - other),
});

/** What the client's save said the battle did, for comparison only. */
export interface ClientBattle {
  readonly damage: unknown;
  readonly destroyed: unknown;
  readonly buildinghealthdata: unknown;
  /** The traps the save still lists: every trap it leaves out fired. */
  readonly buildingdata: unknown;
  readonly attackloot: unknown;
  /** The attacker's champions after the battle (issue #23, C1). */
  readonly attackerchampion?: unknown;
  /** The attacker's siege stock after the battle (issue #23, C1). */
  readonly attackersiege?: unknown;
  /** The defender's champions after the battle (issue #195). */
  readonly champion?: unknown;
}

/** The trap types: the Booby, the Heavy and Frostmaw's Ice Spike Trap (`damagePercent.ts`). */
const TRAP_TYPES: ReadonlySet<number> = new Set(RULES_TRAP_TYPES);

/** The trap ids of a stored `buildingdata` the save's copy leaves out. */
const trapsLeftOut = (stored: JsonObject | null | undefined, sent: unknown): number[] => {
  if (!sent || typeof sent !== "object") return [];
  const kept = sent as Record<string, unknown>;
  const fired: number[] = [];
  for (const [key, building] of Object.entries(stored ?? {})) {
    const entry = building as { t?: unknown; id?: unknown } | null;
    if (!entry || !TRAP_TYPES.has(Number(entry.t))) continue;
    if (!kept[key]) fired.push(Math.floor(Number(entry.id ?? key)));
  }
  return fired.sort((one, other) => one - other);
};

/** The health the save gives each champion type the battle flung. */
const championHpOf = (sent: unknown, type: number): number | undefined => {
  if (!Array.isArray(sent)) return undefined;
  const entry = sent.find((champion) => Number((champion as { t?: unknown } | null)?.t) === type);
  const hp = Number((entry as { hp?: unknown } | undefined)?.hp);
  return Number.isFinite(hp) ? Math.floor(hp) : undefined;
};

/** Each flung champion's health, the save's against the battle's. */
const sameChampions = (sent: unknown, server: AbandonedOutcome): boolean =>
  server.championsFlung.every((type) => {
    const derived = server.attackerchampion?.find((champion) => champion.t === type)?.hp;
    return derived === undefined || championHpOf(sent, type) === Math.floor(derived);
  });

/** A siege stock as quantities by weapon, the only part the battle changes. */
const siegeQuantities = (stock: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (!stock || typeof stock !== "object") return out;
  for (const [weapon, entry] of Object.entries(stock as Record<string, unknown>)) {
    const quantity = Number((entry as { quantity?: unknown } | null)?.quantity);
    if (Number.isFinite(quantity)) out[weapon] = quantity;
  }
  return out;
};

const sameSiege = (sent: unknown, derived: unknown): boolean => {
  const one = siegeQuantities(sent);
  const other = siegeQuantities(derived);
  const weapons = new Set([...Object.keys(one), ...Object.keys(other)]);
  return [...weapons].every((weapon) => one[weapon] === other[weapon]);
};

const sameHealth = (sent: unknown, derived: Record<string, number>): boolean => {
  if (!sent || typeof sent !== "object") return Object.keys(derived).length === 0;
  const reported = sent as Record<string, unknown>;
  const keys = new Set([...Object.keys(reported), ...Object.keys(derived)]);
  for (const key of keys) {
    if (Math.floor(Number(reported[key] ?? Number.NaN)) !== Math.floor(derived[key] ?? Number.NaN)) return false;
  }
  return true;
};

/**
 * Where the client's save and the server's battle part company, by field:
 * `damage`, `destroyed`, `buildinghealthdata`, `firedTraps`, `attackloot`, and
 * the attacker's own row, `attackerchampion` (a flung champion's health) and
 * `attackersiege` (issue #23, C7), and the defender's caged champion,
 * `champion` (issue #195). Empty for an honest save, which fought the
 * same battle with the same engine. Recorded, never written; refused under
 * `COMBAT_SAVE_VALIDATION=reject` (`saveBattle.ts`).
 *
 * @param client - What the save sent.
 * @param server - The replay's outcome.
 * @param storedBuildingdata - The defender's `buildingdata` before the save.
 */
export const battleMismatches = (
  client: ClientBattle,
  server: AbandonedOutcome,
  storedBuildingdata: JsonObject | null | undefined
): string[] => {
  const fields: string[] = [];
  if (Math.floor(Number(client.damage)) !== Math.floor(server.damage)) fields.push("damage");
  if ((Number(client.destroyed) || 0) !== (server.destroyed ?? 0)) fields.push("destroyed");
  if (!sameHealth(client.buildinghealthdata, server.buildinghealthdata)) fields.push("buildinghealthdata");
  const fired = [...server.firedTraps].sort((one, other) => one - other);
  if (JSON.stringify(trapsLeftOut(storedBuildingdata, client.buildingdata)) !== JSON.stringify(fired)) {
    fields.push("firedTraps");
  }
  const sent = wholeAmounts(client.attackloot);
  if ((["r1", "r2", "r3", "r4"] as const).some((key) => sent[key] !== server.attackloot[key])) {
    fields.push("attackloot");
  }
  if (!sameChampions(client.attackerchampion, server)) fields.push("attackerchampion");
  if (!sameSiege(client.attackersiege, server.attackersiege)) fields.push("attackersiege");
  // Each caged champion's health, the save's against the battle's (issues #195, #310).
  if (server.defenderChampions.some((caged) => championHpOf(client.champion, caged.t) !== Math.floor(caged.hp))) {
    fields.push("champion");
  }
  return fields;
};

/** One side's figures in a mismatch log line ({@link mismatchFigures}). */
export interface MismatchFigures {
  /** The attack's loot, whole units. */
  readonly loot: { r1: number; r2: number; r3: number; r4: number };
  /** Each flung champion's health after the battle, by type; null where the save has none. */
  readonly champions: Record<string, number | null>;
  /** Each caged (defending) champion's health after the battle, by type; null where the save has none. */
  readonly caged: Record<string, number | null>;
}

/**
 * The save's and the battle's figures behind {@link battleMismatches}'
 * `attackloot`, `attackerchampion` and `champion`, for the
 * `attack-replay-mismatch` log line (descent-aura, 24 Nov 2026): with the
 * numbers on both sides a remaining disagreement can be told apart (a loot
 * aura moves the loot, a fight the champions' health).
 */
export const mismatchFigures = (
  client: ClientBattle,
  server: AbandonedOutcome
): { sent: MismatchFigures; derived: MismatchFigures } => {
  const sentChampions: Record<string, number | null> = {};
  const derivedChampions: Record<string, number | null> = {};
  for (const type of server.championsFlung) {
    sentChampions[type] = championHpOf(client.attackerchampion, type) ?? null;
    const hp = server.attackerchampion?.find((champion) => champion.t === type)?.hp;
    derivedChampions[type] = hp === undefined ? null : Math.floor(hp);
  }
  const sentCaged: Record<string, number | null> = {};
  const derivedCaged: Record<string, number | null> = {};
  for (const caged of server.defenderChampions) {
    sentCaged[caged.t] = championHpOf(client.champion, caged.t) ?? null;
    derivedCaged[caged.t] = Math.floor(caged.hp);
  }
  const sent = wholeAmounts(client.attackloot);
  const { r1, r2, r3, r4 } = server.attackloot;
  return {
    sent: { loot: { r1: sent.r1, r2: sent.r2, r3: sent.r3, r4: sent.r4 }, champions: sentChampions, caged: sentCaged },
    derived: { loot: { r1, r2, r3, r4 }, champions: derivedChampions, caged: derivedCaged },
  };
};
