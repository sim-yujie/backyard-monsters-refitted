import { describe, expect, test } from "bun:test";
import type { FrostWindow } from "./eventSchedule/scheduleGame.js";
import { FROSTMAW_KIND, frostmawEventId, frostmawEvents } from "./frostmawEvents.js";

/**
 * Frostmaw's runs in the Events list (beta 12): one entry per frost window,
 * kind `frostmaw`, so the Notice Board shows his poster while the window is
 * on; nothing to claim through it.
 */

const DAY = 86_400;
const START = Date.UTC(2030, 11, 18) / 1000;

const window = (over: Partial<FrostWindow> = {}): FrostWindow => ({
  startsAt: START,
  endsAt: START + 14 * DAY,
  chance: 20,
  gapHours: 24,
  ringDays: [1, 3, 5, 7, 9],
  lootEach: [1, 2, 3, 4, 5],
  lootGoo: [1, 2, 3, 4, 5],
  helperShiny: 5,
  helperMinDamage: 10,
  helpsPerDay: 3,
  ...over,
});

describe("Frostmaw's runs as events", () => {
  test("each frost window is one entry of kind frostmaw over the same days", () => {
    const [entry, later] = frostmawEvents([window(), window({ startsAt: START + 365 * DAY, endsAt: START + 379 * DAY })]);
    expect(entry).toMatchObject({
      id: `frostmaw-${START}`,
      kind: FROSTMAW_KIND,
      title: "Frostmaw",
      startsAt: "2030-12-18T00:00:00Z",
      endsAt: "2031-01-01T00:00:00Z",
    });
    expect(entry?.calendar).toBeUndefined();
    expect(entry?.ladder).toBeUndefined();
    expect(later?.id).toBe(frostmawEventId({ startsAt: START + 365 * DAY }));
  });

  test("no frost window, no entry", () => {
    expect(frostmawEvents([])).toEqual([]);
  });
});
