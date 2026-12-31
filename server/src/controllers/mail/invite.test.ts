import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { withClock } from "../../testing/clockSwitches.js";
import { recordSightAlliances } from "../../testing/sightAllianceMarks.js";
import { setLiveMarkSink } from "../../services/maproom/live/liveMarks.js";
import type { Context } from "koa";
import { matchesWhere } from "../../testing/matchesWhere.js";

/**
 * Invitations to move (#205) through the routes: sent with `sendmessage`
 * "migraterequest" on one of the sender's outposts, withdrawn with
 * "migraterevoke", accepted with `/base/migratetofriend` (the invited
 * player's main yard moves onto the outpost, at their charge) or declined
 * with `/base/rejectmigratetofriend`. The thread list, the thread and the
 * map say where it stands. Driven over an in-memory stand-in for the rows.
 */

const ALICE = 2505;
const BOB = 77;
const CAROL = 88;
const DAVE = 99;
const WORLD = "world-a";
const OUTPOST = "2000241208";
const SECOND_OUTPOST = "2000242208";
const BOB_OUTPOST = "2000246210";
const CAMP = "2000240208";
/** Each side's share of the move: of each resource, or in Shiny. */
const SHARE = 15_000_000;
const SHINY = 750;

type Row = Record<string, unknown>;
type Entity = { name: string; new (): object };

const now = () => Math.floor(Date.now() / 1000);

let tables: Map<string, Row[]>;
let sessions: Set<number>;

const table = (entity: Entity) => tables.get(entity.name) ?? [];

/** `matchesWhere`, reading a cell's `world` by its uuid as MikroORM does. */
const matches = (row: Row, where: Row) => {
  const { world, ...rest } = where;
  if (world !== undefined && (row.world as Row | undefined)?.uuid !== world) return false;
  return matchesWhere(row, rest);
};

const sortBy = (rows: Row[], orderBy: Record<string, string> | undefined) => {
  if (!orderBy) return rows;
  const keys = Object.entries(orderBy);
  const value = (row: Row, key: string) => {
    const raw = row[key];
    return raw instanceof Date ? raw.getTime() : Number(raw ?? 0);
  };
  return [...rows].sort((a, b) => {
    for (const [key, direction] of keys) {
      const diff = value(a, key) - value(b, key);
      if (diff !== 0) return direction === "DESC" ? -diff : diff;
    }
    return 0;
  });
};

const em = {
  find: async (entity: Entity, where: Row, options: { orderBy?: Record<string, string>; limit?: number } = {}) => {
    const rows = sortBy(
      table(entity).filter((row) => matches(row, where)),
      options.orderBy
    );
    return options.limit ? rows.slice(0, options.limit) : rows;
  },
  findOne: async (entity: Entity, where: Row) => table(entity).find((row) => matches(row, where)) ?? null,
  count: async (entity: Entity, where: Row) => table(entity).filter((row) => matches(row, where)).length,
  create: (entity: Entity, data: Row) => {
    const row = Object.assign(new entity(), data) as Row;
    tables.get(entity.name)?.push(row);
    return row;
  },
  persist: (value: unknown) => {
    for (const one of [value].flat() as Row[]) {
      const rows = tables.get(one?.constructor?.name ?? "");
      if (rows && !rows.includes(one)) rows.push(one);
    }
  },
  remove: (value: unknown) => {
    for (const one of [value].flat() as Row[]) {
      for (const rows of tables.values()) {
        const at = rows.indexOf(one);
        if (at >= 0) rows.splice(at, 1);
      }
    }
  },
  nativeUpdate: async (entity: Entity, where: Row, data: Row) => {
    const rows = table(entity).filter((row) => matches(row, where));
    for (const row of rows) Object.assign(row, data);
    return rows.length;
  },
  flush: async () => {},
  // What the outpost income reads as an accepted invitation settles the outpost: the inviter's other outposts.
  tryFlush: async () => {},
  // The inviter's bell (`notifications.ts`).
  getConnection: () => ({ execute: async () => [] }),
  nativeDelete: async () => 0,
  insertMany: async (entity: Entity, list: Row[]) => {
    tables.get(entity.name)?.push(...list);
    return list.map((_, i) => i + 1);
  },
  createQueryBuilder: (entity: Entity) => {
    let wanted: Row = {};
    const builder = {
      select: () => builder,
      where: (where: Row) => ((wanted = where), builder),
      execute: async () => table(entity).filter((row) => matches(row, wanted)).map((row) => ({ buildingdata: {}, ...row })),
    };
    return builder;
  },
  getUnitOfWork: () => ({ getById: () => undefined }),
  populate: async () => {},
  // The moderators list (beta 7): nobody here is a moderator.
  // The thread number's sequence (`nextThreadId.ts`): one past the highest thread, as Postgres answers it (a string).
  execute: async (sql: string) =>
    sql.includes("nextval") ? [{ id: String(Math.max(0, ...(tables.get("Thread") ?? []).map((row) => Number(row.threadid))) + 1) }] : [],
  transactional: async <T>(run: (tx: object) => Promise<T>): Promise<T> => run(em),
};

