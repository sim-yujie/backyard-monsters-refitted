import { describe, expect, test } from "bun:test";
import Router from "@koa/router";

import { pitTestEnabled } from "../../config/PitTestConfig.js";
import { designedYards } from "../../game-data/tribes/inferno/designedYards.js";
import type { replayAbandonedInWorker } from "../../services/base/combat/replayRunner.js";
import { armyRefusal, pitTestFloors, pitTestLand, pitTestStart, registerPitTestRoutes } from "./pitTest.js";

const ON = { PIT_PLAYTEST: "on", ENV: "local" };
const NOW = 1_800_000_000;
const attack = { floor: 14, kept: null, army: { IC1: 20 }, levels: { IC1: 2 }, room: 1280 };
const landing = { ...attack, tick: 800, flinglog: { v: 1, seed: 7, events: [{ kind: "fling", t: 80, x: -900, y: 0, r: 0, monsters: { IC1: 20 } }] } };
type Replay = typeof replayAbandonedInWorker;

/** A replay that answers this damage. */
const fought = (damage: number, health: Record<string, number>): Replay =>
  (async () => ({ damage, buildinghealthdata: health, bunkerGarrisons: {}, flung: { IC1: 20 }, attackers: [{ monsterId: "IC1", sent: 20, lost: 6 }] })) as unknown as Replay;

describe("The Pit test page's gate", () => {
  test("is on only with the switch, on a local server that is not a production build", () => {
    expect(pitTestEnabled(ON)).toBe(true);
    expect(pitTestEnabled({ ENV: "local" })).toBe(false);
    expect(pitTestEnabled({ ...ON, PIT_PLAYTEST: "off" })).toBe(false);
    expect(pitTestEnabled({ ...ON, ENV: "production" })).toBe(false);
    expect(pitTestEnabled({ PIT_PLAYTEST: "on" })).toBe(false);
    expect(pitTestEnabled({ ...ON, NODE_ENV: "production" })).toBe(false);
  });

  test("registers no route at all when it is off", () => {
    const off = new Router();
    expect(registerPitTestRoutes(off, false)).toBe(false);
    expect(off.stack).toHaveLength(0);
    const on = new Router();
    expect(registerPitTestRoutes(on, true)).toBe(true);
    expect(on.stack).toHaveLength(3);
  });
});

describe("The Pit test page's floors", () => {
  test("lists every floor with a yard file, whatever is open", () => {
    const { floors } = pitTestFloors();
    expect(floors.map((one) => one.floor)).toEqual(
      Object.values(designedYards("gauntlet")).map((one) => one.n).sort((a, b) => a - b)
    );
    expect(floors.length).toBeGreaterThanOrEqual(20);
  });

  test("refuses an army bigger than the room, an empty one and an unknown monster", () => {
    expect(armyRefusal(attack)).toBeNull();
    expect(armyRefusal({ ...attack, army: { IC1: 86 } })).toContain("1290");
    expect(armyRefusal({ ...attack, army: {} })).toContain("Pick");
    expect(armyRefusal({ ...attack, army: { IC99: 1 } })).toContain("IC99");
  });

  test("starts a floor fresh, or as the last attack left it", async () => {
    const fresh = await pitTestStart(attack, NOW);
    expect(fresh?.flingercapacity).toBe(1280);
    expect(fresh?.attackeracademy).toEqual({ IC1: 2 });
    const kept = { health: { "0": 5 }, looted: { r1: 0, r2: 0, r3: 0, r4: 0 }, monsters: { IC5: 1 } };
    const again = await pitTestStart({ ...attack, kept }, NOW);
    expect(JSON.stringify(again?.base.buildinghealthdata)).toContain('"0":5');
    expect(Object.values(again!.defenderforces!.bunkers)[0]).toEqual({ IC5: 1 });
    expect(await pitTestStart({ ...attack, floor: 9999 }, NOW)).toBeNull();
  });

  test("keeps the damage below 90% and clears the floor at 90%", async () => {
    const held = await pitTestLand(landing, NOW, fought(62.7, { "0": 50 }));
    expect(held).toMatchObject({ won: false, damage: 62, flung: { IC1: 20 }, died: { IC1: 6 }, refused: 0 });
    expect(held?.kept?.health).toEqual({ "0": 50 });
    const cleared = await pitTestLand({ ...landing, kept: held!.kept }, NOW, fought(90, { "0": 0 }));
    expect(cleared).toMatchObject({ won: true, damage: 90, kept: null });
    expect(await pitTestLand({ ...landing, flinglog: "no" }, NOW, fought(1, {}))).toBeNull();
  });

  test("gives the replay no player to note anything against", async () => {
    let seen: Parameters<Replay>[0] | undefined;
    await pitTestLand(landing, NOW, (async (input: Parameters<Replay>[0]) => {
      seen = input;
      return fought(1, {})(input);
    }) as Replay);
    expect(seen).toBeDefined();
    expect(seen).not.toHaveProperty("dropsBy");
  });
});
