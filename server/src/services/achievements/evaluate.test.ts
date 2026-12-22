import { describe, expect, test } from "bun:test";
import {
  ACHIEVEMENTS,
  AVAILABLE_ACHIEVEMENTS,
  availableAchievements,
  type AchievementStat,
} from "../../game-data/achievements.js";
import { playerLevelOf } from "../base/calculateBaseLevel.js";
import type { BuildingData, BuildingDataMap } from "../../types/BuildingData.js";
import {
  achievementMet,
  backfillAchievements,
  backfillStats,
  deriveStats,
  evaluateAchievements,
  type AchievementView,
} from "./evaluate.js";
import { emptyStats, readAchievements, type Achievements } from "./state.js";

/**
 * The pure evaluator and backfill (`docs/design/achievements.md` §7, §8, §12,
 * issue #204 WP1).
 */

const NOW = 1_791_200_000;
const THEN = 1_791_100_000;

/** A record already backfilled, with these stats. */
const worked = (stats: Partial<Record<AchievementStat, number>> = {}, c: Achievements["c"] = {}): Achievements => ({
  v: 1,
  s: { ...emptyStats(), ...stats },
  c,
  backfilledAt: THEN,
});

const building = (t: number, l = 1, extra: Partial<BuildingData> = {}): BuildingData => ({
  x: 0,
  y: 0,
  t,
  id: 0,
  l,
  ...extra,
});
/** A yard of these buildings, numbered from 1. */
const yard = (...buildings: BuildingData[]): BuildingDataMap =>
  Object.fromEntries(buildings.map((b, i) => [String(i + 1), { ...b, id: i + 1 }]));

const TOWN_HALL = 14;
const MAP_ROOM = 11;
const BLOCK = 17;
const HEAVY_TRAP = 117;

const ids = (evaluation: { unlocked: { id: number }[] }) => evaluation.unlocked.map((unlock) => unlock.id);

describe("evaluateAchievements: the rules", () => {
  test("every available entry unlocks at its target and not one below", () => {
    for (const entry of AVAILABLE_ACHIEVEMENTS) {
      const at = Object.fromEntries(entry.rules.map((rule) => [rule.stat, rule.target]));
      const below = Object.fromEntries(entry.rules.map((rule) => [rule.stat, rule.target - 1]));

      expect(ids(evaluateAchievements(worked(at), {}, NOW))).toContain(entry.id);
      expect(ids(evaluateAchievements(worked(below), {}, NOW))).not.toContain(entry.id);
    }
  });

  test("entry 4 needs any one champion, entry 5 all three", () => {
    const one = evaluateAchievements(worked({ upgrade_champ3: 1 }), {}, NOW);
    expect(ids(one)).toEqual([4]);

    const all = evaluateAchievements(worked({ upgrade_champ1: 1, upgrade_champ2: 1, upgrade_champ3: 1 }), {}, NOW);
    expect(ids(all)).toEqual([4, 5]);
  });

  test("unavailable entries never unlock, whatever the stats", () => {
    const evaluation = evaluateAchievements(
      worked({ alliance: 1, descent: 14, underhall: 5, infernoquests: 10 }),
      {},
      NOW
    );
    expect(evaluation.unlocked).toEqual([]);
    expect(evaluation.shiny).toBe(0);
  });

  test("everything met pays the 42 shown achievements, 660 Shiny, once", () => {
    const all = Object.fromEntries(
      ACHIEVEMENTS.flatMap((entry) => entry.rules.map((rule) => [rule.stat, 5_000_000]))
    );
    const first = evaluateAchievements({ ...worked(all), rev: 13 }, {}, NOW);

    expect(first.unlocked).toHaveLength(42);
    expect(first.shiny).toBe(660);
    expect(first.unlocked.every((unlock) => unlock.backfill === undefined)).toBe(true);
    expect(first.record.c["22"]).toEqual({ at: NOW, shiny: 25 });

    const second = evaluateAchievements(first.record, {}, NOW + 60);
    expect(second.unlocked).toEqual([]);
    expect(second.shiny).toBe(0);
    expect(second.changed).toBe(false);
    expect(second.record).toEqual(first.record);
  });

  test("an entry already in c is never paid again, even one the catalogue gave more for", () => {
    const record = worked({ thlevel: 2 }, { "1": { at: THEN, shiny: 0, seen: 1 } });
    const evaluation = evaluateAchievements(record, {}, NOW);

    expect(evaluation.unlocked).toEqual([]);
    expect(evaluation.record.c["1"]).toEqual({ at: THEN, shiny: 0, seen: 1 });
  });

  test("stats never drop: a smaller Town Hall or fewer resources take nothing back", () => {
    const record = worked({ thlevel: 8, stockpile: 1 });
    const evaluation = evaluateAchievements(record, { buildingdata: yard(building(TOWN_HALL, 3)) }, NOW);

    expect(evaluation.record.s.thlevel).toBe(8);
    expect(evaluation.record.s.stockpile).toBe(1);
  });

  test("the input record is never mutated", () => {
    const record = worked({ thlevel: 1 });
    const before = structuredClone(record);
    evaluateAchievements(record, { buildingdata: yard(building(TOWN_HALL, 5)) }, NOW, { blocksbuilt: 3 });
    expect(record).toEqual(before);
  });

  test("achievementMet reads the rule against the stats", () => {
    const entry = ACHIEVEMENTS.find((e) => e.id === 8)!;
    expect(achievementMet(entry, { ...emptyStats(), playeroutpost: 4 })).toBe(false);
    expect(achievementMet(entry, { ...emptyStats(), playeroutpost: 5 })).toBe(true);
  });
});

