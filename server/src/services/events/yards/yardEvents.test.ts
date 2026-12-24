import { describe, expect, test } from "bun:test";

import { BLACK_SPURTZ_TYPE, GOLD_SPURTZ_TYPE, SPURTZ_TYPE, spurtzAllowed } from "../../../config/SpurtzConfig.js";
import { BRUKWAR_GLIMMERS, CARNAGE_GLIMMERS, yardEventByKey } from "../../../game-data/events/yardEvents.js";
import { Reward } from "../../../enums/Rewards.js";
import { townHallDown, yardWon } from "./eventYardLanding.js";
import { copyOfOwnYard, COPY_YARD_LOOT } from "./ownYardCopy.js";
import { eventYardViews, playerLockOf } from "./yardEventGate.js";
import { liveYardEventRun, yardEventRuns, yardRunIdAt } from "./yardEventRun.js";
import { readRuns, startWaveRun, stopWaveRun, type WaveRun } from "../waves/waveRuns.js";
import { waveEventByKey } from "../waves/waveEvents.js";
import { waveRunEvents } from "../waves/waveRunEvents.js";
import { planWave } from "../waves/wavePlan.js";
import { BRUKWAR_FLASH_WAVES, BRUKWAR_STRENGTH } from "../waves/data/brukwarWaves.js";
import { creep } from "../waves/waveTypes.js";
import { BRUKWAR_BONUS_GLIMMERS, BRUKWAR_TOTAL_WAVES, BRUKWAR_WAVES_PER_YARD } from "../../../game-data/events/yardEvents.js";
import { prizesDue } from "./yardPrizes.js";
import {
  championsLeftAfter,
  landedState,
  repairsAt,
  standingChampions,
  standingHealth,
  YARD_REPAIR_SECONDS,
  yardStanding,
  type YardState,
} from "./yardStore.js";
import { Save } from "../../../database/models/save.model.js";
import { EVENT_COPY_YARDS, EVENT_YARDS_MAP, mainYardCount } from "../../../game-data/tribes/events/index.js";
import type { EventPlayerSave } from "../eventPlayer.js";

const DAY = 24 * 60 * 60;
const carnage = yardEventByKey("carnage")!;
const brukwar = yardEventByKey("brukwar")!;

const state = (over: Partial<YardState> = {}): YardState => ({
  health: {},
  champions: {},
  destroyed: false,
  damage: 0,
  firstAttackedAt: 1_000,
  looted: {},
  ...over,
});

