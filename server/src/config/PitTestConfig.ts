import { Env } from "../enums/Env.js";
import { isSwitchOn } from "./envValues.js";

/**
 * The Pit test page's switch (local servers only, owner 30 Dec 2026).
 *
 * The page (`web/pit-test.html`) fights any floor of the Cinder Pit with a
 * made-up player and army. It is on only when ALL of these hold, as the tribe
 * yard editor's switch is (`TribeEditorConfig.ts`):
 *
 * - `PIT_PLAYTEST` is `on` (or `true`): the owner's test game's own switch,
 *   off unless someone sets it;
 * - `ENV` is `local` (the live server runs with `ENV=production`);
 * - `NODE_ENV` is not `production` (PM2's `ecosystem.config.mjs` sets it on
 *   the live server).
 *
 * When it is off, its routes are not registered at all, so they answer 404
 * like any unknown path, and every handler checks the switch again.
 */
export const pitTestEnabled = (env: Record<string, string | undefined> = process.env): boolean =>
  isSwitchOn(env.PIT_PLAYTEST) && env.ENV === Env.LOCAL && env.NODE_ENV !== "production";
