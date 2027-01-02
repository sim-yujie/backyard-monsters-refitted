import { expect, test } from "bun:test";

import { fight } from "./fight.js";
import { practiceDropPoints } from "./layout.js";
import { DAY } from "./rules.js";
import { LEVELS } from "./yardArmy.js";
import { buildings, newWorld, siteAt, viewWorld, type World } from "./world.js";
import { packWorld, unpackWorld } from "./worldSave.js";

const START = 1_900_000_000;
const stored = (world: World): World => JSON.parse(JSON.stringify(packWorld(world))) as World;

const ruined = async (): Promise<{ world: World; camps: number[] }> => {
  const world = newWorld(START);
  const { home, economy } = world.seats[0]!;
  const camps = [home + 1, home - 2];
  for (const id of camps) {
    economy.housed = { C12: 13 };
    const site = siteAt(world, id)!;
    const [point] = practiceDropPoints(buildings(site), { monsters: { C12: 13 } }, LEVELS, {}, "wild");
    await fight(world, 0, site, [{ id: "C12", count: 13, ...point! }]);
  }
  return { world, camps };
};

test("a world with damaged camps comes back from storage exactly as it was, and much smaller", async () => {
  const { world, camps } = await ruined();
  const before = JSON.stringify(world);
  const packed = stored(world);
  // Packing leaves the world in play alone.
  expect(JSON.stringify(world)).toBe(before);
  const back = unpackWorld(packed);
  expect(back).toEqual(JSON.parse(before));
  for (const id of camps) {
    expect(world.sites[id]!.damage).toBeGreaterThan(0);
    expect(packed.sites[id]!.buildings).toBeUndefined();
    expect(JSON.stringify(packed.sites[id]).length).toBeLessThan(JSON.stringify(world.sites[id]).length / 2);
    expect(viewWorld(back, back.sites[id], "").yard).toEqual(viewWorld(JSON.parse(before) as World, (JSON.parse(before) as World).sites[id], "").yard);
  }
});

test("a world stored in full before this still loads, and homes and outposts are never packed", async () => {
  const { world } = await ruined();
  const full = JSON.parse(JSON.stringify(world)) as World;
  expect(unpackWorld(full)).toEqual(full);
  for (const [id, site] of Object.entries(world.sites)) if (site.kind !== "wild") expect(packWorld(world).sites[Number(id)]).toBe(site);
});

test("a camp whose yard was redrawn since is whole again", async () => {
  const { world, camps } = await ruined();
  world.now += DAY / 24;
  const packed = stored(world);
  const site = packed.sites[camps[1]!]! as unknown as { changes: { of: string } };
  site.changes.of = "another yard";
  const back = unpackWorld(packed);
  expect(back.sites[camps[1]!]).toMatchObject({ kind: "wild", damage: 0, health: {}, lastHit: 0 });
  expect(back.sites[camps[1]!]!.buildings).toBeUndefined();
});