describe("yard event runs (the dashboard's event control)", () => {
  test("one event at a time with the wave events; stop ends it now; ids are <key>-<start>", () => {
    const started = startWaveRun([], "carnage", 1_000) as WaveRun[];
    expect(started).toEqual([{ event: "carnage", startsAt: 1_000, endsAt: 1_000 + 7 * DAY }]);
    expect(startWaveRun(started, "brukwar", 2_000)).toBe("alreadyRunning");
    expect(startWaveRun(started, "wmi1", 2_000)).toBe("alreadyRunning");
    expect(liveYardEventRun(2_000, started)?.id).toBe("carnage-1000");
    const stopped = stopWaveRun(started, 5_000)!;
    expect(stopped[0]!.endsAt).toBe(5_000);
    expect(liveYardEventRun(5_000, stopped)).toBeNull();
    expect(stopWaveRun(stopped, 6_000)).toBeNull();
  });

  test("a wave event on is not a yard event", () => {
    const runs = [{ event: "wmi1", startsAt: 1_000, endsAt: 2_000 }];
    expect(liveYardEventRun(1_500, runs)).toBeNull();
    expect(yardEventRuns(runs)).toEqual([]);
  });

  test("an attack lands on the run it began in, even after the run ended", () => {
    const runs = [
      { event: "carnage", startsAt: 1_000, endsAt: 2_000 },
      { event: "wmi1", startsAt: 2_100, endsAt: 2_900 },
      { event: "carnage", startsAt: 3_000, endsAt: 4_000 },
    ];
    expect(yardRunIdAt("carnage", 1_500, runs)).toBe("carnage-1000");
    expect(yardRunIdAt("carnage", 2_500, runs)).toBe("carnage-1000");
    expect(yardRunIdAt("carnage", 3_500, runs)).toBe("carnage-3000");
    expect(yardRunIdAt("carnage", 500, runs)).toBeNull();
    expect(yardRunIdAt("brukwar", 3_500, runs)).toBeNull();
  });

  test("the stored runs keep the yard events (the wave runs' store)", () => {
    expect(
      readRuns({
        runs: [
          { event: "carnage", startsAt: 10, endsAt: 20 },
          { event: "nope", startsAt: 10, endsAt: 20 },
          { event: "brukwar", startsAt: 30, endsAt: 30 },
          { event: "brukwar", startsAt: 40, endsAt: 50 },
        ],
      })
    ).toEqual([
      { event: "carnage", startsAt: 10, endsAt: 20 },
      { event: "brukwar", startsAt: 40, endsAt: 50 },
    ]);
  });

  test("each run is ONE Events page entry of kind yards, with the yard event's title, words, days and banners", () => {
    const entries = waveRunEvents([{ event: "brukwar", startsAt: 1_764_230_400, endsAt: 1_764_230_400 + DAY }]);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      id: "brukwar-1764230400",
      kind: "yards",
      series: "yards-brukwar",
      title: brukwar.title,
      text: brukwar.text,
      banner: brukwar.banner.modern,
      bannerClassic: brukwar.banner.classic,
    });
    for (const yard of [carnage, brukwar]) {
      const event = waveEventByKey(yard.key)!;
      expect(event).toMatchObject({ title: yard.title, text: yard.text, days: yard.days, banner: yard.banner, card: "yards" });
    }
  });

  test("Carnage has no waves; Brukkarg War has Flash's 25, five per yard", () => {
    expect(waveEventByKey("carnage")!.waves).toHaveLength(0);
    const war = waveEventByKey("brukwar")!;
    expect(war.waves).toHaveLength(25);
    expect(war.prizes).toHaveLength(25);
    expect(war.waves.length).toBe(BRUKWAR_WAVES_PER_YARD * 5);
    // The bonus yards add no waves.
    expect(BRUKWAR_TOTAL_WAVES).toBe(25);
    expect(war.firstBonusWave).toBe(26);
    expect(war.totemType).toBeUndefined();
    // Flash wave 1: 50 Octo-oozes and 50 Banditos, at half strength since beta 12 (BRUKWAR_STRENGTH);
    // wave 10 brings six Krallen (G5), three from each side.
    expect(BRUKWAR_FLASH_WAVES[0]).toEqual([creep(0, "C2", 50, 270, 6, 3), creep(0, "C6", 50, 270, 6, 3)]);
    const first = planWave({ event: war, wave: 1, quarter: 0 })!;
    expect(first.army).toEqual({ C2: 25, C6: 25 });
    expect(first.events.map((one) => [one.level, one.rank ?? 0])).toEqual([[1, 0], [1, 0]]);
    const krallen = planWave({ event: war, wave: 10, quarter: 0 })!.events.filter((one) => one.champion?.t === 5);
    expect(krallen).toHaveLength(6);
    expect(planWave({ event: war, wave: 26, quarter: 0 })).toBeNull();
  });

  test("Brukkarg War's waves grow stronger: levels climb 1 to 5, champions 1 to 4, every wave at least a third of Flash's army", () => {
    expect(BRUKWAR_STRENGTH).toHaveLength(BRUKWAR_FLASH_WAVES.length);
    const levels = BRUKWAR_STRENGTH.map(([level]) => level);
    expect(levels).toEqual([...levels].sort((a, b) => a - b));
    expect([levels[0], levels.at(-1)]).toEqual([1, 5]);
    expect(BRUKWAR_STRENGTH.map(([, , champion]) => champion)).toEqual([...BRUKWAR_STRENGTH.map(([, , c]) => c)].sort((a, b) => a - b));
    for (const [, , , share] of BRUKWAR_STRENGTH) expect(share).toBeGreaterThanOrEqual(35);
    const war = waveEventByKey("brukwar")!;
    const last = planWave({ event: war, wave: 25, quarter: 0 })!;
    expect(last.events.filter((one) => one.champion).map((one) => one.champion!.l)).toEqual([4, 4]);
  });
});

