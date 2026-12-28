import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../mikro-orm.config.js";
import { behindWrite } from "../../testing/behindWrite.js";
import { AllianceMessageType, AllianceType } from "../../enums/Alliance.js";
import { memoryRedis } from "../../testing/memoryRedis.js";
import { composeShout, shoutTradeRequest } from "./shoutText.js";

/**
 * Trading between alliance members (design v5 §12a, §12b; the 1:1 swap,
 * owner 11 Nov 2026; swaps only, 48 h, owner 16 Nov 2026) against a real Postgres (`trade.ts`). Opt-in: runs only
 * when ALLIANCE_TEST_DB names a throwaway copy with the 20261129 migration
 * run; refuses `bym`. Players are `zz_tr_*`, ids 993_950 and up, deleted
 * after. The pure sums and chat lines run always.
 */
const dbName = process.env.ALLIANCE_TEST_DB;
const enabled = Boolean(dbName) && dbName !== "bym";

const orm = enabled ? await MikroORM.init({ ...ormConfig, dbName, debug: false, pool: { min: 0, max: 5 } }) : null;
mock.module("../../server.js", () => ({
  postgres: {
    orm,
    get em() {
      if (!orm) throw new Error("ALLIANCE_TEST_DB is not set");
      return orm.em.fork();
    },
  },
  redis: { ...memoryRedis(), publish: async () => 0 },
}));

const trade = await import("./trade.js");

describe("trade sums", () => {
  test("10% lost on the way; what must leave for an amount to arrive", () => {
    expect(trade.arriveFor(1000)).toBe(900);
    expect(trade.arriveFor(10)).toBe(9);
    expect(trade.sentFor(2_000_000)).toBe(2_222_223);
    expect(trade.arriveFor(trade.sentFor(2_000_000))).toBe(2_000_000);
    for (const n of [1, 9, 10, 899, 900, 901, 123_457]) {
      const sent = trade.sentFor(n);
      expect(trade.arriveFor(sent)).toBeGreaterThanOrEqual(n);
      expect(trade.arriveFor(sent - 1)).toBeLessThan(n);
    }
  });

  test("a request carries up to 10% of storage, what is held, and what fits the room after the 10%", () => {
    expect(trade.carryCap(20_000_000, 50_000_000)).toBe(2_000_000);
    expect(trade.postCapOf(20_000_000, 5_000_000, 0)).toBe(2_000_000);
    expect(trade.postCapOf(20_000_000, 300_000, 0)).toBe(300_000);
    // 500,000 room for what you want: 555,556 sent, 500,000 arrive.
    expect(trade.postCapOf(20_000_000, 5_000_000, 19_500_000)).toBe(555_556);
    expect(trade.postCapOf(20_000_000, 5_000_000, 21_000_000)).toBe(0);
  });

  test("the chat lines: a request, a swap; old lines (the old Ask, the old Send) say nothing", () => {
    const ask = JSON.stringify({ request: 7, give: "r1", want: "r4", amount: 1000 });
    expect(composeShout(AllianceMessageType.TRADE_ASK, "Gil", ask)).toBe("Gil gives 1K Twigs for 1K Goo.");
    expect(shoutTradeRequest(AllianceMessageType.TRADE_ASK, ask)).toBe(7);
    const swap = JSON.stringify({ with: "Tina", gave: { r4: 900 }, got: { r1: 900 } });
    expect(composeShout(AllianceMessageType.TRADE_DONE, "Gil", swap)).toBe("Gil and Tina traded: 900 Goo for 900 Twigs.");
    const send = JSON.stringify({ to: "Tina", arrived: { r3: 900 } });
    expect(composeShout(AllianceMessageType.TRADE_DONE, "Gil", send)).toBe("");
    // The old Ask's line (what a mate gives, and what for): no longer shown.
    const old = JSON.stringify({ request: 3, amounts: { r3: 1000 }, for: "b:14:2" });
    expect(composeShout(AllianceMessageType.TRADE_ASK, "Gil", old)).toBe("");
  });
});