describe("evaluateAchievements: derived stats", () => {
  test("Town Hall: the main yard's finished level", () => {
    const evaluation = evaluateAchievements(worked(), { buildingdata: yard(building(TOWN_HALL, 5)) }, NOW);
    expect(evaluation.record.s.thlevel).toBe(5);
    expect(ids(evaluation)).toEqual([1, 2]);
    expect(evaluation.shiny).toBe(15);

    // A hall still being built is level 0.
    const building0 = deriveStats({ buildingdata: yard(building(TOWN_HALL, 1, { cB: 100 })) });
    expect(building0.thlevel).toBe(0);
  });

  test("Map Room 2: a level 2 Map Room, or a save on Map Room 2 or 3", () => {
    expect(deriveStats({ buildingdata: yard(building(MAP_ROOM, 1)) }).map2).toBe(0);
    expect(deriveStats({ buildingdata: yard(building(MAP_ROOM, 2)) }).map2).toBe(1);
    expect(deriveStats({ mapversion: 1 }).map2).toBe(0);
    expect(deriveStats({ mapversion: 2 }).map2).toBe(1);
    expect(deriveStats({ mapversion: 3 }).map2).toBe(1);
  });

  test("champions: Gorgo, Drull and Fomor at level 6, frozen ones included", () => {
    const stats = deriveStats({
      champion: [
        { t: 1, l: 6, status: 1 },
        { t: 2, l: 5 },
        { t: 3, l: 6 },
        { t: 4, l: 6 },
      ],
    });
    expect(stats.upgrade_champ1).toBe(1);
    expect(stats.upgrade_champ2).toBe(0);
    expect(stats.upgrade_champ3).toBe(1);
    expect(deriveStats({ champion: "nonsense" }).upgrade_champ1).toBe(0);
  });

  test("Locker: any monster unlocked but the free Pokey", () => {
    expect(deriveStats({ lockerdata: { C1: { t: 2 } } }).unlock_monster).toBe(0);
    expect(deriveStats({ lockerdata: { C1: { t: 2 }, C2: { t: 1, s: 1, e: 2 } } }).unlock_monster).toBe(0);
    expect(deriveStats({ lockerdata: { C1: { t: 2 }, C2: { t: 2 } } }).unlock_monster).toBe(1);
  });

  test("stockpile: more than 25,000,000 of all four at once", () => {
    const over = { r1: 25_000_001, r2: 25_000_001, r3: 25_000_001, r4: 25_000_001 };
    expect(deriveStats({ resources: over }).stockpile).toBe(1);
    expect(deriveStats({ resources: { ...over, r3: 25_000_000 } }).stockpile).toBe(0);
    expect(deriveStats({ resources: { r1: 30_000_000 } }).stockpile).toBe(0);
  });

  test("juiced and Kozu come from onboarding's server counters", () => {
    const onboarding = { v: 1, guide: { state: "done" }, counters: { juiced: 5000, tribes: { kozu: 1 } } };
    const evaluation = evaluateAchievements(worked(), { onboarding }, NOW);

    expect(evaluation.record.s.monstersblended).toBe(5000);
    expect(evaluation.record.s.wm2hall).toBe(1);
    expect(ids(evaluation)).toEqual([10, 11]);
  });
});

