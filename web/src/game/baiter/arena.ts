import type { BaseLoadResponse, BuildingDataMap, ChampionSaveEntry } from "@/api/types";
import type { AttackRoster, AttackTarget } from "@/game/attack/attackTarget";
import { ownYardTarget } from "@/game/attack/ownYardTarget";
import {
  CHAMPION_MAX_FOOD_BONUS,
  KRAMPUS_BLIZZARD_LEVEL,
  KRAMPUS_ICE_SHARDS_LEVEL,
  championStatWithFood,
  hasFireball,
  hasFlame,
  hasQuake,
  powerForAbilities,
  type DefenderChampion,
} from "@/game/combat/rules";
import { CHAMPION_ABILITIES } from "@/game/events/crystals";
import { CHAMPION_CAGE_TYPE } from "@/game/yard/championModel";
import { TOWN_HALL_TYPE } from "@/game/yard/yardModel";

/**
 * The Champion Arena (owner, 30 Nov 2026): a LOCAL TEST GAME ONLY corner of
 * the Monster Baiter, turned on with `?arena=1`, where one Level 6 champion
 * is dropped against another in the cage, to watch each champion's crystal
 * abilities at unlock 0 to 3. Nothing of it is saved or sent.
 *
 * Everything here is pure. The fight is an ordinary Baiter test
 * ({@link BaiterRun.arena}) with two things changed on the COPY of the yard
 * the test fights on, never on the yard itself: the cage holds the picked
 * defender, and (the Empty yard switch, on by default) every building but
 * the cage and the Town Hall is gone. The Town Hall stays because a champion
 * with nothing at all to attack walks straight off the yard
 * (`arena.test.ts`).
 *
 * Every caller reads it behind a literal `import.meta.env.DEV &&`, so a
 * production build drops it whatever the address says.
 */

/** Gorgo, Drull, Fomor, Korath, Krallen and Krampus, as the menus list them. */
export const ARENA_CHAMPIONS: readonly number[] = [1, 2, 3, 4, 5, 6];

const KRALLEN = 5;
const KRAMPUS = 6;

/** The champions whose abilities come from crystals: Gorgo, Drull, Fomor, Korath. */
const CRYSTAL_CHAMPIONS: readonly number[] = [1, 2, 3, 4];

/** The most crystal unlocks a champion holds. */
export const MAX_UNLOCKS = 3;

/** One side of an arena fight: the champion, its level and how many crystal unlocks it holds. */
export interface ArenaFighter {
  readonly t: number;
  readonly l: number;
  readonly unlocks: number;
}

/** An arena fight: who is dropped, who is in the cage, and whether the yard is emptied. */
export interface ArenaSetup {
  readonly attacker: ArenaFighter;
  readonly defender: ArenaFighter;
  readonly emptyYard: boolean;
}

/** The first fight the menus offer: Level 6 Gorgo against Level 6 Drull, every unlock. */
export const DEFAULT_ARENA: ArenaSetup = {
  attacker: { t: 1, l: 6, unlocks: MAX_UNLOCKS },
  defender: { t: 2, l: 6, unlocks: MAX_UNLOCKS },
  emptyYard: true,
};

/** Whether the address asks for the arena: `?arena=1`. Only a dev build listens. */
export const arenaRequested = (search: string): boolean => new URLSearchParams(search).get("arena") === "1";

/**
 * Whether the arena is on: a dev build (the local test game) AND `?arena=1`.
 * Callers write `import.meta.env.DEV && arenaRequested(...)` themselves so the
 * production build can see the dead branch; this is the same rule, testable.
 */
export const arenaOn = (search: string, dev: boolean): boolean => dev && arenaRequested(search);

/** The champion's name. */
export const ARENA_NAMES: Readonly<Record<number, string>> = {
  1: "Gorgo",
  2: "Drull",
  3: "Fomor",
  4: "Korath",
  5: "Krallen",
  6: "Krampus",
};

/** The highest level of champion type `t`: Krallen 5, the rest 6. */
export const arenaLevels = (t: number): number => (t === KRALLEN ? 5 : 6);

/** Whether champion type `t` has crystal unlocks to pick: Gorgo, Drull, Fomor, Korath. */
export const hasUnlocks = (t: number): boolean => CRYSTAL_CHAMPIONS.includes(t);

/** A fighter made whole: a known champion, its level and unlocks in range. */
export const clampFighter = (fighter: ArenaFighter, fallback: ArenaFighter): ArenaFighter => {
  const t = ARENA_CHAMPIONS.includes(fighter.t) ? fighter.t : fallback.t;
  const l = Math.min(Math.max(Math.floor(fighter.l) || 1, 1), arenaLevels(t));
  const unlocks = hasUnlocks(t) ? Math.min(Math.max(Math.floor(fighter.unlocks) || 0, 0), MAX_UNLOCKS) : 0;
  return { t, l, unlocks };
};

/** A setup made whole. */
export const clampArena = (setup: ArenaSetup): ArenaSetup => ({
  attacker: clampFighter(setup.attacker, DEFAULT_ARENA.attacker),
  defender: clampFighter(setup.defender, DEFAULT_ARENA.defender),
  emptyYard: setup.emptyYard !== false,
});

/**
 * The power level a fighter's unlocks mean (`powerForAbilities`): Gorgo, Drull
 * and Fomor hatch at 1, so unlocks 1/2/3 are power 2/3/4; Korath's are 1/2/3.
 * Krampus's abilities follow his level and Krallen has none: 0.
 */
