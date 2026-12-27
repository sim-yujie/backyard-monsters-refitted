import { createHash, randomBytes } from "node:crypto";

import { DISCORD_LINK_SCOPES, type DiscordLinkConfig } from "../../config/DiscordLinkConfig.js";
import { logger } from "../../utils/logger.js";
import type { LinkRefusal } from "./refusals.js";

/**
 * Every call "Connect Discord" makes to Discord, by its documented
 * authorization code flow (https://docs.discord.com/developers/topics/oauth2)
 * with PKCE. The player's token lives only inside {@link joinWithCode}: it is
 * never stored or logged, and is revoked before the function ends.
 */

export interface DiscordAccount {
  readonly id: string;
  /** The Discord username, shown back to the player. */
  readonly name: string;
}

/** Why it stopped, or the Discord account, which is now in the server. */
export type JoinResult = { readonly ok: true; readonly account: DiscordAccount } | { readonly ok: false; readonly reason: LinkRefusal };

export type LinkFetch = (url: string, init: RequestInit) => Promise<Response>;

const TIMEOUT_MS = 10_000;

export const newSecret = (): string => randomBytes(32).toString("base64url");

/** Discord's own approval page for this try. */
export const authorizeAddress = (config: DiscordLinkConfig, state: string, verifier: string): string => {
  const url = new URL(config.authorizeUrl);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: config.clientId,
    scope: DISCORD_LINK_SCOPES,
    redirect_uri: config.redirectUrl,
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  }).toString();
  return url.toString();
};

/** The owner's last set-up problem, for the dashboard: what to check, never a key. */
let problem: { at: string; words: string } | null = null;
export const lastLinkProblem = () => problem;
export const clearLinkProblem = (): void => {
  problem = null;
};
const noteProblem = (words: string): void => {
  problem = { at: new Date().toISOString(), words };
  logger.warn(`Connect Discord: ${words}`);
};

/** Discord's error numbers for adding a member (https://docs.discord.com/developers/topics/opcodes-and-status-codes). */
const JOIN_REFUSALS: Readonly<Record<number, LinkRefusal>> = {
  30001: "tooManyServers",
  30019: "serverFull",
  40002: "discordUnverified",
  40007: "discordBanned",
  50178: "discordUnverified",
};

/** Stops the flow with a reason for the player. */
class Stop extends Error {
  constructor(readonly reason: LinkRefusal) {
    super(reason);
  }
}

export const joinWithCode = async (
  config: DiscordLinkConfig,
  { code, verifier }: { code: string; verifier: string },
  /** Our own rules on the account, checked before it is added to the server. */
  allowed: (account: DiscordAccount) => Promise<LinkRefusal | null>,
  doFetch: LinkFetch = fetch
): Promise<JoinResult> => {
  const call = async (what: string, method: string, address: string, headers: Record<string, string>, body?: string): Promise<{ status: number; data: any }> => {
    let status: number;
    let data: unknown;
    try {
      const response = await doFetch(address, {
        method,
        headers: { "User-Agent": "DiscordBot (https://discord.com, 1.0)", ...headers },
        ...(body !== undefined && { body }),
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      status = response.status;
      data = await response.json().catch(() => null);
    } catch {
      // Not the error itself: it could repeat the address or what was sent.
      logger.warn(`Connect Discord: no answer to ${what}`);
      throw new Stop("discordDown");
    }
    if (status === 429 || status >= 500) {
      logger.warn(`Connect Discord: ${what} answered ${status}`);
      throw new Stop("discordDown");
    }
    return { status, data };
  };
  const form = { "Content-Type": "application/x-www-form-urlencoded", Authorization: `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64")}` };
  const bot = { Authorization: `Bot ${config.botToken}` };

  let token: string | null = null;
  try {
    const exchanged = await call(
      "the sign-in",
      "POST",
      `${config.apiUrl}/oauth2/token`,
      form,
      new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: config.redirectUrl, code_verifier: verifier }).toString()
    );
    if (typeof exchanged.data?.access_token !== "string") {
      if (exchanged.data?.error === "invalid_grant") throw new Stop("expired");
      noteProblem(
        exchanged.status === 401
          ? "Discord refused the Client ID or Client Secret."
          : `Discord refused the sign-in (status ${exchanged.status}). Check the redirect address in the Discord application.`
      );
      throw new Stop("discordDown");
    }
    token = exchanged.data.access_token as string;
    // The player can untick nothing on Discord's page, but an edited address could ask for less.
    if (!String(exchanged.data.scope ?? "").split(" ").includes("guilds.join")) throw new Stop("expired");

    const me = await call("who the player is", "GET", `${config.apiUrl}/users/@me`, { Authorization: `Bearer ${token}` });
    const id: unknown = me.data?.id;
    if (me.status !== 200 || typeof id !== "string" || !/^\d{15,21}$/.test(id)) throw new Stop("discordDown");
    const account: DiscordAccount = { id, name: String(me.data.username ?? "").slice(0, 64) };

    const refused = await allowed(account);
    if (refused) throw new Stop(refused);

    const member = `${config.apiUrl}/guilds/${config.guildId}/members/${id}`;
    const joined = await call("joining the server", "PUT", member, { ...bot, "Content-Type": "application/json" }, JSON.stringify({ access_token: token }));
    // 201: added. 204: was in it already.
    if (joined.status !== 201 && joined.status !== 204) {
      const known = JOIN_REFUSALS[Number(joined.data?.code)];
      if (known) throw new Stop(known);
      noteProblem(
        joined.status === 401
          ? "Discord refused the bot token."
          : `The bot could not add a player to the server (Discord ${joined.status}, code ${Number(joined.data?.code) || "none"}). Check that it is in the server and has Create Invite.`
      );
      throw new Stop("discordDown");
    }

    // The Shiny is for being in the server, so ask the server itself.
    const inside = await call("the membership check", "GET", member, bot);
    if (inside.status === 404) throw new Stop("notInServer");
    if (inside.status !== 200 || inside.data?.user?.id !== id) throw new Stop("discordDown");
    problem = null;
    return { ok: true, account };
  } catch (error) {
    if (error instanceof Stop) return { ok: false, reason: error.reason };
    throw error;
  } finally {
    if (token) {
      // Best effort: the token is forgotten here either way.
      await call("ending the sign-in", "POST", `${config.apiUrl}/oauth2/token/revoke`, form, new URLSearchParams({ token, token_type_hint: "access_token" }).toString()).catch(() => undefined);
    }
  }
};