describe("evaluateAchievements: events", () => {
  test("event stats add up across calls", () => {
    let record = worked({ blocksbuilt: 198 });
    let evaluation = evaluateAchievements(record, {}, NOW, { blocksbuilt: 1 });
    expect(evaluation.unlocked).toEqual([]);
    expect(evaluation.changed).toBe(true);

    record = evaluation.record;
    evaluation = evaluateAchievements(record, {}, NOW, { blocksbuilt: 1, playeroutpost: 1, starterkit: 1 });
    expect(evaluation.record.s).toMatchObject({ blocksbuilt: 200, playeroutpost: 1, starterkit: 1 });
    expect(ids(evaluation)).toEqual([12, 13]);
  });

  test("nonsense deltas are ignored", () => {
    const evaluation = evaluateAchievements(worked({ heavytraps: 3 }), {}, NOW, {
      heavytraps: -5,
      blocksbuilt: Number.NaN,
      wmoutpost: 0,
      playeroutpost: 1.9,
    });
    expect(evaluation.record.s).toMatchObject({ heavytraps: 3, blocksbuilt: 0, wmoutpost: 0, playeroutpost: 1 });
  });
});

describe("the Descent achievements, 18 and 19 (Inferno WP 1.12)", () => {
  /** Runs `body` with the new Inferno switched `on`, then puts the switch back. */
  const withInferno = (on: boolean, body: () => void) => {
    const saved = process.env.INFERNO_ENABLED;
    process.env.INFERNO_ENABLED = on ? "on" : "off";
    try {
      body();
    } finally {
      if (saved === undefined) delete process.env.INFERNO_ENABLED;
      else process.env.INFERNO_ENABLED = saved;
    }
  };

  test("only offered while the new Inferno is on", () => {
    expect(availableAchievements(false).map((entry) => entry.id)).not.toContain(18);
    expect(availableAchievements(false)).toBe(AVAILABLE_ACHIEVEMENTS);
    const on = availableAchievements(true).map((entry) => entry.id);
    expect(on).toContain(18);
    expect(on).toContain(19);
  });

  test("the first Descent attack earns 18; the counter at 14 earns 19", () => {
    withInferno(true, () => {
      const first = evaluateAchievements(worked(), {}, NOW, { descent: 1 });
      expect(ids(first)).toEqual([18]);

      const passed = evaluateAchievements(first.record, {}, NOW, { descent: 14 });
      expect(ids(passed)).toEqual([19]);
    });
  });

  test("the counter is a level that only rises: 2 then 1 leaves 2", () => {
    withInferno(true, () => {
      const two = evaluateAchievements(worked(), {}, NOW, { descent: 2 });
      const one = evaluateAchievements(two.record, {}, NOW, { descent: 1 });
      expect(one.record.s.descent).toBe(2);
      // A second attack at the same depth adds nothing either.
      expect(evaluateAchievements(one.record, {}, NOW, { descent: 2 }).record.s.descent).toBe(2);
    });
  });

  test("with the Inferno off, the counter at 14 earns nothing", () => {
    withInferno(false, () => {
      const evaluation = evaluateAchievements(worked(), {}, NOW, { descent: 14 });
      expect(evaluation.unlocked).toEqual([]);
    });
  });

  test("the Under Hall at level 5 earns 20; its level only rises", () => {
    withInferno(true, () => {
      const four = evaluateAchievements(worked(), {}, NOW, { underhall: 4 });
      expect(ids(four)).toEqual([]);
      // Reported again at the same level, it is not added up to 8.
      const again = evaluateAchievements(four.record, {}, NOW, { underhall: 4 });
      expect(again.record.s.underhall).toBe(4);
      expect(ids(again)).toEqual([]);
      expect(ids(evaluateAchievements(again.record, {}, NOW, { underhall: 5 }))).toEqual([20]);
    });
  });

  test("10 Inferno quests met, claimed or not, earn 21 (Flash's amountCompleted)", () => {
    const infernoGoals = (count: number, claimed = 0) =>
      Object.fromEntries(
        Array.from({ length: count }, (_, i) => [`IQ${i}`, i < claimed ? { done: 1, claimed: 2 } : { done: 1 }])
      );
    withInferno(true, () => {
      const nine = evaluateAchievements(worked(), { onboarding: { v: 1, infernoGoals: infernoGoals(9) } }, NOW);
      expect(nine.record.s.infernoquests).toBe(9);
      expect(ids(nine)).toEqual([]);
      const ten = evaluateAchievements(nine.record, { onboarding: { v: 1, infernoGoals: infernoGoals(10, 3) } }, NOW);
      expect(ids(ten)).toEqual([21]);
    });
    withInferno(false, () => {
      const off = evaluateAchievements(worked(), { onboarding: { v: 1, infernoGoals: infernoGoals(10) } }, NOW);
      expect(off.unlocked).toEqual([]);
    });
  });
});

