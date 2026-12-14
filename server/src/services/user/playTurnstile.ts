import { redis } from "../../server.js";
import { logger } from "../../utils/logger.js";
import { TURNSTILE_TOKEN_MAX_LENGTH, TURNSTILE_VERIFY_URL } from "../auth/turnstile.js";

/**
 * The invisible Cloudflare Turnstile check while the game is open (owner,
 * 12 Dec 2026, decisions 16-17): RECORD ONLY.
 *
 * The web client runs an invisible Turnstile widget (its own widget, not the
 * sign-up form's) once the game has loaded and then every 30 minutes while it
 * stays open, and sends each fresh token to `POST /bm/presence/turnstile`
 * (`controllers/maproom/turnstileCheck.ts`). This module asks Cloudflare's
 * `siteverify` about it with the secret key, checks `success`, the hostname
 * and the action, and counts the result per player. Nothing here blocks or
 * pauses anything: a fail, a missing token or an error is only counted, for
 * the Suspicious play report. After about a week the owner picks what a fail
 * does, from these numbers.
 *
 * The client is not trusted: a report with no token is `missing`, never a
 * pass, whatever reason the client gives.
 *
 * Configuration (both optional; with no secret every report is counted as
 * `notConfigured` and nothing is sent to Cloudflare):
 * - `TURNSTILE_INVISIBLE_SECRET_KEY`: the invisible widget's secret key. The
 *   web build's matching site key is `VITE_TURNSTILE_INVISIBLE_SITE_KEY`.
 * - `TURNSTILE_INVISIBLE_HOSTNAMES`: comma list of the hostnames the game is
 *   served from. Unset: the hosts of `WEB_URL` and `CORS_ORIGINS`. None at all:
 *   the hostname is not checked.
 *
 * Cloudflare's test secret keys (`1x0000000000000000000000000000000AA`
 * passes, `2x0000000000000000000000000000000AA` fails,
 * https://developers.cloudflare.com/turnstile/troubleshooting/testing/) answer
 * with hostname `example.com` and no action, so with a test secret those two
 * are not checked.
 *
 * Kept in Redis: per player per UTC day ({@link dayKey}, {@link DAY_TTL_SECONDS})
 * for the daily report, and a running total per player ({@link playerKey},
 * {@link PLAYER_TTL_SECONDS} after the last result).
 */

/** The action the client's widget runs with; a token for any other is a fail. */
export const PLAY_TURNSTILE_ACTION = "play";
/** The client asks for a fresh token this often while the game is open. */
export const PLAY_TURNSTILE_EVERY_MS = 30 * 60 * 1000;
/** A day's counts are kept this long, so a scan made late or again still reads them. */
export const DAY_TTL_SECONDS = 35 * 24 * 60 * 60;
/** A player's running totals go this long after their last result. */
export const PLAYER_TTL_SECONDS = 30 * 24 * 60 * 60;
/** The longest error-code line kept. */
const CODES_MAX_LENGTH = 200;
const VERIFY_TIMEOUT_MS = 10_000;

/**
 * - `pass`: Cloudflare accepted the token, for our hostname and action.
 * - `fail`: Cloudflare refused it (bad, expired, spent), or it was for another hostname or action.
 * - `error`: Cloudflare could not be asked, or refused our own request (a bad secret).
 * - `missing`: the client sent no token (its widget failed, timed out, or never ran).
 * - `notConfigured`: this server has no secret key: nothing was checked.
 */
export type PlayTurnstileResult = "pass" | "fail" | "error" | "missing" | "notConfigured";
export const PLAY_TURNSTILE_RESULTS: readonly PlayTurnstileResult[] = ["pass", "fail", "error", "missing", "notConfigured"];

export interface PlayTurnstileVerdict {
  readonly result: PlayTurnstileResult;
  /** Cloudflare's error codes, or our own reason (`hostname-mismatch`, `http-503`). */
  readonly codes: readonly string[];
}

/** One player's counts, for a day or in all. */
export interface PlayTurnstileCounts {
  readonly pass: number;
  readonly fail: number;
  readonly error: number;
  readonly missing: number;
  readonly notConfigured: number;
  /** Unix seconds of the last fail, or null. */
  readonly lastFailAt: number | null;
  /** The codes of the last result that was not a pass, or "". */
  readonly lastCodes: string;
}

type Env = Record<string, string | undefined>;

/** The secret key, or null when the check is not configured. */
export const playTurnstileSecret = (env: Env = process.env): string | null =>
  env.TURNSTILE_INVISIBLE_SECRET_KEY?.trim() || null;

