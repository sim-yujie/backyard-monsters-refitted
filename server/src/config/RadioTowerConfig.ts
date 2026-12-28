import { discordLinkSetup, type DiscordLinkConfig } from "./DiscordLinkConfig.js";

/**
 * The Radio Tower's numbers (`services/radio/`, docs/design/radio-tower.md).
 *
 * `RADIO_TOWER=on` switches it on. It also needs "Connect Discord"
 * (`DiscordLinkConfig.ts`): its keys, and the dashboard's switch.
 */

type Env = Record<string, string | undefined>;

export interface RadioSetup {
  readonly discord: DiscordLinkConfig;
  /** The game's address, in every message. */
  readonly gameUrl: string;
}

/** What it needs from the server's environment, or null while the flag or a key is missing. */
export const radioSetup = (env: Env = process.env): RadioSetup | null => {
  if (env.RADIO_TOWER?.trim().toLowerCase() !== "on") return null;
  const { config } = discordLinkSetup(env);
  return config && { discord: config, gameUrl: new URL(config.redirectUrl).origin };
};

/** The kinds of alert, in the window's order, and which are on at first (owner, 28 Dec 2026). */
export const RADIO_KINDS = [
  { id: "attacks", first: true },
  { id: "mail", first: true },
  { id: "buildings", first: true },
  { id: "friends", first: false },
  { id: "monsters", first: false },
  { id: "protection", first: false },
  { id: "events", first: false },
] as const;
export type RadioKind = (typeof RADIO_KINDS)[number]["id"];
export const FIRST_KINDS: readonly RadioKind[] = RADIO_KINDS.filter((kind) => kind.first).map((kind) => kind.id);

/** Kinds that need the player's yards or the calendar looked at while they are away (`look.ts`). */
export const LOOK_KINDS: readonly RadioKind[] = ["buildings", "monsters", "protection", "events"];

/** Messages a day the player may pick, and how many of the last places are kept for attacks. */
export const DAILY_CHOICES = [5, 10, 20] as const;
export const DAILY_FIRST = 10;
export const KEPT_FOR_ATTACKS: Readonly<Record<number, number>> = { 5: 2, 10: 3, 20: 5 };

/** How long news waits to be joined, seconds (owner: 30 minutes). */
export const JOIN_SECONDS = 30 * 60;
/** News is dropped this long after it should have gone out at the latest; fixed when it is noted ({@link "../services/radio/quiet.js"} `newsExpiry`). */
export const STALE_SECONDS = 2 * 60 * 60;
/** What waits for one player, of one kind, at most: the rest is not kept, and the message says "at least". */
export const WAITING_MOST = 100;
/** News waiting in memory for the worker, at most (`signal.ts`). */
export const SIGNALS_MOST = 10_000;
/** An attack notice that is not in the database this long after it was written was rolled back. */
export const NOTICE_WAIT_SECONDS = 5 * 60;
/** How far back a started server looks for attack notices nobody read, and how long it is kept which were. */
export const CATCH_UP_SECONDS = 30 * 60;
export const NOTED_SECONDS = 2 * 60 * 60;
/** Test messages for one player in an hour, however they are asked for. */
export const TESTS_AN_HOUR = 10;
/** A test message is worth sending only while the player may still wait for it. */
export const TEST_SECONDS = 10 * 60;
/** No sign of the game for this long is away: it pings every 30 seconds while it is on screen. */
export const AWAY_SECONDS = 75;
/** How long Redis may take to say when somebody was last in the game. Without an answer nothing is sent, and it is asked again in a minute. */
export const PRESENCE_WAIT_MS = 1_000;
export const PRESENCE_RETRY_SECONDS = 60;
/** How often the last sign of a player who stays in the game is stored; the last one is when they leave. */
export const SEEN_STORE_SECONDS = 60;

/** How soon a player who is in the game is looked at again. */
export const ONLINE_LOOK_SECONDS = 5 * 60;
/** The least time between two looks at one player's yards, and for one with many outposts. */
export const LOOK_GAP_SECONDS = 60;
export const LOOK_GAP_MANY_SECONDS = 10 * 60;
export const MANY_OUTPOSTS = 200;

/** How often the calendar is read for a player away with nothing else to come. */
export const CALENDAR_LOOK_SECONDS = 6 * 60 * 60;

/** Protection is told this long before it ends; an event's end a day before. */
export const PROTECTION_AHEAD_SECONDS = 60 * 60;
export const EVENT_END_AHEAD_SECONDS = 24 * 60 * 60;

/** Sending: calls a second to Discord at most (its own limit is 50 for the whole bot), and how many at once. */
export const CALLS_A_SECOND = 20;
export const SEND_AT_ONCE = 6;
/** Players taken at once, so few that the last one's turn comes well within {@link LEASE_SECONDS}. */
export const CLAIM_AT_ONCE = 24;
export const CALL_TIMEOUT_MS = 10_000;
/** The least time between two new private chats. */
export const OPEN_GAP_MS = 2_000;
export const OPEN_TOO_FAST_SECONDS = 10 * 60;
/** How long a player whose turn it is stays one server's. */
export const LEASE_SECONDS = 60;
/** Waits before the next try when a message was surely not sent; the last one again and again, until its news is too old. */
export const RETRY_SECONDS: readonly number[] = [15, 60, 240, 600];
/** How long a repeat of a message that may have arrived is safe (Discord checks the nonce for "the past few minutes"). */
export const NONCE_SECONDS = 2 * 60;
/** Answers of 401, 403 or 429 in ten minutes that stop the sender, and for how long. */
export const INVALID_LIMIT = 50;
export const INVALID_WINDOW_SECONDS = 10 * 60;
export const INVALID_REST_SECONDS = 30 * 60;
export const BAD_TOKEN_REST_SECONDS = 60 * 60;