describe("the backfill (§8)", () => {
  /** A main save that proves a lot. */
  const veteran: AchievementView = {
    buildingdata: yard(
      building(TOWN_HALL, 8),
      building(MAP_ROOM, 2),
      building(BLOCK, 3),
      building(BLOCK, 1),
      building(BLOCK, 1, { cB: 50 }),
      building(HEAVY_TRAP, 1)
    ),
    champion: [{ t: 2, l: 6 }],
    lockerdata: { C1: { t: 2 }, C5: { t: 2 } },
    resources: { r1: 1, r2: 1, r3: 1, r4: 1 },
    mapversion: 2,
    outposts: [[10, 10, "abc"]],
    onboarding: { v: 1, guide: { state: "legacy" }, counters: { juiced: 40 } },
    outpostBuildings: [yard(building(BLOCK, 1), building(HEAVY_TRAP, 1)), null],
    mr1KozuDestroyed: true,
  };

  test("a NULL record is worked out once: what the save proves unlocks, marked backfill", () => {
    const evaluation = evaluateAchievements(readAchievements({ achievements: null }), veteran, NOW);

    // Town Hall 2, 5, 8; one champion; Map Room 2; a camp; Kozu; a Locker unlock.
    expect(ids(evaluation)).toEqual([1, 2, 3, 4, 6, 7, 10, 17]);
    expect(evaluation.unlocked.every((unlock) => unlock.backfill === true)).toBe(true);
    expect(evaluation.shiny).toBe(5 + 10 + 15 + 15 + 10 + 10 + 10 + 5);
    expect(evaluation.record.backfilledAt).toBe(NOW);
    expect(evaluation.record.c["6"]).toEqual({ at: NOW, shiny: 10, backfill: 1 });
    // Standing Blocks and Heavy Traps, main yard and outposts, finished only: a lower bound.
    expect(evaluation.record.s).toMatchObject({ blocksbuilt: 3, heavytraps: 2, monstersblended: 40, wmoutpost: 1 });
    // No trace of these.
    expect(evaluation.record.s).toMatchObject({ playeroutpost: 0, starterkit: 0 });

    // It runs once.
    const again = evaluateAchievements(evaluation.record, veteran, NOW + 1);
    expect(again.unlocked).toEqual([]);
    expect(again.record.backfilledAt).toBe(NOW);
  });

  test("a fresh account unlocks nothing, but the backfill is marked done", () => {
    const fresh: AchievementView = {
      buildingdata: yard(building(TOWN_HALL, 1)),
      lockerdata: { C1: { t: 2 } },
      resources: { r1: 1000, r2: 1000, r3: 0, r4: 0 },
      outposts: [],
      onboarding: { v: 1, guide: { state: "pending" } },
    };
    const evaluation = evaluateAchievements(readAchievements({}), fresh, NOW);

    expect(evaluation.unlocked).toEqual([]);
    expect(evaluation.shiny).toBe(0);
    expect(evaluation.changed).toBe(true);
    expect(evaluation.record.backfilledAt).toBe(NOW);
  });

  test("Flash-era blobs the client wrote are never read, even when they claim everything", () => {
    const forged = {
      buildingdata: yard(building(TOWN_HALL, 1)),
      stats: { achievements: { s: { thlevel: 10, monstersblended: 9999 }, c: { 1: 1, 22: 1 } } },
      quests: { UG1: 1, UG2: 1, UG3: 1, WM2: 1, _global: { monstersblended: 9999 } },
      wmstatus: [[1, 2, 3]],
      achieved: [1, 2, 3],
    } as AchievementView;
    const evaluation = evaluateAchievements(readAchievements({}), forged, NOW);

    expect(evaluation.unlocked).toEqual([]);
    expect(evaluation.record.s.thlevel).toBe(1);
    expect(evaluation.record.s.monstersblended).toBe(0);
  });

  test("an event in the backfill run is not counted twice; an unlock only it brings is an ordinary one", () => {
    // The Block that just finished is one of the 199 standing.
    const blocks = yard(...Array.from({ length: 199 }, () => building(BLOCK, 1)));
    const evaluation = evaluateAchievements(readAchievements({}), { buildingdata: blocks }, NOW, {
      blocksbuilt: 1,
      starterkit: 1,
    });

    expect(evaluation.record.s.blocksbuilt).toBe(199);
    expect(evaluation.unlocked).toEqual([{ id: 13, name: "Instant Outpost", shiny: 5 }]);
    expect(evaluation.record.c["13"]).toEqual({ at: NOW, shiny: 5 });
  });

  test("after the backfill the same event adds", () => {
    const blocks = yard(...Array.from({ length: 199 }, () => building(BLOCK, 1)));
    const first = evaluateAchievements(readAchievements({}), { buildingdata: blocks }, NOW);
    const next = evaluateAchievements(first.record, { buildingdata: blocks }, NOW + 1, { blocksbuilt: 1 });

    expect(next.record.s.blocksbuilt).toBe(200);
    expect(next.unlocked).toEqual([{ id: 12, name: "Great Wall", shiny: 10 }]);
  });

  test("backfillStats reads only what the backfill may", () => {
    expect(backfillStats({})).toEqual({ blocksbuilt: 0, heavytraps: 0, wmoutpost: 0, wm2hall: 0 });
  });

  test("backfillAchievements works out a NULL record for the public view without a record", () => {
    const evaluation = backfillAchievements(veteran, NOW);
    expect(ids(evaluation)).toEqual([1, 2, 3, 4, 6, 7, 10, 17]);
    expect(evaluation.record.backfilledAt).toBe(NOW);
  });
});

