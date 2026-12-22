import type { EntityManager } from "@mikro-orm/postgresql";
import { DOMINION_CHAMPION_TITLE_ID } from "../../game-data/titles.js";
import { dominionEndsAt, FINALE_HOURS } from "./rules.js";
import { rankDominionFinale } from "./scoring.js";
import { isHuman, type World } from "./world.js";

/**
 * Call after the shared world's final settlement, in its transaction.
 * Resolve winners to accounts using the same season and world roster. The
 * existing title key keeps the first award if results are read again.
 */
export async function awardDominionChampions(em: EntityManager, worldNumber: number, world: World): Promise<void> {
  const { shared, startsAt, now, seats } = world;
  const endsAt = dominionEndsAt(startsAt);
  if (!shared || now < endsAt || !seats.length) return;
  const board = rankDominionFinale(startsAt, endsAt, seats, seats[0]!.alias);
  if (!board || board.readings !== FINALE_HOURS) return;

  const humanAliases = new Set(seats.filter((_, slot) => isHuman(world, slot)).map((seat) => seat.alias));
  const winners = board.rows.filter((row) => row.rank === 1 && humanAliases.has(row.alias)).map((row) => row.alias);
  if (winners.length === 0) return;

  await em.execute(`
    INSERT INTO bym.player_title (userid, title_id, earned_at)
    SELECT e.userid, ?, to_timestamp(?) FROM bym.dominion_entry e
    JOIN bym."user" u ON u.userid = e.userid
    WHERE e.starts_at = ? AND e.world = ? AND NOT u.banned
      AND e.alias IN (SELECT jsonb_array_elements_text(?::jsonb))
    ON CONFLICT (userid, title_id) DO NOTHING
  `, [DOMINION_CHAMPION_TITLE_ID, endsAt, startsAt, worldNumber, JSON.stringify(winners)]);
}
