import { afterEach, describe, expect, test } from "bun:test";
import { NORMAL_TOWER_FOR } from "../../game-data/events/wastelandArms.js";
import { WASTELAND_SLOTS } from "../../game-data/events/wastelandMap.js";
import { forgetWastelandYards, rememberWastelandYard } from "../../game-data/events/wastelandYards.js";
import { FROSTIFY, ICICLE_LANCE_TYPE, RIME_WALL_TYPE, SNOWBALL_MORTAR_TYPE } from "../../game-rules/combat/index.js";
import { isDesignedLayout, wastelandYardOf } from "./wastelandLayouts.js";
import { ringPayout } from "./wastelandLoot.js";
import { servedWastelandYard } from "./wastelandServe.js";

/** Whose map: the draw of Drift, Gate and Hollow is per player. */
const OWNER = 2503;

/**
 * A Wasteland yard the owner designed in the editor's Wasteland mode is fought
 * exactly as saved (owner, 9 Dec 2026: "infinite number of walls, defense
 * buildings including the new ones"): its normal defences, any count of walls
 * and its tower levels stay. A placeholder layout is still made Frostmaw's.
 */

afterEach(() => forgetWastelandYards());

/** Arm 3's Keep (a fixed yard): Icicle Lance + Snowball Mortar (`wastelandArms.ts`). */
const junction = WASTELAND_SLOTS.find((slot) => slot.ring === 3 && slot.arm === 2)!;
/** Arm 4's: Snowball Mortar + Hush Totem. */
const mortarJunction = WASTELAND_SLOTS.find((slot) => slot.ring === 3 && slot.arm === 3)!;

const walls = (count: number) =>
  Object.fromEntries(
    Array.from({ length: count }, (_, index) => [String(100 + index), { X: index * 10, Y: 400, t: RIME_WALL_TYPE, id: 100 + index }]),
  );

describe("a designed Wasteland yard as its attack is served", () => {
  test("keeps a normal Cannon, a level 1 Lance in a toughness 4 ring, and 600 Rime Walls", () => {
    rememberWastelandYard({
      n: junction.index + 1,
      label: "test",
      from: "edited",
      savedAt: "2026-12-09T00:00:00.000Z",
      buildingdata: {
        "0": { X: 0, Y: 0, t: 14, id: 0, l: 9 },
        "1": { X: 100, Y: 0, t: 20, id: 1, l: 7 },
        "2": { X: 200, Y: 0, t: ICICLE_LANCE_TYPE, id: 2 },
        // Not one of this arm's frost towers: it stands as a Quake Tower at the Keep's level (9, held to its top, 6).
        "3": { X: 300, Y: 0, t: 160, id: 3, l: 3 },
        ...walls(600),
      },
    });
    expect(isDesignedLayout(junction.layoutId)).toBe(true);
    const { yard } = servedWastelandYard(junction, wastelandYardOf(junction, ringPayout(null, junction.ring), OWNER), undefined);
    const buildings = yard.buildingdata as Record<string, { t: number; l?: number }>;
    expect(buildings["1"]).toMatchObject({ t: 20, l: 7 });
    expect(buildings["2"]?.t).toBe(ICICLE_LANCE_TYPE);
    expect(buildings["2"]?.l ?? 1).toBe(1);
    expect(buildings["3"]).toMatchObject({ t: 129, l: 6 });
    expect(Object.values(buildings).filter((one) => one.t === RIME_WALL_TYPE)).toHaveLength(600);
  });

  test("still makes a placeholder layout Frostmaw's, its towers at least the ring's toughness", () => {
    const placeholder = { ...mortarJunction, layoutId: "mr2:abunaki:43" };
    expect(isDesignedLayout(placeholder.layoutId)).toBe(false);
    const { yard } = servedWastelandYard(placeholder, wastelandYardOf(placeholder, ringPayout(null, placeholder.ring), OWNER), undefined);
    const buildings = Object.values(yard.buildingdata as Record<string, { t: number; l?: number }>);
    const standIns = Object.values(NORMAL_TOWER_FOR);
    for (const from of Object.keys(FROSTIFY)) {
      if (!standIns.includes(Number(from))) expect(buildings.map((one) => one.t)).not.toContain(Number(from));
    }
    const mortars = buildings.filter((one) => one.t === SNOWBALL_MORTAR_TYPE);
    expect(mortars.length).toBeGreaterThan(0);
    for (const one of mortars) expect(one.l ?? 1).toBeGreaterThanOrEqual(3);
    // Its arm's frost towers only (Mortar + Hush): the Lances, Spires and Beacons it would have stand as normal towers.
    expect(buildings.filter((one) => one.t >= 160 && one.t <= 164).every((one) => one.t === SNOWBALL_MORTAR_TYPE || one.t === 164)).toBe(true);
  });
});