describe("the hidden achievements' stats (#392)", () => {
  test("Landlord reads the outposts held from the main row's list", () => {
    const outposts = Array.from({ length: 100 }, (_, i): [number, number, string] => [i, 0, String(1000 + i)]);
    const evaluation = evaluateAchievements(worked(), { outposts }, NOW);
    expect(evaluation.record.s.outposts).toBe(100);
    expect(evaluation.unlocked.map((unlock) => unlock.id)).toContain(27);
  });

  test("the level stats raise to the value an event reports, never add, and never drop", () => {
    const first = evaluateAchievements(worked(), {}, NOW, { neighbourly: 12, loginstreak: 4, friends: 10, outposts: 3 });
    expect(first.record.s).toMatchObject({ neighbourly: 12, loginstreak: 4, friends: 10, outposts: 3 });
    const next = evaluateAchievements(first.record, {}, NOW, { neighbourly: 2, loginstreak: 1, friends: 9 });
    expect(next.record.s).toMatchObject({ neighbourly: 12, loginstreak: 4, friends: 10 });
  });

  test("Kozu attacks add up, and the 100th unlocks Kozu Hunter", () => {
    const evaluation = evaluateAchievements(worked({ kozuattacks: 99 }), {}, NOW, { kozuattacks: 1 });
    expect(evaluation.record.s.kozuattacks).toBe(100);
    expect(evaluation.unlocked).toEqual([{ id: 26, name: "Kozu Hunter", shiny: 20 }]);
  });

  test("each target unlocks its own entry with the owner's Shiny", () => {
    const evaluation = evaluateAchievements(worked(), {}, NOW, { neighbourly: 30, loginstreak: 30, friends: 80 });
    expect(evaluation.unlocked).toEqual([
      { id: 23, name: "Neighbourly", shiny: 15 },
      { id: 24, name: "Regular", shiny: 25 },
      { id: 25, name: "Popular", shiny: 15 },
    ]);
  });

  test("a daily tracker in the record is carried through an evaluation", () => {
    const record = { ...worked(), d: { login: 5, streak: 2 } };
    expect(evaluateAchievements(record, {}, NOW).record.d).toEqual({ login: 5, streak: 2 });
  });
});

