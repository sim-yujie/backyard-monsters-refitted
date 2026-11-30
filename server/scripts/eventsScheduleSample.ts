/**
 * Prints the Events page's answer (`GET /admin/events/schedule`) for the
 * first stored schedule seeded from live's rows (30 Nov 2026), at a given
 * time, with no live numbers: a sample for the page's builders.
 *
 *   bun scripts/eventsScheduleSample.ts [unix seconds] > sample.json
 */
import { holdSchedule, heldSchedule } from "../src/services/events/eventSchedule/scheduleCache.js";
import { seedScheduleDoc } from "../src/services/events/eventSchedule/scheduleSeed.js";
import { scheduleView } from "../src/services/events/eventSchedule/scheduleViews.js";

const now = Number(process.argv[2] ?? Date.UTC(2026, 10, 30, 12) / 1000);
const LIVE = {
  weekend_events: {
    forced: null, enabled: true, percent: { hatch: 30, study: 30, plunder: 30, builders: 30 },
    rotation: ["builders", "plunder", "study", "hatch"], overrides: {}, lengthHours: 48,
    firstWeekend: "2026-11-14", announceHours: 24, utcOffsetMinutes: 0,
  },
};
holdSchedule(seedScheduleDoc(now, LIVE), { now, version: 1 });
const held = heldSchedule(now);
console.log(JSON.stringify({ error: 0, ...scheduleView(held.doc, held, now, () => ({ playersToday: null, today: "", madness: null })) }, null, 2));
