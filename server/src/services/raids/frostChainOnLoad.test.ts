import { describe, expect, mock, test } from "bun:test";

import { memoryRedis } from "../../testing/memoryRedis.js";
import type { FrostWindow } from "../events/eventSchedule/scheduleGame.js";
import { NO_FROST_CHAIN, type FrostChainRecord } from "./frostChain.js";

mock.module("../../server.js", () => ({ postgres: { em: {} }, redis: memoryRedis(new Map()) }));

const { frostChainLoadState } = await import("./frostChainOnLoad.js");

/**
 * The load's `frostchain` answer: `seen` (live patch 11.1) says the scene of
 * the step done now was seen on some device, so the yard does not play it
 * again; never on the load that plays the step, never from step 3.
 */

const START = 1_797_609_600;
const WINDOW: FrostWindow = { startsAt: START, endsAt: START + 14 * 86_400, chance: 50, gapHours: 23, ringDays: [5, 6, 7, 8, 9], lootEach: [1, 1, 1, 1, 1], lootGoo: [1, 1, 1, 1, 1], helperShiny: 5, helpsPerDay: 5, helperMinDamage: 20 };
const chain = (step: number, seenStep: number | null): FrostChainRecord => ({ ...NO_FROST_CHAIN, runStart: START, step, lastAt: START + 60, seenStep });
const load = (record: FrostChainRecord, played: number | null = null) =>
  frostChainLoadState({ window: WINDOW, chain: record, played, raidStep: null, notDue: played === null ? "notYet" : null } as never);

describe("the load's seen (patch 11.1)", () => {
  test("seen once the step done now was marked seen", () => {
    expect(load(chain(1, 1)).seen).toBe(true);
    expect(load(chain(2, 2)).seen).toBe(true);
  });

  test("not seen before it is marked, or when the mark is an older step's", () => {
    expect(load(chain(1, null)).seen).toBe(false);
    expect(load(chain(2, null)).seen).toBe(false);
    expect(load(chain(2, 1)).seen).toBe(false);
    expect(load({ ...chain(1, null), seenStep: undefined }).seen).toBe(false);
  });

  test("never on the load that plays the step, nor from step 3 on", () => {
    expect(load(chain(1, null), 1).seen).toBe(false);
    expect(load(chain(3, 3)).seen).toBe(false);
    expect(load(chain(0, null)).seen).toBe(false);
  });

  test("the rest of the answer is as it was", () => {
    expect(load(chain(1, 1))).toEqual({ step: 1, played: null, footprints: false, nextAt: START + 60 + 23 * 3600, rift: false, seen: true });
  });

  test("closing: no storm, no watcher and no footprints for a player stopped at step 1 or 2; an open rift stays", () => {
    for (const step of [1, 2]) {
      const chain = { runStart: START, step, lastAt: START, riftOpenAt: null, prizeAt: null, seenStep: null };
      const told = frostChainLoadState({ window: WINDOW, chain, played: null, raidStep: null, notDue: "closing" });
      expect(told).toMatchObject({ played: null, footprints: false, seen: true, rift: false });
    }
    const done = { runStart: START, step: 5, lastAt: START, riftOpenAt: START, prizeAt: null };
    expect(frostChainLoadState({ window: WINDOW, chain: done, played: null, raidStep: null, notDue: "done" }).rift).toBe(true);
  });
});