/** A main save that shows `n` of what achievement `id` counts, from the place the game keeps it (beta 13). */
const POINTS_AT = (level: number): string => {
  let low = 0;
  let high = 1e12;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (playerLevelOf({ points: String(middle), basevalue: "0" }) >= level) high = middle;
    else low = middle + 1;
  }
  return String(low);
};
const counters = (c: Record<string, unknown>): AchievementView => ({ onboarding: { v: 1, counters: c } });
const FROM_SAVE: Record<number, (n: number) => AchievementView> = {
  28: (n) => counters({ raidsSurvived: n }),
  29: (n) => counters({ raidsSurvived: n }),
  30: (n) => counters({ tribes: { legionnaire: n - 1, kozu: 1 } }),
  31: (n) => counters({ tribes: { legionnaire: n - 3, kozu: 1, abunakki: 1, dreadnaut: 1 } }),
  34: (n) => ({ points: POINTS_AT(n), basevalue: "0" }),
  35: (n) => ({ points: POINTS_AT(n), basevalue: "0" }),
  36: (n) => counters({ mushrooms: n }),
  37: (n) => counters({ goldMushrooms: n }),
  38: (n) => counters({ bestBank: n }),
  39: (n) => ({ outposts: Array.from({ length: n }, (_, i) => [i, i, i]) }),
  41: (n) => counters({ baiterRuns: n }),
  32: (n) => ({ past: { playerattacks: n } }),
  33: (n) => ({ past: { playerattacks: n } }),
  42: (n) => ({ past: { helps: n } }),
  43: (n) => ({ past: { helps: n } }),
  44: (n) => ({ past: { gifts: n } }),
  45: (n) => ({ past: { eventsjoined: n } }),
  46: (n) => ({ past: { coinsspent: n } }),
};

