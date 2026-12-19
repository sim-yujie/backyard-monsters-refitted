import { get, postJson } from "./http";
import type { ApiEnvelope } from "./types";

/**
 * Player card banners (beta 12, server `services/banners/banners.ts`):
 *
 *   GET  /api/:apiVersion/bm/banners          { banners, equipped }: every banner, owned or not, and the equipped one
 *   POST /api/:apiVersion/bm/banners/equip    { banner }: an owned banner's id; { equipped }
 *
 * The pictures are the page's own (`game/banners.ts`). A refusal ("You do
 * not own that banner yet.") comes back as an ApiError with the server's words.
 */

export interface BannerEntry {
  readonly id: string;
  readonly name: string;
  /** How it is obtained, a few words. */
  readonly how: string;
  readonly owned: boolean;
  /** Unix seconds it was given (given banners only). */
  readonly obtainedAt?: number;
}

export interface BannerList {
  readonly banners: readonly BannerEntry[];
  /** The banner the card shows. */
  readonly equipped: string;
}

interface ListAnswer extends ApiEnvelope {
  banners?: BannerEntry[];
  equipped?: string;
}

export const fetchBanners = async (): Promise<BannerList> => {
  const answer = await get<ListAnswer>("/api/:apiVersion/bm/banners");
  return { banners: answer.banners ?? [], equipped: answer.equipped ?? "backyard" };
};

/** Shows `id` on the player's card; resolves to the equipped id. */
export const equipBanner = async (id: string): Promise<string> => {
  const answer = await postJson<ApiEnvelope & { equipped?: string }>("/api/:apiVersion/bm/banners/equip", { banner: id });
  return answer.equipped ?? id;
};
