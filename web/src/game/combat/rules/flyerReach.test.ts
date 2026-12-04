import { describe, expect, it } from "vitest";

import { powerForAbilities } from "./championAbilities.js";
import { FLYER_SHOT_REACH, KORATH_ID, KRAMPUS_ID, flyerReachOf } from "./champions.js";
import { cagedChampions } from "./defence.js";
import { createBattle, type BattleVisualEvent } from "./engine.js";
import { CHAMPION_MAX_FOOD_BONUS, TICKS_PER_SECOND, championStat, championStatWithFood } from "./stats.js";
import { buildEngineYard, screenDistanceSquared } from "./yard.js";

/**
 * The flyer reach (owner, 1 Dec 2026, "Near Fomor" on the Review Desk):
 * Korath's Breath of Fire and Krampus's Ice Shards reach a FLYER from
 * 165/175/185 at levels 4/5/6, attacking and defending alike (a defending
 * Korath's double is gone); ground monsters and buildings are still struck
 * from the champion's stat range.
 */

type Battle = ReturnType<typeof createBattle>;

const fighter = (t: number, level = 6) => {
  const fb = t === 6 || level < 6 ? 0 : CHAMPION_MAX_FOOD_BONUS;
  const pl = t === 6 ? 0 : powerForAbilities(`G${t}`, 3);
  return { t, l: level, pl, fb, hp: championStatWithFood(`G${t}`, "health", level, fb), status: 0, ft: 0, fd: 0 };
};

/** The Champion Arena's emptied yard (`baiter/arena.ts`): the cage and a Town Hall. */
const arena = (
  defender: ReturnType<typeof fighter> | null,
  {
    hall = [400, 400] as readonly [number, number],
    seed = 7,
    bunker = false,
    holds = { C8: 6, C4: 6 } as Record<string, number>,
  } = {},
): Battle =>
  createBattle(
    buildEngineYard({
      buildingdata: {
        "1": { id: 1, t: 114, l: 1, X: 0, Y: 0 },
        "2": { id: 2, t: 14, l: 10, X: hall[0], Y: hall[1] },
        // A Monster Bunker beside the Town Hall.
        ...(bunker ? { "3": { id: 3, t: 22, l: 3, X: hall[0] - 120, Y: hall[1] } } : {}),
      },
      buildinghealthdata: {},
      resources: { r1: 1_000_000, r2: 0, r3: 0, r4: 0 },
    }),
    {
      seed,
      levels: { C19: 6, C8: 6, IC7: 6, C14: 6 },
      defenderLevels: {},
      defenderChampions: defender ? cagedChampions([defender]) : [],
      ...(bunker ? { bunkers: { 3: holds } } : {}),
      wildChampions: true,
    },
  );

/**
 * Every hit by the champion on `friendly`'s side for up to `seconds`, with
 * whether its target was a flyer: at creeps only, or at buildings too.
 */
const championHits = (
  battle: Battle,
  friendly: boolean,
  seconds: number,
  buildings = false,
): Array<BattleVisualEvent & { flyer: boolean }> => {
  const hits: Array<BattleVisualEvent & { flyer: boolean }> = [];
  const flyers = new Set<number>();
  let champion = -1;
  for (let step = 0; step < seconds * TICKS_PER_SECOND && !battle.over(); step += 1) {
    const before = battle.tick;
    battle.step();
    if (champion < 0) champion = championId(battle, friendly);
    for (const creep of battle.creeps()) if (creep.flying) flyers.add(creep.id);
    for (const event of battle.recentEvents(before)) {
      if (event.kind !== "hit" || event.creepId !== champion) continue;
      if (event.creepTargetId < 0 && !buildings) continue;
      hits.push({ ...event, flyer: flyers.has(event.creepTargetId) });
    }
  }
  return hits;
};

/** The screen distance of a hit, from the striker to what it struck. */
const distanceOf = (event: BattleVisualEvent): number =>
  event.kind === "hit" ? Math.sqrt(screenDistanceSquared(event.ix, event.iy, event.targetIx, event.targetIy)) : NaN;

/** The first hit by the champion on `friendly`'s side at another creep. */
const firstChampionHit = (battle: Battle, friendly: boolean, seconds = 60): BattleVisualEvent | undefined => {
  let champion = -1;
  for (let step = 0; step < seconds * TICKS_PER_SECOND && !battle.over(); step += 1) {
    const before = battle.tick;
    battle.step();
    if (champion < 0) champion = battle.creeps().find((c) => c.champion && c.friendly === friendly)?.id ?? -1;
    const hit = battle
      .recentEvents(before)
      .find((event) => event.kind === "hit" && event.creepId === champion && event.creepTargetId >= 0);
    if (hit) return hit;
  }
  return undefined;
};

/** The id of the first champion on `friendly`'s side to show up. */
const championId = (battle: Battle, friendly: boolean): number =>
  battle.creeps().find((c) => c.champion && c.friendly === friendly)?.id ?? -1;

describe("flyerReachOf", () => {
  it("is 165/175/185 at levels 4/5/6 for Korath and Krampus alike", () => {
    expect(FLYER_SHOT_REACH).toEqual([165, 175, 185]);
    for (const id of [KORATH_ID, KRAMPUS_ID]) {
      expect([4, 5, 6].map((level) => flyerReachOf(level, championStat(id, "range", level)))).toEqual([
        165, 175, 185,
      ]);
    }
  });

  it("is the stat range below level 4, where neither shoots a flyer", () => {
    for (const level of [1, 2, 3]) {
      const range = championStat(KORATH_ID, "range", level);
      expect(flyerReachOf(level, range)).toBe(range);
    }
  });
});

