import type { SaveData } from "../../../types/EntityData.js";
import { brukkargBases, brukkargBonusBases, brukkargCopyBase } from "./brukkarg.js";
import { creatureCarnageBases } from "./creatureCarnage.js";

/**
 * The Brukkarg tribe's event yards (beta 10, bruk-port; the layouts are
 * upstream Refitted's, see the data files):
 *
 * - Creature Carnage (`carnage`): ten small Town Hall 3 yards, `"906"`-`"915"`,
 *   attacked in order (Flash's `Battletoads.as`, event id 1).
 * - Brukkarg War (`brukwar`): four yards, `"901"`-`"904"`, then `"905"`, a
 *   copy of the player's own yard (`BrukkargWarEvent.as`, event id 5), then
 *   three optional bonus yards, `"916"`-`"918"`, copies of other players'
 *   yards (owner, 24 Dec 2026, beta 13).
 *
 * The ids sit in the range the baseid sequence leaves to the game
 * (`20250101_CreateUserBaseIdSeq.ts`: player yards start at 1000), above the
 * Map Room 1 tribes (1-35) and the Inferno's (201-234); Map Room 2 camps are
 * 14 digits. Every player fights their own copy, so none has a row
 * (`services/events/yards/`).
 */

export type YardEventKey = "carnage" | "brukwar";

/** Each event's yards, in attack order; the copy yard is not among them. */
export const EVENT_YARDS: Readonly<Record<YardEventKey, readonly SaveData[]>> = {
  carnage: creatureCarnageBases,
  brukwar: brukkargBases,
};

/** The yard of each event that is a copy of the player's own yard, attacked last. */
export const EVENT_COPY_YARDS: Readonly<Partial<Record<YardEventKey, SaveData>>> = {
  brukwar: brukkargCopyBase,
};

/** The event's optional yards after its last one, in attack order: empty templates, filled per player. */
export const EVENT_BONUS_YARDS: Readonly<Partial<Record<YardEventKey, readonly SaveData[]>>> = {
  brukwar: brukkargBonusBases,
};

/** The event's yards in attack order: its own, its copy yard, its bonus yards. */
const yardsOf = (key: YardEventKey): SaveData[] => {
  const copy = EVENT_COPY_YARDS[key];
  return [...EVENT_YARDS[key], ...(copy ? [copy] : []), ...(EVENT_BONUS_YARDS[key] ?? [])];
};

/** Every event yard by base id, the copy yards' empty templates included. */
export const EVENT_YARDS_MAP: ReadonlyMap<string, SaveData> = new Map(
  (Object.keys(EVENT_YARDS) as YardEventKey[]).flatMap((key) => yardsOf(key).map((yard) => [String(yard.baseid), yard] as const))
);

/** The event each yard belongs to. */
export const EVENT_OF_YARD: ReadonlyMap<string, YardEventKey> = new Map(
  (Object.keys(EVENT_YARDS) as YardEventKey[]).flatMap((key) => yardsOf(key).map((yard) => [String(yard.baseid), key] as const))
);

/** Whether `baseid` names an event yard. */
export const isEventYardId = (baseid: unknown): boolean => EVENT_YARDS_MAP.has(String(baseid ?? ""));

/** Whether `baseid` names the copy-of-your-own-yard yard. */
export const isCopyYardId = (baseid: unknown): boolean =>
  Object.values(EVENT_COPY_YARDS).some((yard) => yard && String(yard.baseid) === String(baseid ?? ""));

/** Which bonus yard `baseid` is, 1 first; 0 for any other yard. */
export const bonusNumberOf = (baseid: unknown): number => {
  const id = String(baseid ?? "");
  for (const yards of Object.values(EVENT_BONUS_YARDS)) {
    const index = yards.findIndex((yard) => String(yard.baseid) === id);
    if (index >= 0) return index + 1;
  }
  return 0;
};

/** The event's attack order: its yards' ids, its copy yard's, then its bonus yards'. */
export const eventYardOrder = (key: YardEventKey): string[] => yardsOf(key).map((yard) => String(yard.baseid));

/** How many yards the event has without its bonus ones: what "n of 5" counts to. */
export const mainYardCount = (key: YardEventKey): number => yardsOf(key).length - (EVENT_BONUS_YARDS[key]?.length ?? 0);
