import { describe, expect, it } from "vitest";
import { createBattle, type CreepSnapshot } from "./engine.js";
import { HABITS_VERSION } from "./habits.js";
import type { ChampionStance } from "./stance.js";
import { AERIAL_DEFENSE_TYPE } from "./stats.js";
import { buildEngineYard } from "./yard.js";
import type { CombatBuildingDataMap, FlingEvent } from "./types.js";

/**
 * A Defensive Fomor stays with the biggest group while nobody is hurt (patch
 * 13.3, owner, 25 Dec 2026): before, he picked his own building, often a
 * resource building far from his monsters.
 */

const AD_ID = 9;

/** A yard with nothing that shoots, so nobody is ever hurt: resources by the drop, silos far off. */
const yardOf = (extra: Record<string, unknown> = {}) =>
  buildEngineYard({
    buildingdata: {
      "1": { id: 1, t: 1, l: 5, X: -300, Y: -300, st: 0 },
      "2": { id: 2, t: 1, l: 5, X: -300, Y: -200, st: 0 },
      "3": { id: 3, t: 14, l: 8, X: 300, Y: 300 },
      "4": { id: 4, t: 6, l: 8, X: 300, Y: 150 },
      ...extra,
    } as unknown as CombatBuildingDataMap,
    buildinghealthdata: {},
    resources: { r1: 1_000_000, r2: 0, r3: 0, r4: 0 },
  });

interface Drop {
  readonly at: number;
  readonly x: number;
  readonly y: number;
  readonly monsters: Record<string, number>;
}

interface Options {
  readonly stance?: ChampionStance;
  readonly rule?: boolean;
  readonly level?: number;
  readonly aerial?: number;
  readonly drops: readonly Drop[];
  readonly extra?: Record<string, unknown>;
  readonly frames?: number;
}

interface Seen {
  readonly tick: number;
  readonly fomor: CreepSnapshot;
  readonly others: readonly CreepSnapshot[];
}

const FOMOR_AT = { x: -420, y: -420 };

const fight = (opts: Options): { seen: Seen[]; trace: string; end: string } => {
  const battle = createBattle(yardOf(opts.extra), {
    seed: 1333,
    levels: {},
    ...(opts.rule === false ? { fomorStays: false } : {}),
  });
  const events: FlingEvent[] = [
    ...opts.drops.map((d) => ({ kind: "fling", t: d.at, x: d.x, y: d.y, r: 20, monsters: d.monsters }) as FlingEvent),
    {
      kind: "fling",
      t: 0,
      ...FOMOR_AT,
      r: 20,
      monsters: {},
      champion: {
        t: 3,
        l: opts.level ?? 4,
        ...(opts.stance ? { s: opts.stance } : {}),
        hv: HABITS_VERSION,
        h: opts.aerial ? { aerial: opts.aerial } : {},
      },
    } as FlingEvent,
  ].sort((a, b) => a.t - b.t);
  const seen: Seen[] = [];
  const trace: string[] = [];
  let next = 0;
  for (let step = 0; step < (opts.frames ?? 4000) && !battle.over(); step += 1) {
    while (next < events.length && events[next]!.t <= battle.tick) battle.apply(events[next++]!);
    battle.step();
    const creeps = battle.creeps().filter((c) => !c.friendly);
    const fomor = creeps.find((c) => c.monsterId === "G3");
    if (!fomor) continue;
    seen.push({ tick: battle.tick, fomor, others: creeps.filter((c) => c !== fomor && c.hp > 0) });
    trace.push(`${fomor.state}:${fomor.targetBuilding}:${fomor.ix},${fomor.iy}`);
  }
  return { seen, trace: trace.join("|"), end: JSON.stringify(battle.state().health) };
};

const near = (a: CreepSnapshot, b: { ix: number; iy: number }): number => Math.hypot(a.ix - b.ix, a.iy - b.iy);

/** The share of looks at which Fomor is on a building one of his monsters is on. */
const together = (seen: readonly Seen[]): number =>
  seen.filter((s) => s.others.some((o) => o.targetBuilding >= 0 && o.targetBuilding === s.fomor.targetBuilding)).length /
  seen.length;

/** Teratorns by the silo and Town Hall, far from Fomor and the resource buildings by him. */
const FAR: Drop = { at: 0, x: 380, y: 380, monsters: { C14: 6 } };

describe("Fomor stays with his group in Defensive (patch 13.3)", () => {
  it("goes to his monsters and takes on their building when nobody is hurt", () => {
    const now = fight({ stance: "defensive", drops: [FAR] });
    const before = fight({ stance: "defensive", drops: [FAR], rule: false });
    expect(now.seen.every((s) => s.others.every((o) => o.hp === o.maxHp))).toBe(true);
    expect(together(now.seen.slice(200))).toBeGreaterThan(0.9);
    // Before, he stayed at the resource buildings by the drop.
    expect(together(before.seen.slice(200, 1000))).toBeLessThan(0.1);
  });

  it("shoots what they shoot, and keeps shooting", () => {
    const { seen } = fight({ stance: "defensive", drops: [{ ...FAR, x: -380, y: -380 }] });
    const attacking = seen.filter((s) => s.others.some((o) => o.state === "attacking" && near(s.fomor, o) < 60) && s.tick > 300);
    expect(attacking.length).toBeGreaterThan(0);
    expect(attacking.filter((s) => s.fomor.state === "attacking").length / attacking.length).toBeGreaterThan(0.9);
  });

  it("picks the biggest group, not the nearest monster", () => {
    const { seen } = fight({
      stance: "defensive",
      drops: [FAR, { at: 0, x: -400, y: -400, monsters: { C14: 1 } }],
      frames: 600,
    });
    const s = seen[500]!;
    const far = s.others.filter((o) => o.monsterId === "C14" && near(o, { ix: 300, iy: 300 }) < 300);
    expect(far.length).toBeGreaterThanOrEqual(5);
    expect(far.some((o) => o.targetBuilding === s.fomor.targetBuilding)).toBe(true);
  });

  it("does not follow healers: with only Vorgs out he picks his own building, as before", () => {
    const drops = [{ at: 0, x: 380, y: 380, monsters: { C16: 6 } }];
    const now = fight({ stance: "defensive", drops });
    expect(now.trace).toBe(fight({ stance: "defensive", drops, rule: false }).trace);
  });

  it("fights as before alone, and in Hybrid, Offensive or no Mode", () => {
    const alone = fight({ stance: "defensive", drops: [] });
    expect(alone.trace).toBe(fight({ stance: "defensive", drops: [], rule: false }).trace);
    for (const stance of ["hybrid", "offensive", undefined] as const) {
      const opts = { drops: [FAR], ...(stance ? { stance } : {}) };
      const now = fight(opts);
      const before = fight({ ...opts, rule: false });
      expect(now.trace).toBe(before.trace);
      expect(now.end).toBe(before.end);
    }
  });

  it("goes for the Aerial Defense first when he has learned it, group or not", () => {
    const { seen } = fight({
      stance: "defensive",
      aerial: 75,
      drops: [FAR],
      extra: { [AD_ID]: { id: AD_ID, t: AERIAL_DEFENSE_TYPE, l: 1, X: -100, Y: 300 } },
      frames: 300,
    });
    expect(seen[0]!.fomor.targetBuilding).toBe(AD_ID);
  });

  it("walks with his group on foot too", () => {
    const { seen } = fight({ stance: "defensive", level: 1, drops: [{ at: 0, x: 380, y: 380, monsters: { C1: 10 } }] });
    expect(together(seen.slice(200))).toBeGreaterThan(0.9);
  });
});
