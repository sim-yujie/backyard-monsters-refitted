import { describe, expect, test } from "bun:test";

import { THRONE_BASEID, WASTELAND_SLOTS } from "../../../game-data/events/wastelandMap.js";
import { WASTELAND_LOOT_EACH, WASTELAND_LOOT_GOO, WASTELAND_RING_DAYS } from "../../../game-data/events/wastelandNumbers.js";
import { nextStepAt } from "../../raids/frostChain.js";
import { helperShinyFor, ringOpensAt, wastelandAfter, yardStatus } from "../wasteland.js";
import {
  NO_EVENT_PAST,
  NO_EVERYDAY,
  everydayChain,
  everydayChainWindow,
  everydayLeaving,
  everydayMap,
  everydayMapWindow,
  everydayOver,
  everydayReached,
  everydayRefusal,
  type EverydayRecord,
} from "./everyday.js";

/** The everyday Frozen Wasteland's rules (owner, 27 Dec 2026, `docs/design/everyday-wasteland.md`). */

const DAY = 86_400;
const OPENED = 1_900_000_000;
const hall = (level: number, extra: object = {}) =>
  ({ type: "main", tutorialstage: 205, buildingdata: { "1": { id: 1, t: 14, l: level, ...extra } } }) as never;
const slotIn = (ring: number) => WASTELAND_SLOTS.find((slot) => slot.ring === ring)!;
const opened: EverydayRecord = { ...NO_EVERYDAY, step: 5, openedAt: OPENED };

describe("who starts it", () => {
  test("a finished Town Hall 7 or more, on the main yard, past the guided start", () => {
    expect(everydayReached(hall(6), false)).toBe(false);
    expect(everydayReached(hall(7), false)).toBe(true);
    expect(everydayReached(hall(10), false)).toBe(true);
    expect(everydayReached({ ...(hall(7) as object), type: "outpost" } as never, false)).toBe(false);
    expect(everydayReached({ ...(hall(7) as object), tutorialstage: 100 } as never, false)).toBe(false);
  });

  test("a Town Hall still being upgraded to 7 does not count yet", () => {
    expect(everydayReached(hall(6, { cU: 3600 }), false)).toBe(false);
  });

  test("never one who cleared the Ice Throne, in the event or here", () => {
    expect(everydayOver({ record: NO_EVERYDAY, past: NO_EVENT_PAST })).toBe(false);
    expect(everydayOver({ record: opened, past: { ...NO_EVENT_PAST, throneCleared: true } })).toBe(true);
    expect(everydayOver({ record: { ...opened, goneAt: OPENED + DAY }, past: NO_EVENT_PAST })).toBe(true);
    // Cleared here first, then in a later event: the Krampus and the storm are still to come.
    expect(everydayOver({ record: { ...opened, throneClearedAt: OPENED }, past: { ...NO_EVENT_PAST, throneCleared: true } })).toBe(false);
  });
});

describe("the steps and the rings", () => {
  test("steps at least 23 hours apart", () => {
    expect(nextStepAt(everydayChain({ ...NO_EVERYDAY, step: 2, lastAt: OPENED }), everydayChainWindow())).toBe(OPENED + 23 * 3600);
  });

  test("one ring a day from the player's own portal, and still only past the yards before it", () => {
    const window = everydayMapWindow(OPENED);
    expect([0, 1, 2, 3, 4].map((ring) => ringOpensAt(window, ring) - OPENED)).toEqual([0, DAY, 2 * DAY, 3 * DAY, 4 * DAY]);
    const map = everydayMap(opened);
    expect(yardStatus(slotIn(0), map, window, OPENED)).toBe("open");
    expect(yardStatus(slotIn(1), map, window, OPENED + DAY - 1)).toBe("waiting");
    expect(yardStatus(slotIn(1), map, window, OPENED + DAY)).toBe("locked");
    const fed = { ...map, cleared: Object.fromEntries(slotIn(1).fedBy.map((index) => [WASTELAND_SLOTS[index]!.baseid, OPENED])) };
    expect(yardStatus(slotIn(1), fed, window, OPENED + DAY)).toBe("open");
  });

  test("no deadline: a yard is still open ten years on", () => {
    expect(yardStatus(slotIn(0), everydayMap(opened), everydayMapWindow(OPENED), OPENED + 3650 * DAY)).toBe("open");
  });

  test("the event's loot; nothing for a helper; the event's own days untouched", () => {
    const window = everydayMapWindow(OPENED);
    expect(window.lootEach).toEqual(WASTELAND_LOOT_EACH);
    expect(window.lootGoo).toEqual(WASTELAND_LOOT_GOO);
    expect(helperShinyFor(window, { isHelp: true, damageBefore: 0, damageAfter: 80, paidForYard: false, paidToday: 0 })).toBe(0);
    expect(WASTELAND_RING_DAYS).toEqual([5, 6, 7, 8, 9]);
  });
});

describe("solo only", () => {
  const ask = { attackerId: 1, ownerId: 1, baseid: "301" };
  test("another player's map is refused whatever its state", () => {
    expect(everydayRefusal({ record: opened, past: NO_EVENT_PAST }, { ...ask, ownerId: 2 })).toBe("solo");
  });

  test("the own map: only once the portal is open, and never once it is over", () => {
    expect(everydayRefusal({ record: opened, past: NO_EVENT_PAST }, ask)).toBeNull();
    expect(everydayRefusal({ record: NO_EVERYDAY, past: NO_EVENT_PAST }, ask)).toBe("riftClosed");
    expect(everydayRefusal({ record: { ...opened, goneAt: OPENED }, past: NO_EVENT_PAST }, ask)).toBe("gone");
    expect(everydayRefusal({ record: opened, past: NO_EVENT_PAST }, { ...ask, baseid: "999" })).toBe("notWasteland");
  });
});

describe("the portal leaves", () => {
  test("only once the Throne has fallen and Krampus is the player's", () => {
    expect(everydayLeaving(opened)).toBe(false);
    expect(everydayLeaving({ ...opened, throneClearedAt: OPENED })).toBe(false);
    expect(everydayLeaving({ ...opened, throneClearedAt: OPENED, krampusClaimedAt: OPENED })).toBe(true);
    expect(everydayLeaving({ ...opened, throneClearedAt: OPENED, krampusClaimedAt: OPENED, goneAt: OPENED })).toBe(false);
  });

  test("the Throne is always the last yard, so nothing is left behind the portal", () => {
    // Walk the map as a player must: the Throne opens only with the other 42 cleared.
    const window = everydayMapWindow(OPENED);
    const now = OPENED + 10 * DAY;
    let map = everydayMap(opened);
    for (let left = 42; left > 0; left--) {
      const throne = WASTELAND_SLOTS.find((slot) => slot.baseid === THRONE_BASEID)!;
      expect(yardStatus(throne, map, window, now)).toBe("locked");
      const next = WASTELAND_SLOTS.find((slot) => yardStatus(slot, map, window, now) === "open")!;
      map = wastelandAfter(map, { baseid: next.baseid, damage: 90, health: {}, loot: { r1: 0, r2: 0, r3: 0, r4: 0 }, now }).record;
    }
    expect(wastelandAfter(map, { baseid: THRONE_BASEID, damage: 95, health: {}, loot: { r1: 0, r2: 0, r3: 0, r4: 0 }, now })).toMatchObject({
      throneCleared: true,
      mapCleared: true,
    });
  });
});
