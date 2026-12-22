import { expect, test } from "bun:test";
import { hatchCost, maxTrainingLevel } from "../../game-data/monsterCatalogue.js";
import { BUNKER_TYPE, readBunker } from "../yard/bunker.js";
import { housedIn, setHoused } from "./armies.js";
import { setGarrison } from "./bunker.js";
import { buildings, HOME, newWorld, wild } from "./world.js";

const START = 1_900_000_000;
const dave = "C12";

const setup = () => {
  const w = newWorld(START);
  const site = w.sites[HOME]!;
  const e = w.seats[0]!.economy;
  const bunker = Object.values(buildings(site)).find((b) => b.t === BUNKER_TYPE)!;
  return { w, site, e, id: bunker.id };
};

test("loading uses event housing, pays Putty, and treats the count as a total", () => {
  const { w, site, e, id } = setup();
  e.housed[dave] = 5;
  const startingPutty = e.resources.r3;
  const puttyEach = hatchCost(dave, maxTrainingLevel(dave))! / 2;
  setGarrison(w, 0, site, id, dave, 2);
  expect(e.resources.r3).toBe(startingPutty - 2 * puttyEach);
  expect(e.housed).toEqual({ [dave]: 3 });
  expect(readBunker(site.buildings![id])).toEqual({ [dave]: 2 });
  setGarrison(w, 0, site, id, dave, 2);
  expect(e.resources.r3).toBe(startingPutty - 2 * puttyEach);
  setGarrison(w, 0, site, id, dave, 3);
  expect(e.resources.r3).toBe(startingPutty - 3 * puttyEach);
  expect(e.housed).toEqual({ [dave]: 2 });
});

test("refusals preserve resources, garrison and housing", () => {
  const { w, site, e, id } = setup();
  e.housed[dave] = 5;
  expect(() => setGarrison(w, 1, site, id, dave, 1)).toThrow("own yard");
  expect(() => setGarrison(w, 0, site, id, dave, -1)).toThrow("whole number");
  expect(() => setGarrison(w, 0, site, id, "constructor", 1)).toThrow("cannot go in");
  expect(() => setGarrison(w, 0, site, 5_000, dave, 1)).toThrow("no Monster Bunker");
  expect(() => setGarrison(w, 0, site, id, dave, 6)).toThrow("You do not have");
  e.housed[dave] = 11;
  expect(() => setGarrison(w, 0, site, id, dave, 11)).toThrow("room for");
  e.resources.r3 = 0;
  expect(() => setGarrison(w, 0, site, id, dave, 1)).toThrow("more Putty");
  expect(e.resources.r3).toBe(0);
  expect(e.housed[dave]).toBe(11);
  expect(readBunker(site.buildings![id])).toEqual({});
});

test("removing from the main bunker juices surface troops and never refills housing", () => {
  const { w, site, e, id } = setup();
  e.housed[dave] = 2;
  e.resources.r4 = 1_000_000;
  setGarrison(w, 0, site, id, dave, 2);
  setGarrison(w, 0, site, id, dave, 0);
  expect(e.housed).toEqual({});
  expect(e.resources.r4).toBeGreaterThan(1_000_000);
  expect(readBunker(site.buildings![id])).toEqual({});
  const paid = e.resources.r4;
  setGarrison(w, 0, site, id, dave, 0);
  expect(e.resources.r4).toBe(paid);
});

test("removing Inferno troops from an owned outpost gives no Goo", () => {
  const { w, e } = setup();
  const site = { ...wild(HOME + 2, 0), owner: 0, kind: "outpost" as const, buildings: {
    1: { id: 1, t: BUNKER_TYPE, l: 1, x: 0, y: 0 },
  } };
  w.sites[site.id] = site;
  setHoused(w, w.sites[site.id]!, { IC1: 3 });
  const goo = e.resources.r4;
  setGarrison(w, 0, site, 1, "IC1", 3);
  expect(readBunker(site.buildings[1])).toEqual({ IC1: 3 });
  setGarrison(w, 0, site, 1, "IC1", 0);
  expect(housedIn(w, site)).toEqual({});
  expect(e.resources.r4).toBe(goo);
  expect(readBunker(site.buildings[1])).toEqual({});
});
