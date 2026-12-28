import { flingerDataSave } from "./flingerData.js";
import { Save } from "../../database/models/save.model.js";
import { postgres } from "../../server.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { flingerLevelAt, secondsUntilFlingerLevelChanges } from "./derivedLevels.js";

/**
 * Flinger level per `baseid`, as of now, for the Map Room 2 rules that measure
 * a yard's reach: the fog of war's sight (`sightService.ts`) and the attack
 * range (`validateRange.ts`), so the two always agree.
 *
 * Read off each yard's Flinger and clock (`flingerLevelAt`), not the cached
 * `save.flinger` column: that one only moves when the yard is next written, so
 * an upgrade that finished while its owner was elsewhere would not count
 * until they opened that yard again. A running upgrade still counts at the
 * level the Flinger has, as in Flash (`BFOUNDATION.as`, `_lvl` rises only in
 * `Upgraded()`).
 *
 * Loaded outside the identity map: a caller's own main save is often already
 * in it with only a few fields, and these rows are read, never written.
 *
 * @param baseids - The yards asked about; blanks and repeats are ignored. A
 *   yard whose row is gone is left out of the map.
 */
export const flingerLevelsNow = async (
  baseids: readonly (string | null | undefined)[],
): Promise<Map<string, number | undefined>> => (await flingerLevelsWithNextChange(baseids, 0)).levels;

/**
 * {@link flingerLevelsNow}, plus how many seconds from now the first of these
 * yards' Flinger levels will change by its clock alone (an upgrade or build
 * running out, with nobody writing the yard), looking no further than
 * `horizon` seconds ahead. Undefined when none changes within the horizon.
 *
 * A cache of something built from these levels (the alliance's sight,
 * `sightService.ts`) uses it to run out no later than that moment: nothing
 * else drops the cache then, because nothing is written.
 *
 * @param baseids - As {@link flingerLevelsNow}.
 * @param horizon - Seconds ahead to look; 0 skips the look ahead.
 */
export const flingerLevelsWithNextChange = async (
  baseids: readonly (string | null | undefined)[],
  horizon: number,
): Promise<{ levels: Map<string, number | undefined>; nextChangeIn: number | undefined }> => {
  const clocks = await flingerClocksNow(baseids, horizon);
  const levels = new Map<string, number | undefined>();
  let nextChangeIn: number | undefined;
  for (const [baseid, { level, changeIn }] of clocks) {
    levels.set(baseid, level);
    if (changeIn !== undefined && (nextChangeIn === undefined || changeIn < nextChangeIn)) nextChangeIn = changeIn;
  }
  return { levels, nextChangeIn };
};

/** One yard's Flinger as of now: its level, and in how many seconds its clock alone changes it (undefined: not within the horizon). */
export interface FlingerClockNow {
  level: number | undefined;
  changeIn: number | undefined;
}

/**
 * {@link flingerLevelsWithNextChange} per yard: each yard's level as of now
 * and when its own clock next changes it, so a sight kept up to date base by
 * base (`allianceSight.ts`) knows which yard to read again, and when.
 *
 * @param baseids - As {@link flingerLevelsNow}.
 * @param horizon - Seconds ahead to look; 0 skips the look ahead.
 */
export const flingerClocksNow = async (
  baseids: readonly (string | null | undefined)[],
  horizon: number,
): Promise<Map<string, FlingerClockNow>> => {
  const unique = [...new Set(baseids.filter((baseid): baseid is string => Boolean(baseid)))];
  const clocks = new Map<string, FlingerClockNow>();
  if (!unique.length) return clocks;

  const rows = await postgres.em.find(
    Save,
    { baseid: { $in: unique } },
    {
      fields: ["baseid", "type", "flingerdata", "savetime", "flinger", "yardclock", "attackid", "attacks"],
      disableIdentityMap: true,
    },
  );

  const missing = rows.filter((row) => !flingerDataSave(row.flingerdata, row)).map((row) => row.baseid);
  const fallback = missing.length ? await postgres.em.find(Save, { baseid: { $in: missing } }, {
    fields: ["baseid", "type", "flinger", "buildingdata", "buildinghealthdata", "savetime", "yardclock", "attackid", "attacks"],
    disableIdentityMap: true,
  }) : [];
  const whole = new Map(fallback.map((row) => [row.baseid, row]));
  const now = getCurrentDateTime();
  for (const row of rows) {
    const input = flingerDataSave(row.flingerdata, row) ?? whole.get(row.baseid);
    if (!input) continue;
    const level = flingerLevelAt(input, now);
    const changeIn = horizon > 0 ? secondsUntilFlingerLevelChanges(input, now, level, horizon) : undefined;
    clocks.set(row.baseid, { level, changeIn });
  }
  return clocks;
};