const BASE = 993_950;
const A = BASE + 1; // leader
const B = BASE + 2; // member
const C = BASE + 3; // member
const OUT = BASE + 4; // not in the alliance
const USERS = [A, B, C, OUT];
const LIST = USERS.join(",");
const ALLIANCE = BASE + 1;
const OTHER = BASE + 2; // an alliance made and disbanded in one test
const NOW = Date.parse("2026-11-11T12:00:00Z") / 1000;
const HALL = { id: 0, t: 14, x: -70, y: 0, l: 1 };
/** No silos: the base storage, 10,000; one trade carries up to 1,000 of each, 900 arrive. */
const STOCK = 5_000;

describe.skipIf(!enabled)("alliance trading on a real database", () => {
  const em = () => orm!.em.fork() as never;
  const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => orm!.em.fork().execute<R[]>(query, params);
  const held = async (userid: number) =>
    (await sql(`SELECT resources FROM bym.save WHERE userid = ? AND type = 'main'`, [userid]))[0]!.resources;
  const setHeld = (userid: number, resources: Record<string, number>) =>
    sql(`UPDATE bym.save SET resources = ? WHERE userid = ? AND type = 'main'`, [
      JSON.stringify({ r1: STOCK, r2: STOCK, r3: STOCK, r4: STOCK, ...resources }),
      userid,
    ]);
  const statusOf = async (id: number) => (await sql(`SELECT status FROM bym.alliance_trade_request WHERE id = ?`, [id]))[0]?.status;
  const reasonOf = async (call: Promise<unknown>) => {
    try {
      await call;
    } catch (err) {
      return (err as { data?: { reason?: string } }).data?.reason ?? String(err);
    }
    return "not refused";
  };

  /** Marks a swap between two players on the day of `at`, as accept writes it (one row each way). */
  const swapped = async (one: number, two: number, at: number) => {
    const day = new Date(at * 1000).toISOString().slice(0, 10);
    for (const [from, to] of [[one, two], [two, one]]) {
      await sql(
        `INSERT INTO bym.alliance_trade (alliance_id, from_userid, to_userid, request_id, sent, arrived, lost_full, day, created_at)
         VALUES (?, ?, ?, NULL, '{"r1":100}', '{"r1":90}', '{}', ?::date, ?)`,
        [ALLIANCE, from, to, day, at]
      );
    }
  };

  const clearTrades = () => sql(`DELETE FROM bym.alliance_trade WHERE from_userid IN (${LIST}) OR to_userid IN (${LIST})`);
  const clear = async () => {
    await clearTrades();
    await sql(`DELETE FROM bym.alliance_trade_request WHERE userid IN (${LIST})`);
  };

  // Trading's switch (`ALLIANCE_TRADE_ENABLED`, off by default): these tests trade, so it is on unless a test turns it off.
  const savedSwitch = process.env.ALLIANCE_TRADE_ENABLED;
  const setSwitch = (value: string | undefined) => {
    if (value === undefined) delete process.env.ALLIANCE_TRADE_ENABLED;
    else process.env.ALLIANCE_TRADE_ENABLED = value;
  };

  beforeAll(async () => {
    await sql(`DELETE FROM bym.alliance WHERE id IN (?, ?)`, [ALLIANCE, OTHER]);
    for (const userid of USERS) {
      const name = `zz_tr_${userid}`;
      await sql(
        `INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]') ON CONFLICT DO NOTHING`,
        [userid, name, `${name}@test.invalid`]
      );
      const [existing] = await sql(`SELECT basesaveid FROM bym.save WHERE userid = ? AND type = 'main'`, [userid]);
      const basesaveid =
        existing?.basesaveid ??
        (
          await sql(
            `INSERT INTO bym.save (userid, saveuserid, baseid, type, points, basevalue, createtime, name, credits, attacks,
                                   takeover_date, created_at, lastupdate_at)
             VALUES (?, ?, ?, 'main', 20000, '0', ?, 'yard', 0, '[]', now(), now(), now()) RETURNING basesaveid`,
            [userid, userid, `${userid}00`, NOW - 30 * 86_400]
          )
        )[0]!.basesaveid;
      await sql(`UPDATE bym."user" SET save_basesaveid = ?, alliance_id = NULL WHERE userid = ?`, [basesaveid, userid]);
    }
    await sql(
      `INSERT INTO bym.alliance (id, name, leader_userid, leader_name, world_id, created_at, type)
       VALUES (?, ?, ?, ?, 'w', now(), ?)`,
      [ALLIANCE, `zz_tr_${ALLIANCE}`, A, `zz_tr_${A}`, AllianceType.MIDAS]
    );
  });

  beforeEach(async () => {
    setSwitch("on");
    await clear();
    await sql(`UPDATE bym."user" SET alliance_id = ?, alliance_role = 'member' WHERE userid IN (?, ?, ?)`, [ALLIANCE, A, B, C]);
    await sql(`UPDATE bym."user" SET alliance_id = NULL, alliance_role = NULL WHERE userid = ?`, [OUT]);
    await sql(
      `UPDATE bym.save SET buildingdata = ?, buildinghealthdata = '{}', resources = ?, outposts = '[]',
              savetime = ?, type = 'main', attackid = 0, attacks = '[]', damage = 0
        WHERE userid IN (${LIST})`,
      [JSON.stringify({ "0": HALL }), JSON.stringify({ r1: STOCK, r2: STOCK, r3: STOCK, r4: STOCK }), NOW]
    );
  });

  test("a row naming a member goes through while a trade holds their row (deadlock with a help, live 9 Dec)", async () => {
    // Live: a trade held both members' rows and waited for a yard a help held; the help's
    // friend_help row, naming the member, waited for the trade's lock on their row.
    await orm!.em.fork().transactional(async (tx) => {
      await trade.lockMembers(tx as never, [A, B]);
      await orm!.em.fork().transactional(async (other) => {
        await other.execute(`SET LOCAL lock_timeout = '2s'`);
        await other.execute(
          `INSERT INTO bym.alliance_message (alliance_id, user_id, body, message_type, created_at) VALUES (?, ?, '{}', 'message', now())`,
          [ALLIANCE, A]
        );
      });
    });
    const [line] = await sql(`SELECT count(*)::int AS n FROM bym.alliance_message WHERE alliance_id = ? AND user_id = ?`, [ALLIANCE, A]);
    expect(Number(line!.n)).toBeGreaterThan(0);
  });

  // Its second is read before it waits for the yard's lock; the write it waited for began a job 5 seconds later.
  test("a request posted, taken or cancelled behind another write never takes a yard back in time (review 3, no. 2)", async () => {
    const building = JSON.stringify({ "0": HALL, "7": { id: 7, t: 20, x: 9, y: 9, l: 2, cU: 100, cL: 100 } });
    const behind = async <T>(players: number[], second: number, call: () => Promise<T>): Promise<T> => {
      const query = `UPDATE bym.save SET savetime = ?, buildingdata = ?::jsonb WHERE userid IN (${players.join(",")}) AND type = 'main'`;
      const answer = await behindWrite(orm!, query, [NOW + second, building], call);
      for (const row of await sql(`SELECT savetime, buildingdata FROM bym.save WHERE userid IN (${players.join(",")}) AND type = 'main'`))
        expect([Number(row.savetime), row.buildingdata["7"].cU]).toEqual([NOW + second, 100]);
      return answer;
    };
    await behind([C], 5, () => trade.postRequest(em(), C, "r4", "r1", 800, NOW));
    await behind([C], 6, () => trade.cancelRequest(em(), C, NOW));
    const posted = await behind([B], 7, () => trade.postRequest(em(), B, "r1", "r4", 1000, NOW));
    await behind([A, B], 8, () => trade.acceptRequest(em(), A, posted.id, NOW));
  });

  afterAll(async () => {
    setSwitch(savedSwitch);
    await clear();
    await sql(`DELETE FROM bym.save WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym."user" WHERE userid IN (${LIST})`);
    await sql(`DELETE FROM bym.alliance_message WHERE alliance_id IN (?, ?)`, [ALLIANCE, OTHER]);
    await sql(`DELETE FROM bym.alliance WHERE id IN (?, ?)`, [ALLIANCE, OTHER]);
    await orm!.close(true);
  });

  test("post holds what is given; a mate accepts; each side gets 90%; the day is used", async () => {
    const posted = await trade.postRequest(em(), B, "r1", "r4", 1000, NOW);
    expect(posted).toMatchObject({ give: "r1", want: "r4", amount: 1000, gets: 900 });
    expect(posted.resources.r1).toBe(STOCK - 1000);
    expect((await held(B)).r1).toBe(STOCK - 1000);
    expect(await reasonOf(trade.postRequest(em(), B, "r2", "r3", 100, NOW))).toBe("requestOpen");

    const seen = await trade.tradeView(em(), A, NOW);
    expect(seen.today).toMatchObject({ swapsLeft: 1, postsLeft: 3 });
    // The pre-beta-8 names, for old open tabs (remove in beta 10).
    expect(seen.today).toMatchObject({ sendsLeft: 1, receivesLeft: 1 });
    expect(seen).not.toHaveProperty("mate");
    expect(seen.requests.find((r) => r.id === posted.id)).toMatchObject({
      userid: B,
      give: "r1",
      want: "r4",
      amount: 1000,
      gets: 900,
      status: "open",
      ready: true,
    });
    const mine = await trade.tradeView(em(), B, NOW);
    expect(mine.myRequest?.id).toBe(posted.id);
    expect(mine.today.postsLeft).toBe(2);

    // Your own request cannot be accepted.
    expect(await reasonOf(trade.acceptRequest(em(), B, posted.id, NOW))).toBe("self");

    const done = await trade.acceptRequest(em(), A, posted.id, NOW);
    expect(done).toMatchObject({ gave: { r4: 1000 }, got: { r1: 900 }, with: { userid: B } });
    expect(await held(A)).toMatchObject({ r1: STOCK + 900, r4: STOCK - 1000 });
    expect(await held(B)).toMatchObject({ r1: STOCK - 1000, r4: STOCK + 900 });
    expect(await statusOf(posted.id)).toBe("done");
    expect(await reasonOf(trade.acceptRequest(em(), C, posted.id, NOW))).toBe("requestGone");

    // Taken: it leaves Mates' requests at once, for everyone (owner, 19 Nov 2026). Each side's
    // own box shows today's swap: who with and what they got (owner, 20 Nov 2026); a third
    // mate sees no swap.
    const after = await trade.tradeView(em(), C, NOW);
    expect(after.requests.find((r) => r.id === posted.id)).toBeUndefined();
    // No Recent trades any more: an empty list only for tabs open from before beta 8.
    expect(after.recent).toEqual([]);
    expect(after.swap).toBeNull();
    expect(after.myTaken).toEqual([]);
    const askerView = await trade.tradeView(em(), B, NOW);
    expect(askerView.requests.find((r) => r.id === posted.id)).toBeUndefined();
    expect(askerView.myRequest).toBeNull();
    expect(askerView.swap).toEqual({ with: `zz_tr_${A}`, got: { r4: 900 }, taken: true });
    expect((await trade.tradeView(em(), A, NOW)).swap).toEqual({ with: `zz_tr_${B}`, got: { r1: 900 }, taken: false });
    // The asker's yard is told once what arrived: the id of their taken request.
    expect(askerView.myTaken).toEqual([posted.id]);
    // The daily limits count from the database, not the list: B's post still counts.
    expect(askerView.today).toMatchObject({ swapsLeft: 0, postsLeft: 2, sendsLeft: 0, receivesLeft: 0 });

    // One completed swap per player per UTC day: neither side can swap again today.
    expect((await trade.tradeView(em(), A, NOW)).today.swapsLeft).toBe(0);
    expect((await trade.tradeView(em(), B, NOW)).today.swapsLeft).toBe(0);
    const third = await trade.postRequest(em(), C, "r2", "r3", 100, NOW);
    expect(await reasonOf(trade.acceptRequest(em(), A, third.id, NOW))).toBe("tradedToday");
    expect(await reasonOf(trade.acceptRequest(em(), B, third.id, NOW))).toBe("tradedToday");
    expect(await reasonOf(trade.postRequest(em(), B, "r1", "r4", 100, NOW))).toBe("tradedToday");
    // A new UTC day resets it; C's request (48 h) is still up.
    expect((await trade.acceptRequest(em(), A, third.id, NOW + 86_400)).got).toEqual({ r2: 90 });
  });

  test("the own box's swap is today's only: gone at 00:00 UTC (owner, 20 Nov 2026)", async () => {
    const H = 3_600;
    // Yesterday's swap: nothing today.
    await swapped(A, B, NOW - 13 * H);
    expect((await trade.tradeView(em(), A, NOW)).swap).toBeNull();
    // Today's, with no request behind it (an old send): "with" that mate, not taken.
    await swapped(A, C, NOW - 2 * H);
    expect((await trade.tradeView(em(), A, NOW)).swap).toEqual({ with: `zz_tr_${C}`, got: { r1: 90 }, taken: false });
    expect((await trade.tradeView(em(), C, NOW)).swap).toEqual({ with: `zz_tr_${A}`, got: { r1: 90 }, taken: false });
    expect((await trade.tradeView(em(), B, NOW)).swap).toBeNull();
    // The next UTC day: gone.
    expect((await trade.tradeView(em(), A, NOW + 12 * H)).swap).toBeNull();
  });

  test("two mates accepting at once: exactly one swap", async () => {
    const posted = await trade.postRequest(em(), B, "r2", "r3", 1000, NOW);
    const results = await Promise.allSettled([
      trade.acceptRequest(em(), A, posted.id, NOW),
      trade.acceptRequest(em(), C, posted.id, NOW),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const lost = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect((lost.reason as { data?: { reason?: string } }).data?.reason).toBe("requestGone");
    expect((await held(B)).r3).toBe(STOCK + 900);
    const [row] = await sql<{ n: number }>(`SELECT count(*)::int AS n FROM bym.alliance_trade WHERE request_id = ?`, [posted.id]);
    expect(row!.n).toBe(2);
  });

  test("cancel gives back all of it; nothing to cancel is no change", async () => {
    const posted = await trade.postRequest(em(), C, "r4", "r1", 800, NOW);
    expect((await held(C)).r4).toBe(STOCK - 800);
    const cancelled = await trade.cancelRequest(em(), C, NOW);
    expect(cancelled.cancelled).toBe(1);
    expect(cancelled.resources?.r4).toBe(STOCK);
    expect((await held(C)).r4).toBe(STOCK);
    expect(await statusOf(posted.id)).toBe("cancelled");
    expect(await reasonOf(trade.acceptRequest(em(), A, posted.id, NOW))).toBe("requestGone");
    expect((await trade.cancelRequest(em(), C, NOW)).cancelled).toBe(0);
    expect((await held(C)).r4).toBe(STOCK);
    // Cancel then post again, up to 3 a day.
    await trade.postRequest(em(), C, "r4", "r1", 100, NOW);
    await trade.cancelRequest(em(), C, NOW);
    await trade.postRequest(em(), C, "r4", "r1", 100, NOW);
    await trade.cancelRequest(em(), C, NOW);
    expect(await reasonOf(trade.postRequest(em(), C, "r4", "r1", 100, NOW))).toBe("asksToday");
    expect((await held(C)).r4).toBe(STOCK);
  });

  test("after 48 hours a request lapses and gives back all of it, on a mate's view or a load", async () => {
    const one = await trade.postRequest(em(), B, "r1", "r2", 500, NOW);
    expect(one.expires_at).toBe(NOW + 172_800);
    // Still up after a day.
    expect((await trade.tradeView(em(), C, NOW + 86_400)).requests.find((r) => r.id === one.id)?.status).toBe("open");
    expect(await reasonOf(trade.acceptRequest(em(), A, one.id, NOW + 172_800))).toBe("requestGone");
    // A mate opening the Trade tab gives it back.
    expect((await trade.tradeView(em(), C, NOW + 172_800)).requests.find((r) => r.id === one.id)).toBeUndefined();
    expect(await statusOf(one.id)).toBe("expired");
    expect((await held(B)).r1).toBe(STOCK);

    const two = await trade.postRequest(em(), C, "r3", "r2", 400, NOW);
    expect(await trade.refundStaleRequests(em(), C, NOW + 86_400)).toBe(0);
    expect(await trade.refundStaleRequests(em(), C, NOW + 172_800)).toBe(1);
    expect(await statusOf(two.id)).toBe("expired");
    expect((await held(C)).r3).toBe(STOCK);
  });

  test("switched off: the next load gives back every open request, and a cancel still finds none left", async () => {
    const open = await trade.postRequest(em(), B, "r1", "r2", 500, NOW);
    expect((await held(B)).r1).toBe(STOCK - 500);
    setSwitch(undefined);
    // Within the 48 h and still in the alliance: only the switch closes it.
    expect(await trade.refundStaleRequests(em(), B, NOW + 60)).toBe(1);
    expect(await statusOf(open.id)).toBe("expired");
    expect((await held(B)).r1).toBe(STOCK);
    expect(await trade.refundStaleRequests(em(), B, NOW + 120)).toBe(0);
  });

  test("leaving the alliance, or it disbanding, gives back what the request holds", async () => {
    const left = await trade.postRequest(em(), B, "r1", "r4", 600, NOW);
    await sql(`UPDATE bym."user" SET alliance_id = NULL, alliance_role = NULL WHERE userid = ?`, [B]);
    expect(await trade.refundStaleRequests(em(), B, NOW + 60)).toBe(1);
    expect(await statusOf(left.id)).toBe("expired");
    expect((await held(B)).r1).toBe(STOCK);

    await sql(
      `INSERT INTO bym.alliance (id, name, leader_userid, leader_name, world_id, created_at, type)
       VALUES (?, ?, ?, ?, 'w', now(), ?)`,
      [OTHER, `zz_tr_${OTHER}`, OUT, `zz_tr_${OUT}`, AllianceType.MIDAS]
    );
    await sql(`UPDATE bym."user" SET alliance_id = ?, alliance_role = 'leader' WHERE userid = ?`, [OTHER, OUT]);
    const disbanded = await trade.postRequest(em(), OUT, "r2", "r3", 700, NOW);
    await sql(`UPDATE bym."user" SET alliance_id = NULL, alliance_role = NULL WHERE userid = ?`, [OUT]);
    await sql(`DELETE FROM bym.alliance_message WHERE alliance_id = ?`, [OTHER]);
    await sql(`DELETE FROM bym.alliance WHERE id = ?`, [OTHER]);
    // The request outlives its alliance (no cascade), so it can give back.
    expect((await sql(`SELECT alliance_id FROM bym.alliance_trade_request WHERE id = ?`, [disbanded.id]))[0]?.alliance_id).toBeNull();
    expect(await trade.refundStaleRequests(em(), OUT, NOW + 60)).toBe(1);
    expect((await held(OUT)).r2).toBe(STOCK);
  });

  test("posting: one resource for another, held, within 10% of storage and the room for what comes back", async () => {
    expect(await reasonOf(trade.postRequest(em(), B, "r1", "r1", 100, NOW))).toBe("badPair");
    expect(await reasonOf(trade.postRequest(em(), B, "r5", "r1", 100, NOW))).toBe("badPair");
    expect(await reasonOf(trade.postRequest(em(), B, "r1", "r2", 0, NOW))).toBe("nothingAsked");
    expect(await reasonOf(trade.postRequest(em(), B, "r1", "r2", 1001, NOW))).toBe("overCap");
    expect(await reasonOf(trade.postRequest(em(), OUT, "r1", "r2", 100, NOW))).toBe("notMember");
    await setHeld(B, { r1: 400, r2: 9_800 });
    expect(await reasonOf(trade.postRequest(em(), B, "r1", "r3", 401, NOW))).toBe("notEnough");
    // 200 room of Pebbles: 223 sent, 200 arrive; 224 would bring 201.
    expect(await reasonOf(trade.postRequest(em(), B, "r1", "r2", 224, NOW))).toBe("overRoom");
    expect((await trade.postRequest(em(), B, "r1", "r2", 223, NOW)).gets).toBe(200);
    expect((await held(B)).r1).toBe(400 - 223);
  });

  test("accepting: within 10% of the accepter's own storage, held in full, both need room, neither traded today", async () => {
    const posted = await trade.postRequest(em(), B, "r1", "r4", 1000, NOW);

    await setHeld(A, { r4: 999 });
    expect(await reasonOf(trade.acceptRequest(em(), A, posted.id, NOW))).toBe("notEnough");
    // A's Twigs: 9,500 of 10,000, no room for 900.
    await setHeld(A, { r1: 9_500 });
    expect(await reasonOf(trade.acceptRequest(em(), A, posted.id, NOW))).toBe("noRoom");
    await setHeld(A, {});
    // B's Goo filled up after posting: no room for 900.
    await setHeld(B, { r1: STOCK - 1000, r4: 9_200 });
    expect(await reasonOf(trade.acceptRequest(em(), A, posted.id, NOW))).toBe("mateNoRoom");
    await setHeld(B, { r1: STOCK - 1000 });
    expect(await reasonOf(trade.acceptRequest(em(), OUT, posted.id, NOW))).toBe("notMember");

    // C swapped today: C cannot accept.
    await swapped(C, OUT, NOW);
    expect(await reasonOf(trade.acceptRequest(em(), C, posted.id, NOW))).toBe("tradedToday");
    // B swapped today: the request waits for tomorrow, shown not ready.
    await clearTrades();
    await swapped(B, OUT, NOW);
    expect(await reasonOf(trade.acceptRequest(em(), A, posted.id, NOW))).toBe("mateTradedToday");
    expect((await trade.tradeView(em(), A, NOW)).requests.find((r) => r.id === posted.id)?.ready).toBe(false);
    // Nothing moved on a refusal.
    expect(await held(A)).toMatchObject({ r1: STOCK, r4: STOCK });
    expect((await held(B)).r1).toBe(STOCK - 1000);
    // The next UTC day it goes through.
    const done = await trade.acceptRequest(em(), A, posted.id, NOW + 3_600 * 13);
    expect(done.got).toEqual({ r1: 900 });
  });

  test("a request bigger than 10% of the accepter's own storage: refused at accept, though the asker's is bigger", async () => {
    // B gets a silo: B's cap passes A's, so B may post more than A may take.
    await sql(`UPDATE bym.save SET buildingdata = ? WHERE userid = ? AND type = 'main'`, [
      JSON.stringify({ "0": HALL, "1": { id: 1, t: 6, x: 60, y: 0, l: 1 } }),
      B,
    ]);
    const bigCap = (await trade.tradeView(em(), B, NOW)).me!.cap;
    expect(bigCap).toBeGreaterThan(10_000);
    // Room for what comes back: B's Goo is low.
    await setHeld(B, { r1: 9_000, r4: 0 });
    const posted = await trade.postRequest(em(), B, "r1", "r4", 1_500, NOW);
    await setHeld(A, { r4: 5_000 });
    expect(await reasonOf(trade.acceptRequest(em(), A, posted.id, NOW))).toBe("overCap");
    expect((await held(A)).r4).toBe(5_000);
    // The asker's storage shrank after posting: refused for them.
    await sql(`UPDATE bym.save SET buildingdata = ? WHERE userid = ? AND type = 'main'`, [
      JSON.stringify({ "0": HALL, "1": { id: 1, t: 6, x: 60, y: 0, l: 1 } }),
      A,
    ]);
    await sql(`UPDATE bym.save SET buildingdata = ? WHERE userid = ? AND type = 'main'`, [JSON.stringify({ "0": HALL }), B]);
    expect(await reasonOf(trade.acceptRequest(em(), A, posted.id, NOW))).toBe("mateOverCap");
  });
});