const { attackSessionKey, serialiseAttackSession } = await import("../../services/base/attackSession.js");

/**
 * Redis as the attack session store reads it: a yard in `sessions` has an
 * attack running. Stubbed here rather than the store itself, whose module
 * mock would outlive this file.
 */
/** Keys `invalidateSight` dropped, in call order. */
let delCalls: string[];

const redis = {
  get: async (key: string) => {
    const basesaveid = [...sessions].find((id) => attackSessionKey(id) === key);
    return basesaveid === undefined ? null : serialiseAttackSession({ attackerid: DAVE, attackid: 1, startedat: 0 });
  },
  // An accepted invitation invalidates both players' Map Room 2 fog of war
  // sight cache (issue #329, #330 WP1).
  del: async (key: string) => {
    delCalls.push(key);
    return 0;
  },
};

mock.module("../../server.js", () => ({ postgres: { em }, redis }));

const { sendMessage } = await import("./sendMessage.js");
const { getMessageThreads } = await import("./getMessageThreads.js");
const { getMessageThread } = await import("./getMessageThread.js");
const { migrateToFriend, rejectMigrateToFriend } = await import("../maproom/v2/migrateToFriend.js");
const { pendingInvitesOn, voidOutpostInvites, INVITE_LIFETIME } = await import("../../services/mail/inviteRules.js");

const rows = (name: string) => tables.get(name)!;
const user = (userid: number) => rows("User").find((row) => row.userid === userid)!;
const mainOf = (userid: number) => user(userid).save as Row;
const cellOf = (baseid: string) => rows("WorldMapCell").find((row) => row.baseid === baseid);
const invites = () => rows("Message").filter((row) => row.messagetype === "migraterequest");

const run = async (controller: (ctx: Context) => Promise<void>, from: number, body: Row) => {
  const ctx = { authUser: user(from), request: { body }, status: 0, body: undefined as unknown };
  await controller(ctx as unknown as Context);
  return ctx.body as Row;
};

const send = (from: number, body: Row) =>
  run(sendMessage, from, {
    threadid: "0",
    targetid: "0",
    subject: "Let's Join Forces",
    message: "Move your main yard next to mine and we can work together to dominate the world map!",
    targetbaseid: "0",
    ...body,
  });

/** Alice invites a player to her outpost, in a new thread. */
const invite = (to = BOB, baseid = OUTPOST, from = ALICE, offer: Row = { hostpayment: "resources", hostprice: String(SHARE) }) =>
  send(from, { type: "migraterequest", targetid: String(to), baseid, ...offer });

/**
 * An invitation as an older version stored it. Before Beta 13: no price on
 * it, and how Alice chose to pay (null before both paid). From Beta 13 to
 * patch 13.7: resources, at 15M plus 1% for each of her outposts.
 */
const oldInvite = async (hostpayment: "shiny" | "resources" | null, hostprice: number | null = null) => {
  const threadid = (await invite()).threadid as number;
  Object.assign(invites().at(-1)!, { hostpayment, hostprice });
  return threadid;
};

const revoke = (from: number, threadid: number) =>
  send(from, { type: "migraterevoke", threadid: String(threadid), message: "Never mind." });

const accept = (from: number, threadid: number, posted: Row = { price: String(SHARE) }) =>
  run(migrateToFriend, from, { threadid: String(threadid), ...posted });

const decline = (from: number, threadid: number) => run(rejectMigrateToFriend, from, { threadid: String(threadid) });

/**
 * The thread list, as `from` sees it. The route rewrites each last message's
 * `userid` for the answer and never flushes; here the rows are the entities,
 * so they are put back as they were.
 */
const threadList = async (from: number) => {
  const before = rows("Message").map((row) => [row, { userid: row.userid, targetid: row.targetid }] as const);
  const threads = (await run(getMessageThreads, from, {})).threads as Record<string, Row>;
  for (const [row, ids] of before) Object.assign(row, ids);
  return threads;
};

const threadMessages = async (from: number, threadid: number) =>
  Object.values((await run(getMessageThread, from, { threadid: String(threadid) })).thread as Record<string, Row>);

const noticesTo = (userid: number) =>
  rows("Message").filter((row) => row.userid === 0 && row.targetid === userid);

const mainSave = (userid: number, basesaveid: number, x: number, y: number, over: Row = {}): Row => ({
  basesaveid,
  baseid: `20${String(basesaveid).padStart(8, "0")}`,
  userid,
  saveuserid: userid,
  type: "main",
  worldid: WORLD,
  mapversion: 2,
  credits: 2_000,
  resources: { r1: 25_000_000, r2: 25_000_000, r3: 25_000_000, r4: 25_000_000 },
  outposts: [],
  buildingresources: {},
  homebase: [String(x), String(y)],
  cantmovetill: 0,
  attackid: 0,
  attacks: [],
  unreadmessages: 0,
  ...over,
});

const outpostSave = (baseid: string, userid: number, basesaveid: number): Row => ({
  basesaveid,
  baseid,
  userid,
  saveuserid: userid,
  type: "outpost",
  worldid: WORLD,
  mapversion: 2,
  attackid: 0,
  attacks: [],
});

