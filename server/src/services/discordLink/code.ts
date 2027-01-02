import { randomInt } from "node:crypto";

import { CODE_LENGTH, CODE_LETTERS, CODE_SECONDS, CODE_TRIES_AN_HOUR, discordLinkSetup } from "../../config/DiscordLinkConfig.js";
import { User } from "../../database/models/user.model.js";
import { requestBlocked } from "../admin/maintenance.js";
import { codeChannel } from "./codePost.js";
import { accountRefusal, connectAccount, mayConnect, refused, tutorialDone, type LinkDeps, type LinkRedis, type Refused } from "./link.js";
import type { DiscordAccount } from "./oauth.js";
import { discordHash, readLinkState } from "./store.js";

/**
 * Connecting Discord with a code (owner, 1 Jan 2027), for phones that never
 * bring the player back from Discord's own page:
 *
 * 1. {@link makeCode}: the signed-in player asks for a code. It is random,
 *    lives ten minutes in Redis and replaces their last one.
 * 2. In our Discord server they press "Connect my game" on the bot's post and
 *    type the code. Discord sends it here signed, with who they are
 *    (`interactions.ts`), and {@link enterCode} connects that Discord account
 *    to the game account the code was made for.
 *
 * The code is taken out of Redis (GETDEL) right before connecting, so it
 * connects once. What the player can put right (a Discord account that is too
 * new or connected elsewhere, the switch off) is checked before that and
 * leaves the code: they may enter it again from their other account. That
 * gives nothing away, since only who holds the right code hears it.
 *
 * Never log a code or a Discord id.
 */

const codeKey = (code: string): string => `discord-link:code:${code}`;
/** The player's latest code, so that a new one ends it. */
const ownKey = (userid: number): string => `discord-link:code-of:${userid}`;
/** Counted by the scrambled Discord id, not the id itself. */
const triesKey = (hash: string): string => `discord-link:tries:${hash}`;

const newCode = (): string => Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join("");

/** "K7PM-3XQD", as the game shows it. */
const written = (code: string): string => `${code.slice(0, CODE_LENGTH / 2)}-${code.slice(CODE_LENGTH / 2)}`;

const RIGHT = new RegExp(`^[${CODE_LETTERS}]{${CODE_LENGTH}}$`);

/** The code in what was typed or pasted: small letters, spaces and dashes are fine. Null when it can be none. */
export const readCode = (typed: unknown): string | null => {
  if (typeof typed !== "string" || typed.length > 100) return null;
  const code = typed.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return RIGHT.test(code) ? code : null;
};

/** `user.save` must be loaded. */
export const makeCode = async (deps: LinkDeps, user: User): Promise<{ ok: true; code: string; seconds: number; channel: string } | Refused> => {
  const may = await mayConnect(deps, user);
  if (!may.ok) return may;
  const channel = codeChannel(may.state.post, may.config);
  if (channel === null) return refused("off");
  let code = newCode();
  // NX: never over another player's code.
  while ((await deps.redis.send("SET", [codeKey(code), String(user.userid), "NX", "EX", String(CODE_SECONDS)])) === null) code = newCode();
  // After the code itself: of two made at once, the later one ends the earlier.
  const last = await deps.redis.send("SET", [ownKey(user.userid), code, "EX", String(CODE_SECONDS), "GET"]);
  if (typeof last === "string" && last !== code) await deps.redis.send("DEL", [codeKey(last)]);
  return { ok: true, code: written(code), seconds: CODE_SECONDS, channel };
};

/** Counts this try; false when the account's tries for the hour are used up. Counted first, so that many at once get no more. */
const mayTry = async (redis: LinkRedis, hash: string): Promise<boolean> => {
  const key = triesKey(hash);
  await redis.send("SET", [key, "0", "NX", "EX", "3600"]);
  const tries = Number(await redis.send("INCR", [key]));
  // Its hour ended between the two: this try starts a new one.
  if (tries === 1) await redis.send("EXPIRE", [key, "3600"]);
  return tries <= CODE_TRIES_AN_HOUR;
};

export type Entered = { readonly ok: true; readonly player: string; readonly waiting: number } | Refused;

/** `account` comes from an interaction Discord signed, sent from inside our server: it is who they are, and a member. */
export const enterCode = async (deps: LinkDeps, account: DiscordAccount, typed: unknown): Promise<Entered> => {
  const { em, redis, setup = discordLinkSetup } = deps;
  const { config } = setup();
  if (!config) return refused("off");
  if (!(await mayTry(redis, discordHash(account.id, config.hashKey)))) return refused("tooOften");
  const code = readCode(typed);
  const kept = code === null ? null : await redis.send("GET", [codeKey(code)]);
  const userid = typeof kept === "string" ? Number(kept) : NaN;
  if (code === null || !Number.isInteger(userid)) return refused("wrongCode");

  // What a signed-in player's request checks (`middleware/auth.ts`), and then what both ways check.
  const user = await em().findOne(User, { userid }, { populate: ["save"] });
  if (!user || user.banned) return refused("wrongCode");
  if (requestBlocked(userid)) return refused("maintenance");
  if (!(await readLinkState(em(), userid)).on) return refused("off");
  if (!tutorialDone(user)) return refused("tutorial");
  const why = await accountRefusal(em(), userid, account.id);
  if (why) return refused(why);

  // Of two entered at once, one gets it.
  if ((await redis.send("GETDEL", [codeKey(code)])) !== kept) return refused("wrongCode");
  const linked = await connectAccount(deps, userid, account, config);
  if (!linked.ok) return linked;
  await deps.tell?.(userid).catch(() => undefined);
  return { ok: true, player: user.username, waiting: linked.waiting };
};