describe("beta 13's twenty (28 to 47)", () => {
  /** A veteran's record from beta 12: worked out, no `rev`. */
  const old = () => worked();
  const entryOf = (id: number) => ACHIEVEMENTS.find((entry) => entry.id === id)!;

  for (const [key, viewOf] of Object.entries(FROM_SAVE)) {
    const id = Number(key);
    const { name, shiny, rules } = entryOf(id);
    const target = rules[0]!.target;
    test(`${name}: ${target - 1} is short, ${target} pays ${shiny} Shiny once, counted from the past`, () => {
      expect(ids(evaluateAchievements(old(), viewOf(target - 1), NOW))).not.toContain(id);
      const at = evaluateAchievements(old(), viewOf(target), NOW);
      expect(at.unlocked).toContainEqual({ id, name, shiny, backfill: true });
      // One summary for the catch-up; the next evaluation adds nothing.
      const again = evaluateAchievements(at.record, viewOf(target + 5), NOW + 60);
      expect(again.unlocked).toEqual([]);
    });
  }

  const cage = (...types: number[]) => types.map((t) => ({ t, l: 1, status: 0 }));

  test("Full Cage: four kinds are short, five pay once; an egg and a second of a kind do not count", () => {
    expect(ids(evaluateAchievements(old(), { champion: cage(1, 2, 3, 4, 4) }, NOW))).not.toContain(40);
    expect(ids(evaluateAchievements(old(), { champion: [...cage(1, 2, 3, 4), { t: 5, l: 1, status: 3 }] }, NOW))).not.toContain(40);
    const full = evaluateAchievements(old(), { champion: cage(1, 2, 3, 4, 5) }, NOW);
    expect(full.unlocked).toEqual([{ id: 40, name: "Full Cage", shiny: 20, backfill: true }]);
    expect(evaluateAchievements(full.record, { champion: cage(1, 2, 3, 4, 5) }, NOW).unlocked).toEqual([]);
  });

  test("Full Cage: champions owned one after another count too", () => {
    let record = old();
    for (const type of [1, 2, 3, 4]) record = evaluateAchievements(record, { champion: cage(type) }, NOW).record;
    expect(ids(evaluateAchievements(record, { champion: cage(5) }, NOW))).toEqual([40]);
  });

  test("Always On reads the run the record already keeps", () => {
    expect(ids(evaluateAchievements(worked({ loginstreak: 59 }), {}, NOW))).not.toContain(47);
    expect(ids(evaluateAchievements(worked({ loginstreak: 60 }), {}, NOW))).toContain(47);
  });

  test("the past is counted once: with `rev` set it is never read again", () => {
    const first = evaluateAchievements(old(), { past: { helps: 400 } }, NOW, { helps: 3 });
    expect(first.record.rev).toBe(13);
    expect(first.record.s.helps).toBe(403);
    expect(evaluateAchievements(first.record, { past: { helps: 5000 } }, NOW, { helps: 1 }).record.s.helps).toBe(404);
  });

  test("the older entries are not caught up again: their unlocks stay ordinary", () => {
    const evaluation = evaluateAchievements(old(), { buildingdata: yard(building(TOWN_HALL, 2)), past: { gifts: 1000 } }, NOW);
    expect(evaluation.unlocked).toEqual([
      { id: 44, name: "Gift Machine", shiny: 15, backfill: true },
      { id: 1, name: "Moving Up", shiny: 5 },
    ]);
  });

  test("Map Room 1 tribes and Map Room 2 camps add up, and no camp counts twice", () => {
    const view = counters({ tribes: { kozu: 60 } });
    const at99 = evaluateAchievements({ ...old(), rev: 13, s: { ...emptyStats(), camps: 38 } }, view, NOW, { camps: 1 });
    expect(at99.record.s.tribes).toBe(99);
    const at100 = evaluateAchievements(at99.record, view, NOW, { camps: 1 });
    expect(at100.record.s.tribes).toBe(100);
    expect(ids(at100)).toEqual([30]);
    expect(evaluateAchievements(at100.record, view, NOW).record.s.tribes).toBe(100);
  });

  test("helps and gifts add; events and Glimmers are totals and only rise", () => {
    let record: Achievements = { ...old(), rev: 13 };
    record = evaluateAchievements(record, {}, NOW, { helps: 2, gifts: 1, eventsjoined: 3, coinsspent: 500 }).record;
    record = evaluateAchievements(record, {}, NOW, { helps: 2, gifts: 1, eventsjoined: 3, coinsspent: 650 }).record;
    expect(record.s).toMatchObject({ helps: 4, gifts: 2, eventsjoined: 3, coinsspent: 650 });
  });
});
