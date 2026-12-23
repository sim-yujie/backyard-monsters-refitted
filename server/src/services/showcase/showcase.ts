import type { EntityManager } from "@mikro-orm/postgresql";

import { playerAchievementsAnswer } from "../../controllers/achievements/player.js";
import { achievementById } from "../../game-data/achievements.js";
import type { PublicAchievementView } from "../achievements/view.js";

/**
 * The achievement showcase (beta 13, owner 20-23 Dec 2026): a player pins up
 * to {@link SHOWCASE_MAX} of the achievements they have EARNED; the medals
 * show on their card and on their profile to anyone who opens it.
 *
 * Stored in `bym.player_profile.showcase` (`20270124_AddShowcase.ts`), in the
 * order shown, with no gaps. Earned is the server's own record
 * (`services/achievements/view.ts`), asked when a pick is saved and again
 * whenever a profile is read, so an entry that is no longer listed (the
 * Inferno switched off) drops out of sight and comes back by itself.
 *
 * LOAD: a profile already reads its player's achievements, so showing the
 * medals adds no query. Nothing runs on a timer.
 */

export const SHOWCASE_MAX = 3;

/** One pinned medal as a profile carries it: enough to draw and name it. */
export interface ShowcaseMedal {
  id: number;
  name: string;
  /** What it paid, which the page turns into bronze, silver or gold. */
  shiny: number;
  /** What it was for; left out for a hidden one, whose rule others have still to find. */
  description?: string;
}

/** The stored pins as they show: those still on the player's earned list, in order. */
export const shownShowcase = (
  stored: readonly number[] | null | undefined,
  achievements: readonly PublicAchievementView[],
): ShowcaseMedal[] => {
  const earned = new Map(achievements.filter((entry) => entry.status === "earned").map((entry) => [entry.id, entry]));
  return (stored ?? []).flatMap((id) => {
    const entry = earned.get(id);
    if (!entry) return [];
    const { name, description, hidden } = entry;
    return [{ id, name, shiny: achievementById(id)?.shiny ?? 0, ...(!hidden && { description }) }];
  });
};

export type ShowcaseRefusal = "badRequest" | "tooMany" | "repeated" | "unknown" | "notEarned";

export type ParsedShowcase = { ok: true; ids: number[] } | { ok: false; reason: ShowcaseRefusal };

/** `middleware/jsonBody.ts` hands a list sent as JSON on as its text. */
const unwrapped = (sent: unknown): unknown => {
  if (typeof sent !== "string" || sent.length > 100) return sent;
  try {
    return JSON.parse(sent);
  } catch {
    return null;
  }
};

/** The request's list of achievement numbers: at most three, each once. An empty list clears the showcase. */
export const parseShowcase = (sent: unknown): ParsedShowcase => {
  const raw = unwrapped(sent);
  if (!Array.isArray(raw)) return { ok: false, reason: "badRequest" };
  if (raw.length > SHOWCASE_MAX) return { ok: false, reason: "tooMany" };
  if (!raw.every((id): id is number => typeof id === "number" && Number.isSafeInteger(id))) {
    return { ok: false, reason: "badRequest" };
  }
  if (new Set(raw).size !== raw.length) return { ok: false, reason: "repeated" };
  if (!raw.every((id) => achievementById(id))) return { ok: false, reason: "unknown" };
  return { ok: true, ids: raw };
};

export type SaveShowcaseResult = { outcome: "saved"; showcase: ShowcaseMedal[] } | { outcome: "refused"; reason: ShowcaseRefusal };

/** Pins `ids` (already checked by {@link parseShowcase}) in place of what was pinned; all must be earned. */
export const saveShowcase = async (
  em: EntityManager,
  userid: number,
  ids: readonly number[],
  now: Date = new Date(),
): Promise<SaveShowcaseResult> => {
  let showcase: ShowcaseMedal[] = [];
  if (ids.length > 0) {
    const answer = await playerAchievementsAnswer(em, { userid }, Math.floor(now.getTime() / 1000));
    const { achievements } = answer.body as { achievements?: PublicAchievementView[] };
    showcase = shownShowcase(ids, achievements ?? []);
    if (showcase.length !== ids.length) return { outcome: "refused", reason: "notEarned" };
  }
  await em.execute(
    `INSERT INTO bym.player_profile (userid, bio, photo_version, photo_hidden, upload_blocked, updated_at, showcase)
     VALUES (?, '', 0, false, false, now(), ?::int[])
     ON CONFLICT (userid) DO UPDATE SET showcase = EXCLUDED.showcase, updated_at = now()`,
    [userid, ids.length > 0 ? `{${ids.join(",")}}` : null],
  );
  return { outcome: "saved", showcase };
};
