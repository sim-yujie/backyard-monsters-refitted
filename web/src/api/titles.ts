import { get, postJson } from "./http";
import type { ApiEnvelope } from "./types";

/**
 * Player titles (beta 12, server `services/titles/titles.ts`):
 *
 *   GET  /api/:apiVersion/bm/titles         { titles, shown }: every title, earned or not, and the shown one's id
 *   POST /api/:apiVersion/bm/titles/show    { title }: an earned title's id, or null for none; { shown }
 *
 * Reading the list also stores titles earned before titles existed (the
 * backfill), so the first look shows them. A refusal ("You have not earned
 * that title yet.") comes back as an ApiError with the server's words.
 */

export type TitleGroup = "event" | "season" | "inferno" | "feat" | "staff";

/**
 * How many players hold a title, as the server counts it once a day
 * (server `services/titles/rarity.ts`): 100+ common (steel), 10-99 rare
 * (brass), under 10 legendary (gold with a shine). The page only colours.
 * `winner` is the level above: a title only the best of an event win
 * (server `game-data/winnerTitles.ts`), drawn in Prism.
 * `staff` is a staff title's own colour (The Architect, Warden), not a rarity.
 */
export type TitleRarity = "common" | "rare" | "legendary" | "winner" | "staff";

/** A winner title's win, the line under it: "#1 Wild Monster Invasion". */
export interface TitleWin {
  readonly place: number;
  readonly event: string;
}

export interface TitleEntry {
  readonly id: string;
  readonly name: string;
  /** How it is earned, a few words. */
  readonly how: string;
  readonly group: TitleGroup;
  /** Absent from an older server: drawn as common. */
  readonly rarity?: TitleRarity;
  readonly earned: boolean;
  /** Unix seconds it was first seen earned. */
  readonly earnedAt?: number;
  /** A winner title's best win; won only. */
  readonly win?: TitleWin;
}

export interface TitleList {
  readonly titles: readonly TitleEntry[];
  /** The shown title's id; null for none. */
  readonly shown: string | null;
}

/** A shown title as a profile carries it. */
export interface ShownTitle {
  readonly id: string;
  readonly name: string;
  /** Absent from an older server: drawn as common. */
  readonly rarity?: TitleRarity;
  /** A winner title's best win. */
  readonly win?: TitleWin;
}

interface ListAnswer extends ApiEnvelope {
  titles?: TitleEntry[];
  shown?: string | null;
}

export const fetchTitles = async (): Promise<TitleList> => {
  const answer = await get<ListAnswer>("/api/:apiVersion/bm/titles");
  return { titles: answer.titles ?? [], shown: answer.shown ?? null };
};

/** Shows `id` under the player's name (null for none); resolves to the shown id. */
export const showTitle = async (id: string | null): Promise<string | null> => {
  const answer = await postJson<ApiEnvelope & { shown?: string | null }>("/api/:apiVersion/bm/titles/show", { title: id });
  return answer.shown ?? null;
};