describe("who attacks which yard", () => {
  test("Creature Carnage is for Town Hall 2 to 4 who finished the guided start", () => {
    const save = (hall: number, tutorialstage = 205) =>
      ({ buildingdata: { 0: { t: 14, l: hall, X: 0, Y: 0, id: 0 } }, tutorialstage }) as unknown as EventPlayerSave;
    expect(playerLockOf(carnage, save(1))).toBe("townHall");
    expect(playerLockOf(carnage, save(2))).toBeNull();
    expect(playerLockOf(carnage, save(4))).toBeNull();
    expect(playerLockOf(carnage, save(5))).toBe("townHall");
    expect(playerLockOf(brukwar, save(9))).toBeNull();
  });

  test("the first yard not wrecked is next; a damaged one shows its damage until it repairs", () => {
    const states = new Map([
      ["906", state({ destroyed: true })],
      ["907", state({ health: { 3: 10 }, damage: 40, firstAttackedAt: 1_000 })],
    ]);
    const views = eventYardViews(carnage, states, 0, 2_000);
    expect(views).toHaveLength(10);
    expect(views[0]).toMatchObject({ baseid: "906", destroyed: true, next: false });
    expect(views[1]).toMatchObject({ baseid: "907", next: true, damage: 40, repairsAt: 1_000 + YARD_REPAIR_SECONDS });
    const later = eventYardViews(carnage, states, 0, 1_000 + YARD_REPAIR_SECONDS);
    expect(later[1]).toMatchObject({ damage: 0, repairsAt: 0, next: true });
  });

  test("Brukkarg yard k waits for 5k waves; the fifth is the copy", () => {
    const views = eventYardViews(brukwar, new Map(), 7, 0);
    expect(views.slice(0, 5).map((one) => one.wavesNeeded)).toEqual([0, 3, 8, 13, 18]);
    expect(views.map((one) => one.copy)).toEqual([false, false, false, false, true, false, false, false]);
  });

  test("the three bonus yards open one by one once the fifth falls, with no more waves", () => {
    const down = (count: number) =>
      new Map(["901", "902", "903", "904", "905", "916", "917", "918"].slice(0, count).map((id) => [id, state({ destroyed: true })]));
    const before = eventYardViews(brukwar, down(4), 25, 0);
    expect(before.slice(5).map((one) => [one.baseid, one.bonus, one.next, one.wavesNeeded])).toEqual([
      ["916", 1, false, 0],
      ["917", 2, false, 0],
      ["918", 3, false, 0],
    ]);
    expect(before.slice(0, 5).every((one) => one.bonus === undefined)).toBe(true);
    for (const count of [5, 6, 7]) {
      const views = eventYardViews(brukwar, down(count), 25, 0);
      expect(views.filter((one) => one.next).map((one) => one.bonus)).toEqual([count - 4]);
    }
    expect(eventYardViews(brukwar, down(8), 25, 0).some((one) => one.next)).toBe(false);
  });
});

describe("damage and repair", () => {
  test("a yard is whole a day after its first hit, never while wrecked", () => {
    const hit = state({ health: { 5: 0 }, firstAttackedAt: 100 });
    expect(standingHealth(hit, 100 + YARD_REPAIR_SECONDS - 1)).toEqual({ 5: 0 });
    expect(standingHealth(hit, 100 + YARD_REPAIR_SECONDS)).toEqual({});
    expect(repairsAt(hit, 200)).toBe(100 + YARD_REPAIR_SECONDS);
  });

  test("a champion keeps its wounds until the yard is whole again (owner, 24 Dec 2026)", () => {
    const hit = state({ champions: { 3: 0, 5: 700 }, firstAttackedAt: 100 });
    expect(standingChampions(hit, 200)).toEqual({ 3: 0, 5: 700 });
    expect(standingChampions(hit, 100 + YARD_REPAIR_SECONDS)).toEqual({});
    expect(standingChampions(null, 200)).toEqual({});
    // One beaten before did not fight and stays down; no battle gives health back.
    expect(championsLeftAfter({ 3: 0, 5: 700 }, [{ t: 5, hp: 650.9 }])).toEqual({ 3: 0, 5: 650 });
    expect(championsLeftAfter({ 5: 700 }, [{ t: 5, hp: 900 }])).toEqual({ 5: 700 });
    expect(championsLeftAfter({}, [{ t: 2, hp: 0 }])).toEqual({ 2: 0 });
  });

  test("every yard with a champion: beaten it stays in the cage, hurt it comes out as it was left, the template untouched", async () => {
    const { servedDefenderForces } = await import("../../base/combat/defenderForces.js");
    const served = async (yard: unknown) =>
      (await servedDefenderForces(Object.assign(new Save(), yard as Save), null, 1_798_000_000)).defenderChampions;
    let seen = 0;
    for (const [baseid, template] of EVENT_YARDS_MAP) {
      const [first] = await served(yardStanding(template, baseid, {}, {}));
      if (!first) continue;
      seen += 1;
      const before = structuredClone(template.champion);
      expect(first.hp).toBeGreaterThan(500);
      expect((await served(yardStanding(template, baseid, {}, { [first.t]: 500 })))[0]).toEqual({ ...first, hp: 500 });
      expect((await served(yardStanding(template, baseid, {}, { [first.t]: 0 }))).some((one) => one.t === first.t)).toBe(false);
      expect(template.champion).toEqual(before);
    }
    expect(seen).toBeGreaterThanOrEqual(2);
  });

  test("a landing keeps the first hit's time while damaged, restarts it once repaired", () => {
    const after = { health: { 1: 5 }, champions: {}, destroyed: false, damage: 10, looted: { r1: 5 } };
    expect(landedState(state({ firstAttackedAt: 100 }), after, 200).firstAttackedAt).toBe(100);
    expect(landedState(state({ firstAttackedAt: 100 }), after, 100 + YARD_REPAIR_SECONDS).firstAttackedAt).toBe(
      100 + YARD_REPAIR_SECONDS
    );
    expect(landedState(null, after, 300).firstAttackedAt).toBe(300);
  });

  test("Brukkarg War is won at 90% alone; Creature Carnage at 90% or with the Town Hall down", () => {
    const buildings = { 0: { t: 14, id: 7 }, 1: { t: 21, id: 8 } };
    const [standing, down] = [{ 8: 0 }, { 7: 0 }];
    expect(yardWon(brukwar, 89.9, buildings, down)).toBe(false);
    expect(yardWon(brukwar, 90, buildings, standing)).toBe(true);
    expect(yardWon(brukwar, 100, buildings, down)).toBe(true);
    expect(yardWon(carnage, 20, buildings, down)).toBe(true);
    expect(yardWon(carnage, 89.9, buildings, standing)).toBe(false);
    expect(yardWon(carnage, 90, buildings, standing)).toBe(true);
  });

  test("the Town Hall is down at 0 health", () => {
    const buildings = { 0: { t: 14, id: 7 }, 1: { t: 21, id: 8 } };
    expect(townHallDown(buildings, { 8: 0 })).toBe(false);
    expect(townHallDown(buildings, { 7: 0 })).toBe(true);
    expect(townHallDown(buildings, {})).toBe(false);
  });
});

