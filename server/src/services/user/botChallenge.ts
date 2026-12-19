import { randomBytes, randomInt } from "node:crypto";
import alea from "alea";

import { redis } from "../../server.js";
import { logger } from "../../utils/logger.js";
import { monsterEntry } from "../../game-data/monsterCatalogue.js";
import { logBotCheck } from "./botCheckLog.js";
import { type BotTrigger, observeRealAction, resetPatterns } from "./botPatterns.js";
import { PICTURE_HEIGHT, PICTURE_WIDTH, renderPicture, renderPortrait, type Spot } from "./botPicture.js";
import { challengeKey, setChallengePending } from "./online.js";
import { noteLongDay } from "./longDay.js";
import { type CheckReplay, doneAtOf, readReplay } from "./checkReplay.js";
import { storeCheckReplay, type ReplayRowIn } from "./checkReplayStore.js";
import { scoreCursor } from "./cursorScore.js";

/**
 * The in-game check (#273): "Tap every one of these", asked when
 * `botPatterns.ts` sees a bot-like pattern.
 *
 * While it is unanswered the player reads as offline, and so can be attacked
 * (`online.ts`, the `presence-challenge:<userid>` flag), and their real game
 * actions are paused: attacks, building, upgrades, training, collecting and
 * the rest of `realActions.ts` are refused until it is solved (owner,
 * 12 Dec 2026, decision 4; `checkGate.ts`). Looking around, chat and
 * Settings keep working. A right answer clears the flag and is a real game
 * action, so the player is protected again at once.
 *
 * The server makes each check and keeps its answer (decision 14). The picture
 * is drawn here (`botPicture.ts`): {@link CHALLENGE_COUNT_MIN}-{@link CHALLENGE_COUNT_MAX}
 * of one monster among others and look-alikes on yard ground. The client gets
 * an opaque id, the question, a portrait of the monster drawn afresh for this
 * check, and the picture, both as image bytes: no monster name, id, position
 * or count. The answer is the player's taps, in picture pixels
 * ({@link PICTURE_WIDTH} x {@link PICTURE_HEIGHT}); {@link scoreTaps} holds them
 * to the targets' spots, which never leave the server. A wrong answer gets a
 * new picture; {@link WRONG_ANSWER_LIMIT} wrong in a row start a wait of
 * {@link COOLDOWN_SECONDS} before the next, during which real actions stay
 * paused, and mark the player "failed check" in the review log (`failed`)
 * and so in the Suspicious play report (decision 15). Every trigger and every
 * answer goes in the review log (`botCheckLog.ts`).
 *
 * The picture and portrait are drawn once, when the check is made, and kept
 * beside it for as long as the check lasts: reading the check again never
 * draws them again. The check itself keeps the picture's seed and spots, so a
 * picture that has gone from the store is drawn again the same.
 */

/** A check waits this long for its answer; after that the next read makes another. */
export const CHALLENGE_TTL_SECONDS = 15 * 60;
/** How many of the monster a picture holds: varies, so the count tells nothing. */
export const CHALLENGE_COUNT_MIN = 1;
export const CHALLENGE_COUNT_MAX = 6;
/** The most taps one answer may carry. */
export const TAPS_MAX = 20;
/**
 * Taps that hit no target (grass, a decoy, a second tap on one target) that an
 * answer may still pass with: none (owner, 12 Dec 2026). Every target takes
 * exactly one tap and nothing else is tapped.
 */
export const EXTRA_TAPS_ALLOWED = 0;
/**
 * The monsters a check asks for: the eight of Monster Locker levels 1 and 2,
 * the ones a player meets first. The other monsters in the picture come from
 * C1-C15.
 */
