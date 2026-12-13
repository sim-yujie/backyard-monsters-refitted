/**
 * Drops on buildings the server refused (patch 11.4, owner's fix 1 on desk
 * card sec-audit, 13 Dec 2026): a fling whose spot the game's own
 * tap-to-drop would have refused, found by the battle replay
 * (`abandonedAttack.ts` `refusedDropOf`) and not fought. The game never sends
 * such a drop, so every one is an edited page or a crafted request. Record
 * only: the player is told nothing; the owner reads the count in the
 * Suspicious play report.
 *
 * Kept in Redis per UTC day ({@link refusedDropsKey}, gone after
 * {@link REFUSED_DROPS_TTL_SECONDS}), one field per attack,
 * `<userid>:<attackid>`, holding how many of its drops were refused. An
 * attack can be replayed more than once (a save that timed out, then the
 * finaliser), so the field is set, never added to: an attack counts once.
 */

export const REFUSED_DROPS_TTL_SECONDS = 35 * 24 * 60 * 60;

/** The day's hash: `refused-drops:day:2026-12-13`. */
export const refusedDropsKey = (day: string): string => `refused-drops:day:${day}`;

/** One player's day. */
export interface RefusedDropsDay {
  /** Drops refused. */
  readonly drops: number;
  /** Attacks they were in. */
  readonly attacks: number;
}

/** HGETALL's answer as an object, whichever shape the client gives it in. */
export const hashOf = (raw: unknown): Record<string, string> => {
  if (Array.isArray(raw)) {
    const out: Record<string, string> = {};
    for (let i = 0; i + 1 < raw.length; i += 2) out[String(raw[i])] = String(raw[i + 1]);
    return out;
  }
  return raw && typeof raw === "object" ? (raw as Record<string, string>) : {};
};

/** The day's counts per player, from the hash's fields. */
export const refusedDropsOf = (fields: Record<string, string>): Record<string, RefusedDropsDay> => {
  const per: Record<string, { drops: number; attacks: number }> = {};
  for (const [field, value] of Object.entries(fields)) {
    const match = /^(\d+):\d+$/.exec(field);
    const drops = Math.floor(Number(value));
    if (!match || !(drops > 0)) continue;
    const row = (per[match[1]!] ??= { drops: 0, attacks: 0 });
    row.drops += drops;
    row.attacks += 1;
  }
  return per;
};

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The report's rows: most drops first. */
export const refusedDropFlags = (
  counts: Record<string, RefusedDropsDay>
): { userid: number; check: "refusedDrops"; why: string }[] =>
  Object.entries(counts)
    .map(([userid, row]) => ({ userid: Number(userid), row }))
    .filter(({ userid }) => Number.isSafeInteger(userid) && userid > 0)
    .sort((a, b) => b.row.drops - a.row.drops || b.row.attacks - a.row.attacks || a.userid - b.userid)
    .map(({ userid, row }) => ({
      userid,
      check: "refusedDrops" as const,
      why: `${plural(row.drops, "drop")} on buildings refused in ${plural(row.attacks, "attack")}`,
    }));