const cell = (baseid: string, uid: number, x: number, y: number, base_type: number, save: Row | null, world = WORLD): Row => ({
  baseid,
  uid,
  x,
  y,
  terrainHeight: 100 + x,
  base_type,
  map_version: 2,
  world: { uuid: world },
  save,
});

beforeEach(async () => {
  sessions = new Set();
  delCalls = [];
  const aliceMain = mainSave(ALICE, 2526, 241, 207, {
    outposts: [
      [241, 208, OUTPOST],
      [242, 208, SECOND_OUTPOST],
    ],
    buildingresources: { [`b${OUTPOST}`]: { r1: 5 }, [`b${SECOND_OUTPOST}`]: { r1: 6 } },
  });
  const bobMain = mainSave(BOB, 300, 246, 211, { outposts: [[246, 210, BOB_OUTPOST]] });
  const carolMain = mainSave(CAROL, 400, 10, 10, { worldid: "world-b" });
  const daveMain = mainSave(DAVE, 500, 250, 250, { mapversion: 1 });
  const outpost = outpostSave(OUTPOST, ALICE, 900);
  const second = outpostSave(SECOND_OUTPOST, ALICE, 901);
  const bobsOutpost = outpostSave(BOB_OUTPOST, BOB, 902);
  const camp = { ...outpostSave(CAMP, 0, 903), type: "tribe" };

  tables = new Map<string, Row[]>([
    ["Save", [aliceMain, bobMain, carolMain, daveMain, outpost, second, bobsOutpost, camp]],
    ["User", [
      { userid: ALICE, username: "alice", blockedUsers: [], alliance_id: null, shiny_locked: false, save: aliceMain },
      { userid: BOB, username: "bob", blockedUsers: [], alliance_id: null, shiny_locked: false, save: bobMain },
      { userid: CAROL, username: "carol", blockedUsers: [], alliance_id: null, shiny_locked: false, save: carolMain },
      { userid: DAVE, username: "dave", blockedUsers: [], alliance_id: null, shiny_locked: false, save: daveMain },
    ]],
    ["WorldMapCell", [
      cell(aliceMain.baseid as string, ALICE, 241, 207, 2, aliceMain),
      cell(bobMain.baseid as string, BOB, 246, 211, 2, bobMain),
      cell(carolMain.baseid as string, CAROL, 10, 10, 2, carolMain, "world-b"),
      cell(OUTPOST, ALICE, 241, 208, 3, outpost),
      cell(SECOND_OUTPOST, ALICE, 242, 208, 3, second),
      cell(BOB_OUTPOST, BOB, 246, 210, 3, bobsOutpost),
      cell(CAMP, 0, 240, 208, 1, camp),
    ]],
    ["Thread", []],
    ["Message", []],
    ["Notification", []],
  ]);
});

