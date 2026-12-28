import {
  BAD_TOKEN_REST_SECONDS,
  CALL_TIMEOUT_MS,
  CALLS_A_SECOND,
  INVALID_LIMIT,
  INVALID_REST_SECONDS,
  INVALID_WINDOW_SECONDS,
  OPEN_GAP_MS,
  OPEN_TOO_FAST_SECONDS,
} from "../../config/RadioTowerConfig.js";
import type { DiscordLinkConfig } from "../../config/DiscordLinkConfig.js";
import { logger } from "../../utils/logger.js";

/**
 * The Radio Tower's three calls to Discord, and the limits they keep
 * (docs/design/radio-tower.md, "Sending"): open a private chat, send a
 * message, ask whether somebody is in the server. Nothing here is stored and
 * nothing throws. The bot's key and the message are never logged.
 *
 * https://docs.discord.com/developers/topics/rate-limits
 * https://docs.discord.com/developers/resources/user#create-dm
 * https://docs.discord.com/developers/resources/message#create-message
 */

export type CallFetch = (url: string, init: RequestInit) => Promise<Response>;

export type Answer =
  | { readonly kind: "ok"; readonly data: any }
  /** Refused, with Discord's own error number (0 for none). */
  | { readonly kind: "refused"; readonly status: number; readonly code: number }
  /** Not taken: ask again after `seconds`, or when the caller likes. `asked` false: no request was made at all. */
  | { readonly kind: "later"; readonly seconds: number | null; readonly asked: boolean }
  /** No clear answer: it may have been done. */
  | { readonly kind: "unsure" }
  /** Not asked: its {@link Gate} did not let it go. */
  | { readonly kind: "stopped" };

/**
 * The last word before a call. It runs when the call has its turn, with a
 * player's lock held, and starts the request by `go` before it lets go of the
 * lock; `go` says false when Discord's rest began meanwhile. The answer is
 * waited for afterwards, outside.
 */
export type Gate<T> = (go: (what: T) => boolean) => Promise<unknown>;

