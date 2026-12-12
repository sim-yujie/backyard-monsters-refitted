import { housedQuestEvents } from "../../services/quests/hooks.js";
import { addQuestEvents, type QuestEvents } from "../../services/quests/state.js";
import { houseWaiting, type CatchUpMonstersSave } from "../../services/yard/catchUpMonsters.js";
import type { JsonObject } from "../../types/JsonObject.js";

/**
 * For a route that takes monsters out of housing (a bunker filled from
 * housing, juicing): the hatcheries waiting for room house their finished
 * monsters in the same answer (`houseWaiting`, bug report 88), and those
 * count for the hatch quest as an instant finish's do.
 *
 * @param save - The caught-up yard the route read.
 * @param outcome - The route's outcome; returned as it is when it writes no `monsters`.
 * @param now - The request's moment.
 */
export const withWaitingHoused = <
  Outcome extends { slices?: { monsters?: JsonObject }; questEvents?: QuestEvents },
>(
  save: CatchUpMonstersSave,
  outcome: Outcome,
  now: number
): Outcome & { questEvents?: QuestEvents } => {
  const written = outcome.slices?.monsters;
  if (!written) return outcome;
  const { monsters, housed } = houseWaiting(save, written, now);
  if (Object.keys(housed).length === 0) return outcome;
  return {
    ...outcome,
    slices: { ...outcome.slices, monsters },
    questEvents: addQuestEvents(outcome.questEvents, housedQuestEvents(housed)),
  };
};