/** Cloudflare's documented test secret keys, which answer for any test token. */
export const isTestSecret = (secret: string): boolean => /^[123]x0{30,}AA$/.test(secret);

const hostOf = (url: string): string | null => {
  try {
    return new URL(url.trim()).hostname.toLowerCase() || null;
  } catch {
    return null;
  }
};

/** The hostnames a token may come from; empty when none are known (then not checked). */
export const expectedHostnames = (env: Env = process.env): string[] => {
  const listed = env.TURNSTILE_INVISIBLE_HOSTNAMES?.trim();
  if (listed) return listed.split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
  const hosts = [env.WEB_URL ?? "", ...(env.CORS_ORIGINS ?? "").split(",")].map(hostOf).filter((h): h is string => !!h);
  return [...new Set(hosts)];
};

interface SiteverifyAnswer {
  success?: unknown;
  hostname?: unknown;
  action?: unknown;
  "error-codes"?: unknown;
}

/** Codes that mean our own request was wrong (or Cloudflare's fault), not the player's token. */
const OUR_FAULT = ["missing-input-secret", "invalid-input-secret", "internal-error", "bad-request"];

/**
 * Asks Cloudflare about one token.
 *
 * @param token - What the client sent; anything but a non-empty string is `missing`.
 * @param remoteIp - The player's address, which Cloudflare may check against the token's.
 */
export const verifyPlayToken = async (
  token: unknown,
  remoteIp: string | undefined,
  {
    secret = playTurnstileSecret(),
    fetcher = fetch,
    hostnames = expectedHostnames(),
  }: { secret?: string | null; fetcher?: typeof fetch; hostnames?: readonly string[] } = {}
): Promise<PlayTurnstileVerdict> => {
  if (!secret) return { result: "notConfigured", codes: [] };
  if (typeof token !== "string" || token === "") return { result: "missing", codes: [] };
  if (token.length > TURNSTILE_TOKEN_MAX_LENGTH) return { result: "fail", codes: ["malformed-token"] };

  const body = new URLSearchParams({ secret, response: token });
  if (remoteIp) body.set("remoteip", remoteIp);
  let answer: SiteverifyAnswer;
  try {
    const response = await fetcher(TURNSTILE_VERIFY_URL, { method: "POST", body, signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS) });
    if (!response.ok) return { result: "error", codes: [`http-${response.status}`] };
    answer = (await response.json()) as SiteverifyAnswer;
  } catch (err) {
    logger.warn(`Play Turnstile: siteverify not reached: ${(err as Error).message}`);
    return { result: "error", codes: ["unreachable"] };
  }

  const codes = Array.isArray(answer["error-codes"]) ? answer["error-codes"].map(String) : [];
  if (answer.success !== true) {
    if (codes.some((code) => OUR_FAULT.includes(code))) {
      logger.error(`Play Turnstile: siteverify refused our request: ${codes.join(", ")}`);
      return { result: "error", codes };
    }
    return { result: "fail", codes: codes.length ? codes : ["not-success"] };
  }
  if (isTestSecret(secret)) return { result: "pass", codes: [] };
  const hostname = typeof answer.hostname === "string" ? answer.hostname.toLowerCase() : "";
  if (hostnames.length && !hostnames.includes(hostname)) return { result: "fail", codes: [`hostname-mismatch:${hostname || "none"}`] };
  if (answer.action !== PLAY_TURNSTILE_ACTION) return { result: "fail", codes: [`action-mismatch:${String(answer.action ?? "none")}`] };
  return { result: "pass", codes: [] };
};

/** The day's counts: `turnstile:day:2026-12-12`, fields `<userid>:<result>`, `<userid>:lastFailAt`, `<userid>:codes`. */
export const dayKey = (day: string): string => `turnstile:day:${day}`;
/** A player's running totals: `turnstile:player:<userid>`, fields `<result>`, `lastFailAt`, `codes`, `lastAt`. */
export const playerKey = (userid: number): string => `turnstile:player:${userid}`;

const utcDay = (nowMs: number): string => new Date(nowMs).toISOString().slice(0, 10);

