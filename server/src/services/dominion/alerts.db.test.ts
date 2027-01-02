import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../mikro-orm.config.js";
import { listNotifications, markAllNotificationsRead } from "../notifications/notifications.js";
import { deliverAlerts } from "./alerts.js";
import { DAY } from "./rules.js";
import type { WorldAlert } from "./world.js";

const dbName = process.env.EVENTS_TEST_DB;
const START = 1_960_000_000;
const WORLD = 1;
const [A, B] = [998_960, 998_961] as const;
const ALIASES = ["Amber Lynx", "Bronze Newt", "Copper Wren"];

const hit = (slot: number, damage: number, loot: number, kind: "outpost" | "main" = "outpost"): WorldAlert =>
  ({ slot, kind: "attacked", by: "Copper Wren", yard: { kind, cell: 77 }, damage, loot: { r1: loot }, housedLost: 1 }) as WorldAlert;
const lost = (slot: number): WorldAlert => ({ slot, kind: "lost", by: "Copper Wren", yard: { kind: "outpost", cell: 77 } }) as WorldAlert;

describe.skipIf(!dbName)("Monster Dominion in the bell on PostgreSQL", () => {
  let orm: MikroORM;
  const em = () => orm.em.fork();
  const send = (...alerts: WorldAlert[]) => deliverAlerts(em(), START, WORLD, ALIASES, alerts);
  const bell = async (userid: number) => (await listNotifications(em(), userid)).map(({ read, jobs }) =>
    ({ read, ...(jobs as { kind: string; detail: { text: string; attacks?: number; stats?: { damage: number; loot: object } } }[])[0]! }));
  const clear = async () => em().execute("DELETE FROM bym.notification WHERE userid IN (?, ?)", [A, B]);

  beforeAll(async () => {
    if (dbName === "bym") throw new Error("Use a throwaway EVENTS_TEST_DB");
    orm = await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 5 } });
    for (const userid of [A, B]) {
      await em().execute(`INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]')`,
        [userid, `zz_dom_bell_${userid}`, `zz_dom_bell_${userid}@test.invalid`]);
    }
    await em().execute("INSERT INTO bym.dominion_season (starts_at, drawn) VALUES (?, true) ON CONFLICT DO NOTHING", [START]);
    for (const [slot, userid] of [A, B].entries()) {
      await em().execute("INSERT INTO bym.dominion_entry (starts_at, userid, world, alias) VALUES (?, ?, ?, ?)",
        [START, userid, WORLD, ALIASES[slot]]);
    }
  });
  beforeEach(clear);
  afterAll(async () => {
    if (!orm) return;
    await clear();
    await em().execute("DELETE FROM bym.dominion_season WHERE starts_at BETWEEN ? AND ?", [START - DAY, START + DAY]);
    await em().execute('DELETE FROM bym."user" WHERE userid IN (?, ?)', [A, B]);
    await orm.close();
  });

  test("attacks on outposts share one line that counts until it is read", async () => {
    await send(hit(0, 30, 100), hit(1, 10, 5));
    expect((await bell(A))[0]!.detail.text).toContain("Copper Wren");
    await send(hit(0, 80, 200));
    await send(hit(0, 50, 300), hit(0, 20, 400));
    const [row, ...more] = await bell(A);
    expect(more).toEqual([]);
    expect(row).toMatchObject({ read: false, kind: "dominionAttacked", detail: { attacks: 4, stats: { damage: 80, loot: { r1: 1000 } } } });
    expect(row!.detail.text).toStartWith("Monster Dominion: your outposts were attacked 4 times.");
    // Each player has a line of their own.
    expect(await bell(B)).toMatchObject([{ detail: { attacks: 1 } }]);

    await markAllNotificationsRead(em(), A);
    await send(hit(0, 40, 50));
    expect(await bell(A)).toMatchObject([{ read: false, detail: { attacks: 1 } }, { read: true, detail: { attacks: 4 } }]);
  });

  test("a lost outpost and an attack on a main yard keep their own lines", async () => {
    await send(hit(0, 30, 100), lost(0), hit(0, 60, 10, "main"), hit(0, 30, 100));
    await send(hit(0, 60, 10, "main"), hit(0, 90, 1), lost(0));
    const rows = await bell(A);
    expect(rows.filter(({ detail }) => detail.attacks)).toMatchObject([{ detail: { attacks: 3 } }]);
    expect(rows.filter(({ kind }) => kind === "dominionOutpostLost")).toHaveLength(2);
    expect(rows.filter(({ kind, detail }) => kind === "dominionAttacked" && !detail.attacks)).toHaveLength(2);
  });

  test("attacks told at the same moment are all counted", async () => {
    await send(hit(0, 10, 1));
    await Promise.all([1, 2, 3, 4].map((loot) => send(hit(0, 10, loot))));
    expect(await bell(A)).toMatchObject([{ detail: { attacks: 5, stats: { loot: { r1: 11 } } } }]);
  });
});