describe("sending an invitation", () => {
  test("a new thread holding the invitation: its outpost, where, and waiting", async () => {
    const body = await invite();

    expect(body).toEqual({ error: 0, messageid: 0, threadid: 1 });
    expect(invites()).toMatchObject([
      {
        threadid: 1,
        userid: ALICE,
        targetid: BOB,
        baseid: OUTPOST,
        worldid: WORLD,
        coords: [241, 208],
        migratestate: "requested",
        hostpayment: "resources",
        hostprice: SHARE,
      },
    ]);
    expect(mainOf(BOB).unreadmessages).toBe(1);
    // Nothing is charged until it is accepted.
    expect((mainOf(ALICE).resources as Row).r1).toBe(25_000_000);
  });

  test("alliance mates may invite each other: the leave-alliance rule is gone", async () => {
    user(ALICE).alliance_id = 3;
    user(BOB).alliance_id = 3;
    const threadid = (await invite()).threadid as number;

    expect(await accept(BOB, threadid)).toMatchObject({ error: 0 });
  });

  test("refused softly, nothing written, when the inviter cannot pay their share", async () => {
    (mainOf(ALICE).resources as Row).r2 = SHARE - 1;
    expect(await invite()).toMatchObject({
      error: 1,
      reason: "notEnoughResources",
      price: SHARE,
      message: "Your share costs 15,000,000 of each resource, but you can store only 4,010,000 of each. Nothing was sent.",
    });
    expect(invites()).toEqual([]);
  });

  test("in Shiny: kept on the invitation, charged to nobody yet", async () => {
    expect(await invite(BOB, OUTPOST, ALICE, { hostpayment: "shiny", hostprice: String(SHINY) })).toMatchObject({ error: 0 });
    expect(invites()).toMatchObject([{ hostpayment: "shiny", hostprice: SHINY }]);
    expect(mainOf(ALICE).credits).toBe(2_000);
  });

  test("in Shiny, short of it or with it locked: refused softly, nothing written", async () => {
    const shiny = { hostpayment: "shiny", hostprice: String(SHINY) };
    mainOf(ALICE).credits = SHINY - 1;
    expect(await invite(BOB, OUTPOST, ALICE, shiny)).toMatchObject({
      error: 1,
      reason: "notEnoughShiny",
      message: "You need 750 Shiny for your share of the move. Nothing was sent.",
    });
    mainOf(ALICE).credits = 2_000;
    user(ALICE).shiny_locked = true;
    expect(await invite(BOB, OUTPOST, ALICE, shiny)).toMatchObject({ error: 1, reason: "shinyLocked" });
    expect(invites()).toEqual([]);
    // Resources still do.
    expect(await invite()).toMatchObject({ error: 0 });
  });

  test("refused softly with the real price when it is above the one shown", async () => {
    expect(await invite(BOB, OUTPOST, ALICE, { hostpayment: "resources", hostprice: "14000000" })).toMatchObject({
      error: 1,
      reason: "priceChanged",
      price: SHARE,
    });
    expect(invites()).toEqual([]);
  });

  test("from a page left open across the release: kept at the new price", async () => {
    // Beta 13 to patch 13.7: no way to pay named, and a higher price.
    await invite(BOB, OUTPOST, ALICE, { hostprice: "15300000" });
    // Before Beta 13: the way to pay, and no price.
    await invite(BOB, SECOND_OUTPOST, ALICE, { hostpayment: "shiny" });
    expect(invites()).toMatchObject([
      { hostpayment: "resources", hostprice: SHARE },
      { hostpayment: "shiny", hostprice: SHINY },
    ]);
  });

  test("into a thread the pair already has", async () => {
    const threadid = (await send(ALICE, { type: "message", targetid: String(BOB) })).threadid as number;
    await send(ALICE, { type: "migraterequest", threadid: String(threadid), baseid: OUTPOST, hostprice: String(SHARE) });

    expect(invites()).toMatchObject([{ threadid, targetid: BOB }]);
  });

  test("refused softly, and nothing written, for an outpost not hers, herself, another world, Map Room 1", async () => {
    const refusals = [
      [await invite(BOB, BOB_OUTPOST), "notYourOutpost"],
      [await invite(BOB, CAMP), "notYourOutpost"],
      [await invite(BOB, "2000000000"), "notYourOutpost"],
      [await send(ALICE, { type: "migraterequest", targetid: String(BOB) }), "notYourOutpost"],
      [await invite(CAROL), "otherWorld"],
      [await invite(DAVE), "notMapRoom2"],
    ];

    for (const [body, reason] of refusals) expect(body).toMatchObject({ error: 1, reason });
    expect(invites()).toEqual([]);
  });

  test("an outpost holds one invitation waiting: a second is refused, whoever it is to", async () => {
    await invite(BOB);

    await expect(invite(BOB)).rejects.toMatchObject({ status: 409 });
    expect(invites()).toHaveLength(1);

    // Her other outpost is free to offer.
    expect(await invite(BOB, SECOND_OUTPOST)).toMatchObject({ error: 0 });
  });

  test("once it lapses, is withdrawn or declined, the outpost may be offered again", async () => {
    const first = (await invite(BOB)).threadid as number;
    invites()[0]!.updatetime = now() - INVITE_LIFETIME;
    const second = (await invite(BOB)).threadid as number;
    await revoke(ALICE, second);
    const third = (await invite(BOB)).threadid as number;
    await decline(BOB, third);

    expect(await invite(BOB)).toMatchObject({ error: 0 });
    expect(new Set([first, second, third]).size).toBe(3);
  });
});

describe("withdrawing an invitation", () => {
  test("its sender withdraws it, and the thread says so", async () => {
    const threadid = (await invite()).threadid as number;
    expect(await revoke(ALICE, threadid)).toMatchObject({ error: 0 });

    expect(invites()[0]).toMatchObject({ migratestate: "revoked" });
    expect(rows("Message").at(-1)).toMatchObject({ messagetype: "migraterevoke", userid: ALICE, targetid: BOB, message: "Never mind." });
  });

  test("not by the one invited, not twice, and not once answered", async () => {
    const threadid = (await invite()).threadid as number;
    await expect(revoke(BOB, threadid)).rejects.toMatchObject({ status: 403 });

    await revoke(ALICE, threadid);
    await expect(revoke(ALICE, threadid)).rejects.toMatchObject({ status: 409 });
  });

  test("not in a thread with no invitation", async () => {
    const threadid = (await send(ALICE, { type: "message", targetid: String(BOB) })).threadid as number;
    await expect(revoke(ALICE, threadid)).rejects.toMatchObject({ status: 404 });
  });
});