export const CHALLENGE_TARGETS: readonly string[] = ["C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8"];
export const CHALLENGE_PROMPT = "Tap every one of these in the picture, even if turned or walking, then press Done.";
/** Wrong answers in a row (a right one starts the count again) that start the wait. */
export const WRONG_ANSWER_LIMIT = 3;
/** The run of wrong answers is forgotten this long after the last one. */
export const WRONG_ANSWER_WINDOW_SECONDS = 24 * 60 * 60;
export const COOLDOWN_SECONDS = 10 * 60;
/** The answer route, as `app.routes.ts` writes it. */
export const CHECK_ANSWER_ROUTE = "/api/:apiVersion/bm/presence/check/answer";

/** What the client sees of a check. */
export interface PublicChallenge {
  readonly id: string;
  /** {@link CHALLENGE_PROMPT}. */
  readonly prompt: string;
  /** The monster to find, drawn for this check: a `data:image/png` URL. */
  readonly reference: string;
  /** The picture to tap in, a `data:image/png` URL. */
  readonly picture: string;
  /** The picture's size in pixels, which taps are measured in. */
  readonly width: number;
  readonly height: number;
}

/** What the server keeps. */
interface StoredChallenge {
  readonly id: string;
  readonly target: string;
  readonly count: number;
  /** Draws the picture (`botPicture.ts`). */
  readonly seed: string;
  /** Where the targets are; never sent. */
  readonly spots: readonly Spot[];
  /** When it was made, unix ms (beta 12; absent on a check made before). */
  readonly madeAtMs?: number;
}

/** Where the player's check stands. */
export type CheckState =
  | { readonly pending: false }
  | { readonly pending: true; readonly challenge: PublicChallenge }
  /** Too many wrong answers: the next check comes at `cooldownUntil`, unix seconds. */
  | { readonly pending: true; readonly cooldownUntil: number };

/** One tap, in picture pixels: `[x, y]`. */
export type Tap = readonly [number, number];

const storedKey = (userid: number): string => `bot-check:challenge:${userid}`;
const wrongKey = (userid: number): string => `bot-check:wrong:${userid}`;
const cooldownKey = (userid: number): string => `bot-check:cooldown:${userid}`;
/** The check's picture and portrait, `data:image/png` URLs as JSON, by the check's id. */
export const pictureKey = (challengeId: string): string => `bot-check:picture:${challengeId}`;

const token = (bytes: number): string => randomBytes(bytes).toString("hex");

const nameOf = (monster: string): string => monsterEntry(monster)?.name ?? monster;

/** "5 Pokeys", for the review log. */
const counted = (count: number, monster: string): string => `${count} ${nameOf(monster)}${count === 1 ? "" : "s"}`;

/** The images a check shows. */
interface Drawn {
  readonly picture: string;
  readonly reference: string;
}

const pngUrl = (png: Buffer): string => `data:image/png;base64,${png.toString("base64")}`;

/** A new check: a target, how many, a fresh id and seed, and the drawn picture with its spots. */
export const makeChallenge = (): { stored: StoredChallenge; drawn: Drawn } => {
  const id = token(8);
  const target = CHALLENGE_TARGETS[randomInt(CHALLENGE_TARGETS.length)]!;
  const count = randomInt(CHALLENGE_COUNT_MIN, CHALLENGE_COUNT_MAX + 1);
  const seed = token(16);
  const { png, spots } = renderPicture(target, count, alea(seed));
  return {
    stored: { id, target, count, seed, spots, madeAtMs: Date.now() },
    drawn: { picture: pngUrl(png), reference: pngUrl(renderPortrait(target, alea(token(16)))) },
  };
};

/** Draws a stored check's images again: the same picture (its seed), a new portrait. */
const drawAgain = ({ target, count, seed }: StoredChallenge): Drawn => ({
  picture: pngUrl(renderPicture(target, count, alea(seed)).png),
  reference: pngUrl(renderPortrait(target, alea(token(16)))),
});

/** The check as the client may see it: pictures and words, never the target, count, spots or seed. */
export const publicChallenge = (stored: StoredChallenge, drawn: Drawn): PublicChallenge => ({
  id: stored.id,
  prompt: CHALLENGE_PROMPT,
  reference: drawn.reference,
  picture: drawn.picture,
  width: PICTURE_WIDTH,
  height: PICTURE_HEIGHT,
});

