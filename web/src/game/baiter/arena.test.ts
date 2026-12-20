import { describe, expect, it } from "vitest";
import type { BaseLoadResponse, BuildingDataMap } from "@/api/types";
import { AttackSession } from "@/game/attack/AttackSession";
import {
  createBattle,
  powerForAbilities,
  type BattleVisualEvent,
  cagedChampions,
} from "@/game/combat/rules";
import { buildEngineYard } from "@/game/combat/rules/yard";
import {
  DEFAULT_ARENA,
  arenaAbilities,
  arenaBuildings,
  arenaEntry,
  arenaOn,
  arenaPower,
  arenaRequested,
  arenaSave,
  arenaTarget,
  clampArena,
  clampFighter,
  hasCage,
  type ArenaFighter,
  type ArenaSetup,
} from "./arena";
import { baiterTarget, emptyArmy, type BaiterRun } from "./baiterSession";

/**
 * The Champion Arena (local test game only, `?arena=1`, owner 30 Nov 2026):
 * its gate, what an unlock means for each champion, the copy of the yard it
 * fights on, and the fights the engine gives it.
 */

/** A Champion Cage, a Town Hall, a Cannon Tower and a Pokey bunker. */
const BUILDINGS: BuildingDataMap = {
  "1": { id: 1, t: 114, l: 1, X: 0, Y: 0 },
  "2": { id: 2, t: 14, l: 10, X: 400, Y: 400 },
  "3": { id: 3, t: 20, l: 4, X: 300, Y: 200 },
  "4": { id: 4, t: 22, l: 1, X: 160, Y: 0 },
} as unknown as BuildingDataMap;

const yardSave = (): BaseLoadResponse =>
  ({
    error: 0,
    baseid: "3510",
    currenttime: 1_700_000_000,
    buildingdata: structuredClone(BUILDINGS),
    buildinghealthdata: {},
    resources: { r1: 1000, r2: 0, r3: 0, r4: 0 },
    academy: { C1: { level: 3 } },
    champion: [{ t: 3, l: 6, pl: 1, hp: 1000, fb: 0, ft: 0, fd: 0, status: 0, s: "offensive" }],
    storedata: { MOD: { q: 1, e: 2_000_000_000 } },
  }) as unknown as BaseLoadResponse;

const fighter = (t: number, unlocks = 3, l = 6): ArenaFighter => ({ t, l, unlocks });

describe("the arena's gate", () => {
  it("listens to ?arena=1 and nothing else", () => {
    expect(arenaRequested("?arena=1")).toBe(true);
    expect(arenaRequested("?x=2&arena=1")).toBe(true);
    expect(arenaRequested("")).toBe(false);
    expect(arenaRequested("?arena=0")).toBe(false);
    expect(arenaRequested("?arena=true")).toBe(false);
  });

  it("is off in a production build whatever the address says", () => {
    expect(arenaOn("?arena=1", true)).toBe(true);
    expect(arenaOn("?arena=1", false)).toBe(false);
    expect(arenaOn("", true)).toBe(false);
  });
});