describe("accepting an invitation", () => {
  test("paid in resources by both: the main yard moves onto the outpost, which is gone, and Alice is told", async () => {
    const threadid = (await invite()).threadid as number;
    const home = cellOf(mainOf(BOB).baseid as string)!;

    expect(await accept(BOB, threadid)).toEqual({ error: 0, coords: [241, 208] });

    const paid = { r1: 10_000_000, r2: 10_000_000, r3: 10_000_000, r4: 10_000_000 };
    expect(mainOf(BOB).resources).toEqual(paid);
    expect(mainOf(BOB).credits).toBe(2_000);
    // Alice pays her own share too.
    expect(mainOf(ALICE).resources).toEqual(paid);
    expect(mainOf(ALICE).credits).toBe(2_000);
    expect(home).toMatchObject({ x: 241, y: 208, terrainHeight: 341 });
    expect(mainOf(BOB).homebase).toEqual(["241", "208"]);
    expect(mainOf(BOB).cantmovetill as number).toBeGreaterThan(now());
    // Bob's own outpost stays his.
    expect(mainOf(BOB).outposts).toEqual([[246, 210, BOB_OUTPOST]]);

    expect(cellOf(OUTPOST)).toBeUndefined();
    expect(rows("Save").some((row) => row.baseid === OUTPOST)).toBe(false);
    expect(mainOf(ALICE).outposts).toEqual([[242, 208, SECOND_OUTPOST]]);
    expect(Object.keys(mainOf(ALICE).buildingresources as Row).filter((key) => key !== "t")).toEqual([`b${SECOND_OUTPOST}`]);

    expect(invites()[0]).toMatchObject({ migratestate: "accepted" });
    expect(noticesTo(ALICE)).toMatchObject([
      { messagetype: "inviteaccepted", subject: "bob accepted your invitation to (241, 208)", coords: [241, 208] },
    ]);
  });

  test("an upgrade that finished on the outpost unseen pays Alice, not Bob, before it goes", () =>
    withClock(["attacks"], async () => {
      const threadid = (await invite()).threadid as number;
      const outpost = rows("Save").find((row) => row.baseid === OUTPOST)!;
      // A Sniper Tower's upgrade to level 2, over an hour ago.
      Object.assign(outpost, { savetime: now() - 7200, buildingdata: { "5": { id: 5, t: 21, X: 0, Y: 0, l: 1, cU: 3600, cL: 3600 } } });
      Object.assign(mainOf(ALICE), { points: "1000", basevalue: "1000" });
      Object.assign(mainOf(BOB), { points: "1000", basevalue: "1000" });

      expect(await accept(BOB, threadid)).toEqual({ error: 0, coords: [241, 208] });

      expect(Number(mainOf(ALICE).points)).toBeGreaterThan(1000);
      expect(mainOf(BOB).points).toBe("1000");
      expect(mainOf(ALICE).buildingresources).not.toHaveProperty(`b${OUTPOST}`);
      // And her bell says so.
      expect(rows("Notification")).toMatchObject([{ userid: ALICE, baseid: OUTPOST, kind: "jobs", jobs: [{ kind: "upgrade", id: 5 }] }]);
    }));

  test("a refused invitation leaves the outpost's finished upgrade waiting for its owner", () =>
    withClock(["attacks"], async () => {
      const threadid = (await invite()).threadid as number;
      const outpost = rows("Save").find((row) => row.baseid === OUTPOST)!;
      Object.assign(outpost, { savetime: now() - 7200, buildingdata: { "5": { id: 5, t: 21, X: 0, Y: 0, l: 1, cU: 3600, cL: 3600 } } });
      Object.assign(mainOf(ALICE), { points: "1000", basevalue: "1000", resources: { r1: 0, r2: 0, r3: 0, r4: 0 } });

      expect(await accept(BOB, threadid)).toMatchObject({ error: 1, reason: "hostCantPay" });
      expect(mainOf(ALICE).points).toBe("1000");
      expect((outpost.buildingdata as Record<string, Row>)["5"]).toMatchObject({ l: 1, cU: 3600 });
    }));

  test("each side pays its own way: both Shiny, or one of each", async () => {
    const pay = { shiny: { shiny: "1", price: String(SHINY) }, resources: { price: String(SHARE) } } as const;
    const left = (who: number) => [mainOf(who).credits, (mainOf(who).resources as Row).r1, (mainOf(who).resources as Row).r4];
    const inShiny = [1_250, 25_000_000, 25_000_000];
    const inResources = [2_000, 10_000_000, 10_000_000];

    const first = (await invite(BOB, OUTPOST, ALICE, { hostpayment: "shiny", hostprice: String(SHINY) })).threadid as number;
    expect(await accept(BOB, first, pay.shiny)).toMatchObject({ error: 0 });
    expect(left(ALICE)).toEqual(inShiny);
    expect(left(BOB)).toEqual(inShiny);
    // A second press finds it answered, and charges nothing more.
    await expect(accept(BOB, first, pay.shiny)).rejects.toMatchObject({ status: 409 });
    expect(left(BOB)).toEqual(inShiny);

    for (const who of [ALICE, BOB])
      Object.assign(mainOf(who), { credits: 2_000, cantmovetill: 0, resources: { r1: 25_000_000, r2: 25_000_000, r3: 25_000_000, r4: 25_000_000 } });
    const second = (await invite(BOB, SECOND_OUTPOST)).threadid as number;
    expect(await accept(BOB, second, pay.shiny)).toMatchObject({ error: 0 });
    expect(left(ALICE)).toEqual(inResources);
    expect(left(BOB)).toEqual(inShiny);
  });

  test("Bob's Shiny is short or locked: refused in plain words, nobody charged, still open", async () => {
    const threadid = (await invite()).threadid as number;
    const shiny = { shiny: "1", price: String(SHINY) };
    mainOf(BOB).credits = SHINY - 1;
    expect(await accept(BOB, threadid, shiny)).toMatchObject({
      error: 1,
      reason: "notEnoughShiny",
      message: "You need 750 Shiny for your share of the move. Nothing was charged.",
    });
    mainOf(BOB).credits = 2_000;
    user(BOB).shiny_locked = true;
    expect(await accept(BOB, threadid, shiny)).toMatchObject({
      error: 1,
      reason: "shinyLocked",
      message: "Your Shiny is locked, so it cannot be spent. Nothing was charged.",
    });
    for (const who of [ALICE, BOB]) {
      expect(mainOf(who).credits).toBe(2_000);
      expect((mainOf(who).resources as Row).r1).toBe(25_000_000);
    }
    expect(invites()[0]).toMatchObject({ migratestate: "requested" });
  });

  test("a page that shows a lower price: refused with the real one, nobody charged", async () => {
    const threadid = (await invite()).threadid as number;
    expect(await accept(BOB, threadid, { price: "1" })).toMatchObject({ error: 1, reason: "priceChanged", price: SHARE });
    expect(await accept(BOB, threadid, { shiny: "1", price: "1" })).toMatchObject({ error: 1, reason: "priceChanged", price: SHINY });
    expect((mainOf(BOB).resources as Row).r1).toBe(25_000_000);
    expect(mainOf(BOB).credits).toBe(2_000);
  });

  describe("on a page left open across the release: the new price is charged", () => {
    test.each([
      ["Beta 13 to patch 13.7, one outpost", { price: "15150000" }, 2_000, 10_000_000],
      ["Beta 13 to patch 13.7, 300 outposts", { price: "60000000" }, 2_000, 10_000_000],
      ["before Beta 13, resources", { shiny: "0" }, 2_000, 10_000_000],
      ["before Beta 13, Shiny", { shiny: "1" }, 1_250, 25_000_000],
    ])("%s", async (_page, posted, credits, r1) => {
      const threadid = (await invite()).threadid as number;
      expect(await accept(BOB, threadid, posted)).toMatchObject({ error: 0 });
      expect(mainOf(BOB).credits).toBe(credits);
      expect((mainOf(BOB).resources as Row).r1).toBe(r1);
    });
  });

  describe("sent before the release, still waiting", () => {
    test.each([15_300_000, 60_000_000])("Beta 13 to patch 13.7, at %i: both pay the flat 15M", async (hostprice) => {
      const threadid = await oldInvite("resources", hostprice);

      expect(await accept(BOB, threadid, { price: "15150000" })).toMatchObject({ error: 0 });
      for (const who of [ALICE, BOB]) {
        expect((mainOf(who).resources as Row).r1).toBe(10_000_000);
        expect(mainOf(who).credits).toBe(2_000);
      }
    });

    test("Beta 13 to patch 13.7: Alice holds the new price but not the one stored, and it still goes through", async () => {
      const threadid = await oldInvite("resources", 60_000_000);
      mainOf(ALICE).resources = { r1: SHARE, r2: SHARE, r3: SHARE, r4: SHARE };

      expect(await accept(BOB, threadid)).toMatchObject({ error: 0 });
      expect(mainOf(ALICE).resources).toEqual({ r1: 0, r2: 0, r3: 0, r4: 0 });
    });

    test("before Beta 13, Alice chose Shiny: 750 Shiny from her, Bob as he likes", async () => {
      const threadid = await oldInvite("shiny");

      expect(await accept(BOB, threadid)).toMatchObject({ error: 0 });
      expect(mainOf(ALICE).credits).toBe(1_250);
      expect((mainOf(ALICE).resources as Row).r1).toBe(25_000_000);
      expect(mainOf(BOB).credits).toBe(2_000);
      expect((mainOf(BOB).resources as Row).r1).toBe(10_000_000);
    });

    test("before Beta 13, Alice chose resources: the flat 15M", async () => {
      const threadid = await oldInvite("resources");

      expect(await accept(BOB, threadid)).toMatchObject({ error: 0 });
      expect((mainOf(ALICE).resources as Row).r1).toBe(10_000_000);
    });

    test.each([
      ["resources", { price: "10000000" }, 2_000, 15_000_000],
      ["resources, on a page from Beta 13 to patch 13.7", { price: "10100000" }, 2_000, 15_000_000],
      ["Shiny", { shiny: "1", price: "1200" }, 800, 25_000_000],
    ])("before both paid: Bob alone, 10M or 1,200 Shiny (%s)", async (_way, posted, credits, r1) => {
      const threadid = await oldInvite(null);

      expect(await accept(BOB, threadid, posted)).toMatchObject({ error: 0 });
      expect(mainOf(BOB).credits).toBe(credits);
      expect((mainOf(BOB).resources as Row).r1).toBe(r1);
      expect((mainOf(ALICE).resources as Row).r1).toBe(25_000_000);
      expect(mainOf(ALICE).credits).toBe(2_000);
    });

    test("Alice's Shiny is short or locked by now: refused softly, nothing charged, still open", async () => {
      const threadid = await oldInvite("shiny");
      mainOf(ALICE).credits = 749;
      expect(await accept(BOB, threadid)).toMatchObject({ error: 1, reason: "hostCantPay" });
      mainOf(ALICE).credits = 2_000;
      user(ALICE).shiny_locked = true;
      expect(await accept(BOB, threadid)).toMatchObject({ error: 1, reason: "hostCantPay" });

      expect((mainOf(BOB).resources as Row).r1).toBe(25_000_000);
      expect(mainOf(ALICE).credits).toBe(2_000);
      expect(invites()[0]).toMatchObject({ migratestate: "requested" });
    });
  });

  test("refused softly when Alice can no longer pay her share: nothing charged, still open", async () => {
    const threadid = (await invite()).threadid as number;
    (mainOf(ALICE).resources as Row).r3 = 100;

    expect(await accept(BOB, threadid)).toMatchObject({ error: 1, reason: "hostCantPay" });
    expect((mainOf(BOB).resources as Row).r1).toBe(25_000_000);
    expect((mainOf(ALICE).resources as Row).r1).toBe(25_000_000);
    expect(invites()[0]).toMatchObject({ migratestate: "requested" });
  });

  test("refused softly, with nothing charged or moved and the invitation still open", async () => {
    const threadid = (await invite()).threadid as number;
    const untouched = () => {
      expect(invites()[0]).toMatchObject({ migratestate: "requested" });
      expect(mainOf(BOB).credits).toBe(2_000);
      expect((mainOf(BOB).resources as Row).r1).toBe(25_000_000);
      expect(cellOf(mainOf(BOB).baseid as string)).toMatchObject({ x: 246, y: 211 });
      expect(cellOf(OUTPOST)).toBeDefined();
    };

    // One clock read, used for both: the two reads could land either side of
    // a second boundary and the answer would be one off.
    const retryat = now() + 3_600;
    mainOf(BOB).cantmovetill = retryat;
    expect(await accept(BOB, threadid)).toMatchObject({ error: 1, reason: "coolingDown", retryat });
    mainOf(BOB).cantmovetill = 0;

    sessions.add(900);
    expect(await accept(BOB, threadid)).toMatchObject({ error: 1, reason: "underAttack" });
    sessions.clear();
    sessions.add(300);
    expect(await accept(BOB, threadid)).toMatchObject({ error: 1, reason: "underAttack" });
    sessions.clear();

    (mainOf(BOB).resources as Row).r4 = SHARE - 1;
    expect(await accept(BOB, threadid)).toMatchObject({ error: 1, reason: "notEnoughResources" });
    (mainOf(BOB).resources as Row).r4 = 25_000_000;

    untouched();
    expect(noticesTo(ALICE)).toEqual([]);
    // Once all is well it goes through.
    expect(await accept(BOB, threadid)).toMatchObject({ error: 0 });
  });

  test("only the one invited may accept", async () => {
    const threadid = (await invite()).threadid as number;
    await expect(accept(ALICE, threadid)).rejects.toMatchObject({ status: 403 });
  });

  test("closed once accepted, declined, withdrawn, lapsed or void", async () => {
    // Alice invites five times; she can pay each share when sending.
    mainOf(ALICE).resources = { r1: 99_000_000, r2: 99_000_000, r3: 99_000_000, r4: 99_000_000 };
    const accepted = (await invite()).threadid as number;
    await accept(BOB, accepted);
    await expect(accept(BOB, accepted)).rejects.toMatchObject({ status: 409 });

    const declined = (await invite(BOB, SECOND_OUTPOST)).threadid as number;
    await decline(BOB, declined);
    await expect(accept(BOB, declined)).rejects.toMatchObject({ status: 409 });
    await expect(decline(BOB, declined)).rejects.toMatchObject({ status: 409 });

    const withdrawn = (await invite(BOB, SECOND_OUTPOST)).threadid as number;
    await revoke(ALICE, withdrawn);
    await expect(accept(BOB, withdrawn)).rejects.toMatchObject({ status: 409 });

    mainOf(BOB).cantmovetill = 0;
    const lapsed = (await invite(BOB, SECOND_OUTPOST)).threadid as number;
    invites().at(-1)!.updatetime = now() - INVITE_LIFETIME - 1;
    await expect(accept(BOB, lapsed)).rejects.toMatchObject({ status: 409 });

    // Taken from Alice: void, whatever else holds.
    const taken = (await invite(BOB, SECOND_OUTPOST)).threadid as number;
    const second = rows("Save").find((row) => row.baseid === SECOND_OUTPOST)!;
    second.saveuserid = DAVE;
    await expect(accept(BOB, taken)).rejects.toMatchObject({ status: 409 });
    expect(second.saveuserid).toBe(DAVE);
  });
});

