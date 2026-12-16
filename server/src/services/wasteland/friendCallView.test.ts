import { describe, expect, test } from "bun:test";

import { WASTELAND_SLOTS } from "../../game-data/events/wastelandMap.js";
import type { FrostWindow } from "../events/eventSchedule/scheduleGame.js";
import type { FrostChainRecord } from "../raids/frostChain.js";
import { NO_WASTELAND, type WastelandRecord } from "./wasteland.js";
import { friendCallView } from "./friendCallView.js";
import { wastelandView } from "./wastelandView.js";

/**
 * A helper never sees a friend's whole Frozen Wasteland (owner, 16 Dec 2026):
 * the friend's call answers with the called yard alone.
 */

const DAY = 86_400;
const START = 1_797_609_600;
const RUN: FrostWindow = {
  startsAt: START,
  endsAt: START + 14 * DAY,
  chance: 50,
  gapHours: 23,
  ringDays: [5, 6, 7, 8, 9],
  lootEach: [3_000_000, 4_000_000, 5_000_000, 6_000_000, 8_000_000],
  lootGoo: [1_200_000, 1_600_000, 2_000_000, 2_400_000, 3_200_000],
  helperShiny: 5,
  helpsPerDay: 3,
  helperMinDamage: 20,
};
const DAY5 = START + 4 * DAY + 12 * 3600;
const DONE: FrostChainRecord = { runStart: START, step: 5, lastAt: START + 4 * DAY, riftOpenAt: START + 4 * DAY, prizeAt: null };
/** The friend's map: two yards cleared, one damaged and called for help, the throne beaten. */
const MAP: WastelandRecord = {
  ...NO_WASTELAND,
  runStart: START,
  cleared: { "301": DAY5 - 60, "302": DAY5 - 30 },
  yards: { "303": { health: {}, looted: { r1: 0, r2: 0, r3: 0, r4: 0 }, damage: 42 } },
  call: { baseid: "303", at: DAY5 - 600 },
  throneClearedAt: DAY5 - 10,
};
const FRIEND = { userid: 20, username: "pal" };
const CALLS = [{ userid: 30, username: "other", baseid: "305", at: DAY5 }];
const HELPED = [{ username: "Shiro", baseid: "303", damage: 34, at: DAY5, seen: false }];

const friendsMap = (record: WastelandRecord = MAP) =>
  wastelandView({ window: RUN, now: DAY5, chain: DONE, record, owner: FRIEND, friendCalls: CALLS, helped: HELPED });

describe("a friend's call for help (GET /bm/wasteland/state?owner=)", () => {
  test("carries only the called yard, as the friend's map holds it", () => {
    const full = friendsMap();
    expect(full.yards).toHaveLength(WASTELAND_SLOTS.length);
    const view = friendCallView(full);
    expect(view.yards.map((yard) => yard.baseid)).toEqual(["303"]);
    expect(view.yards[0]).toEqual(full.yards.find((yard) => yard.baseid === "303")!);
    expect(view.yards[0]!.damage).toBe(42);
    expect(view.call).toEqual({ baseid: "303", at: DAY5 - 600 });
    expect(view.owner).toEqual(FRIEND);
  });

  test("leaves out the friend's throne, their friends' calls and who helped them", () => {
    const view = friendCallView(friendsMap());
    expect(view.throne).toEqual({ cleared: false, claimed: false, claimable: false });
    expect(view.friendCalls).toEqual([]);
    expect(view.helped).toEqual([]);
  });

  test("keeps what the helper's card needs: the run's calendar, the helper's Shiny and damage", () => {
    const full = friendsMap();
    const view = friendCallView(full);
    expect(view.rings).toEqual(full.rings);
    expect(view.helperShiny).toBe(5);
    expect(view.helperMinDamage).toBe(20);
    expect(view.on).toBe(true);
  });

  test("no call: no yard at all", () => {
    expect(friendCallView(friendsMap({ ...MAP, call: null })).yards).toEqual([]);
  });
});
