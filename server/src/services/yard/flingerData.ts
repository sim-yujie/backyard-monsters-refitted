import type { FlingerClockSave } from "./derivedLevels.js";

export const FLINGER_DATA_VERSION = 2;
export interface FlingerData {
  v: number;
  b: NonNullable<FlingerClockSave["buildingdata"]>;
  h: NonNullable<FlingerClockSave["buildinghealthdata"]>;
}

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** Combines the slice with columns read in the same query. Invalid/older snapshots are read from the original row, never guessed. */
export const flingerDataSave = (value: unknown, columns: Pick<FlingerClockSave, "type" | "savetime" | "flinger" | "yardclock" | "attackid" | "attacks">): FlingerClockSave | undefined => {
  if (!object(value) || value.v !== FLINGER_DATA_VERSION || !object(value.b) || !object(value.h)) return;
  if (Object.values(value.b).some((b) => !object(b) || Number(b.t) !== 5)) return;
  return { buildingdata: value.b as FlingerData["b"], buildinghealthdata: value.h as FlingerData["h"], type: columns.type, savetime: columns.savetime, flinger: columns.flinger, yardclock: columns.yardclock, attackid: columns.attackid, attacks: columns.attacks };
};
