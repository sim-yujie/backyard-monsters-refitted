import type { SuspiciousFlag } from "./api";
import type { AccountDevices, CheckTimes, ResultWithChecks } from "./botCheckApi";
import { h } from "./dom";

/**
 * The Suspicious play report's 12 Dec 2026 parts, in words (owner,
 * decisions 3 and 10): each player's picture checks with solve times and
 * wrong answers, and the devices and networks an account signed in from.
 * Report only: nothing here flags anyone.
 */

const RULE_WORDS: Readonly<Record<string, string>> = {
  regular: "even timing",
  repeat: "one action 200 times an hour",
  stay: "Stay protected only",
  admin: "sent from the dashboard",
  longday: "long day",
  mouse: "clicks with no mouse movement",
  dev: "dev test",
};

/** "7 s", "1 min 30 s", "2 h 5 min". */
export const seconds = (secs: number): string => {
  if (secs < 60) return `${secs} s`;
  if (secs < 3600) return `${Math.floor(secs / 60)} min${secs % 60 ? ` ${secs % 60} s` : ""}`;
  return `${Math.floor(secs / 3600)} h${Math.floor((secs % 3600) / 60) ? ` ${Math.floor((secs % 3600) / 60)} min` : ""}`;
};

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

/** One player's checks in a line: how many, why, each solve time, the middle and fastest, wrong answers. */
export const checkTimesWhy = (t: CheckTimes): string => {
  const rules = Object.entries(t.rules)
    .map(([rule, k]) => `${RULE_WORDS[rule] ?? rule}${k > 1 ? ` x${k}` : ""}`)
    .join(", ");
  const open = t.raised - t.solved;
  const parts = [
    `${plural(t.raised, "check")}${rules ? ` (${rules})` : ""}`,
    t.solveSecs.length ? `solved in ${t.solveSecs.map(seconds).join(", ")}` : "none solved yet",
  ];
  if (t.medianSecs !== null && t.solveSecs.length > 1) parts.push(`middle ${seconds(t.medianSecs)}, fastest ${seconds(t.fastestSecs ?? 0)}`);
  parts.push(plural(t.wrong, "wrong answer"));
  if (open > 0 && t.solveSecs.length) parts.push(`${open} not solved yet`);
  return parts.join("; ");
};

/** The checks as report rows. */
export const checkTimesFlags = (r: ResultWithChecks): SuspiciousFlag[] =>
  (r.checks?.times ?? []).map((t) => ({ userid: t.userid, check: "checkTimes", why: checkTimesWhy(t) }));

const devicesTitle = (d: AccountDevices): string =>
  `Signed in from ${plural(d.networks, "network")} and ${plural(d.devices, "device")} that day (${plural(d.signIns, "sign-in")}). A browser counts once per network.`;

/** "2 networks · 3 devices" beside a player's name, when the scan has it. */
export const devicesChip = (r: ResultWithChecks, userid: number): HTMLElement | null => {
  const d = r.devices?.perAccount[String(userid)];
  if (!d) return null;
  return h(
    "span",
    { class: `chip ${d.networks > 1 || d.devices > 1 ? "chip-info" : "chip-quiet"} sus-devices`, attrs: { title: devicesTitle(d) } },
    `${plural(d.networks, "network")} · ${plural(d.devices, "device")}`,
  );
};

/**
 * "Turnstile 3 ok · 1 fail" beside a player's name (record only, owner,
 * 12 Dec 2026): the invisible Cloudflare check's results that day. The title
 * says the rest: errors, missing tokens, the last fail's time and codes.
 */
export const turnstileChip = (r: ResultWithChecks, userid: number): HTMLElement | null => {
  const c = r.turnstile?.perAccount[String(userid)];
  if (!c) return null;
  const bad = c.fail + c.missing;
  const title = [
    `Invisible Turnstile check that day (record only): ${c.pass} passed, ${c.fail} failed, ${c.missing} missing token, ${c.error} error, ${c.notConfigured} not configured.`,
    c.lastFailAt ? `Last fail ${new Date(c.lastFailAt * 1000).toISOString().slice(11, 16)} UTC.` : "",
    c.lastCodes ? `Codes: ${c.lastCodes}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
  const words = [`${c.pass} ok`, c.fail ? `${c.fail} fail` : "", c.missing ? `${c.missing} missing` : "", c.error ? `${c.error} error` : ""]
    .filter(Boolean)
    .join(" · ");
  return h("span", { class: `chip ${bad ? "chip-warn" : "chip-quiet"} sus-turnstile`, attrs: { title } }, `Turnstile ${words}`);
};

/** The day's Turnstile totals in a line, for the list's description. */
export const turnstileTotalsLine = (r: ResultWithChecks): string => {
  const t = r.turnstile?.totals;
  if (!t || t.players === 0) return "Record only. No results this day (switch off, or nobody played since it shipped).";
  return (
    `Record only: nobody is blocked. This day ${plural(t.players, "player")}: ${t.pass} passed, ${t.fail} failed, ` +
    `${t.missing} missing token, ${t.error} error${t.notConfigured ? `, ${t.notConfigured} not configured (no secret key on the server)` : ""}. ` +
    "Listed: players with a fail, error or missing token."
  );
};
