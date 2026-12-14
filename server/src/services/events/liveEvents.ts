import { eventsForcedOn } from "../../config/GameConfig.js";
import type { EventDefinition } from "../../game-data/events/events.js";
import { MONSTER_MADNESS_ID, MONSTER_MADNESS_TEMPLATE } from "../../game-data/events/monsterMadness.js";
import { gameSchedule } from "./eventSchedule/scheduleCache.js";
import { monsterMadnessEvents } from "./monsterMadnessRuns.js";
import { waveRunEvents } from "./waves/waveRunEvents.js";
import { frostmawEvents } from "./frostmawEvents.js";

/**
 * Every event as the server sees it now, all from the stored events schedule
 * (`services/events/eventSchedule/`, since 30 Nov 2026): the holidays and the
 * Krallen Hunt runs, the Monster Madness runs (`monsterMadnessRuns.ts`) and
 * the wave event runs (`waves/waveRuns.ts`) and Frostmaw's runs (his frost
 * windows, `frostmawEvents.ts`, for the Notice Board's poster), each run its
 * own event with its own id. Weekend boosts are not events here (the weekend
 * card). Locally,
 * `EVENTS_FORCE_ON=monster-madness` adds one more run, moved to today by
 * `eventWindow` like any forced event. `EVENTS_FORCE_ON=frostmaw` adds a
 * stand-in Frostmaw run the same way, only so the Notice Board's Frostmaw
 * poster can be seen locally (the real Frostmaw is a frost window, not an event).
 */
/** The stand-in Frostmaw run `EVENTS_FORCE_ON=frostmaw` switches on locally (its dates are only a length). */
const FROSTMAW_LOCAL: EventDefinition = {
  id: "frostmaw",
  title: "Frostmaw",
  text: "Frostmaw, the ice shaman, is raiding yards this winter.",
  kind: "frostmaw",
  startsAt: "1970-01-01T00:00:00Z",
  endsAt: "1970-01-13T00:00:00Z",
};

export const liveEvents = (forced: ReadonlySet<string> = eventsForcedOn(process.env)): readonly EventDefinition[] => {
  const calendar = gameSchedule().calendarEvents;
  const started = [...monsterMadnessEvents(), ...waveRunEvents(), ...frostmawEvents()];
  const local = [
    ...(forced.has(MONSTER_MADNESS_ID) ? [MONSTER_MADNESS_TEMPLATE] : []),
    ...(forced.has("frostmaw") ? [FROSTMAW_LOCAL] : []),
  ];
  return started.length === 0 && local.length === 0 ? calendar : [...calendar, ...local, ...started];
};

/** The holidays and Krallen Hunt runs only: what the yard's seasonal dress reads (`services/yard/season.ts`). */
export const calendarEvents = (): readonly EventDefinition[] => gameSchedule().calendarEvents;
