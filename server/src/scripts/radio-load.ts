import { MikroORM } from "@mikro-orm/postgresql";

import { FIRST_KINDS, JOIN_SECONDS, radioSetup } from "../config/RadioTowerConfig.js";
import { User } from "../database/models/user.model.js";
import ormConfig from "../mikro-orm.config.js";
import { switchLink } from "../services/discordLink/store.js";
import { makeRadio } from "../services/radio/run.js";
import { signalAttack, signalsWaiting } from "../services/radio/signal.js";
import { setRadioOn } from "../services/radio/state.js";
import { nextDue, takeTurns } from "../services/radio/store.js";
import { FAKE_KEYS } from "../testing/fakeDiscordLink.js";

/**
 * What the Radio Tower costs (docs/design/radio-tower.md, "What it costs"):
 *
 *   RADIO_LOAD_DB=<throwaway> bun --env-file=.env src/scripts/radio-load.ts
 *
 * Makes players with a yard and a tower in a throwaway database (never
 * `bym`), runs the real code against an answer made here in place of Discord,
 * and prints the time of each step. It removes the players again.
 */
const dbName = process.env.RADIO_LOAD_DB;
if (!dbName || dbName === "bym") throw new Error("RADIO_LOAD_DB names a throwaway database");

const FIRST = 5_000_000;
const MOST = 40_000;
const orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 8 } });
const em = () => orm.em.fork();
const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);
const setup = () => radioSetup({ ...FAKE_KEYS, WEB_URL: "https://play.example.test/", RADIO_TOWER: "on" });
const say = (what: string, value: string) => console.log(`${what.padEnd(66)} ${value}`);

let clock = Math.floor(Date.now() / 1000);
/** Milliseconds "slept" between calls that do not make a whole second yet. */
let slept = 0;
let answered = 0;
const radio = makeRadio({
  em,
  setup,
  lastSeen: async (ids) => ids.map(() => null),
  nowMs: () => clock * 1000 + slept,
  sleep: async (ms) => {
    slept += ms;
    clock += Math.floor(slept / 1000);
    slept %= 1000;
  },
  fetch: async (url) => {
    answered += 1;
    return Response.json({ id: url.endsWith("/channels") ? String(10n ** 17n + BigInt(answered)) : "1" });
  },
});

/** Wall time and this process's own processor time, in milliseconds. */
const timed = async (run: () => Promise<unknown>): Promise<{ wall: number; cpu: number }> => {
  const cpu = process.cpuUsage();
  const from = performance.now();
  await run();
  const used = process.cpuUsage(cpu);
  return { wall: performance.now() - from, cpu: (used.user + used.system) / 1000 };
};
const each = ({ wall, cpu }: { wall: number; cpu: number }, n: number): string => `${(wall / n).toFixed(2)} ms each, ${(cpu / n).toFixed(2)} ms of it in the game server`;

const clean = async () => {
  await sql(`DELETE FROM bym.message WHERE id LIKE 'zz\\_load\\_%'`);
  await sql(`DELETE FROM bym.radio_noted WHERE id LIKE 'zz\\_load\\_%'`);
  await sql(`DELETE FROM bym.radio_alert WHERE userid >= ?`, [FIRST]);
  await sql(`DELETE FROM bym.save WHERE saveuserid >= ?`, [FIRST]);
  await sql(`DELETE FROM bym."user" WHERE userid >= ?`, [FIRST]);
};

/** 180 buildings, five of them on a job: a big main yard. */
const yard = Object.fromEntries(
  Array.from({ length: 180 }, (_, i) => [String(i), { id: i, t: i === 0 ? 113 : i % 3 === 0 ? 17 : 20, X: i * 10, Y: 0, l: 1, ...(i > 0 && i <= 5 && { cU: 600 * i }) }])
);
const outpost = JSON.stringify({ "1": { id: 1, t: 6, X: 0, Y: 0, l: 1, cU: 5000 }, "2": { id: 2, t: 20, X: 0, Y: 200, l: 1 } });

