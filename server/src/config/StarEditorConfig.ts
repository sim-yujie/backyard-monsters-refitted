import { Env } from "../enums/Env.js";
import { isAdminUser } from "./AdminConfig.js";

/**
 * The alliance constellation star editor's switch (test game only, owner
 * 4 Dec 2026: "star editor on test game only").
 *
 * The owner draws star figures on the local test game; a figure reaches
 * players only by being copied into the built-in figures in the web code
 * (`web/src/ui/alliance/starFigures.ts`). The live server never shows the
 * editor and never saves a figure. It is on only when ALL of these hold:
 *
 * - `ENV` is `local` (the live server runs with `ENV=production`, and
 *   `StartupSafety.ts` refuses a production `NODE_ENV` without it);
 * - `NODE_ENV` is not `production` (PM2's `ecosystem.config.mjs` sets it on
 *   the live server);
 * - `STAR_EDITOR` is not `off` (or `false`): unlike `TRIBE_EDITOR` it is on
 *   by default on a local server, so the test game keeps the editor without
 *   a new `.env` line; set `STAR_EDITOR=off` to hide it locally.
 *
 * When it is off, `controllers/admin/starFigures.ts` does not register the
 * editor's routes at all, so they answer 404 like any unknown path (and each
 * handler checks the switch again), and `myalliance` sends
 * `can_edit_stars: false`, so nobody sees the Stars button. Players still get
 * saved figures through `star_figures` in `myalliance`.
 */
export const starEditorEnabled = (env: Record<string, string | undefined> = process.env): boolean => {
  const raw = env.STAR_EDITOR?.trim().toLowerCase();
  const switchedOff = raw === "off" || raw === "false";
  return !switchedOff && env.ENV === Env.LOCAL && env.NODE_ENV !== "production";
};

/** Whether `userid` sees the Stars button: the editor is on and they are an admin (`ADMIN_USER_IDS`). */
export const canEditStars = (userid: unknown, env: Record<string, string | undefined> = process.env): boolean =>
  starEditorEnabled(env) && isAdminUser(userid, env);