describe("the copy of the player's own yard", () => {
  test("keeps the buildings, bunkers, academy and champions, not the player's resources or harvests", () => {
    const save = {
      level: 33,
      buildingdata: { 1: { t: 1, st: 9_000, id: 1, X: 0, Y: 0 }, 2: { t: 22, m: { C5: 4 }, id: 2, X: 0, Y: 0 } },
      academy: { C5: { level: 4 } },
      champion: [{ t: 2, l: 5 }],
      resources: { r1: 99_000_000 },
    };
    const copy = copyOfOwnYard(EVENT_COPY_YARDS.brukwar!, save) as Record<string, unknown>;
    expect(copy.baseid).toBe("905");
    expect(copy.level).toBe(33);
    expect((copy.buildingdata as Record<string, Record<string, unknown>>)["1"]!.st).toBeUndefined();
    expect((copy.buildingdata as Record<string, Record<string, unknown>>)["2"]!.m).toEqual({ C5: 4 });
    expect(copy.academy).toEqual({ C5: { level: 4 } });
    // At full health, whatever it had (`ownYardCopy.test.ts`).
    expect(copy.champion).toEqual([{ t: 2, l: 5, hp: 52_000 }]);
    expect((copy.resources as Record<string, number>).r1).toBe(COPY_YARD_LOOT.r1);
  });
});

describe("Brukkarg's catapult in the waves (owner, 23 Dec 2026, beta 13)", () => {
  const war = waveEventByKey("brukwar")!;
  const shots = (wave: number, townHall?: number) =>
    planWave({ event: war, wave, quarter: 0, ...(townHall ? { townHall } : {}) })!.events.filter((one) => one.shot).map((one) => one.shot);

  test("none to wave 10, twigs to 15, pebbles too to 20, goo too to 25, by the Town Hall", () => {
    const kinds = (wave: number) => shots(wave, 8).map((id) => id!.slice(0, 2)).join(" ");
    for (let wave = 1; wave <= 25; wave += 1) {
      expect(kinds(wave)).toBe(wave <= 10 ? "" : wave <= 15 ? "tw" : wave <= 20 ? "tw pb" : "tw pb gj");
    }
    expect(shots(25, 1)).toEqual(["tw0", "pb0", "gj0"]);
    expect(shots(25, 5)).toEqual(["tw1", "pb1", "gj1"]);
    expect(shots(25, 7)).toEqual(["tw2", "pb2", "gj2"]);
    expect(shots(25, 10)).toEqual(["tw2", "pb3", "gj3"]);
  });

  test("the shots come 10 s apart, and the wave stays open until the last lands", () => {
    const plan = planWave({ event: war, wave: 21, quarter: 0, townHall: 6 })!;
    expect(plan.events.filter((one) => one.shot).map((one) => one.t / 80)).toEqual([5, 15, 25]);
    expect(plan.lastSpawnTick).toBeGreaterThanOrEqual(28 * 80);
    expect(plan.army).toEqual(planWave({ event: war, wave: 21, quarter: 0 })!.army);
  });

  test("no other event's waves fire", () => {
    for (const key of ["wmi1", "wmi2"]) {
      const event = waveEventByKey(key)!;
      expect(event.catapult).toBeUndefined();
      for (let wave = 1; wave <= event.waves.length; wave += 1) {
        expect(planWave({ event, wave, quarter: 0, townHall: 10 })!.events.some((one) => one.shot)).toBe(false);
      }
    }
  });
});

