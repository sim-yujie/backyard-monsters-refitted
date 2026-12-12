import { describe, expect, it } from "vitest";
import { createBattle } from "./engine.js";
import { HABITS_VERSION } from "./habits.js";
import { AERIAL_DEFENSE_TYPE } from "./stats.js";
import { buildEngineYard } from "./yard.js";
import type { CombatBuildingDataMap } from "./types.js";

/**
 * Fomor's "Aerial Defense first" habit (patch 11.4, owner's pick A, 12 Dec
 * 2026, reported by Nikoooo): while it holds him and an Aerial Defense
 * stands, he goes for one first and backs only a monster that is on one.
 */

const RESOURCES = { r1: 1_000_000, r2: 0, r3: 0, r4: 0 };
const AD_ID = 4;

const yardOf = (withAerial: boolean) => {
  const buildings: Record<string, unknown> = {
    "1": { id: 1, t: 1, l: 5, X: -200, Y: -200, st: 5000 },
    "2": { id: 2, t: 21, l: 3, X: -120, Y: 80 },
    "3": { id: 3, t: 1, l: 5, X: 120, Y: -100, st: 5000 },
    "5": { id: 5, t: 21, l: 3, X: 250, Y: -250 },
    "6": { id: 6, t: 14, l: 5, X: 0, Y: 0 },
  };
  if (withAerial) buildings[String(AD_ID)] = { id: AD_ID, t: AERIAL_DEFENSE_TYPE, l: 3, X: 300, Y: 300 };
  return buildEngineYard({
    buildingdata: buildings as unknown as CombatBuildingDataMap,
    buildinghealthdata: {},
    resources: RESOURCES,
  });
};

interface Run {
  /** The first building Fomor aimed at. */
  readonly firstAim: number;
  /** The frame Fomor first aimed at the Aerial Defense, -1 if never. */
  readonly firstAerialAim: number;
  /** The frame the Aerial Defense fell, -1 if it stood. */
  readonly aerialFell: number;
  /** Frames Fomor shot anything but the Aerial Defense while it stood. */
  readonly shotElsewhere: number;
  /** Fomor's state and target, frame by frame, as one string. */
  readonly trace: string;
  /** Every building's health at the end. */
  readonly end: string;
  /** The lesson's credit to the "aerial" habit (with `learn`). */
  readonly aerialCredit: number;
}

const run = (opts: {
  aerialHabit: number;
  withAerial: boolean;
  army: Record<string, number>;
  rule?: boolean;
  level?: number;
  learn?: boolean;
}): Run => {
  const battle = createBattle(yardOf(opts.withAerial), {
    seed: 22001,
    levels: {},
    ...(opts.rule === false ? { fomorAerialFirst: false } : {}),
    ...(opts.learn ? { learn: true } : {}),
  });
  const habits = opts.aerialHabit > 0 ? { hv: HABITS_VERSION, h: { aerial: opts.aerialHabit } } : {};
  battle.apply({
    kind: "fling",
    t: 0,
    x: -350,
    y: -350,
    r: 100,
    monsters: opts.army,
    champion: { t: 3, l: opts.level ?? 4, s: "hybrid", ...habits },
  } as never);
  let firstAim = -1;
  let firstAerialAim = -1;
  let aerialFell = -1;
  let shotElsewhere = 0;
  const trace: string[] = [];
  for (let frame = 0; frame < 6000 && !battle.over(); frame += 1) {
    battle.step();
    const adUp = opts.withAerial && !battle.state().destroyedIds.includes(AD_ID);
    if (opts.withAerial && !adUp && aerialFell < 0) aerialFell = frame;
    const fomor = battle.creeps().find((c) => c.champion && !c.friendly);
    if (!fomor) continue;
    const aim = fomor.targetBuilding;
    if (aim >= 0 && firstAim < 0) firstAim = aim;
    if (aim === AD_ID && firstAerialAim < 0) firstAerialAim = frame;
    if (adUp && fomor.state === "attacking" && aim !== AD_ID) shotElsewhere += 1;
    trace.push(`${fomor.state}:${aim}:${fomor.ix},${fomor.iy}`);
  }
  const end = JSON.stringify(battle.state().health);
  const aerialCredit = battle.state().lessons?.[0]?.credit["aerial"] ?? 0;
  return { firstAim, firstAerialAim, aerialFell, shotElsewhere, trace: trace.join("|"), end, aerialCredit };
};

describe("Fomor's Aerial Defense first habit (patch 11.4)", () => {
  it("goes for the Aerial Defense first when he picks his own building", () => {
    const on = run({ aerialHabit: 75, withAerial: true, army: {} });
    expect(on.firstAim).toBe(AD_ID);
    // Before the fix the habit changed nothing: he took the nearest building.
    const old = run({ aerialHabit: 75, withAerial: true, army: {}, rule: false });
    expect(old.firstAim).not.toBe(AD_ID);
  });

  it("shoots nothing but the Aerial Defense while it stands, wounded monsters or not", () => {
    for (const army of [{ C14: 6 }, { C1: 10, C14: 6 }]) {
      const on = run({ aerialHabit: 75, withAerial: true, army });
      expect(on.shotElsewhere).toBe(0);
      expect(on.firstAerialAim).toBeGreaterThanOrEqual(0);
      const old = run({ aerialHabit: 75, withAerial: true, army, rule: false });
      expect(old.shotElsewhere).toBeGreaterThan(0);
      // The Aerial Defense falls sooner (or at all) once Fomor goes for it.
      if (old.aerialFell >= 0) expect(on.aerialFell).toBeLessThanOrEqual(old.aerialFell);
      expect(on.aerialFell).toBeGreaterThanOrEqual(0);
    }
  });

  it("fights exactly as before with no Aerial Defense on the yard", () => {
    for (const army of [{}, { C14: 6 }, { C1: 10, C14: 6 }]) {
      const on = run({ aerialHabit: 75, withAerial: false, army });
      const old = run({ aerialHabit: 75, withAerial: false, army, rule: false });
      expect(on.trace).toBe(old.trace);
      expect(on.end).toBe(old.end);
    }
  });

  it("fights exactly as before without the habit", () => {
    for (const army of [{}, { C14: 6 }, { C1: 10, C14: 6 }]) {
      const on = run({ aerialHabit: 0, withAerial: true, army });
      const old = run({ aerialHabit: 0, withAerial: true, army, rule: false });
      expect(on.trace).toBe(old.trace);
      expect(on.end).toBe(old.end);
    }
  });

  it("a Fomor on foot with no fliers out leaves the Aerial Defense to its turn", () => {
    // Level 1 walks; the Aerial Defense cannot hit him and no flier is out.
    const on = run({ aerialHabit: 75, withAerial: true, army: { C1: 10 }, level: 1 });
    const old = run({ aerialHabit: 75, withAerial: true, army: { C1: 10 }, level: 1, rule: false });
    expect(on.trace).toBe(old.trace);
  });

  it("still weighs every building, so the lesson can judge the habit", () => {
    const on = run({ aerialHabit: 75, withAerial: true, army: { C14: 6 }, learn: true });
    expect(on.firstAim).toBe(AD_ID);
    expect(on.aerialCredit).toBeGreaterThan(0);
  });
});
