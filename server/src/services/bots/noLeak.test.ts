import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { Bot } from "../../database/models/bot.model.js";
import { BotJob } from "../../database/models/botjob.model.js";
import { User } from "../../database/models/user.model.js";
import { FilterFrontendKeys } from "../../utils/FrontendKey.js";

/**
 * Bots look exactly like real players (issue #235, decision 3 of
 * `docs/design/bot-neighbours.md`): whether a user is a bot, and anything the
 * bot tables hold, must never reach a client — not in an API response, map or
 * neighbour data, chat or mail. The flag lives only in `bym.bot`, so two
 * guards keep it there:
 *
 * 1. Nothing about bots is a `@FrontendKey`, so no filtered entity can carry
 *    it, and `user.last_seen_at` (the neighbour search's activity rule) is not
 *    one either.
 * 2. Only known code reads the bot tables. Bot services, scripts and the
 *    database layer may; anything else that imports the bot entities or
 *    `services/bots/`, statically or with `import()`, must be listed in
 *    {@link READERS}, with what it does with the answer. A new reader is a place a bot could show: check that
 *    nothing it learns changes what a player is sent (a refusal reads as the
 *    same refusal for a real player) before adding it.
 */

const SRC = fileURLToPath(new URL("../../", import.meta.url));

/** Server files outside the bot code that may read bot data, and why it never shows. */
const READERS: Record<string, string> = {
  "controllers/auth/login.ts": "refuses a bot's login as a wrong password",
  "controllers/admin/repairs.ts": "refuses to repair a computer-run player; only the owner reads the answer",
  "controllers/auth/forgotPassword.ts": "refuses a bot's reset mail as an unknown email",
  "controllers/auth/resetPassword.ts": "refuses a bot's reset as a bad token",
  "mikro-orm.config.ts": "registers the entities",
  "services/base/afterYardDefended.ts":
    "after a defence lands: a real defender gets the same notice whoever attacked, a bot's yard nothing; returns nothing to the response",
  "controllers/friends/gift.ts":
    "refuses a gift to or from a bot as notFriends, the same answer as for any player who is not a friend (#375)",
  "controllers/friends/giftAll.ts":
    "leaves a bot out of Gift all as any friend who cannot take a gift is left out; a confirmed one reads as cannotSend, the same as a blocked or banned friend",
  "services/dominion/blueprint.ts": "reads the yard grid's size only; no bot table or bot data",
  "services/dominion/construction.ts": "reads the yard grid's size only; no bot table or bot data",
  "services/dominion/layout.ts":
    "reuses the bot yards' layout maker (a pure function) for the event's one fixed yard; reads no bot table or bot data",
  "services/inferno/infernoNeighbours.ts":
    "leaves bots out of the Inferno neighbours (no bots in the Inferno, R10); a bot is simply not listed, like a player out of range",
  "controllers/inferno/playerAttack.ts":
    "refuses an attack on a bot's Inferno yard as notInfernoPlayer, the same answer as for any yard that is not a live player's (R10)",
  "services/wasteland/wastelandBunkers.ts":
    "reuses the bot yards' bunker filler (fillRoom, a pure function) to fill Frozen Wasteland bunkers; reads no bot table or bot data",
};

/** Directories whose files may read bot data freely: the bot code and the database layer. */
const OPEN = ["services/bots/", "database/", "scripts/"];

const BOT_IMPORT = /(?:from\s+|import\s*\(\s*)["'][^"']*(?:\/bot\.model\.js|\/botjob\.model\.js|\/services\/bots\/[^"']*|\.\.?\/bots\/[^"']*)["']/;

const sources = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : sources(path);
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") ? [path] : [];
  });

describe("bots never reach a client", () => {
  test("no bot table column is ever sent to a client", () => {
    const bot = Object.assign(new Bot(), {
      userid: 41,
      seed: 12345,
      persona: "towers",
      level: 12,
      level_since: new Date(),
    });
    expect(FilterFrontendKeys(bot)).toEqual({});

    const job = Object.assign(new BotJob(), {
      id: 1,
      bot_userid: 41,
      kind: "revenge",
      target_userid: 7,
      due_at: new Date(),
    });
    expect(FilterFrontendKeys(job)).toEqual({});
  });

  test("user.last_seen_at is never sent to a client", () => {
    const user = Object.assign(new User(), { userid: 7, username: "kai_builds", last_seen_at: new Date() });
    const sent = FilterFrontendKeys(user);
    expect(sent.username).toBe("kai_builds");
    expect("last_seen_at" in sent).toBe(false);
  });

  test("only listed code outside the bot services reads bot data", () => {
    const readers = sources(SRC)
      .filter((path) => BOT_IMPORT.test(readFileSync(path, "utf8")))
      .map((path) => relative(SRC, path).split(sep).join("/"))
      .filter((path) => !OPEN.some((open) => path.startsWith(open)))
      .sort();

    expect(readers).toEqual(Object.keys(READERS).sort());
    // Reads every source file, so it needs more than the 5 s default when the full suite loads the machine.
  }, 30_000);
});
