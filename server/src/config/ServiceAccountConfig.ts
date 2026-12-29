/**
 * The service account (`services/serviceAccount/`, docs/design/service-account.md).
 *
 * - `SERVICE_ACCOUNT_KEY_SHA256`: the SHA-256 (64 hex characters) of the
 *   limited key the release script uses. The key itself is never on the
 *   server. Unset or malformed: every service address answers 404.
 * - `ANTHROPIC_API_KEY`: the owner's Claude API key. Unset: the bug report
 *   check never runs, and neither does the Discord bot.
 *
 * Either may be missing: the server starts normally and that part is off.
 * Read on each call rather than once at import, so tests can change them.
 */

type Env = Record<string, string | undefined>;

export const serviceKeyHash = (env: Env = process.env): Buffer | null => {
  const raw = env.SERVICE_ACCOUNT_KEY_SHA256?.trim() ?? "";
  return /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : null;
};

export const claudeApiKey = (env: Env = process.env): string | null => env.ANTHROPIC_API_KEY?.trim() || null;

/** The model the owner chose (22 Dec 2026). */
export const TRIAGE_MODEL = "claude-opus-5-6";

/**
 * What {@link TRIAGE_MODEL} costs, in millionths of a dollar per token: $4
 * per million in, $20 per million out (platform.claude.com pricing, 22 Dec
 * 2026). Change these with the model.
 */
export const INPUT_MICROS_PER_TOKEN = 4;
export const OUTPUT_MICROS_PER_TOKEN = 20;
/** Text Claude keeps for five minutes ($5 per million), or an hour ($8), and text it had kept ($0.20). */
export const CACHE_WRITE_MICROS_PER_TOKEN = 5;
export const CACHE_WRITE_HOUR_MICROS_PER_TOKEN = 8;
export const CACHE_READ_MICROS_PER_TOKEN = 0.2;

/**
 * The owner's limit for one calendar month (UTC): $20, for the bug report
 * check and the Discord bot (`services/discordBot/`) together (26 Dec 2026; $10 before).
 */
export const MONTHLY_LIMIT_MICROS = 20_000_000;
/**
 * Of that, the most reports from the game and suggestions may use together
 * (owner, 29 Dec 2026): $5 is kept for reading Discord tickets, so a critical
 * one is still spotted late in the month.
 */
export const OTHERS_LIMIT_MICROS = 15_000_000;

/** A report older than this is left to the owner's press, so switching on again after a pause never asks about a backlog. */
export const MAX_REPORT_AGE_MS = 3 * 24 * 3_600_000;