/** Keeps a check's images for as long as the check lasts. */
const keepDrawn = async (challengeId: string, drawn: Drawn): Promise<void> => {
  await redis.setex(pictureKey(challengeId), CHALLENGE_TTL_SECONDS, JSON.stringify(drawn));
};

/** The check as sent, with the images kept when it was made: drawn again only if they have gone. */
const sentChallenge = async (stored: StoredChallenge): Promise<PublicChallenge> => {
  const kept = await redis.get(pictureKey(stored.id));
  if (kept !== null) return publicChallenge(stored, JSON.parse(kept) as Drawn);
  const drawn = drawAgain(stored);
  await keepDrawn(stored.id, drawn);
  return publicChallenge(stored, drawn);
};

/** How taps fared against a picture's targets. */
export interface TapScore {
  /** Targets with a tap on them. */
  readonly hit: number;
  /** Targets with none. */
  readonly missed: number;
  /** Taps on no target, or on a target already tapped. */
  readonly extra: number;
  /** Every target tapped once, and no other tap ({@link EXTRA_TAPS_ALLOWED}). */
  readonly passed: boolean;
}

/**
 * Scores taps against the targets' spots. A tap is on a target when it is
 * within the spot's reach of its middle; each target takes one tap, the
 * nearest pairs first, so two targets side by side each keep their own.
 */
export const scoreTaps = (spots: readonly Spot[], taps: readonly Tap[]): TapScore => {
  const pairs: { tap: number; spot: number; d: number }[] = [];
  taps.forEach(([x, y], tap) => {
    spots.forEach((spot, index) => {
      const d = Math.hypot(x - spot.x, y - spot.y);
      if (d <= spot.r) pairs.push({ tap, spot: index, d });
    });
  });
  pairs.sort((a, b) => a.d - b.d);
  const tapUsed = new Set<number>();
  const spotUsed = new Set<number>();
  for (const { tap, spot } of pairs) {
    if (tapUsed.has(tap) || spotUsed.has(spot)) continue;
    tapUsed.add(tap);
    spotUsed.add(spot);
  }
  const hit = spotUsed.size;
  const missed = spots.length - hit;
  const extra = taps.length - hit;
  return { hit, missed, extra, passed: missed === 0 && extra <= EXTRA_TAPS_ALLOWED };
};

export const isPending = async (userid: number): Promise<boolean> => (await redis.get(challengeKey(userid))) !== null;

const cooldownUntil = async (userid: number, now: number): Promise<number | null> => {
  const until = Number(await redis.get(cooldownKey(userid)));
  return Number.isFinite(until) && until > now ? until : null;
};

/**
 * Asks the player for a check: sets the flag that reads them as offline and
 * logs why. The check itself is made when the client asks for it.
 */
export const raiseCheck = async (userid: number, trigger: BotTrigger, now: number): Promise<void> => {
  await setChallengePending(userid, true);
  await logBotCheck({ at: now, userid, event: "trigger", rule: trigger.rule, detail: trigger.detail });
};

/**
 * DEV only (`botCheckForce`, a local server): clears the player's wait after
 * wrong answers, their run of wrong answers and the check waiting, so the
 * next read makes a fresh picture. Never called in production.
 */
export const devClearCheck = async (userid: number): Promise<void> => {
  const raw = await redis.get(storedKey(userid));
  const stored = raw === null ? null : (JSON.parse(raw) as StoredChallenge);
  await redis.del(
    storedKey(userid),
    wrongKey(userid),
    cooldownKey(userid),
    ...(stored === null ? [] : [pictureKey(stored.id)])
  );
};