describe("an arena fighter", () => {
  it("means power 2/3/4 for unlocks 1/2/3 of Gorgo, Drull and Fomor, who hatch at 1", () => {
    for (const t of [1, 2, 3]) {
      expect([0, 1, 2, 3].map((unlocks) => arenaPower(fighter(t, unlocks)))).toEqual([1, 2, 3, 4]);
      expect(arenaPower(fighter(t, 3))).toBe(powerForAbilities(`G${t}`, 3));
    }
  });

  it("means power 1/2/3 for Korath's unlocks, 0 for none", () => {
    expect([0, 1, 2, 3].map((unlocks) => arenaPower(fighter(4, unlocks)))).toEqual([0, 1, 2, 3]);
  });

  it("gives Krampus and Krallen no unlocks: Krampus's abilities follow his level", () => {
    expect(clampFighter(fighter(6, 3), DEFAULT_ARENA.attacker)).toEqual({ t: 6, l: 6, unlocks: 0 });
    expect(arenaPower(fighter(6, 3))).toBe(0);
    expect(clampFighter(fighter(5, 2, 6), DEFAULT_ARENA.attacker)).toEqual({ t: 5, l: 5, unlocks: 0 });
    expect(arenaAbilities(fighter(6, 0, 3))).toEqual(["Unstoppable", "Frostbite"]);
    expect(arenaAbilities(fighter(6, 0, 4))).toEqual(["Unstoppable", "Frostbite", "Ice Shards"]);
    expect(arenaAbilities(fighter(6, 0, 6))).toEqual(["Unstoppable", "Frostbite", "Ice Shards", "Blizzard Stomp"]);
    expect(arenaAbilities(fighter(5, 0, 5))).toEqual([]);
  });

  it("gives a player's own Krampus (7) crystal unlocks: his abilities follow them, not his level (patch 12.4)", () => {
    expect(clampFighter(fighter(7, 3), DEFAULT_ARENA.attacker)).toEqual({ t: 7, l: 6, unlocks: 3 });
    expect([0, 1, 2, 3].map((unlocks) => arenaPower(fighter(7, unlocks)))).toEqual([0, 1, 2, 3]);
    expect(arenaAbilities(fighter(7, 0))).toEqual(["Unstoppable"]);
    expect(arenaAbilities(fighter(7, 1))).toEqual(["Unstoppable", "Frostbite"]);
    expect(arenaAbilities(fighter(7, 3, 1))).toEqual(["Unstoppable", "Frostbite", "Ice Shards", "Blizzard Stomp"]);
  });

  it("names the abilities an unlock count brings; Korath's still wait for his level", () => {
    expect(arenaAbilities(fighter(1, 0))).toEqual([]);
    expect(arenaAbilities(fighter(1, 2))).toEqual(["Stone Skin", "Chest Pound"]);
    expect(arenaAbilities(fighter(2, 3))).toEqual(["Bloodthirst", "Twin Bite", "Obsidian Hide"]);
    expect(arenaAbilities(fighter(4, 3))).toEqual(["Burn", "Breath of Fire", "Fists of Doom"]);
    expect(arenaAbilities(fighter(4, 3, 4))).toEqual(["Burn", "Breath of Fire"]);
  });

  it("is made whole: unknown champions, levels and unlocks out of range", () => {
    expect(clampFighter({ t: 9, l: 0, unlocks: 7 }, DEFAULT_ARENA.defender)).toEqual({ t: 2, l: 1, unlocks: 3 });
    expect(clampArena({ ...DEFAULT_ARENA, emptyYard: undefined as unknown as boolean }).emptyYard).toBe(true);
  });

  it("is fully fed at the top level, as the Baiter's test champions are; Krampus is never fed", () => {
    const gorgo = arenaEntry(fighter(1, 3));
    expect(gorgo).toMatchObject({ t: 1, l: 6, pl: 4, fb: 3, status: 0 });
    expect(gorgo.hp).toBe(250_000);
    expect(arenaEntry(fighter(1, 3, 5)).fb).toBe(0);
    expect(arenaEntry(fighter(6, 0))).toMatchObject({ t: 6, l: 6, pl: 0, fb: 0, hp: 170_500 });
  });
});

