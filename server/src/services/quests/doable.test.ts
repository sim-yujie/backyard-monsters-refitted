import { describe, expect, test } from "bun:test";

import { DAILY_QUESTS, QUEST_KINDS } from "../../game-data/quests.js";
import type { BuildingDataMap } from "../../types/BuildingData.js";
import { CHAMPION_CAGE_TYPE } from "../yard/champion.js";
import { doableToday, feedFromOf, upgradableOf } from "./doable.js";
import { utcDay } from "./period.js";
import { emptyQuests, pickDaily, questPlayerOf, swapDaily, type QuestPlayer, type QuestRecord } from "./state.js";

/**
 * Only daily quests the player can still do today are offered or swapped in
 * (owner, Review Desk quest-feed1, 17 Dec 2026). The feed quest's live case
 * is `feedQuest.test.ts`; the database facts are `facts.test.ts`.
 */

const HOUR = 3600;
const DAY = 24 * HOUR;
/** 17 Dec 2026 00:00 UTC. */
const D = Date.parse("2026-12-17T00:00:00Z") / 1000;
const DAY_END = D + DAY;

const yard = (...buildings: { t: number; l?: number; cB?: number; cU?: number }[]): BuildingDataMap =>
  Object.fromEntries(buildings.map((one, i) => [String(i + 1), { id: i + 1, x: i * 10, y: 0, l: 1, ...one }]));

const kind = (id: string) => QUEST_KINDS.get(id)!;

describe("feed: when the Feed button can next feed the champion", () => {
  const cage = { t: CHAMPION_CAGE_TYPE };
  const fomor = (extra: Record<string, unknown> = {}) => ({ t: 3, l: 3, fd: 1, fb: 0, ft: D + 5 * HOUR, hp: 1, status: 0, ...extra });

  test("a basic champion in a finished cage: its feed time", () => {
    expect(feedFromOf({ buildingdata: yard(cage), champion: [fomor()] })).toBe(D + 5 * HOUR);
  });

  test("at its top level with a Shiny buff left: any time; fully buffed: its feed time", () => {
    expect(feedFromOf({ buildingdata: yard(cage), champion: [fomor({ l: 6, fb: 2 })] })).toBe(0);
    expect(feedFromOf({ buildingdata: yard(cage), champion: [fomor({ l: 6, fb: 3 })] })).toBe(D + 5 * HOUR);
  });

  test("nothing to feed: Krallen only, frozen, juiced, an egg, no cage, a cage being built", () => {
    expect(feedFromOf({ buildingdata: yard(cage), champion: [{ t: 5, l: 1, ft: 0, status: 0 }] })).toBeNull();
    expect(feedFromOf({ buildingdata: yard(cage), champion: [fomor({ status: 1, ft: HOUR })] })).toBeNull();
    expect(feedFromOf({ buildingdata: yard(cage), champion: [fomor({ status: 2 })] })).toBeNull();
    expect(feedFromOf({ buildingdata: yard(cage), champion: [fomor({ status: 3 })] })).toBeNull();
    expect(feedFromOf({ buildingdata: yard(), champion: [fomor()] })).toBeNull();
    expect(feedFromOf({ buildingdata: yard({ ...cage, cB: 600 }), champion: [fomor()] })).toBeNull();
    expect(feedFromOf({ buildingdata: yard(cage), champion: [] })).toBeNull();
  });

  test("Krallen beside a basic champion: the basic one counts", () => {
    expect(feedFromOf({ buildingdata: yard(cage), champion: [{ t: 5, l: 1, ft: 0, status: 0 }, fomor()] })).toBe(D + 5 * HOUR);
  });

  test("doable when it is hungry before the day ends", () => {
    expect(doableToday(kind("feedChampion"), { feedFrom: DAY_END - 1 }, DAY_END)).toBe(true);
    expect(doableToday(kind("feedChampion"), { feedFrom: 0 }, DAY_END)).toBe(true);
    expect(doableToday(kind("feedChampion"), { feedFrom: DAY_END }, DAY_END)).toBe(false);
    expect(doableToday(kind("feedChampion"), { feedFrom: DAY_END + HOUR }, DAY_END)).toBe(false);
  });
});

describe("upgrade: a harvester / a tower with a next level the yard allows", () => {
  test("Town Hall 1: a level 2 harvester can go up, a level 3 one needs Town Hall 2", () => {
    expect(upgradableOf(yard({ t: 14 }, { t: 1, l: 2 })).resource).toBe(true);
    expect(upgradableOf(yard({ t: 14 }, { t: 1, l: 3 }, { t: 2, l: 3 })).resource).toBe(false);
    expect(upgradableOf(yard({ t: 14, l: 2 }, { t: 1, l: 3 })).resource).toBe(true);
  });

  test("a harvester at its highest level cannot", () => {
    expect(upgradableOf(yard({ t: 14, l: 10 }, { t: 1, l: 10 }, { t: 3, l: 10 })).resource).toBe(false);
  });

  test("a level 1 Cannon Tower needs Town Hall 2", () => {
    expect(upgradableOf(yard({ t: 14 }, { t: 20 })).defence).toBe(false);
    expect(upgradableOf(yard({ t: 14, l: 2 }, { t: 20 })).defence).toBe(true);
  });

  test("a building being built counts as level 1; one being upgraded at its saved level", () => {
    expect(upgradableOf(yard({ t: 14, l: 2 }, { t: 20, l: 0, cB: 600 })).defence).toBe(true);
    // Started this very request: that upgrade is the quest done (the pick runs after the action).
    expect(upgradableOf(yard({ t: 14, l: 2 }, { t: 20, l: 1, cU: 600 })).defence).toBe(true);
  });

  test("no harvester or tower: neither", () => {
    expect(upgradableOf(yard({ t: 14, l: 5 }, { t: 11 }))).toEqual({ resource: false, defence: false });
  });
});

