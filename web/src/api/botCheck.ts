import { ApiError, post, postJson } from "./http";
import type { ApiEnvelope } from "./types";
import type { CheckReplay } from "@/game/presence/checkRecorder";

/**
 * The in-game check (#273): "Tap every one of these in the picture", asked
 * by the server when it sees bot-like play
 * (`server/src/services/user/botChallenge.ts`). While it waits the player
 * counts as away and can be attacked, and real actions are paused.
 *
 *   POST /api/:apiVersion/bm/presence/check          the check waiting, made if none yet
 *   POST /api/:apiVersion/bm/presence/check/answer   challenge, taps: [x, y] in picture pixels
 *   POST /api/:apiVersion/bm/presence/check/dev      DEV only, a local server: ask for one now
 *
 * The server draws the picture and keeps the answer: the client gets the
 * picture and a portrait of the monster as image bytes, the picture's size
 * and an opaque id; no monster name, id, position or count (owner,
 * 12 Dec 2026, decision 14).
 */
export const CHECK_PATH = "/api/:apiVersion/bm/presence/check";
export const CHECK_ANSWER_PATH = "/api/:apiVersion/bm/presence/check/answer";
export const CHECK_DEV_PATH = "/api/:apiVersion/bm/presence/check/dev";

/** The most taps one answer carries (the server's `TAPS_MAX`). */
export const BOT_CHECK_TAPS_MAX = 20;

/** One tap, in the picture's own pixels: `[x, y]`. */
export type BotCheckTap = readonly [number, number];

export interface BotCheckChallenge {
  readonly id: string;
  /** "Tap every one of these in the picture, even if turned or walking, then press Done." */
  readonly prompt: string;
  /** The monster to find, a `data:` image URL drawn for this check. */
  readonly reference: string;
  /** The picture to tap in, a `data:` image URL. */
  readonly picture: string;
  /** The picture's size in pixels, which taps are sent in (480 x 300). */
  readonly width: number;
  readonly height: number;
}

/** What the three routes answer. */
export interface BotCheckAnswer extends ApiEnvelope {
  /** The server's clock, unix seconds. */
  readonly now?: number;
  readonly checkPending?: boolean;
  /** The check to show, while one waits. */
  readonly challenge?: BotCheckChallenge;
  /** After too many wrong answers: when the next check comes, unix seconds. */
  readonly cooldownUntil?: number;
  /** The answer route only: the tap was right. */
  readonly solved?: boolean;
}

/**
 * What a player reads when a real game action (building, training,
 * collecting, attacking...) is refused because a check waits (owner,
 * 12 Dec 2026): the server pauses them until it is solved.
 */
export const CHECK_FIRST_TEXT = "Solve the picture check first.";

/** Whether the server refused an action because a check waits (409, `reason: "checkFirst"`). */
export const isCheckFirstRefusal = (error: unknown): error is ApiError =>
  error instanceof ApiError && (error.details?.data as { reason?: unknown } | undefined)?.reason === "checkFirst";

export const fetchBotCheck = (): Promise<BotCheckAnswer> => post<BotCheckAnswer>(CHECK_PATH);

/**
 * `taps` in picture pixels, rounded; `replay`, how the check was solved
 * (beta 12, `game/presence/checkRecorder.ts`), for the dashboard's replay.
 */
export const answerBotCheck = (challenge: string, taps: readonly BotCheckTap[], replay?: CheckReplay): Promise<BotCheckAnswer> =>
  postJson<BotCheckAnswer>(CHECK_ANSWER_PATH, {
    challenge,
    taps: taps.map(([x, y]) => [Math.round(x), Math.round(y)]),
    ...(replay && { replay }),
  });

/** DEV only; a server that is not local answers 404. */
export const forceBotCheck = (): Promise<BotCheckAnswer> => post<BotCheckAnswer>(CHECK_DEV_PATH);