/** Counts one result for a player, in the day's counts and their running total. A Redis failure is logged, never thrown. */
export const recordPlayTurnstile = async (
  userid: number,
  verdict: PlayTurnstileVerdict,
  nowMs: number = Date.now(),
  /** What the client said went wrong when it sent no token: kept with the codes, never trusted. */
  clientReason?: string
): Promise<void> => {
  const now = Math.floor(nowMs / 1000);
  const day = dayKey(utcDay(nowMs));
  const player = playerKey(userid);
  const codes = [...verdict.codes, ...(verdict.result === "missing" && clientReason ? [`client:${clientReason}`] : [])]
    .join(",")
    .slice(0, CODES_MAX_LENGTH);
  try {
    const dayFields = [`${userid}:lastSeen`, String(now)];
    const playerFields = ["lastAt", String(now)];
    if (verdict.result === "fail") {
      dayFields.push(`${userid}:lastFailAt`, String(now));
      playerFields.push("lastFailAt", String(now));
    }
    if (verdict.result !== "pass") {
      dayFields.push(`${userid}:codes`, codes);
      playerFields.push("codes", codes);
    }
    await Promise.all([
      redis.send("HINCRBY", [day, `${userid}:${verdict.result}`, "1"]),
      redis.send("HINCRBY", [player, verdict.result, "1"]),
      redis.send("HSET", [day, ...dayFields]),
      redis.send("HSET", [player, ...playerFields]),
    ]);
    await Promise.all([
      redis.send("EXPIRE", [day, String(DAY_TTL_SECONDS)]),
      redis.send("EXPIRE", [player, String(PLAYER_TTL_SECONDS)]),
    ]);
  } catch (err) {
    logger.warn(`Play Turnstile: result not kept for userid ${userid}: ${err}`);
  }
};

const countsFrom = (get: (field: string) => string | undefined): PlayTurnstileCounts => {
  const num = (field: string) => Number(get(field) ?? 0) || 0;
  const failAt = Number(get("lastFailAt"));
  return {
    pass: num("pass"),
    fail: num("fail"),
    error: num("error"),
    missing: num("missing"),
    notConfigured: num("notConfigured"),
    lastFailAt: Number.isFinite(failAt) && failAt > 0 ? failAt : null,
    lastCodes: get("codes") ?? "",
  };
};

/** Every player's counts for one UTC day (`YYYY-MM-DD`). */
/** HGETALL's answer as an object, whichever shape the client gives it in. */
const hashOf = (raw: unknown): Record<string, string> => {
  if (Array.isArray(raw)) {
    const out: Record<string, string> = {};
    for (let i = 0; i + 1 < raw.length; i += 2) out[String(raw[i])] = String(raw[i + 1]);
    return out;
  }
  return raw && typeof raw === "object" ? (raw as Record<string, string>) : {};
};

export const readPlayTurnstileDay = async (day: string): Promise<Record<string, PlayTurnstileCounts>> => {
  const raw = hashOf(await redis.send("HGETALL", [dayKey(day)]));
  const per = new Map<string, Record<string, string>>();
  for (const [field, value] of Object.entries(raw)) {
    const at = field.indexOf(":");
    if (at <= 0) continue;
    const userid = field.slice(0, at);
    if (!/^\d+$/.test(userid)) continue;
    const fields = per.get(userid) ?? {};
    fields[field.slice(at + 1)] = value;
    per.set(userid, fields);
  }
  return Object.fromEntries([...per].map(([userid, fields]) => [userid, countsFrom((f) => fields[f])]));
};

/**
 * How many Turnstile results of any kind each of `userids` sent on `day`
 * (the ban wave's "no Turnstile result" row, `suspicious/banWave.ts`): one
 * HMGET of their fields only, never the whole day. Players with none are left out.
 */
export const playTurnstileResultsFor = async (day: string, userids: readonly number[]): Promise<Map<number, number>> => {
  const out = new Map<number, number>();
  if (userids.length === 0) return out;
  const fields = userids.flatMap((userid) => PLAY_TURNSTILE_RESULTS.map((result) => `${userid}:${result}`));
  const raw = (await redis.send("HMGET", [dayKey(day), ...fields])) as (string | null)[] | null;
  userids.forEach((userid, i) => {
    let total = 0;
    for (let k = 0; k < PLAY_TURNSTILE_RESULTS.length; k++) total += Number(raw?.[i * PLAY_TURNSTILE_RESULTS.length + k] ?? 0) || 0;
    if (total > 0) out.set(userid, total);
  });
  return out;
};

/** One player's running totals (the last {@link PLAYER_TTL_SECONDS}). */
export const readPlayTurnstilePlayer = async (userid: number): Promise<PlayTurnstileCounts> => {
  const raw = hashOf(await redis.send("HGETALL", [playerKey(userid)]));
  return countsFrom((f) => raw[f]);
};
