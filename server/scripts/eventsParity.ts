/**
 * The events schedule's parity proof (events-sched, 30 Nov 2026): prints, as
 * JSON lines, what the game makes of its events at many moments over the
 * next 14 months, so the output of the code BEFORE the stored schedule
 * (`origin/revamp`) can be diffed against the output AFTER it.
 *
 *   bun scripts/eventsParity.ts <fixture: live|busy> > out.jsonl
 *
 * Pure: no database, no Redis. The fixture is what the old `bym.game_setting`
 * rows held (`live`: today's live rows, 30 Nov 2026; `busy`: a made-up one
 * with a stopped Monster Madness run, a running wave run, a forced weekend,
 * a swap and a skip), installed in memory through `installFixture` below,
 * the one part that differs between the two versions of the code.
 *
 * Every sample prints the events players see (`visibleEvents`), every event
 * the server knows (`liveEvents`), the seasonal kinds and yard hunt, the
 * weekend state and boosts, frost raids, the loot / takeover / wave / yard
 * lookups; every event definition met is printed once in full (rewards,
 * ladder needs, the Krallen aura's end), keyed by id.
 */
process.env.EVENTS_FORCE_ON = "";
process.env.EVENTS_FORCE_OFF = "";
process.env.WEEKEND_FORCE = "";

import { visibleEvents, claimsUntil, eventWindow } from "../src/services/events/schedule.js";
import { liveEvents } from "../src/services/events/liveEvents.js";
import { activeEventKinds, yardHuntAt } from "../src/services/yard/season.js";
import { weekendState, boostAt, weekendPlan } from "../src/services/events/weekendSchedule.js";
import { weekendSettings } from "../src/services/events/weekendSettings.js";
import { WEEKEND_EVENT_IDS } from "../src/game-data/events/weekendEvents.js";
import { lootEventsOn } from "../src/services/events/lootEvents.js";
import { takeoverEventsOn } from "../src/services/events/takeoverEvents.js";
import { liveWaveEvent, runId } from "../src/services/events/waves/waveRuns.js";
import { liveYardEventRun } from "../src/services/events/yards/yardEventRun.js";
import * as fixture from "./eventsParityFixture.js";
const { installFixture, frostAt, checkinCoinsAt, krallenMinimumsAt } = fixture;
/** The new code rebuilds the game's lists per sample (its minute refresh); the old had none. */
const atSample: (t: number) => void = (fixture as { atSample?: (t: number) => void }).atSample ?? (() => {});

const fixtureName = process.argv[2] ?? "live";

/** "Now" for the proof: Mon 30 Nov 2026, 20:00 Singapore. */
const NOW = Date.UTC(2026, 10, 30, 12, 0, 0) / 1000;
const END = Date.UTC(2028, 1, 1) / 1000; // 14 months on
const STEP = 3 * 3600;

installFixture(fixtureName, NOW);

const defs = new Map<string, string>();
const remember = (event: { id: string }) => {
  if (!defs.has(event.id)) defs.set(event.id, JSON.stringify(event));
};

// Every boundary: each event's start, end and claim end, each weekend's start, end and announce, ±1 s.
const times = new Set<number>([NOW]);
for (let t = NOW; t <= END; t += STEP) times.add(t);
const boundaries: number[] = [];
for (const event of liveEvents()) {
  const window = eventWindow(event, NOW);
  if (window.endsAt < NOW - 60 * 86400 || window.startsAt > END) continue;
  boundaries.push(window.startsAt, window.endsAt, claimsUntil(event, window));
}
for (const row of weekendPlan(weekendSettings(), NOW - 14 * 86400, 70)) {
  const state = weekendState(weekendSettings(), row.startsAt - 1);
  const run = state.next ?? state.active;
  if (run) boundaries.push(run.startsAt, run.endsAt, run.announceAt);
  boundaries.push(row.startsAt);
}
const frost = frostAt(NOW);
boundaries.push(...frost.boundaries);
for (const b of boundaries) for (const d of [-1, 0, 1]) if (b + d >= NOW && b + d <= END) times.add(b + d);
// `--times <other output>`: sample every moment the other output sampled too, so a diff compares them all.
const timesFrom = process.argv.indexOf("--times");
if (timesFrom > 0) {
  const { readFileSync } = await import("node:fs");
  for (const text of readFileSync(process.argv[timesFrom + 1]!, "utf8").split("\n")) {
    const t = text.startsWith('{"t":') ? (JSON.parse(text) as { t: number }).t : null;
    if (t !== null) times.add(t);
  }
}

for (const t of [...times].sort((a, b) => a - b)) {
  atSample(t);
  const visible = visibleEvents(t).map(({ event, window, status }) => {
    remember(event);
    return [event.id, status, window.startsAt, window.endsAt];
  });
  const live = liveEvents().map((event) => {
    remember(event);
    return event.id;
  });
  const settings = weekendSettings();
  const weekend = weekendState(settings, t);
  const wave = liveWaveEvent(t);
  const yard = liveYardEventRun(t);
  const line = {
    t,
    visible,
    live: live.length,
    liveIds: live.filter((id) => !id.startsWith("krallen-")).join(","),
    kinds: activeEventKinds(t),
    hunt: yardHuntAt(t),
    weekend,
    boosts: Object.fromEntries(WEEKEND_EVENT_IDS.map((id) => [id, boostAt(settings, id, t)])),
    checkin: checkinCoinsAt(t),
    frost: frostAt(t).state,
    loot: lootEventsOn(t).map((event) => event.id),
    takeover: takeoverEventsOn(t).map((event) => event.id),
    wave: wave ? { id: runId(wave.run), key: wave.event.key, prizes: wave.event.prizes } : null,
    yard: yard ? { id: yard.id, key: yard.event.key, prizes: yard.event.prizes } : null,
    krallenMinimum: krallenMinimumsAt(t),
  };
  console.log(JSON.stringify(line));
}
for (const [id, def] of [...defs].sort(([a], [b]) => a.localeCompare(b))) console.log(JSON.stringify({ def: id, value: JSON.parse(def) }));
