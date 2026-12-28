import type { ChangeSet } from "@mikro-orm/core";

import { yardClockConfig } from "../../../config/YardClockConfig.js";
import { Save } from "../../../database/models/save.model.js";
import { channelPrefix } from "../../maproom/live/liveZones.js";

/**
 * "This yard was written", from any server to the ones with visitors on it
 * (`chat/yardGateway.ts`): the yards of half a second in one Redis message,
 * by their `basesaveid` only. A gateway nobody watches one of them on throws
 * the message away after a look in a map.
 */

export const YARD_WRITES_CHANNEL = `${channelPrefix()}yards:written`;
const BUNDLE_MS = 500;

/** The columns a visitor sees change. */
const SEEN = ["buildingdata", "buildinghealthdata", "savetime", "attackid", "attacks"];

let publish: ((message: string) => Promise<unknown>) | null = null;
const waiting = new Set<number>();
let timer: ReturnType<typeof setTimeout> | null = null;

/** Where the bundles go (once, at server start); null stops them. */
export const setYardWrites = (to: typeof publish): void => {
  publish = to;
};

const send = (): void => {
  timer = null;
  const ids = [...waiting];
  waiting.clear();
  publish?.(JSON.stringify(ids)).catch(() => {
    // A lost message costs a visitor one change, until the yard's next.
  });
};

const markYard = (id: number): void => {
  waiting.add(id);
  timer ??= setTimeout(send, BUNDLE_MS);
};

/** The marks of one change, for `LiveMapSubscriber` to make once it is committed. */
export const yardWriteMarks = (changeSet: ChangeSet<object>): (() => void)[] => {
  const { entity, payload } = changeSet;
  if (!publish || !yardClockConfig.push || !(entity instanceof Save) || !SEEN.some((column) => column in payload)) return [];
  const id = entity.basesaveid;
  return [() => markYard(id)];
};
