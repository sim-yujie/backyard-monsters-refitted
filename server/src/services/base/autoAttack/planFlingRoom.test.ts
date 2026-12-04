import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { AttackPlan } from "./attackPlan.js";

/**
 * Repeat attack and the fling room (patch 10.1): a plan whose biggest fling,
 * champion included, is more than the room the player has now is refused,
 * never trimmed.
 */

let room: number | undefined = 1000;
const roomAsked: string[][] = [];
mock.module("../combat/flingRoomAtStart.js", () => ({
  flingRoomAtStart: async (_main: unknown, yards: readonly string[]) => {
    roomAsked.push([...yards]);
    return room;
  },
}));
mock.module("../../inferno/surfaceLevels.js", () => ({
  surfaceArmyLevels: async () => ({}),
}));

const { biggestFling, planOverRoom, requirePlanInRoom } = await import("./planFlingRoom.js");

const fling = (t: number, monsters: Record<string, number>, champion?: { t: number; l: number }) => ({
  kind: "fling" as const,
  t,
  x: 0,
  y: 0,
  r: 100,
  monsters,
  ...(champion && { champion }),
});

const planOf = (...events: AttackPlan["events"]): AttackPlan => ({ v: 1, tick: 900, events });

/** Gorgo is type 1; at level 6 he takes 240, at level 1 less. */
const attacker = (gorgoLevel: number) => ({
  baseid: "1000",
  flinger: 2,
  champion: [{ t: 1, l: gorgoLevel, hp: 100, status: 0 }],
  academy: {},
  baseid_inferno: 0,
});

beforeEach(() => {
  room = 1000;
  roomAsked.length = 0;
});

describe("biggestFling", () => {
  test("is the fullest fling, its champion's room included; bombs take none", () => {
    const log = {
      events: [
        fling(0, { C4: 10 }),
        fling(100, { C4: 20 }, { t: 1, l: 6 }),
        { kind: "bomb" as const, t: 150, x: 0, y: 0, id: "tw0" },
      ],
    };
    expect(biggestFling(log, {})).toBe(400 + 240);
  });
});

describe("planOverRoom", () => {
  test("a plan recorded at 2,250 is refused under a level 2 Flinger's 1,000", async () => {
    const plan = planOf(fling(0, { C4: 100 }));
    expect(await planOverRoom(attacker(6) as never, plan, ["1000", "2000"])).toEqual({ biggest: 2000, room: 1000 });
    expect(roomAsked.at(-1)).toEqual(["1000", "2000"]);
  });

  test("a plan that fits passes, to the unit", async () => {
    expect(await planOverRoom(attacker(6) as never, planOf(fling(0, { C4: 50 })), ["1000"])).toBeNull();
    // Gorgo's 240 and 38 C4 (760).
    expect(await planOverRoom(attacker(6) as never, planOf(fling(0, { C4: 38 }, { t: 1, l: 6 })), ["1000"])).toBeNull();
  });

  test("counts the champion at the level it has now, not the one it was recorded at", async () => {
    const plan = planOf(fling(0, { C4: 38 }, { t: 1, l: 1 }));
    expect(await planOverRoom(attacker(6) as never, plan, ["1000"])).toBeNull();
    const over = planOf(fling(0, { C4: 39 }, { t: 1, l: 1 }));
    expect(await planOverRoom(attacker(6) as never, over, ["1000"])).toEqual({ biggest: 1020, room: 1000 });
  });

  test("no readable Flinger leaves the plan alone: the attack is held to 2,250 as before", async () => {
    room = undefined;
    expect(await planOverRoom(attacker(6) as never, planOf(fling(0, { C4: 112 })), ["1000"])).toBeNull();
  });
});

describe("requirePlanInRoom", () => {
  test("refuses with flingRoom and the numbers, before anything is spent", async () => {
    const caught = await requirePlanInRoom(attacker(6) as never, planOf(fling(0, { C4: 60 })), ["1000"]).catch(
      (err: unknown) => err as { data?: Record<string, unknown>; message?: string }
    );
    expect(caught).toMatchObject({ data: { reason: "flingRoom", biggest: 1200, room: 1000 } });
    expect(caught?.message).toContain("Attack a fresh camp once by hand to record a new plan.");
  });

  test("lets a plan that fits through", async () => {
    room = 2250;
    expect(await requirePlanInRoom(attacker(6) as never, planOf(fling(0, { C4: 100 })), ["1000"])).toBeUndefined();
  });
});
