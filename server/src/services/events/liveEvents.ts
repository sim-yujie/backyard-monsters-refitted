import { eventsForcedOn } from "../../config/GameConfig.js";
import type { EventDefinition } from "../../game-data/events/events.js";
import { MONSTER_MADNESS_ID, MONSTER_MADNESS_TEMPLATE } from "../../game-data/events/monsterMadness.js";
import { gameSchedule } from "./eventSchedule/scheduleCache.js";
import { monsterMadnessEvents } from "./monsterMadnessRuns.js";
import { waveRunEvents } from "./waves/waveRunEvents.js";

/**
 * Every event as the server sees it now, all from the stored events schedule
 * (`services/events/eventSchedule/`, since 30 Nov 2026): the holidays and the
 * Krallen Hunt runs, the Monster Madness runs (`monsterMadnessRuns.ts`) and
 * the wave event runs (`waves/waveRuns.ts`), each run its own event with its
 * own id. Weekend boosts and frost raids are not events here (players' Events
 * list shows them as before: the weekend card, the raid alert). Locally,
 * `EVENTS_FORCE_ON=monster-madness` adds one more run, moved to today by
 * `eventWindow` like any forced event.
 */
export const liveEvents = (forced: ReadonlySet<string> = eventsForcedOn(process.env)): readonly EventDefinition[] => {
  const calendar = gameSchedule().calendarEvents;
  const started = [...monsterMadnessEvents(), ...waveRunEvents()];
  const local = forced.has(MONSTER_MADNESS_ID) ? [MONSTER_MADNESS_TEMPLATE] : [];
  return started.length === 0 && local.length === 0 ? calendar : [...calendar, ...local, ...started];
};

/** The holidays and Krallen Hunt runs only: what the yard's seasonal dress reads (`services/yard/season.ts`). */
export const calendarEvents = (): readonly EventDefinition[] => gameSchedule().calendarEvents;