/** Errors of a call that never reached Discord. */
const NOT_SENT = new Set(["ConnectionRefused", "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "FailedToOpenSocket", "DNSException"]);

export interface DiscordCalls {
  /** Seconds until the next call is allowed; 0 now. */
  rest(): number;
  /** Seconds until a new private chat may be opened; 0 now. */
  openIn(): number;
  open(gate: Gate<{ account: string }>): Promise<Answer>;
  send(gate: Gate<{ channel: string; content: string; nonce: string }>): Promise<Answer>;
  member(account: string): Promise<Answer>;
}

export const discordCalls = ({
  config,
  fetch: doFetch = fetch,
  nowMs = Date.now,
  sleep = (ms) => new Promise((done) => setTimeout(done, ms)),
}: {
  config: () => DiscordLinkConfig | null;
  fetch?: CallFetch;
  nowMs?: () => number;
  sleep?: (ms: number) => Promise<unknown>;
}): DiscordCalls => {
  let startedAt = -Infinity;
  let turns: Promise<unknown> = Promise.resolve();
  let restUntil = 0;
  let openAt = 0;
  let failures = 0;
  let invalid: number[] = [];

  const restFor = (seconds: number, why: string): void => {
    restUntil = Math.max(restUntil, nowMs() + seconds * 1000);
    logger.warn(`Radio Tower: no calls to Discord for ${Math.ceil(seconds)} s: ${why}`);
  };
  const countInvalid = (): void => {
    const now = nowMs();
    invalid = [...invalid.filter((at) => now - at < INVALID_WINDOW_SECONDS * 1000), now];
    if (invalid.length < INVALID_LIMIT) return;
    invalid = [];
    restFor(INVALID_REST_SECONDS, `${INVALID_LIMIT} refusals in ten minutes`);
  };
  const failed = (what: string): void => {
    failures += 1;
    if (failures >= 3) restFor(Math.min(600, 60 * 2 ** (failures - 3)), `${what} failed, ${failures} in a row`);
  };

  const openIn = (): number => Math.max(0, (openAt - nowMs()) / 1000);

  /**
   * Starts calls one after another, `1 / CALLS_A_SECOND` apart as they really
   * start. The rest is looked at again in the same breath as the start.
   */
  const inTurn = async (what: string, gate: Gate<{ method: string; path: string; body?: object }>): Promise<Answer> => {
    let answer: Promise<Answer> | null = null;
    let held = false;
    const turn = turns.then(async () => {
      const wait = startedAt + 1000 / CALLS_A_SECOND - nowMs();
      if (wait > 0) await sleep(wait);
      if (nowMs() < restUntil) return void (held = true);
      await gate(({ method, path, body }) => {
        const setup = config();
        held = answer === null && (!setup || nowMs() < restUntil);
        if (held || answer || !setup) return false;
        startedAt = nowMs();
        answer = request(setup, what, method, path, body);
        return true;
      });
    });
    turns = turn.catch(() => {});
    try {
      await turn;
    } catch (error) {
      logger.warn(`Radio Tower: ${what} was held up: ${String(error)}`);
    }
    if (answer) return answer;
    return held ? { kind: "later", seconds: Math.max(1, (restUntil - nowMs()) / 1000), asked: false } : { kind: "stopped" };
  };

  /** The request leaves before this returns its promise, which never fails. */
  const request = async (setup: DiscordLinkConfig, what: string, method: string, path: string, body?: object): Promise<Answer> => {
    let response: Response;
    let data: any = null;
    try {
      response = await doFetch(setup.apiUrl + path, {
        method,
        headers: {
          Authorization: `Bot ${setup.botToken}`,
          "User-Agent": "DiscordBot (https://discord.com, 1.0)",
          ...(body && { "Content-Type": "application/json" }),
        },
        ...(body && { body: JSON.stringify(body) }),
        redirect: "error",
        signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
      });
      data = await response.json().catch(() => null);
    } catch (error) {
      failed(what);
      return NOT_SENT.has(String((error as { code?: unknown }).code)) ? { kind: "later", seconds: null, asked: true } : { kind: "unsure" };
    }
    const { status } = response;
    if (status >= 500) {
      failed(what);
      return status === 503 ? { kind: "later", seconds: null, asked: true } : { kind: "unsure" };
    }
    failures = 0;
    if (response.ok) {
      const left = response.headers.get("x-ratelimit-remaining");
      const reset = Number(response.headers.get("x-ratelimit-reset-after"));
      if (path === "/users/@me/channels" && left === "0" && reset > 0) openAt = Math.max(openAt, nowMs() + reset * 1000);
      return { kind: "ok", data };
    }
    if (status === 429) {
      const seconds = Math.max(1, Number(response.headers.get("retry-after")) || Number(data?.retry_after) || 5);
      if (response.headers.get("x-ratelimit-scope") !== "shared") countInvalid();
      if (data?.global === true || response.headers.get("x-ratelimit-global") === "true") restFor(seconds, "Discord's limit for the whole bot");
      else if (path === "/users/@me/channels") openAt = Math.max(openAt, nowMs() + seconds * 1000);
      return { kind: "later", seconds, asked: true };
    }
    const code = Number(data?.code) || 0;
    if (status === 401) {
      restFor(BAD_TOKEN_REST_SECONDS, "it refused the bot token (DISCORD_LINK_BOT_TOKEN)");
      return { kind: "later", seconds: BAD_TOKEN_REST_SECONDS, asked: true };
    }
    if (status === 403) countInvalid();
    // "You are opening direct messages too fast"
    if (code === 40003) {
      openAt = Math.max(openAt, nowMs() + OPEN_TOO_FAST_SECONDS * 1000);
      return { kind: "later", seconds: OPEN_TOO_FAST_SECONDS, asked: true };
    }
    return { kind: "refused", status, code };
  };

  return {
    rest: () => Math.max(0, (restUntil - nowMs()) / 1000),
    openIn,
    open: async (gate) => {
      let tooSoon = false;
      const answer = await inTurn("opening a chat", async (go) => {
        // Another one may have been opened while this one waited its turn.
        tooSoon = openIn() > 0;
        if (tooSoon) return;
        await gate(({ account }) => {
          if (!go({ method: "POST", path: "/users/@me/channels", body: { recipient_id: account } })) return false;
          openAt = Math.max(openAt, nowMs() + OPEN_GAP_MS);
          return true;
        });
      });
      return tooSoon ? { kind: "later", seconds: openIn(), asked: false } : answer;
    },
    send: (gate) =>
      inTurn("a message", (go) =>
        gate(({ channel, content, nonce }) =>
          // SUPPRESS_EMBEDS: the game's address makes no preview.
          go({ method: "POST", path: `/channels/${channel}/messages`, body: { content, nonce, enforce_nonce: true, allowed_mentions: { parse: [] }, flags: 1 << 2 } })
        )
      ),
    member: (account) =>
      inTurn("the membership check", async (go) => go({ method: "GET", path: `/guilds/${config()?.guildId ?? "0"}/members/${account}` })),
  };
};