describe("prizes", () => {
  test("Creature Carnage pays Glimmers for each yard (the placeholder table)", () => {
    expect(CARNAGE_GLIMMERS).toHaveLength(10);
    expect(prizesDue(carnage, 3).map((prize) => prize.glimmers)).toEqual(CARNAGE_GLIMMERS.slice(0, 3));
  });

  test("Brukkarg War: Glimmers for yards 1-4, the 5th clears the run; no cannon prizes any more", () => {
    expect(BRUKWAR_GLIMMERS).toHaveLength(4);
    expect(prizesDue(brukwar, 4).map((prize) => prize.glimmers)).toEqual([...BRUKWAR_GLIMMERS]);
    expect(prizesDue(brukwar, 4).some((prize) => prize.clear)).toBe(false);
    expect(prizesDue(brukwar, 5).at(-1)).toEqual({ yards: 5, clear: true });
    // The bonus yards pay Glimmers alone: the clear stays the fifth's.
    expect(BRUKWAR_BONUS_GLIMMERS).toEqual([40, 60, 80]);
    expect(brukwar.prizes.slice(5)).toEqual([{ yards: 6, glimmers: 40 }, { yards: 7, glimmers: 60 }, { yards: 8, glimmers: 80 }]);
    expect(brukwar.prizes.some((prize) => "spurtz" in prize)).toBe(false);
    // The page's "n of 5 yards" leaves the bonus yards out.
    expect(mainYardCount("brukwar")).toBe(5);
    expect(mainYardCount("carnage")).toBe(10);
    // Creature Carnage never clears (owner, 30 Nov 2026).
    expect(carnage.prizes.some((prize) => prize.clear)).toBe(false);
  });

  test("the first Brukkarg prizes, never paid live, still read as cannons won", () => {
    expect(spurtzAllowed(SPURTZ_TYPE, { [Reward.BRUKWAR_SPURTZ1]: { id: Reward.BRUKWAR_SPURTZ1 } })).toBe(1);
    const plain = { [Reward.BRUKWAR_SPURTZ2]: { id: Reward.BRUKWAR_SPURTZ2 } };
    expect(spurtzAllowed(SPURTZ_TYPE, plain)).toBe(2);
    expect(spurtzAllowed(GOLD_SPURTZ_TYPE, plain)).toBe(0);
    const black = { ...plain, [Reward.BRUKWAR_DIAMOND_SPURTZ]: { id: Reward.BRUKWAR_DIAMOND_SPURTZ } };
    expect(spurtzAllowed(SPURTZ_TYPE, black)).toBe(0);
    expect(spurtzAllowed(BLACK_SPURTZ_TYPE, black)).toBe(2);
  });

  test("Flash's old Spurtz reward ids (Town Hall 9 unlock, sandbox yards) open nothing", () => {
    const old = { [Reward.SPURTZ1]: { id: Reward.SPURTZ1 }, [Reward.SPURTZ2]: { id: Reward.SPURTZ2 }, [Reward.DIAMOND_SPURTZ]: { id: Reward.DIAMOND_SPURTZ } };
    expect(spurtzAllowed(SPURTZ_TYPE, old)).toBe(0);
    expect(spurtzAllowed(BLACK_SPURTZ_TYPE, old)).toBe(0);
  });

  test("no reward, no Spurtz", () => {
    expect(spurtzAllowed(SPURTZ_TYPE, {})).toBe(0);
    expect(spurtzAllowed(SPURTZ_TYPE, null)).toBe(0);
    expect(spurtzAllowed(21, { [Reward.BRUKWAR_SPURTZ2]: { id: Reward.BRUKWAR_SPURTZ2 } })).toBe(0);
  });
});