describe("the daily pick and the swap leave out what cannot be done today", () => {
  const playerOf = (overrides: Partial<QuestPlayer> = {}): QuestPlayer => ({
    userid: 42,
    townHall: 5,
    buildings: new Set([1, 2, 3, 4, 9, 11, 13, 20, 51]),
    champion: true,
    hasFriend: true,
    monsters: ["C1", "C2", "C5"],
    cap: 100_000,
    ...overrides,
  });
  const IMPOSSIBLE = ["feedChampion", "upgradeResource", "upgradeDefence", "friendGift", "attackPlayer"];
  /** On the day starting `start`: champion hungry only after it ends, nothing to upgrade, gift or attack. */
  const stuckOn = (start: number, userid = 42) =>
    playerOf({
      userid,
      feedFrom: start + DAY + HOUR,
      upgradable: { resource: false, defence: false },
      canGift: false,
      attackable: false,
    });

  test("never picked over 60 days, and the day still fills from the rest", () => {
    for (let d = 0; d < 60; d++) {
      const set = pickDaily(stuckOn(D + d * DAY), utcDay(D + d * DAY));
      for (const one of set.quests) expect(IMPOSSIBLE).not.toContain(one.kind);
      expect(set.quests).toHaveLength(5);
    }
  });

  test("the feed quest is judged against the quest day's end, not the clock", () => {
    const later = playerOf({ feedFrom: D + 10 * DAY });
    const seen = new Set<string>();
    for (let d = 0; d < 60; d++) {
      const day = D + d * DAY;
      for (const one of pickDaily(later, utcDay(day)).quests) {
        if (one.kind === "feedChampion") seen.add(utcDay(day));
      }
    }
    for (const day of seen) expect(day >= "2026-12-27").toBe(true);
    expect(seen.size).toBeGreaterThan(0);
  });

  test("each kind is held back alone, and comes back when it can be done", () => {
    const cases: [string, Partial<QuestPlayer>][] = [
      ["feedChampion", { feedFrom: Number.MAX_SAFE_INTEGER }],
      ["upgradeResource", { upgradable: { resource: false, defence: true } }],
      ["upgradeDefence", { upgradable: { resource: true, defence: false } }],
      ["friendGift", { canGift: false }],
      ["attackPlayer", { attackable: false }],
    ];
    for (const [id, facts] of cases) {
      let without = 0;
      let withIt = 0;
      for (let d = 0; d < 40; d++) {
        const day = utcDay(D + d * DAY);
        if (pickDaily(playerOf({ ...facts, userid: 7 }), day).quests.some((one) => one.kind === id)) without++;
        if (pickDaily(playerOf({ userid: 7 }), day).quests.some((one) => one.kind === id)) withIt++;
      }
      expect([id, without]).toEqual([id, 0]);
      expect(withIt).toBeGreaterThan(0);
    }
  });

  test("the swap never hands out one of them", () => {
    for (let userid = 1; userid < 150; userid++) {
      const player = stuckOn(D, userid);
      const day = utcDay(D);
      const record: QuestRecord = { ...emptyQuests(), daily: pickDaily(player, day) };
      const slot = record.daily!.quests.find((one) => one.kind !== "destroyTribe")!.slot;
      const swapped = swapDaily(record, player, slot);
      if (!swapped.ok) continue;
      expect(IMPOSSIBLE).not.toContain(swapped.value.kind);
    }
  });

  test("no possible kind left to swap to: nothingToSwapTo, as before", () => {
    // Map Room only, attack out of reach: the tribe quest and the mushrooms are all there is.
    const small = playerOf({ buildings: new Set([11]), champion: false, hasFriend: false, attackable: false });
    const record: QuestRecord = { ...emptyQuests(), daily: pickDaily(small, utcDay(D)) };
    expect(record.daily!.quests.map((one) => one.kind).sort()).toEqual(["destroyTribe", "mushroom"]);
    const slot = record.daily!.quests.find((one) => one.kind === "mushroom")!.slot;
    expect(swapDaily(record, small, slot)).toEqual({ ok: false, reason: "nothingToSwapTo" });
  });

  test("facts not known hold nothing back (the old pick)", () => {
    for (const one of DAILY_QUESTS) expect(doableToday(one, {}, DAY_END)).toBe(true);
  });
});

describe("questPlayerOf reads the save's facts", () => {
  test("champion, feed time and upgrades from the save; gift and attack as handed in", () => {
    const save = {
      userid: 9,
      buildingdata: yard({ t: 14 }, { t: CHAMPION_CAGE_TYPE }, { t: 1, l: 3 }, { t: 20 }),
      champion: [{ t: 1, l: 2, ft: D + 3 * HOUR, status: 0 }],
    };
    const player = questPlayerOf(save, true, { canGift: false, attackable: true });
    expect(player).toMatchObject({
      champion: true,
      feedFrom: D + 3 * HOUR,
      upgradable: { resource: false, defence: false },
      canGift: false,
      attackable: true,
      hasFriend: true,
    });
    const none = questPlayerOf({ ...save, champion: [{ t: 5, l: 1, status: 0 }] }, false);
    expect(none.champion).toBe(false);
    expect(none.feedFrom).toBeUndefined();
    expect("canGift" in none).toBe(false);
    expect("attackable" in none).toBe(false);
  });
});