await clean();
await switchLink(em(), true, 0);
setRadioOn(true);
// Copies of one player made the usual way, so every column has a value.
const fork = em();
fork.persist(fork.create(User, { userid: FIRST, username: `zz_load_${FIRST}`, email: `zz_load_${FIRST}@example.test`, password: "x" } as never));
await fork.flush();
await sql(
  `INSERT INTO bym."user" SELECT (jsonb_populate_record(u, jsonb_build_object('userid', n, 'username', 'zz_load_' || n, 'email', 'zz_load_' || n || '@example.test'))).*
     FROM bym."user" u, generate_series(?::int, ?::int) n WHERE u.userid = ?`,
  [FIRST + 1, FIRST + MOST - 1, FIRST]
);
await sql(`UPDATE bym."user" SET discord_id = (800000000000000000 + userid)::text, discord_tag = 'zz', discord_verified = true WHERE userid >= ?`, [FIRST]);
await sql(
  `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks, takeover_date, created_at, lastupdate_at, savetime, outpostpoints, buildingdata)
   SELECT n, n, n * 100, 'main', '0', '0', 0, 'yard', 0, '[]', now(), now(), now(), ?, NULL, ?::jsonb FROM generate_series(?::int, ?::int) n`,
  [clock, JSON.stringify(yard), FIRST, FIRST + 1999]
);
await sql(
  `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks, takeover_date, created_at, lastupdate_at, savetime, outpostpoints, buildingdata, mapdata)
   SELECT ?, ?, 1000000000000 + n, 'outpost', '0', '0', 0, 'op', 0, '[]', now(), now(), now(), ?, NULL, ?::jsonb, ?::jsonb FROM generate_series(1, 1600) n`,
  [FIRST, FIRST, clock, outpost, `{"v":1,"b":${outpost}}`]
);

const towers = async (n: number) => {
  await sql(`DELETE FROM bym.radio_tower WHERE userid >= ?`, [FIRST]);
  await sql(
    `INSERT INTO bym.radio_tower (userid, is_on, kinds, daily, tested, discord_id, channel_id, told_to, look_at)
     SELECT n, true, ?::text[], 10, true, (800000000000000000 + n)::text, n::text, ?, ?::bigint + 86400 + n % 86400 FROM generate_series(?::int, ?::int) n`,
    [`{${FIRST_KINDS.join(",")}}`, clock, clock, FIRST, FIRST + n - 1]
  );
  await sql(`ANALYZE bym.radio_tower`);
};

for (const n of [400, 4_000, MOST]) {
  await towers(n);
  say(`${n} towers: finding the next thing due`, each(await timed(async () => { for (let i = 0; i < 200; i += 1) await nextDue(em()); }), 200));
  const [size] = await sql(`SELECT pg_size_pretty(pg_total_relation_size('bym.radio_tower')) AS size`);
  say(`${n} towers: size of the settings table with its indexes`, size!.size);
}

const N = 1000;
const notice = (i: number) => `zz_load_${i}`;
await sql(
  `INSERT INTO bym.message (id, threadid, updatetime, userid, targetid, messagetype, user_unread, target_unread, message, subject, created_at)
   SELECT 'zz_load_' || n, 0, ?, 0, ?::int + n, 'yardattacked', 0, 1, 'Somebody took 5 Twigs.', 'Somebody attacked your yard', now() FROM generate_series(1, ?::int) n`,
  [clock, FIRST, N]
);
say("telling the worker of an attack, in the attack's own request", each(await timed(async () => { for (let i = 1; i <= N; i += 1) signalAttack(notice(i), clock); }), N));
say("making an alert of it, in the background", each(await timed(async () => { while (signalsWaiting() > 0) await radio.news(); }), N));
say("making and sending a message (no real network, no pacing)", each(await timed(() => radio.pass()), N));
say("  calls answered", String(answered));

clock += 700;
await sql(`UPDATE bym.radio_tower SET look_at = ? WHERE userid > ? AND userid < ?`, [clock, FIRST, FIRST + 1 + N]);
say("looking at one player's main yard (180 buildings, 5 jobs)", each(await timed(() => radio.pass()), N));
const [noted] = await sql(`SELECT count(*) AS n FROM bym.radio_alert WHERE userid >= ?`, [FIRST]);
say("  finished jobs noted", String(noted!.n));
for (let i = 0; i < 3; i += 1) {
  clock += JOIN_SECONDS;
  await sql(`UPDATE bym.radio_tower SET look_at = NULL WHERE userid >= ?`, [FIRST]);
  await sql(`UPDATE bym.radio_tower SET look_at = ? WHERE userid = ?`, [clock, FIRST]);
  await sql(`DELETE FROM bym.radio_alert WHERE userid >= ?`, [FIRST]);
  await sql(`UPDATE bym.radio_tower SET due_at = NULL WHERE userid >= ?`, [FIRST]);
  say("looking at a player with 1,600 outposts, each with a job", each(await timed(() => radio.pass()), 1));
}

