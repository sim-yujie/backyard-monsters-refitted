import type { EventDefinition } from "../../game-data/events/events.js";
import { FROST_MIN_LEVEL } from "../../game-data/events/frostRaids.js";
import type { FrostWindow } from "./eventSchedule/scheduleGame.js";
import { gameSchedule } from "./eventSchedule/scheduleCache.js";

/** The kind the Events list gives Frostmaw's runs (the Notice Board's poster, beta 12). */
export const FROSTMAW_KIND = "frostmaw";

const iso = (seconds: number): string => new Date(seconds * 1000).toISOString().replace(".000Z", "Z");

/** A Frostmaw run's id in the Events list: `frostmaw-<start>`, as the wave runs' `wmi1-<start>`. */
export const frostmawEventId = (window: Pick<FrostWindow, "startsAt">): string => `frostmaw-${Math.floor(window.startsAt)}`;

/**
 * Each Frostmaw run (its "frost window", `raids/frostRaid.ts` `frostWindowAt`)
 * as an Events list entry (beta 12), so the Notice Board's Events tab shows
 * his poster while the window is on and under Coming up before it. The
 * window itself still drives everything Frostmaw does (the storm, the watcher,
 * the frost raids, the Frozen Rift and Wasteland); this entry has no calendar
 * and no ladder, so nothing can be claimed through it.
 */
export const frostmawEvents = (windows: readonly FrostWindow[] = gameSchedule().frost): EventDefinition[] =>
  windows.map((window) => ({
    id: frostmawEventId(window),
    title: "Frostmaw",
    text: `A snowstorm, a watcher in the snow, then three frost raids, the last led by Krampus. Then the Frozen Rift opens. For players level ${FROST_MIN_LEVEL} and up.`,
    upcomingText: `Frostmaw is coming: snow, a watcher, and frost raids led by Krampus (level ${FROST_MIN_LEVEL} and up).`,
    kind: FROSTMAW_KIND,
    series: FROSTMAW_KIND,
    startsAt: iso(window.startsAt),
    endsAt: iso(window.endsAt),
  }));
