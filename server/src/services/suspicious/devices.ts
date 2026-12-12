import type { EntityManager } from "@mikro-orm/postgresql";

/**
 * How many devices and networks each account signed in from in the day
 * (owner, 12 Dec 2026, decision 3: account sharing is allowed; the report
 * only shows it). Read from the sign-in counters (`play_link`,
 * `recorder.ts`): a network is the day's keyed hash of the address's network,
 * a device the hash of that network and the browser agent, so one browser
 * counts once per network it signs in from. Nothing here flags anyone.
 */

export interface ScanDevices {
  readonly networks: number;
  readonly devices: number;
  readonly signIns: number;
  /** Device kinds seen: pc, phone, tablet, script, other. */
  readonly kinds: string[];
}

/** An account in the "most devices and networks" list from this many networks or devices. */
export const MANY_FROM = 2;

type Num = number | string | null;
interface Row {
  userid: Num;
  nets: Num;
  devs: Num;
  logins: Num;
  kinds: string[] | string | null;
}
const n = (value: Num | undefined): number => (value === null || value === undefined ? 0 : Number(value));
const kindsOf = (raw: string[] | string | null): string[] =>
  (Array.isArray(raw) ? raw : (raw ?? "").replace(/[{}"]/g, "").split(",")).filter(Boolean).sort();

const toDevices = (row: Row): ScanDevices => ({
  networks: n(row.nets),
  devices: n(row.devs),
  signIns: n(row.logins),
  kinds: kindsOf(row.kinds),
});

const SELECT = `SELECT userid, count(DISTINCT net) AS nets, count(DISTINCT dev) AS devs, sum(logins) AS logins,
                       array_agg(DISTINCT device) AS kinds
                  FROM bym.play_link`;

/** The day's devices and networks of these accounts; an account with no sign-in that day is left out. */
export const devicesOf = async (em: EntityManager, day: string, userids: readonly number[]): Promise<Record<string, ScanDevices>> => {
  const out: Record<string, ScanDevices> = {};
  const ids = userids.filter((id) => Number.isSafeInteger(id) && id > 0);
  for (let i = 0; i < ids.length; i += 5_000) {
    const rows = await em.execute<Row[]>(`${SELECT} WHERE day = ? AND userid = ANY(?::int[]) GROUP BY userid`, [
      day,
      `{${ids.slice(i, i + 5_000).join(",")}}`,
    ]);
    for (const row of rows) out[String(n(row.userid))] = toDevices(row);
  }
  return out;
};

/** The accounts with the most networks and devices in the day (at least {@link MANY_FROM} of either), most first. */
export const mostDevices = async (
  em: EntityManager,
  day: string,
  limit: number
): Promise<{ rows: { userid: number; devices: ScanDevices }[]; total: number }> => {
  const rows = await em.execute<(Row & { total: Num })[]>(
    `${SELECT} WHERE day = ? GROUP BY userid
      HAVING count(DISTINCT net) >= ? OR count(DISTINCT dev) >= ?
      ORDER BY count(DISTINCT net) + count(DISTINCT dev) DESC, sum(logins) DESC, userid
      LIMIT ?`,
    [day, MANY_FROM, MANY_FROM, limit]
  );
  const [count] = await em.execute<{ total: Num }[]>(
    `SELECT count(*) AS total FROM (
       SELECT userid FROM bym.play_link WHERE day = ? GROUP BY userid
       HAVING count(DISTINCT net) >= ? OR count(DISTINCT dev) >= ?) x`,
    [day, MANY_FROM, MANY_FROM]
  );
  return { rows: rows.map((row) => ({ userid: n(row.userid), devices: toDevices(row) })), total: n(count?.total) };
};

const DEVICE_WORDS: Record<string, string> = { pc: "PC", phone: "phone", tablet: "tablet", script: "script client", other: "other" };

/** "3 networks, 4 devices (PC, phone), 12 sign-ins". */
export const devicesWhy = (d: ScanDevices): string =>
  `${d.networks} network${d.networks === 1 ? "" : "s"}, ${d.devices} device${d.devices === 1 ? "" : "s"}` +
  (d.kinds.length ? ` (${d.kinds.map((k) => DEVICE_WORDS[k] ?? k).join(", ")})` : "") +
  `, ${d.signIns} sign-in${d.signIns === 1 ? "" : "s"}`;