/**
 * A successful accept moves the invitee's main yard and shrinks the
 * inviter's outposts, so both players' Map Room 2 fog of war sight cache is
 * dropped (issue #329, #330 WP1) — the inviter's own, since
 * `migrateToFriend.ts` never loads their full `User`, only their `Save`.
 */
describe("accepting an invitation: sight cache invalidation (#329, #330 WP1)", () => {
  test("drops both the invitee's and the inviter's own cached sight", async () => {
    const threadid = (await invite()).threadid as number;

    expect(await accept(BOB, threadid)).toMatchObject({ error: 0 });

    expect(delCalls).toContain(`sight:${BOB}`);
    expect(delCalls).toContain(`sight:${ALICE}`);
  });

  test("...and the inviter's alliance too, if they have one", async () => {
    // Not the invitee's: both `inviteSendRefusal` and `inviteAcceptRefusal`
    // already refuse an allied invitee, so a real accept never reaches
    // `invalidateSight` with one — only the inviter's alliance is live here.
    const threadid = (await invite()).threadid as number;
    user(ALICE).alliance_id = 9;
    const allies = recordSightAlliances();

    expect(await accept(BOB, threadid)).toMatchObject({ error: 0 });

    expect(delCalls).toContain(`sight:${BOB}`);
    expect(delCalls).toContain(`sight:${ALICE}`);
    expect(allies).toContain(9);
  });

  test("a soft refusal invalidates neither", async () => {
    const threadid = (await invite()).threadid as number;
    mainOf(BOB).cantmovetill = now() + 3_600;

    expect(await accept(BOB, threadid)).toMatchObject({ error: 1, reason: "coolingDown" });

    expect(delCalls).toEqual([]);
  });
});