export const arenaPower = (fighter: ArenaFighter): number =>
  hasUnlocks(fighter.t) ? powerForAbilities(`G${fighter.t}`, fighter.unlocks) : 0;

/**
 * Fully fed, as the Baiter feeds its test champions (`testChampionFoodBonus`):
 * the top food-bonus rank at the top level, none below it (Flash only adds
 * ranks to a fully grown champion). Krampus is never fed.
 */
export const arenaFoodBonus = (fighter: ArenaFighter): number =>
  fighter.t !== KRAMPUS && fighter.l >= arenaLevels(fighter.t) ? CHAMPION_MAX_FOOD_BONUS : 0;

/** The fighter as a save lists a champion: active, fully fed, full health, no learned brain. */
export const arenaEntry = (fighter: ArenaFighter): ChampionSaveEntry => {
  const fb = arenaFoodBonus(fighter);
  return {
    t: fighter.t,
    l: fighter.l,
    pl: arenaPower(fighter),
    hp: championStatWithFood(`G${fighter.t}`, "health", fighter.l, fb),
    status: 0,
    ft: 0,
    fd: 0,
    fb,
  };
};

/**
 * The defender as the battle takes a caged champion. The arena hands it
 * straight to the battle (`AttackSessionOptions.devDefenderChampions`) so a
 * defender with all three unlocks keeps power 4: the save path caps a caged
 * champion at 3 (`defence.ts` `atHome`, reported to the lead 30 Nov 2026).
 */
export const arenaDefender = (fighter: ArenaFighter): DefenderChampion => {
  const entry = arenaEntry(fighter);
  return { t: entry.t, l: entry.l, hp: entry.hp, pl: entry.pl, fb: entry.fb };
};

/** The buildings an empty arena keeps: the cage, and the Town Hall to give the attacker a target. */
const ARENA_KEEPS: ReadonlySet<number> = new Set([CHAMPION_CAGE_TYPE, TOWN_HALL_TYPE]);

/** `buildingdata` with only the cage and the Town Hall. */
export const arenaBuildings = (buildings: BuildingDataMap | null | undefined): BuildingDataMap =>
  Object.fromEntries(
    Object.entries(buildings ?? {}).filter(([, building]) => ARENA_KEEPS.has(Number(building?.t))),
  );

/** Whether the yard has a Champion Cage for the defender to come out of. */
export const hasCage = (save: Pick<BaseLoadResponse, "buildingdata">): boolean =>
  Object.values(save.buildingdata ?? {}).some((building) => Number(building?.t) === CHAMPION_CAGE_TYPE);

/**
 * The copy of the yard an arena fight is fought on: the picked defender is
 * the only champion in the cage, and with {@link ArenaSetup.emptyYard} only
 * the cage and the Town Hall stand, with no shop boosts running. A new
 * object: the yard itself is never touched.
 */
export const arenaSave = (save: BaseLoadResponse, setup: ArenaSetup): BaseLoadResponse => ({
  ...save,
  champion: [arenaEntry(setup.defender)],
  ...(setup.emptyYard ? { buildingdata: arenaBuildings(save.buildingdata), storedata: {} } : {}),
});

/** The attacker's side: the one champion, nothing else (no monsters, no Catapult, no siege). */
export const arenaRoster = (setup: ArenaSetup): AttackRoster => ({
  monsters: {},
  levels: {},
  champions: [arenaEntry(setup.attacker)],
  flingerLevel: 0,
  catapultLevel: 0,
  sources: [],
  siege: null,
  resources: null,
});

/** The attack scene's target for an arena fight on `save`. */
export const arenaTarget = (save: BaseLoadResponse, setup: ArenaSetup): AttackTarget =>
  ownYardTarget(arenaSave(save, setup), arenaRoster(setup));

/** The names of the abilities a fighter fights with, in unlock order. */
export const arenaAbilities = (fighter: ArenaFighter): string[] => {
  const { t, l } = fighter;
  if (t === KRAMPUS) {
    return [
      "Frostbite",
      ...(l >= KRAMPUS_ICE_SHARDS_LEVEL ? ["Ice Shards"] : []),
      ...(l >= KRAMPUS_BLIZZARD_LEVEL ? ["Blizzard Stomp"] : []),
    ];
  }
  const list = CHAMPION_ABILITIES[t];
  if (!list) return [];
  const power = arenaPower(fighter);
  if (t === 4) {
    // Korath's need his level too (Flash's gates): Breath of Fire 4+, Fists of Doom 5+.
    const on = [hasFlame("G4", power), hasFireball("G4", l, power), hasQuake("G4", l, power)];
    return list.filter((_, index) => on[index]).map((ability) => ability.name);
  }
  return list.slice(0, fighter.unlocks).map((ability) => ability.name);
};

/** One fighter in words: "Level 6 Gorgo, 3 unlocks". */
export const fighterText = (fighter: ArenaFighter): string => {
  const name = ARENA_NAMES[fighter.t] ?? `G${fighter.t}`;
  if (!hasUnlocks(fighter.t)) return `Level ${fighter.l} ${name}`;
  return `Level ${fighter.l} ${name}, ${fighter.unlocks} ${fighter.unlocks === 1 ? "unlock" : "unlocks"}`;
};

/** The line over an arena fight. */
export const arenaNote = (setup: ArenaSetup): string =>
  `Arena: drop your ${fighterText(setup.attacker)}. ${fighterText(setup.defender)} waits in the cage. Nothing is saved.`;
