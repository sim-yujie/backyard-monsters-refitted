import type { EntityManager } from "@mikro-orm/postgresql";

import { DISCORD_LINK_SHINY, DISCORD_STATE_SECONDS, discordLinkSetup, type DiscordLinkSetup } from "../../config/DiscordLinkConfig.js";
import type { User } from "../../database/models/user.model.js";
import { logger } from "../../utils/logger.js";
import { getCurrentDateTime } from "../../utils/getCurrentDateTime.js";
import { isDiscordAccountOldEnough } from "../discord/discordAccountStatus.js";
import { eventPlayerOf } from "../events/eventPlayer.js";
import { checklistStore } from "../events/starterChecklist.js";
import { authorizeAddress, joinWithCode, newSecret, type LinkFetch } from "./oauth.js";
import { forgetRadioAccount } from "../radio/settings.js";
import type { LinkRefusal } from "./refusals.js";
import { linkAndMark, linkedElsewhere, readLinkState, unlink } from "./store.js";

/**
 * "Connect Discord" (owner, 27 Dec 2026), always optional:
 *
 * 1. {@link startLink}: the signed-in player taps Connect. A random `state`
 *    is kept in Redis for ten minutes with their account number, and they go
 *    to Discord's own approval page.
 * 2. Discord sends them back to the game page, which, once signed in, hands
 *    the `code` and `state` to {@link finishLink}. The state works once and
 *    only for the player who started, so a link sent to somebody else cannot
 *    put their Discord account on the sender's game account.
 * 3. The server asks Discord who they are, checks the rules, adds them to the
 *    Discord server, checks they are in it, and then connects them and marks the goal
 *    "Fan-Tastic" done in one transaction (`store.ts`). They collect its Shiny
 *    in Goals.
 *
 * How spare accounts could farm the Shiny, and what stops it: each payment
 * needs a game account past the tutorial and a Discord account at least 7
 * days old that was never paid before, and starts and finishes are limited
 * per hour. Shiny cannot be sent to another player; the one way it helps
 * somebody else is a friend's Map Room 2 move with a shared cost.
 */

export interface LinkRedis {
  send(command: string, args: string[]): Promise<unknown>;
}

export interface LinkDeps {
  readonly em: () => EntityManager;
  readonly redis: LinkRedis;
  readonly setup?: () => DiscordLinkSetup;
  readonly fetch?: LinkFetch;
}

export interface DiscordLinkView {
  /** The switch is on and the keys are there; off, only an already connected player still sees it, to disconnect. */
  readonly available: boolean;
  readonly linked: boolean;
  /** The connected Discord username. */
  readonly name: string | null;
  /** The Shiny connecting earns this player now; 0 once this game account earned it. */
  readonly shiny: number;
}

const stateKey = (state: string): string => `discord-link:state:${state}`;

const viewOf = (state: Awaited<ReturnType<typeof readLinkState>>, setup: DiscordLinkSetup): DiscordLinkView => ({
  available: state.on && setup.config !== null,
  linked: state.linked,
  name: state.name,
  shiny: state.paid ? 0 : DISCORD_LINK_SHINY,
});

/** For the game page: null when there is nothing to show (switched off or not set up, and not connected) or it cannot be read. */
export const linkView = async (em: EntityManager, user: Pick<User, "userid" | "discord_verified">, setup: DiscordLinkSetup = discordLinkSetup()): Promise<DiscordLinkView | null> => {
  if (setup.config === null && !user.discord_verified) return null;
  try {
    const view = viewOf(await readLinkState(em, user.userid), setup);
    return view.available || view.linked ? view : null;
  } catch (error) {
    logger.warn("Could not read the Discord link of {userid}: {error}", { userid: user.userid, error: String(error) });
    return null;
  }
};

type Refused = { readonly ok: false; readonly reason: LinkRefusal };
const refused = (reason: LinkRefusal): Refused => ({ ok: false, reason });

const tutorialDone = (user: User): boolean => eventPlayerOf(user.save).tutorialDone;

/** `user.save` must be loaded (it says whether the tutorial is over). */
export const startLink = async ({ em, redis, setup = discordLinkSetup }: LinkDeps, user: User): Promise<{ ok: true; url: string } | Refused> => {
  const { config } = setup();
  const state = await readLinkState(em(), user.userid);
  if (!config || !state.on) return refused("off");
  if (!tutorialDone(user)) return refused("tutorial");
  if (state.linked) return refused("otherLinked");
  const secret = newSecret();
  const verifier = newSecret();
  await redis.send("SET", [stateKey(secret), JSON.stringify({ userid: user.userid, verifier }), "EX", String(DISCORD_STATE_SECONDS)]);
  return { ok: true, url: authorizeAddress(config, secret, verifier) };
};

/** What the player brought back from Discord. */
export interface LinkReturn {
  readonly code: string;
  readonly state: string;
}

const PART = /^[A-Za-z0-9_.~-]{1,512}$/;

export const parseReturn = (body: unknown): LinkReturn | null => {
  const { code, state } = (body ?? {}) as Record<string, unknown>;
  return typeof code === "string" && typeof state === "string" && PART.test(code) && PART.test(state) ? { code, state } : null;
};

export const finishLink = async (
  { em, redis, setup = discordLinkSetup, fetch: doFetch }: LinkDeps,
  user: User,
  back: LinkReturn
): Promise<{ ok: true; waiting: number; view: DiscordLinkView } | Refused> => {
  const { config } = setup();
  const before = await readLinkState(em(), user.userid);
  if (!config || !before.on) return refused("off");

  // GETDEL: of two tabs handing in the same return, one gets it.
  const kept = await redis.send("GETDEL", [stateKey(back.state)]);
  if (typeof kept !== "string") {
    // The other tab was first and it worked.
    if (before.linked) return { ok: true, waiting: 0, view: viewOf(before, setup()) };
    return refused("expired");
  }
  const { userid, verifier } = JSON.parse(kept) as { userid: number; verifier: string };
  if (userid !== user.userid) return refused("wrongAccount");
  if (!tutorialDone(user)) return refused("tutorial");

  const joined = await joinWithCode(
    config,
    { code: back.code, verifier },
    async (account) => {
      if (!isDiscordAccountOldEnough(account.id)) return "tooNew";
      if (await linkedElsewhere(em(), user.userid, account.id)) return "linkedElsewhere";
      return null;
    },
    doFetch
  );
  if (!joined.ok) return joined;

  const linked = await linkAndMark(em(), user.userid, joined.account, config.hashKey);
  if (!linked.ok) return linked;
  logger.info(`Discord connected: player ${user.userid}, ${linked.waiting} Shiny waiting in Goals`);
  // The starter checklist's "Join the Discord" stays ticked from now on, also after disconnecting.
  await checklistStore()
    .discord(em(), user.userid, getCurrentDateTime())
    .catch((error) => logger.warn(`Checklist not ticked for ${user.userid}: ${error}`));
  return { ok: true, waiting: linked.waiting, view: viewOf(await readLinkState(em(), user.userid), setup()) };
};

/** Works with the switch off too: a player can always disconnect. */
export const disconnectLink = async ({ em, setup = discordLinkSetup }: LinkDeps, user: User): Promise<DiscordLinkView> => {
  // Together: no alert may go to an account that is no longer theirs.
  await em().transactional(async (tx) => {
    await unlink(tx, user.userid);
    await forgetRadioAccount(tx, user.userid);
  });
  return viewOf(await readLinkState(em(), user.userid), setup());
};