describe("declining an invitation", () => {
  test("Alice keeps her outpost and is told", async () => {
    const threadid = (await invite()).threadid as number;

    expect(await decline(BOB, threadid)).toEqual({ error: 0 });
    expect(invites()[0]).toMatchObject({ migratestate: "rejected" });
    expect(cellOf(OUTPOST)?.uid).toBe(ALICE);
    expect(noticesTo(ALICE)).toMatchObject([
      { messagetype: "invitedeclined", subject: "bob declined your invitation to (241, 208)" },
    ]);
  });

  test("only by the one invited", async () => {
    const threadid = (await invite()).threadid as number;
    await expect(decline(ALICE, threadid)).rejects.toMatchObject({ status: 403 });
  });
});

describe("what the mailbox and the map are told", () => {
  test("the thread list and the thread give where it stands and when it lapses, to both sides", async () => {
    const threadid = (await invite()).threadid as number;
    const lapses = (invites()[0]!.updatetime as number) + INVITE_LIFETIME;

    for (const who of [ALICE, BOB]) {
      expect((await threadList(who))[threadid]).toMatchObject({ migratestate: "requested", migrateexpire: lapses });
      expect(await threadMessages(who, threadid)).toMatchObject([
        { messagetype: "migraterequest", migratestate: "requested", migrateexpire: lapses, coords: [241, 208] },
      ]);
    }

    // The price kept on it stays on the server.
    expect((await threadMessages(BOB, threadid))[0]).not.toHaveProperty("hostprice");

    // A reply after it: the list still speaks of the invitation.
    await send(BOB, { type: "message", threadid: String(threadid), message: "Thinking about it." });
    expect((await threadList(BOB))[threadid]).toMatchObject({ migratestate: "requested", messagetype: "message" });
  });

  test("lapsed and void are read, not written", async () => {
    const threadid = (await invite()).threadid as number;
    rows("Save").find((row) => row.baseid === OUTPOST)!.saveuserid = DAVE;
    expect((await threadList(BOB))[threadid]).toMatchObject({ migratestate: "void" });

    rows("Save").find((row) => row.baseid === OUTPOST)!.saveuserid = ALICE;
    invites()[0]!.updatetime = now() - INVITE_LIFETIME;
    expect((await threadList(ALICE))[threadid]).toMatchObject({ migratestate: "expired" });
    expect(invites()[0]).toMatchObject({ migratestate: "requested" });
  });

  test("an outpost taken and won back does not bring its invitation back", async () => {
    const threadid = (await invite()).threadid as number;
    await voidOutpostInvites(em as never, OUTPOST);

    expect((await threadList(ALICE))[threadid]).toMatchObject({ migratestate: "void" });
    await expect(accept(BOB, threadid)).rejects.toMatchObject({ status: 409 });
    expect(await invite(BOB)).toMatchObject({ error: 0 });
  });

  test("the map's pending mark: the thread of each invitation still waiting on the player's own outposts", async () => {
    const threadid = (await invite()).threadid as number;
    const withdrawn = (await invite(BOB, SECOND_OUTPOST)).threadid as number;
    await revoke(ALICE, withdrawn);

    const pending = await pendingInvitesOn(em as never, ALICE, [OUTPOST, SECOND_OUTPOST], now());
    expect([...pending]).toEqual([[OUTPOST, threadid]]);
    expect([...(await pendingInvitesOn(em as never, BOB, [OUTPOST], now()))]).toEqual([]);

    invites()[0]!.updatetime = now() - INVITE_LIFETIME;
    expect([...(await pendingInvitesOn(em as never, ALICE, [OUTPOST], now()))]).toEqual([]);
  });
});

afterEach(() => setLiveMarkSink(null));