describe("the yard an arena fight is fought on", () => {
  it("is a copy: the yard itself is never touched", () => {
    const save = yardSave();
    const before = structuredClone(save);
    const copy = arenaSave(save, DEFAULT_ARENA);
    expect(copy).not.toBe(save);
    expect(save).toEqual(before);
    arenaTarget(save, DEFAULT_ARENA);
    baiterTarget({ save, army: emptyArmy(save), baiterLevel: 3, arena: DEFAULT_ARENA });
    expect(save).toEqual(before);
  });

  it("puts the picked defender alone in the cage", () => {
    const copy = arenaSave(yardSave(), DEFAULT_ARENA);
    expect(copy.champion).toEqual([arenaEntry(DEFAULT_ARENA.defender)]);
  });

  it("keeps only the cage and the Town Hall, and no shop boosts, when the yard is emptied", () => {
    const copy = arenaSave(yardSave(), DEFAULT_ARENA);
    expect(Object.keys(copy.buildingdata ?? {}).sort()).toEqual(["1", "2"]);
    expect(copy.storedata).toEqual({});
    expect(arenaBuildings(BUILDINGS)).toEqual({ "1": BUILDINGS["1"], "2": BUILDINGS["2"] });
    expect(hasCage(copy)).toBe(true);
    expect(hasCage({ buildingdata: { "2": BUILDINGS["2"]! } })).toBe(false);
  });

  it("is the whole yard, boosts and all, with the switch off", () => {
    const save = yardSave();
    const copy = arenaSave(save, { ...DEFAULT_ARENA, emptyYard: false });
    expect(copy.buildingdata).toEqual(save.buildingdata);
    expect(copy.storedata).toEqual(save.storedata);
    expect(copy.champion).toEqual([arenaEntry(DEFAULT_ARENA.defender)]);
  });

  it("sends only the attacker: no monsters, no Catapult, no siege", () => {
    const target = arenaTarget(yardSave(), DEFAULT_ARENA);
    expect(target.roster.monsters).toEqual({});
    expect(target.roster.champions).toEqual([arenaEntry(DEFAULT_ARENA.attacker)]);
    expect(target.roster).toMatchObject({ catapultLevel: 0, siege: null, resources: null });
    expect((target.load?.defenderforces as { bunkers?: unknown } | undefined)?.bunkers).toEqual({});
  });

  it("is what a Baiter run with an arena fights; a run without one is the Baiter's own test", () => {
    const save = yardSave();
    const run: BaiterRun = { save, army: emptyArmy(save), baiterLevel: 3 };
    expect(baiterTarget(run).load?.buildingdata).toEqual(save.buildingdata);
    expect(baiterTarget(run).load?.champion).toEqual(save.champion);
    const arena = baiterTarget({ ...run, arena: DEFAULT_ARENA });
    expect(Object.keys(arena.load?.buildingdata ?? {})).toHaveLength(2);
    expect(arena.roster.champions.map((one) => one.t)).toEqual([1]);
  });
});

/* ── The fights the engine gives it ────────────────────────────────────── */

type Battle = ReturnType<typeof createBattle>;

/** An arena fight on the emptied yard (or `buildings`), the attacker dropped near the cage. */
const fight = (
  setup: ArenaSetup,
  ticks: number,
  buildings: BuildingDataMap = arenaBuildings(BUILDINGS),
): { battle: Battle; events: BattleVisualEvent[] } => {
  const yard = buildEngineYard({ buildingdata: buildings, buildinghealthdata: {}, resources: { r1: 0, r2: 0, r3: 0, r4: 0 } });
  // The defender read off the arena's save as every caged champion is.
  const defenderChampions = cagedChampions([arenaEntry(setup.defender)]);
  const battle = createBattle(yard, { seed: 7, defenderLevels: {}, defenderChampions, wildChampions: true });
  const entry = arenaEntry(setup.attacker);
  battle.apply({
    kind: "fling",
    t: 0,
    x: 250,
    y: 250,
    r: 60,
    monsters: {},
    champion: { t: entry.t, l: entry.l, pl: entry.pl, fb: entry.fb },
  });
  const events: BattleVisualEvent[] = [];
  for (let step = 0; step < ticks && !battle.over(); step += 1) {
    const before = battle.tick;
    battle.step();
    events.push(...battle.recentEvents(before));
  }
  return { battle, events };
};

const abilityEvents = (events: readonly BattleVisualEvent[], ability: string, friendly: boolean) =>
  events.filter((event) => event.kind === "ability" && event.ability === ability && event.friendly === friendly);

const versus = (attacker: ArenaFighter, defender: ArenaFighter): ArenaSetup => ({ attacker, defender, emptyYard: true });

