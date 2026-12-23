import { postJson } from "./http";
import type { ApiEnvelope } from "./types";

/**
 * The achievement showcase (beta 13, server `services/showcase/showcase.ts`):
 *
 *   POST /api/:apiVersion/bm/showcase    { achievements }: up to three earned achievements' numbers, [] for none; { showcase }
 *
 * What a player pinned comes with their profile (`Profile.showcase`). A
 * refusal ("You have not earned that achievement yet.") comes back as an
 * ApiError with the server's words.
 */

export const SHOWCASE_MAX = 3;

/** One pinned achievement: enough to draw its medal and name it. */
export interface ShowcaseMedal {
  readonly id: number;
  readonly name: string;
  /** What it paid: the medal's bronze, silver or gold. */
  readonly shiny: number;
  /** What it was for; absent for a hidden one. */
  readonly description?: string;
}

/** Pins `ids` in place of what was pinned; resolves to the showcase as saved. */
export const saveShowcase = async (ids: readonly number[]): Promise<readonly ShowcaseMedal[]> => {
  const answer = await postJson<ApiEnvelope & { showcase?: ShowcaseMedal[] }>("/api/:apiVersion/bm/showcase", { achievements: [...ids] });
  return answer.showcase ?? [];
};