// Discord away, with news waiting for everybody.
await towers(MOST);
await sql(`DELETE FROM bym.radio_alert WHERE userid >= ?`, [FIRST]);
await sql(`UPDATE bym.radio_tower SET look_at = NULL, due_at = ? WHERE userid >= ?`, [clock, FIRST]);
await sql(
  `INSERT INTO bym.radio_alert (userid, kind, at, due_at, expires_at, detail) SELECT n, 'mail', ?, ?, ?, '{"from":"Zed"}' FROM generate_series(?::int, ?::int) n`,
  [clock, clock, clock + 9000, FIRST, FIRST + MOST - 1]
);
const waitingNews = async (): Promise<void> => {
  await sql(`UPDATE bym.radio_tower SET due_at = ?, rank = CASE WHEN userid % 100 = 0 THEN 1 WHEN userid % 2 = 0 THEN 0 ELSE 2 END, try_id = NULL, unsure_at = NULL, attack_sent_at = NULL, seen_at = 0,
               channel_id = CASE WHEN userid % 100 > 0 THEN '1' END WHERE userid >= ?`, [clock, FIRST]);
  await sql(
    `INSERT INTO bym.radio_alert (userid, kind, at, due_at, expires_at, detail)
     SELECT n, CASE WHEN n % 2 = 0 THEN 'attacks' ELSE 'mail' END, ?, ?, ?, CASE WHEN n % 2 = 0 THEN '{"what":"yard","subject":"Zed attacked your yard","message":""}' ELSE '{"from":"Zed"}' END::jsonb FROM generate_series(?::int, ?::int) n`,
    [clock, clock, clock + 9000, FIRST, FIRST + MOST - 1]
  );
};
/** Rows the database read of the two tables so far, by index and by reading a table whole. */
const rowsRead = async (): Promise<{ whole: number; index: number }> => {
  await Bun.sleep(1500);
  const [row] = await sql(`SELECT sum(seq_tup_read) AS whole, sum(idx_tup_fetch) AS index FROM pg_stat_user_tables WHERE schemaname = 'bym' AND relname IN ('radio_tower', 'radio_alert')`);
  return { whole: Number(row!.whole), index: Number(row!.index) };
};

// Discord is back: news for everybody, one in a hundred with no chat yet. The time between calls is not slept, only counted.
await waitingNews();
{
  const before = await rowsRead();
  const from = clock;
  const calls = answered;
  let took = 0;
  for (;;) {
    const { wall } = await timed(() => radio.pass());
    took += wall;
    const [left] = await sql(`SELECT count(*) AS n FROM bym.radio_tower WHERE userid >= ? AND due_at IS NOT NULL`, [FIRST]);
    if (Number(left!.n) === 0 || clock - from > 9000) {
      say(`${MOST} players with news, Discord back: left`, String(left!.n));
      break;
    }
    clock += 1;
  }
  const after = await rowsRead();
  say("  the game's clock went on by", `${clock - from} s`);
  say("  work", `${(took / 1000).toFixed(0)} s, ${answered - calls} calls`);
  say("  rows read by index", `${after.index - before.index}; by reading a table whole ${after.whole - before.whole}`);
}

await sql(`DELETE FROM bym.radio_alert WHERE userid >= ?`, [FIRST]);
await waitingNews();
say(`${MOST} players with news: taking the next 24`, each(await timed(async () => { for (let i = 0; i < 200; i += 1) await takeTurns(em(), clock, 24, 1); }), 200));
clock += 9001;
say(`${MOST} players with news: dropping all of it as too old`, each(await timed(() => radio.pass()), 1));
const [kept] = await sql(`SELECT count(*) AS n FROM bym.radio_alert WHERE userid >= ?`, [FIRST]);
say("  left", String(kept!.n));
await clean();
await orm.close();
process.exit(0);
