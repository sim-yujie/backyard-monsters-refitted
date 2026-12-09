// frost_buildings_r2_db only: yardtester gets agenttester's password; a Frostmaw run started 9 days ago (all rings open);
// yardtester's chain done (rift open); and, with OPEN=<baseid>, every Wasteland yard cleared except that one (so it is open),
// with HEALTH='{"<buildingId>": hp, ...}' as the damage earlier attacks left on it (kept health, as the real route serves it).
// Copied from worktrees/wasteland-layouts/.capture/prep.ts (helper wasteland-layouts) for helper frost-buildings-r2.
import { MikroORM } from "@mikro-orm/postgresql";
const db = process.env.DB_NAME!;
if (db !== "frost_buildings_r2_db") throw new Error("only frost_buildings_r2_db");
const orm = await MikroORM.init({ dbName: db, host: process.env.DB_HOST, port: Number(process.env.DB_PORT), user: process.env.DB_USER, password: process.env.DB_PASSWORD, entities: [], discovery: { warnWhenNoEntities: false } });
const c = orm.em.getConnection();
const now = Math.floor(Date.now() / 1000);
await c.execute(`UPDATE bym."user" SET password = (SELECT password FROM bym."user" WHERE email = 'agenttester@test.com') WHERE userid = 2503`);
await c.execute(`UPDATE bym.player_profile SET photo = NULL WHERE userid = 2503`).catch(() => {});
// No wild raid in the way of the shots: the next one 30 days off, and no warning open (own Redis slot only).
await c.execute(`UPDATE bym.save SET aiattacks = (COALESCE(aiattacks, '{}'::jsonb) - 'fight') || jsonb_build_object('nextAttack', ?::int) WHERE userid = 2503 AND type = 'main'`, [now + 30 * 86400]);
if (!String(process.env.REDIS_URL).endsWith("/12")) throw new Error("only Redis slot 12");
const { RedisClient } = await import("bun");
const redis = new RedisClient(process.env.REDIS_URL);
await redis.del("wild-raid:2503");
redis.close();
const [row] = await c.execute("SELECT doc FROM bym.event_schedule WHERE id = 1");
const doc = typeof row.doc === "string" ? JSON.parse(row.doc) : row.doc;
// DAYS (default 9): how many days ago the run started; the Ice Throne's ring opens last (DAYS=12 opens it).
const days = Number(process.env.DAYS ?? 9);
let run = doc.series.find((s: any) => s.id === "frostmaw-dev");
// (Rebuilt only when DAYS is given: the server reads the schedule at start, so restart it after.)
if (!run || process.env.DAYS) {
  const start = Math.floor(now / 3600) * 3600 - days * 86400 - 3600;
  doc.series = doc.series.filter((s: any) => s.event !== "frostmaw");
  run = { id: "frostmaw-dev", event: "frostmaw", repeat: "once", startsAt: start, endsAt: start + 14 * 86400, until: null,
    numbers: { gapHours: 23, chance: 50, ringDays: [5, 6, 7, 8, 9], lootPercent: [100, 100, 100, 100, 150], helperShiny: 5, helpsPerDay: 5 }, runs: {} };
  doc.series.push(run);
  await c.execute("UPDATE bym.event_schedule SET doc = ?::jsonb, version = version + 1, updated_at = now() WHERE id = 1", [JSON.stringify(doc)]);
}
await c.execute(`INSERT INTO bym.frostmaw_chain (userid, run_start, step, last_at, rift_open_at) VALUES (2503, to_timestamp(?), 5, to_timestamp(?), to_timestamp(?))
  ON CONFLICT (userid) DO UPDATE SET run_start = EXCLUDED.run_start, step = EXCLUDED.step, last_at = EXCLUDED.last_at, rift_open_at = EXCLUDED.rift_open_at`, [run.startsAt, now - 3600, now - 3600]);
const open = process.env.OPEN;
if (open) {
  const cleared: Record<string, number> = {};
  for (let id = 301; id <= 343; id++) if (String(id) !== open) cleared[String(id)] = now - 600;
  await c.execute(`INSERT INTO bym.frostmaw_wasteland (userid, run_start, cleared, yards) VALUES (2503, to_timestamp(?), ?::jsonb, ?::jsonb)
    ON CONFLICT (userid) DO UPDATE SET run_start = EXCLUDED.run_start, cleared = EXCLUDED.cleared, yards = EXCLUDED.yards, throne_cleared_at = NULL, call_baseid = NULL, call_at = NULL`,
    [run.startsAt, JSON.stringify(cleared), JSON.stringify(process.env.HEALTH ? { [open]: { health: JSON.parse(process.env.HEALTH), looted: {} } } : {})]);
}
console.log("run", new Date(run.startsAt * 1000).toISOString(), "open", open ?? "-");
await orm.close();