/** The player's check now: none, the one waiting (made if there is none), or the wait after wrong answers. */
export const readCheck = async (userid: number, now: number): Promise<CheckState> => {
  if (!(await isPending(userid))) return { pending: false };
  const until = await cooldownUntil(userid, now);
  if (until !== null) return { pending: true, cooldownUntil: until };
  const raw = await redis.get(storedKey(userid));
  if (raw !== null) return { pending: true, challenge: await sentChallenge(JSON.parse(raw) as StoredChallenge) };
  const { stored, drawn } = makeChallenge();
  await Promise.all([
    redis.setex(storedKey(userid), CHALLENGE_TTL_SECONDS, JSON.stringify(stored)),
    keepDrawn(stored.id, drawn),
  ]);
  return { pending: true, challenge: publicChallenge(stored, drawn) };
};

/**
 * Taps as sent, made safe: at most {@link TAPS_MAX}, each a pair of finite
 * numbers. A JSON body's array arrives as its JSON text (`middleware/jsonBody.ts`
 * turns every structured field into a string, as a form would send it), so a
 * string is parsed first. Null when it is not taps at all.
 */
export const readTaps = (sent: unknown): Tap[] | null => {
  let raw = sent;
  if (typeof raw === "string") {
    if (raw.length > 2_000) return null;
    try {
      raw = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(raw) || raw.length > TAPS_MAX) return null;
  const taps: Tap[] = [];
  for (const tap of raw) {
    if (!Array.isArray(tap) || tap.length !== 2) return null;
    const [x, y] = tap as unknown[];
    if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    taps.push([x, y]);
  }
  return taps;
};

/** What came with an answer besides the taps (beta 12, `checkReplay.ts`). */
export interface AnswerRecording {
  /** The replay as sent (JSON text or object); undefined when none came. */
  readonly replay: unknown;
  /** phone, tablet, pc, script, other (`detectors.ts` `deviceKind`). */
  readonly device: string;
}

/** The row kept for one answer: the check, the taps, the result, the replay made safe and its score. */
export const answerRow = (
  userid: number,
  stored: StoredChallenge,
  taps: readonly Tap[],
  passed: boolean,
  nowMs: number,
  recording: AnswerRecording
): { row: ReplayRowIn; refused: string | null } => {
  const { replay, refused } = readReplay(recording.replay);
  const scored = replay === null ? null : scoreCursor(replay, stored.spots ?? [], taps);
  const doneAt = replay === null ? null : doneAtOf(replay);
  return {
    refused,
    row: {
      userid,
      challengeId: stored.id,
      answeredAtMs: nowMs,
      madeAtMs: stored.madeAtMs ?? null,
      solveMs: doneAt,
      passed,
      target: stored.target,
      count: stored.count,
      seed: stored.seed,
      spots: stored.spots ?? [],
      taps,
      input: replay === null ? "none" : replay.in,
      device: recording.device,
      replay: replay as CheckReplay | null,
      score: scored?.score ?? null,
      reasons: scored?.reasons ?? [],
    },
  };
};

/** Keeps the answer's row; never waited on, never throws: a lost row only thins the evidence. */
const keepAnswer = (
  userid: number,
  stored: StoredChallenge,
  taps: readonly Tap[],
  passed: boolean,
  nowMs: number,
  recording: AnswerRecording
): void => {
  try {
    const { row, refused } = answerRow(userid, stored, taps, passed, nowMs, recording);
    if (refused !== null && refused !== "missing") logger.warn(`Bot check replay from userid ${userid} not kept: ${refused}`);
    // Loaded when used: a test of the check itself never reaches the server's database.
    import("../../server.js")
      .then(({ postgres }) => storeCheckReplay(postgres.em.fork(), row))
      .catch((err) => logger.warn(`Bot check replay not stored for userid ${userid}: ${err}`));
  } catch (err) {
    logger.warn(`Bot check replay not kept for userid ${userid}: ${err}`);
  }
};

/**
 * One answer: the player's taps. A check is used once: it is taken from the
 * store before it is marked, so two answers sent together cannot both try it.
 * An answer to a check that is gone (answered, run out, from another tab) is
 * not counted and leaves the current one alone; it gets the check that stands
 * now.
 *
 * @returns Whether it was solved, and where the check stands after.
 */
export const answerCheck = async (
  userid: number,
  challengeId: string,
  /** The taps, in picture pixels; null when what was sent was no taps (a wrong answer). */
  taps: readonly Tap[] | null,
  now: number,
  nowMs: number = Date.now(),
  /** What the game recorded while the player solved it, as sent, and the device kind; kept with the result. */
  recording: AnswerRecording | null = null
): Promise<{ readonly solved: boolean; readonly state: CheckState }> => {
  if (!(await isPending(userid))) return { solved: false, state: { pending: false } };
  const until = await cooldownUntil(userid, now);
  if (until !== null) return { solved: false, state: { pending: true, cooldownUntil: until } };

  const raw = await redis.get(storedKey(userid));
  const stored = raw === null ? null : (JSON.parse(raw) as StoredChallenge);
  if (stored === null || stored.id !== challengeId || (await redis.getdel(storedKey(userid))) !== raw) {
    return { solved: false, state: await readCheck(userid, now) };
  }
  await redis.del(pictureKey(stored.id));

  const score = taps === null ? null : scoreTaps(stored.spots ?? [], taps);
  const what = `${counted(stored.count, stored.target)}`;
  if (recording !== null) keepAnswer(userid, stored, taps ?? [], score?.passed === true, nowMs, recording);
  if (score?.passed) {
    await Promise.all([
      setChallengePending(userid, false),
      redis.del(wrongKey(userid), cooldownKey(userid)),
      resetPatterns(userid, nowMs),
    ]);
    await logBotCheck({
      at: now,
      userid,
      event: "solved",
      detail: `tapped all ${what}${score.extra ? `, ${score.extra} extra tap` : ""}`,
    });
    return { solved: true, state: { pending: false } };
  }

  const wrong = await redis.incr(wrongKey(userid));
  await redis.expire(wrongKey(userid), WRONG_ANSWER_WINDOW_SECONDS);
  const how =
    score === null
      ? "sent no taps"
      : `tapped ${score.hit} of ${what}, ${score.extra} extra tap${score.extra === 1 ? "" : "s"}`;
  await logBotCheck({
    at: now,
    userid,
    event: "wrong",
    detail: `${how}, wrong answer ${wrong} of ${WRONG_ANSWER_LIMIT} in a row`,
  });
  if (wrong >= WRONG_ANSWER_LIMIT) {
    const waitUntil = now + COOLDOWN_SECONDS;
    await Promise.all([
      redis.setex(cooldownKey(userid), COOLDOWN_SECONDS, String(waitUntil)),
      redis.del(wrongKey(userid)),
    ]);
    await logBotCheck({
      at: now,
      userid,
      event: "failed",
      detail: `failed check: ${wrong} wrong answers in a row; the next check in ${COOLDOWN_SECONDS / 60} min, real actions paused till solved`,
    });
    return { solved: false, state: { pending: true, cooldownUntil: waitUntil } };
  }
  return { solved: false, state: await readCheck(userid, now) };
};

/**
 * The real-action middleware's hook: notes the action and raises a check on
 * a pattern or a long day (`longDay.ts`). Nothing is noted while a check is
 * waiting, or for the answer itself.
 *
 * @param route - The method and pattern, e.g. `POST /api/:apiVersion/bm/yard/bank`.
 * @returns Whether a check is waiting now.
 */
export const watchRealAction = async (userid: number, route: string, nowMs: number): Promise<boolean> => {
  if (route === `POST ${CHECK_ANSWER_ROUTE}`) return isPending(userid);
  if (await isPending(userid)) return true;
  const pattern = await observeRealAction(userid, route, nowMs);
  // Every action's hour counts toward the long day, whether or not a pattern fired.
  const longDay = await noteLongDay(userid, nowMs);
  const trigger = pattern ?? longDay;
  if (trigger === null) return false;
  await raiseCheck(userid, trigger, Math.floor(nowMs / 1000));
  return true;
};
