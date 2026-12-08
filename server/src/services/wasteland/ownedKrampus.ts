import { OWNED_KRAMPUS_L1, OWNED_KRAMPUS_TYPE } from "../../game-data/events/wastelandNumbers.js";
import type { ChampionData } from "../../schemas/ChampionSchema.js";
import { CHAMPION_STATUS, readChampions } from "../yard/champion.js";

/**
 * The Ice Throne's prize (owner, 8 Dec 2026): an owned Krampus at level 1,
 * champion type {@link OWNED_KRAMPUS_TYPE} (the raid's boss Krampus, type 6,
 * keeps its own numbers). Paid as the Krallen Hunt pays Krallen
 * (`events/krallenReward.ts` `raiseKrallen`): he joins the `champion` list at
 * level 1, full health, fed for a day from now, beside the cage.
 *
 * A player who has one already gets nothing more (`added` false): the throne
 * pays one Krampus ever. Pure: hands back a fresh list.
 */
export const KRAMPUS_FEED_SECONDS = 82_800;

export const grantOwnedKrampus = (raw: unknown, now: number): { champions: ChampionData[]; added: boolean } => {
  const champions = readChampions(raw);
  if (champions.some((one) => Math.trunc(Number(one.t)) === OWNED_KRAMPUS_TYPE)) return { champions, added: false };
  const born: ChampionData = {
    t: OWNED_KRAMPUS_TYPE,
    hp: OWNED_KRAMPUS_L1.health,
    l: 1,
    ft: now + KRAMPUS_FEED_SECONDS,
    fd: 0,
    fb: 0,
    pl: 0,
    status: CHAMPION_STATUS.ACTIVE,
  };
  return { champions: [...champions, born], added: true };
};
