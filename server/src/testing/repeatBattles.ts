import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { MAX_CHECKPOINT_TICK } from "../services/base/attackCheckpoint.js";
import {
  UNTARGETED_CLASSES,
  type AbandonedInput,
  type HandEndWatchMaker,
} from "../services/base/combat/abandonedAttack.js";
import { tribeLayoutFor, TRIBE_IDS } from "../services/maproom/v2/tribeLayouts.js";
import {
  buildingClass,
  damagePercent,
  healthOf,
  type Battle,
  type BattleState,
  type CombatYard,
  type DefenderForces,
  type FlingEvent,
} from "../game-rules/combat/index.js";

/**
 * Repeat attacks to prove a cheaper "is the fight over?" watch against patch
 * 9.4's (bug #77, patch 9.5): the golden replays' battles, fought on as a
 * Repeat fights on, and real-style Repeat battles on Map Room 2 camps at the
 * levels players repeat (25-44). The parity test (`repeatParity.test.ts`)
 * and the bench (`scripts/benchRepeatReplay.ts`) both use these.
 */

/** One battle, named for the failure message. */
export interface RepeatBattle {
  readonly name: string;
  readonly input: AbandonedInput;
}

const FIXTURE_DIR = fileURLToPath(new URL("../../../web/test/fixtures/combat/", import.meta.url));
const SANDBOX = fileURLToPath(new URL("../../../web/test/fixtures/baseload-sandbox-yard.json", import.meta.url));

const MONSTERS = Array.from({ length: 19 }, (_, at) => `C${at + 1}`);

/** A small seeded stream, so every run builds the same battles. */
const stream = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
};

const academyOf = (levels: Record<string, number>, ranks: Record<string, number> = {}) =>
  Object.fromEntries(
    Object.entries(levels).map(([id, level]) => [id, { level, ...(ranks[id] ? { powerup: ranks[id] } : {}) }])
  );

/**
 * The golden replays (`web/test/fixtures/combat`) as Repeat attacks: the same
 * yard, army and log, fought on to the cap. A raid is no attack and is left out.
 */
export const goldenRepeats = (): RepeatBattle[] => {
  const sandbox = JSON.parse(readFileSync(SANDBOX, "utf8"));
  return readdirSync(FIXTURE_DIR)
    .filter((file) => file.endsWith(".json"))
    .sort()
    .map((file) => ({ file, fixture: JSON.parse(readFileSync(FIXTURE_DIR + file, "utf8")) }))
    .filter(({ fixture }) => !fixture.raid)
    .map(({ file, fixture }) => {
      const onSandbox = fixture.yard === "sandbox";
      const without = new Set<string>((fixture.without ?? []).map(String));
      const buildingdata = onSandbox
        ? Object.fromEntries(Object.entries(sandbox.buildingdata).filter(([id]) => !without.has(id)))
        : fixture.yard;
      const events = fixture.log.events as FlingEvent[];
      const champions = events.flatMap((event) =>
        event.kind === "fling" && event.champion ? [{ t: event.champion.t, l: event.champion.l, hp: 60_000, status: 0 }] : []
      );
      const defence = fixture.defence as Record<string, any> | undefined;
      return {
        name: `golden ${file}`,
        input: {
          defender: {
            type: fixture.kind === "outpost" ? "outpost" : "main",
            kind: fixture.kind,
            buildingdata,
            buildinghealthdata: onSandbox ? sandbox.buildinghealthdata : (fixture.health ?? {}),
            resources: onSandbox ? sandbox.resources : (fixture.resources ?? {}),
            ...(fixture.height !== undefined && { height: fixture.height }),
          },
          attacker: { academy: academyOf(fixture.levels, fixture.ranks), champion: champions as never, siege: null },
          log: fixture.log,
          tick: MAX_CHECKPOINT_TICK,
          declareWar: false,
          playerLevel: fixture.playerLevel,
          left: false,
          fightOn: true,
          ...(defence && {
            defence: {
              bunkers: defence.bunkers ?? {},
              defenderLevels: defence.defenderLevels ?? {},
              defenderChampions: defence.defenderChampions ?? [],
              ...(defence.defenderRanks && { defenderRanks: defence.defenderRanks }),
            } as DefenderForces,
          }),
        } as AbandonedInput,
      };
    });
};

/**
 * A real-style Repeat attack: a Map Room 2 camp of one of the four tribes at
 * a level from 25 to 44, and a plan of two to six drops of up to three
 * monster types each, sometimes with a champion and a Putty bomb. Every third
 * army is weak (level 1, a quarter the monsters), the ones that live on to
 * the 420 s cap, which cost the most to fight on.
 *
 * @param index - Which battle; the same index is always the same battle.
 */