describe("an arena fight", { timeout: 30_000 }, () => {
  it("needs the Town Hall: a champion with only the cage on the yard walks straight off", () => {
    const { battle } = fight(DEFAULT_ARENA, 600, { "1": BUILDINGS["1"]! });
    expect(battle.creeps().filter((creep) => creep.champion && !creep.friendly)).toHaveLength(0);
    expect(battle.state().defenderChampions[0]?.damageDealt).toBe(0);
  });

  it("brings the caged champion out to fight the dropped one", () => {
    const { battle } = fight(versus(fighter(1), fighter(2)), 6000);
    const [defender] = battle.state().defenderChampions;
    expect(defender?.damageDealt).toBeGreaterThan(0);
    expect(battle.state().championsHp["G1"]).toBeLessThan(arenaEntry(fighter(1)).hp);
  });

  it("lets Krampus defend from the cage", () => {
    const { battle } = fight(versus(fighter(4), fighter(6, 0)), 6000);
    const [krampus] = battle.state().defenderChampions;
    expect(krampus?.t).toBe(6);
    expect(krampus?.damageDealt).toBeGreaterThan(0);
  });

  it("lets Krampus attack", () => {
    const { battle } = fight(versus(fighter(6, 0), fighter(1)), 6000);
    expect(battle.state().attackers.find((row) => row.monsterId === "G6")?.sent).toBe(1);
    expect(battle.state().defenderChampions[0]?.hp).toBeLessThan(arenaEntry(fighter(1)).hp);
  });

  it("gives a defending Gorgo his Ground Slam at unlock 3, and not at 2", () => {
    const all = fight(versus(fighter(2), fighter(1, 3)), 6000);
    expect(abilityEvents(all.events, "groundSlam", true).length).toBeGreaterThan(0);
    const two = fight(versus(fighter(2), fighter(1, 2)), 6000);
    expect(abilityEvents(two.events, "groundSlam", true)).toHaveLength(0);
  });

  it("lets an attacking Gorgo slam the lone defender, stunning him", () => {
    const { events } = fight(versus(fighter(1, 3), fighter(2)), 6000);
    const slams = abilityEvents(events, "groundSlam", false);
    expect(slams.length).toBeGreaterThan(0);
    expect(slams.some((event) => event.kind === "ability" && (event.count ?? 0) >= 1)).toBe(true);
  });
});

describe("an arena session (dev only)", () => {
  const sessionOf = (setup: ArenaSetup): AttackSession => {
    const save = yardSave();
    return new AttackSession({
      target: baiterTarget({ save, army: emptyArmy(save), baiterLevel: 3, arena: setup }),
      seed: 3,
      clockFromFirstDrop: true,
      devWildChampions: true,
    });
  };

  it("cages the arena's defender with every unlock (power 4 for all three of Gorgo's)", () => {
    const session = sessionOf(versus(fighter(2), fighter(1, 3)));
    expect(session.battle()!.cagedChampions().map((one) => one.t)).toEqual([1]);
    session.appendFling({ x: 250, y: 250, monsters: {}, champion: { t: 2, l: 6 } });
    let slams = 0;
    for (let frame = 0; frame < 400 && !session.ended; frame += 1) {
      const before = session.battle()!.tick;
      session.advance(0.25);
      slams += abilityEvents(session.battle()!.recentEvents(before), "groundSlam", true).length;
    }
    // Ground Slam is Gorgo's third ability: power 4.
    expect(slams).toBeGreaterThan(0);
  });

  it("drops Krampus as the attacker", () => {
    const session = sessionOf(versus(fighter(6, 0), fighter(1)));
    expect(session.championBlock(6)).toBeNull();
    session.appendFling({ x: 250, y: 250, monsters: {}, champion: { t: 6, l: 6 } });
    session.advance(1);
    expect(session.battle()!.creeps().some((creep) => creep.monsterId === "G6" && !creep.friendly)).toBe(true);
  });
});