describe("ground monsters and buildings keep the stat range", () => {
  // Long-range Rezghul and Sabnox, and Bandos.
  const ground = { C19: 4, IC7: 4, C8: 8 };

  it.each([
    ["Korath", 4],
    ["Krampus", 6],
  ] as const)("a caged %s strikes ground monsters from its 65 px, never its flyer reach", (_name, t) => {
    const battle = arena(fighter(t));
    battle.apply({ kind: "fling", t: 0, x: 250, y: 250, r: 60, monsters: ground });
    const hits = championHits(battle, true, 60);
    expect(hits.length).toBeGreaterThan(3);
    expect(hits.every((hit) => !hit.flyer)).toBe(true);
    expect(distanceOf(hits[0]!)).toBeLessThan(65);
    // It swings on at a foe that backs off up to twice its range (`tickCageChampion`), no further.
    for (const hit of hits) expect(distanceOf(hit)).toBeLessThan(130);
  });

  it("an attacking Korath by a bunker of ground defenders strikes them from inside 65 px only", () => {
    const battle = arena(null, { bunker: true });
    const k = fighter(4);
    battle.apply({ kind: "fling", t: 0, x: 260, y: 260, r: 60, monsters: {}, champion: { t: 4, l: 6, pl: k.pl, fb: k.fb } });
    const hits = championHits(battle, false, 60, true);
    const atCreeps = hits.filter((hit) => hit.kind === "hit" && hit.creepTargetId >= 0);
    expect(atCreeps.length).toBeGreaterThan(0);
    for (const hit of atCreeps) expect(distanceOf(hit)).toBeLessThan(65);
    expect(hits.some((hit) => hit.kind === "hit" && hit.buildingId >= 0)).toBe(true);
  });
});

describe("the flyer reach at Fomor (a flyer)", () => {
  it.each([
    ["Korath", 4],
    ["Krampus", 6],
  ] as const)("%s attacking a caged Fomor fires from just inside 185 px", (_name, t) => {
    const battle = arena(fighter(3));
    const k = fighter(t);
    battle.apply({ kind: "fling", t: 0, x: 250, y: 250, r: 60, monsters: {}, champion: { t, l: 6, pl: k.pl, fb: k.fb } });
    const hit = firstChampionHit(battle, false);
    expect(hit).toBeDefined();
    expect(distanceOf(hit!)).toBeLessThan(185);
    expect(distanceOf(hit!)).toBeGreaterThan(170);
  });

  it.each([
    ["Korath", 4],
    ["Krampus", 6],
  ] as const)("a caged %s fires at an attacking Fomor from just inside 185 px: no double for Korath", (_name, t) => {
    const battle = arena(fighter(t));
    const f = fighter(3);
    battle.apply({ kind: "fling", t: 0, x: 250, y: 250, r: 60, monsters: {}, champion: { t: 3, l: 6, pl: f.pl, fb: f.fb } });
    const hit = firstChampionHit(battle, true);
    expect(hit).toBeDefined();
    expect(distanceOf(hit!)).toBeLessThan(185);
    expect(distanceOf(hit!)).toBeGreaterThan(160);
  });
});

describe("an attacking champion picks a flyer from its flyer reach", () => {
  it("Korath turns on a bunker's Teratorn from 150-185 px, before one has hit him", () => {
    // A bunker of Teratorns by the Town Hall, Bandos that draw them, and Korath beside.
    const battle = arena(null, { bunker: true, holds: { C14: 4 } });
    const k = fighter(4);
    battle.apply({ kind: "fling", t: 0, x: 350, y: 200, r: 60, monsters: { C8: 8 } });
    battle.apply({ kind: "fling", t: 0, x: 100, y: 500, r: 60, monsters: {}, champion: { t: 4, l: 6, pl: k.pl, fb: k.fb } });
    let hitYet = false;
    // Where each Teratorn was last seen: a fireball can kill one within the tick he picks it.
    const flyers = new Map<number, { ix: number; iy: number }>();
    let pick: { distance: number; hitYet: boolean } | undefined;
    for (let step = 0; step < 30 * TICKS_PER_SECOND && !battle.over() && !pick; step += 1) {
      const before = battle.tick;
      battle.step();
      const creeps = battle.creeps();
      const korath = creeps.find((c) => c.champion && !c.friendly);
      if (!korath) break;
      if (battle.recentEvents(before).some((e) => e.kind === "hit" && e.creepTargetId === korath.id)) hitYet = true;
      const foe = flyers.get(korath.targetCreep);
      if (foe) pick = { distance: Math.sqrt(screenDistanceSquared(korath.ix, korath.iy, foe.ix, foe.iy)), hitYet };
      for (const c of creeps) if (c.flying && c.friendly) flyers.set(c.id, { ix: c.ix, iy: c.iy });
    }
    expect(pick?.hitYet).toBe(false);
    expect(pick!.distance).toBeGreaterThan(150);
    expect(pick!.distance).toBeLessThan(185);
  });
});