export const realStyleRepeat = (index: number): RepeatBattle => {
  const next = stream(1000 + index * 7919);
  const pick = <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)] as T;
  const weak = index % 3 === 2;
  const tribe = TRIBE_IDS[index % TRIBE_IDS.length]!;
  const level = 25 + Math.floor(next() * 20);
  const save = tribeLayoutFor(tribe, level).save as Record<string, any>;
  const levels = Object.fromEntries(MONSTERS.map((id) => [id, weak ? 1 : 1 + Math.floor(next() * 6)]));
  const ranks = weak ? {} : Object.fromEntries(MONSTERS.filter(() => next() < 0.2).map((id) => [id, 1 + Math.floor(next() * 3)]));
  const champion = !weak && next() < 0.5 ? { t: 1 + Math.floor(next() * 4), l: 1 + Math.floor(next() * 6) } : null;
  const events: FlingEvent[] = [];
  let t = 80 + Math.floor(next() * 200);
  const drops = 2 + Math.floor(next() * 5);
  for (let drop = 0; drop < drops; drop++) {
    const monsters: Record<string, number> = {};
    const kinds = 1 + Math.floor(next() * 3);
    for (let kind = 0; kind < kinds; kind++) {
      monsters[pick(MONSTERS)] = Math.max(1, Math.round((2 + Math.floor(next() * 14)) * (weak ? 0.25 : 1)));
    }
    const angle = next() * Math.PI * 2;
    events.push({
      kind: "fling",
      t,
      x: Math.round(Math.cos(angle) * 750),
      y: Math.round(Math.sin(angle) * 750),
      r: 100,
      monsters,
      ...(drop === 0 && champion && { champion }),
    } as FlingEvent);
    if (next() < 0.25) {
      events.push({
        kind: "bomb",
        t: t + 40,
        x: Math.round(Math.cos(angle) * 300),
        y: Math.round(Math.sin(angle) * 300),
        id: pick(["pb1", "pb2", "pb3"]),
      } as FlingEvent);
    }
    t += 100 + Math.floor(next() * 1500);
  }
  return {
    name: `repeat ${index}: ${tribe} level ${level}${weak ? " (weak)" : ""}`,
    input: {
      defender: {
        type: "tribe",
        kind: "wild",
        buildingdata: save["buildingdata"],
        buildinghealthdata: save["buildinghealthdata"] ?? {},
        resources: save["resources"] ?? { r1: 500_000, r2: 500_000, r3: 200_000, r4: 0 },
      },
      attacker: {
        academy: academyOf(levels, ranks),
        champion: (champion ? [{ ...champion, hp: 40_000, status: 0 }] : []) as never,
        siege: null,
      },
      log: { v: 1, seed: 4242 + index, events },
      tick: MAX_CHECKPOINT_TICK,
      declareWar: false,
      left: false,
      fightOn: true,
    },
  };
};

/*
 * Patch 9.4's check, frozen as it shipped (`abandonedAttack.ts` at v2.0.0-beta.9.4,
 * commit 8a10e5bf5): the reference every cheaper watch must match.
 */
const campFallen94 = (yard: CombatYard, state: BattleState): boolean => {
  if (damagePercent(yard, state.health, new Set(state.firedTraps)) >= 100) return true;
  for (const building of yard.buildings) {
    if (UNTARGETED_CLASSES.has(buildingClass(building.type))) continue;
    if (healthOf(building, state.health) > 0) return false;
  }
  return true;
};

const handEnded94 = (battle: Battle, yard: CombatYard, allIn: boolean): boolean => {
  if (battle.over()) return true;
  const state = battle.state();
  return campFallen94(yard, state) || (allIn && state.creepsAlive === 0);
};

/** Patch 9.4's watch: the whole check on every call, every tick (frozen above). */
export const frozen94Watch: HandEndWatchMaker = (battle, yard) => (allIn) => handEnded94(battle, yard, allIn);

/**
 * A watch that asks both `candidate` and patch 9.4's {@link frozen94Watch}
 * on every call and records each call where they disagree: proof tick by
 * tick, not only of the outcome. Both only read the battle.
 *
 * @returns The maker, and the disagreements so far.
 */
export const checkedWatch = (
  candidate: HandEndWatchMaker
): { maker: HandEndWatchMaker; disagreements: { tick: number; allIn: boolean; candidate: boolean }[] } => {
  const disagreements: { tick: number; allIn: boolean; candidate: boolean }[] = [];
  const maker: HandEndWatchMaker = (battle, yard, engineYard) => {
    const mine = candidate(battle, yard, engineYard);
    const reference = frozen94Watch(battle, yard, engineYard);
    return (allIn) => {
      const said = mine(allIn);
      if (said !== reference(allIn)) disagreements.push({ tick: battle.tick, allIn, candidate: said });
      return said;
    };
  };
  return { maker, disagreements };
};
