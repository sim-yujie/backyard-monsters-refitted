import type { EntityManager } from "@mikro-orm/postgresql";

import { EVENTS, type EventDefinition } from "../../game-data/events/events.js";
import { infernoConfig } from "../../config/InfernoConfig.js";
import { titlesInPlay, type TitleDef } from "../../game-data/titles.js";
import { logger } from "../../utils/logger.js";
import { ruleSource } from "./titles.js";

/**
 * Title rarity (beta 12 player cards, owner 18 Dec 2026): how many players
 * hold each title decides the colour its name is drawn in, everywhere it
 * shows. The SERVER keeps the counts and sends the rarity with the title; the
 * client only colours.
 *
 * - **Common**: 100 players or more (steel).
 * - **Rare**: 10 to 99 (brass).
 * - **Legendary**: fewer than 10, and every title nobody holds yet (gold with
 *   a shine).
 *
 * A holder is a player with the title stored (`bym.player_title`) or one the
 * game's own data proves earned it (the same proof `titles.ts` stores from),
 * so a player who never opened their title picker still counts. Banned
 * players count too: a ban does not take the feat back.
 *
 * LOAD: counted once when the server starts and again once a day
 * ({@link startTitleRarity}), in one query of a count per title over tables
 * that hold a few rows per player; the counts live in memory, so a profile or
 * a title list never waits for them. Until the first count lands every title
 * reads Legendary (the counts arrive seconds after boot).
 */

/**
 * `winner` is above Legendary and never counted: the winner titles' own level
 * (`game-data/winnerTitles.ts`). `staff` is no rarity but a staff title's own
 * colour (`staffTitles.ts`); no count ever gives either.
 */
export type TitleRarity = "common" | "rare" | "legendary" | "winner" | "staff";

/** Players at or over which a title is Common. */
export const COMMON_FROM = 100;
/** Players at or over which a title is Rare. */
export const RARE_FROM = 10;
/** How often the counts are taken again. */
export const RARITY_RECOUNT_MS = 24 * 60 * 60 * 1000;

/** The rarity of a title `holders` players hold. */
export const rarityOf = (holders: number): TitleRarity =>
  holders >= COMMON_FROM ? "common" : holders >= RARE_FROM ? "rare" : "legendary";

/**
 * Every title's holders now, in one query: for each, the players with it
 * stored joined with the players its proof finds, counted once each. Only
 * the titles in play: one tied to `INFERNO_NEXT` content is not counted
 * while that switch is off (`titlesInPlay`).
 */
export const countTitleHolders = async (
  em: EntityManager,
  titles: readonly TitleDef[] = titlesInPlay(infernoConfig.next),
  events: readonly EventDefinition[] = EVENTS,
): Promise<Map<string, number>> => {
  const counts = new Map<string, number>();
  if (titles.length === 0) return counts;
  const parts: string[] = [];
  const params: unknown[] = [];
  titles.forEach((title, index) => {
    const source = ruleSource(title.rule, events);
    const stored = "SELECT userid FROM bym.player_title WHERE title_id = ?";
    const union = source ? ` UNION SELECT userid FROM ${source.table} WHERE ${source.where}` : "";
    parts.push(`(SELECT count(*) FROM (${stored}${union}) AS holders) AS "t${index}"`);
    params.push(title.id, ...(source?.params ?? []));
  });
  const [row] = await em.execute<Record<string, number | string>[]>(`SELECT ${parts.join(", ")}`, params);
  titles.forEach((title, index) => counts.set(title.id, Number(row?.[`t${index}`] ?? 0)));
  return counts;
};

let holders: ReadonlyMap<string, number> = new Map();
let countedAt: Date | null = null;

/** A title's rarity from the last count (Legendary before the first, or for a title nobody holds). */
export const titleRarity = (titleId: string): TitleRarity => rarityOf(holders.get(titleId) ?? 0);

/** The last count: holders by title id, and when it was taken (null before the first). */
export const titleHolders = (): { holders: ReadonlyMap<string, number>; countedAt: Date | null } => ({ holders, countedAt });

/** Sets the counts by hand, for a test; with no argument forgets them. */
export const setTitleHolders = (next: ReadonlyMap<string, number> = new Map(), at: Date | null = null): void => {
  holders = next;
  countedAt = at;
};

/** Counts the holders again and keeps the counts; a failure keeps the last ones. */
export const recountTitleRarity = async (em: EntityManager, now: Date = new Date()): Promise<void> => {
  try {
    holders = await countTitleHolders(em);
    countedAt = now;
  } catch (error) {
    logger.warn(`Title rarity: holders could not be counted: ${String(error)}`);
  }
};

/** Counts now and then once a day; returns the stop. */
export const startTitleRarity = (em: () => EntityManager, everyMs: number = RARITY_RECOUNT_MS): (() => void) => {
  void recountTitleRarity(em());
  const timer = setInterval(() => void recountTitleRarity(em()), everyMs);
  timer.unref?.();
  return () => clearInterval(timer);
};
