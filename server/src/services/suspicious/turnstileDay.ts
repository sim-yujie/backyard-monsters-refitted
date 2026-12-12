import type { PlayTurnstileCounts } from "../user/playTurnstile.js";

/**
 * The invisible Turnstile check's day in the Suspicious play report (owner,
 * 12 Dec 2026, decision 17: record only): each player's passes, fails,
 * errors and missing tokens, from `user/playTurnstile.ts`'s day counts.
 * Nobody is flagged on these: the owner reads them and later picks what a
 * fail does.
 */

export interface ScanTurnstile {
  /** The day's results over all players. */
  readonly totals: { readonly players: number } & Omit<PlayTurnstileCounts, "lastFailAt" | "lastCodes">;
  /** Each named player's counts (the report's chip beside their name). */
  readonly perAccount: Record<string, PlayTurnstileCounts>;
  /** Players with any fail, error or missing token, most fails first. */
  readonly trouble: { readonly userid: number; readonly check: "turnstile"; readonly why: string }[];
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "3 passed, 2 failed (last 14:05 UTC: invalid-input-response), 1 missing". */
export const turnstileWhy = (c: PlayTurnstileCounts): string => {
  const parts = [`${c.pass} passed`];
  if (c.fail) parts.push(`${c.fail} failed${c.lastFailAt ? ` (last ${new Date(c.lastFailAt * 1000).toISOString().slice(11, 16)} UTC)` : ""}`);
  if (c.missing) parts.push(`${plural(c.missing, "missing token")}`);
  if (c.error) parts.push(`${plural(c.error, "error")}`);
  if (c.notConfigured) parts.push(`${c.notConfigured} not configured`);
  return parts.join(", ") + (c.lastCodes && (c.fail || c.missing || c.error) ? `; codes: ${c.lastCodes}` : "");
};

/** The day's part of the scan from its counts per player. `named` are the players the report lists anyway. */
export const turnstileDay = (
  counts: Record<string, PlayTurnstileCounts>,
  named: ReadonlySet<number>,
  cap: number
): { result: ScanTurnstile; troubleTotal: number } => {
  const totals = { players: 0, pass: 0, fail: 0, error: 0, missing: 0, notConfigured: 0 };
  const trouble: ScanTurnstile["trouble"][number][] = [];
  const rows = Object.entries(counts)
    .map(([userid, c]) => ({ userid: Number(userid), c }))
    .filter(({ userid }) => Number.isSafeInteger(userid) && userid > 0);
  for (const { c } of rows) {
    totals.players += 1;
    totals.pass += c.pass;
    totals.fail += c.fail;
    totals.error += c.error;
    totals.missing += c.missing;
    totals.notConfigured += c.notConfigured;
  }
  const bad = rows
    .filter(({ c }) => c.fail + c.error + c.missing > 0)
    .sort((a, b) => b.c.fail - a.c.fail || b.c.missing - a.c.missing || b.c.error - a.c.error || a.userid - b.userid);
  for (const { userid, c } of bad.slice(0, cap)) trouble.push({ userid, check: "turnstile", why: turnstileWhy(c) });
  const perAccount: Record<string, PlayTurnstileCounts> = {};
  const keep = new Set<number>([...named, ...trouble.map((t) => t.userid)]);
  for (const { userid, c } of rows) if (keep.has(userid)) perAccount[String(userid)] = c;
  return { result: { totals, perAccount, trouble }, troubleTotal: bad.length };
};
