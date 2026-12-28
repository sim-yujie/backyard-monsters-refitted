import { beforeEach, describe, expect, test } from "bun:test";
import type { EntityManager } from "@mikro-orm/core";
import {
  INFERNO_ATTACKED,
  OUTPOST_ATTACKED,
  OUTPOST_TAKEN,
  YARD_ATTACKED,
  attackNoticeText,
  attackStats,
  infernoAttackNoticeText,
  noticeInfernoAttack,
  noticeOutpostAttack,
  noticeYardAttack,
  takeOutpostNotices,
  takenNoticeText,
  writeOutpostNotice,
  yardAttackNoticeText,
} from "./outpostNotices.js";

/**
 * Outposts WP8 (#187): the owner of a Map Room 2 outpost is told when it is
 * attacked or taken, through the mailbox and, once, the away notice; the
 * attacker and everyone else are told nothing. Driven over an in-memory
 * stand-in for the two mail tables.
 */

type Row = Record<string, unknown>;

const OWNER = 77;
const ATTACKER = 2505;
const OTHER = 3000;
const OUTPOST = "22913802243206";

let messages: Row[];
let threads: Row[];
let unread: Map<number, number>;

const matches = (row: Row, where: Row): boolean =>
  Object.entries(where).every(([key, value]) => {
    if (key === "$or") return (value as Row[]).some((branch) => matches(row, branch));
    if (value && typeof value === "object" && "$in" in (value as Row)) {
      return ((value as { $in: unknown[] }).$in).includes(row[key]);
    }
    return row[key] === value;
  });

const em = {
  find: async (entity: { name: string }, where: Row) =>
    (entity.name === "Thread" ? threads : messages).filter((row) => matches(row, where)),
  create: (_entity: unknown, data: Row) => {
    const row = { ...data };
    messages.push(row);
    return row;
  },
  persist: (row: Row) => {
    if (!threads.includes(row)) threads.push(row);
  },
  flush: async () => {},
  // The thread number's sequence (`nextThreadId.ts`), as Postgres answers it: a string.
  execute: async (sql: string, params: unknown[] = []) => {
    if (!sql.includes("UPDATE bym.message")) return sql.includes("nextval") ? [{ id: String(threads.length + 1) }] : [];
    const [targetid, userid, ...types] = params;
    const taken = messages.filter((row) => row.targetid === targetid && row.targetUnread === 1 && row.userid === userid && types.includes(row.messagetype));
    for (const row of taken) Object.assign(row, { targetUnread: 0, id: (row.id ??= messages.indexOf(row)) });
    return taken.map(({ id }) => ({ id }));
  },
  count: async (_entity: unknown, where: Row) => messages.filter((row) => matches(row, where)).length,
  nativeUpdate: async (_entity: unknown, where: Row, data: Row) => {
    unread.set(where.saveuserid as number, data.unreadmessages as number);
    return 1;
  },
} as unknown as EntityManager;

beforeEach(() => {
  messages = [];
  threads = [];
  unread = new Map();
});

const outpost = (overrides: Row = {}) =>
  ({ baseid: OUTPOST, saveuserid: OWNER, type: "outpost", damage: 63, mapversion: 2, ...overrides }) as never;

describe("the words", () => {
  test("an attack: who, where, the damage and the loot", () => {
    expect(attackNoticeText("Bramble", { x: 243, y: 206 }, 63.4, { r1: 1234, r4: 500 })).toEqual({
      subject: "Bramble attacked your outpost at (243, 206)",
      message: "It was left 63% damaged. 1,234 Twigs and 500 Goo were looted.",
    });
    expect(attackNoticeText("Bramble", { x: 1, y: 2 }, 10, {}).message).toBe(
      "It was left 10% damaged. Nothing was looted.",
    );
  });

  test("the numbers: whole damage, whole loot, nothing for a resource not taken, housed monsters kept", () => {
    expect(attackStats(63.4, { r1: 1234.7, r2: 0, r4: 500 }, 4)).toEqual({
      damage: 63,
      loot: { r1: 1234, r4: 500 },
      housedLost: 4,
    });
    expect(attackStats(-3, {})).toEqual({ damage: 0, loot: {}, housedLost: 0 });
  });

  test("a takeover: who and where", () => {
    expect(takenNoticeText("Bramble", { x: 243, y: 206 })).toEqual({
      subject: "Bramble took your outpost at (243, 206)",
      message: "It is theirs now, with every building on it.",
    });
  });

  test("a Map Room 1 yard attack: who, the damage and the loot, no cell (#241)", () => {
    expect(yardAttackNoticeText("Bramble", 63.4, { r1: 1234, r4: 500 })).toEqual({
      subject: "Bramble attacked your yard",
      message: "It was left 63% damaged. 1,234 Twigs and 500 Goo were looted.",
    });
    expect(yardAttackNoticeText("Bramble", 40, {}).message).toBe("It was left 40% damaged. Nothing was looted.");
  });
});

describe("a Map Room 1 yard's defence (#241)", () => {
  test("its owner gets one unread message from the game, with no cell, kept as the loot was taken", async () => {
    await noticeYardAttack(em, {
      yard: { baseid: "1234", saveuserid: OWNER, damage: 52 } as never,
      attacker: { userid: ATTACKER, username: "Bramble" },
      defenderDelta: { r1: -1234, r2: 0, r3: -20_000_000, r4: 5 },
      housedLost: 1,
      now: 40,
    });
    expect(messages).toEqual([
      expect.objectContaining({
        userid: 0,
        targetid: OWNER,
        messagetype: YARD_ATTACKED,
        targetUnread: 1,
        subject: "Bramble attacked your yard",
        message: "It was left 52% damaged. 1,234 Twigs and 10,000,000 Putty were looted.",
        attackstats: { damage: 52, loot: { r1: 1234, r3: 10_000_000 }, housedLost: 1 },
        coords: null,
        baseid: "1234",
        updatetime: 40,
      }),
    ]);
    expect(unread.get(OWNER)).toBe(1);
    const [notice] = await takeOutpostNotices(em, OWNER);
    expect(notice).toMatchObject({
      kind: "yardAttacked",
      id: "1234",
      detail: {
        x: null,
        y: null,
        text: "Bramble attacked your yard. It was left 52% damaged. 1,234 Twigs and 10,000,000 Putty were looted.",
        subject: "Bramble attacked your yard",
        stats: { damage: 52, loot: { r1: 1234, r3: 10_000_000 } },
      },
    });
  });
});

describe("a Map Room 2 yard's defence (#361)", () => {
  test("the same notice carries its defence replay, and the next load tells it once", async () => {
    await noticeYardAttack(em, {
      yard: { baseid: "1234", saveuserid: OWNER, damage: 35 } as never,
      attacker: { userid: ATTACKER, username: "Bramble" },
      defenderDelta: { r2: -800 },
      now: 50,
      replayId: 77,
    });
    expect(messages).toEqual([
      expect.objectContaining({
        targetid: OWNER,
        messagetype: YARD_ATTACKED,
        subject: "Bramble attacked your yard",
        message: "It was left 35% damaged. 800 Pebbles were looted.",
        coords: null,
        replayid: 77,
        byuserid: ATTACKER,
      }),
    ]);

    const first = await takeOutpostNotices(em, OWNER);
    expect(first).toEqual([
      {
        kind: "yardAttacked",
        id: "1234",
        t: null,
        at: 50,
        detail: {
          text: "Bramble attacked your yard. It was left 35% damaged. 800 Pebbles were looted.",
          x: null,
          y: null,
          subject: "Bramble attacked your yard",
          stats: { damage: 35, loot: { r2: 800 }, housedLost: 0 },
        },
      },
    ]);
    // Kept in the mailbox, read, with its replay.
    expect(messages[0]).toMatchObject({ targetUnread: 0, replayid: 77 });
    expect(await takeOutpostNotices(em, OWNER)).toEqual([]);
  });
});

describe("at attack end", () => {
  test("the owner, and only the owner, gets one unread message from the game", async () => {
    await noticeOutpostAttack(em, {
      outpost: outpost(),
      attacker: { userid: ATTACKER, username: "Bramble" },
      defenderDelta: { r1: -1234, r2: 0, r3: -20_000_000, r4: 0 },
      now: 1_000,
    });
    expect(messages).toEqual([
      expect.objectContaining({
        userid: 0,
        targetid: OWNER,
        messagetype: OUTPOST_ATTACKED,
        targetUnread: 1,
        userUnread: 0,
        subject: "Bramble attacked your outpost at (243, 206)",
        // Loot capped at 10,000,000 a resource, as the defender's loss is.
        message: "It was left 63% damaged. 1,234 Twigs and 10,000,000 Putty were looted.",
        coords: [243, 206],
        baseid: OUTPOST,
        attackstats: { damage: 63, loot: { r1: 1234, r3: 10_000_000 }, housedLost: 0 },
      }),
    ]);
    expect(threads).toEqual([expect.objectContaining({ userid: 0, targetid: OWNER, messagecount: 1 })]);
    expect(unread.get(OWNER)).toBe(1);
    expect(unread.has(ATTACKER)).toBe(false);
  });

  test("no notice for a main yard, a Map Room 3 outpost, or the owner's own attack", async () => {
    const attacker = { userid: ATTACKER, username: "Bramble" };
    await noticeOutpostAttack(em, { outpost: outpost({ type: "main" }), attacker, defenderDelta: {}, now: 1 });
    await noticeOutpostAttack(em, { outpost: outpost({ mapversion: 3 }), attacker, defenderDelta: {}, now: 1 });
    await noticeOutpostAttack(em, {
      outpost: outpost({ saveuserid: ATTACKER }),
      attacker,
      defenderDelta: {},
      now: 1,
    });
    expect(messages).toEqual([]);
  });
});

describe("on the owner's next load", () => {
  const leave = async (owner: number, at: number, subject = "X attacked your outpost at (1, 2)") =>
    writeOutpostNotice(em, {
      ownerId: owner,
      byUserId: ATTACKER,
      type: OUTPOST_ATTACKED,
      text: { subject, message: "It was left 5% damaged. Nothing was looted." },
      cell: { x: 1, y: 2 },
      baseid: OUTPOST,
      now: at,
    });

  test("hands the notices back once, oldest first, and marks them read", async () => {
    await leave(OWNER, 20, "B attacked your outpost at (1, 2)");
    await leave(OWNER, 10, "A attacked your outpost at (1, 2)");
    messages.sort((a, b) => (a.updatetime as number) - (b.updatetime as number));

    const first = await takeOutpostNotices(em, OWNER);
    expect(first.map((notice) => notice.detail.text)).toEqual([
      "A attacked your outpost at (1, 2). It was left 5% damaged. Nothing was looted.",
      "B attacked your outpost at (1, 2). It was left 5% damaged. Nothing was looted.",
    ]);
    expect(first[0]).toMatchObject({ kind: "outpostAttacked", id: OUTPOST, t: null, at: 10 });
    expect(first[0]!.detail).toMatchObject({ x: 1, y: 2 });
    // Written with no numbers, as a notice from before 28 Oct: only its sentence.
    expect(first[0]!.detail).not.toHaveProperty("stats");
    expect(first[0]!.detail).not.toHaveProperty("subject");
    expect(unread.get(OWNER)).toBe(0);
    // Kept in the mailbox, read.
    expect(messages.every((message) => message.targetUnread === 0)).toBe(true);

    expect(await takeOutpostNotices(em, OWNER)).toEqual([]);
  });

  test("a Map Room 1 yard's defence notice comes back as its own kind (#242)", async () => {
    await writeOutpostNotice(em, {
      ownerId: OWNER,
      byUserId: ATTACKER,
      type: YARD_ATTACKED,
      text: { subject: "Bramble attacked your yard", message: "It was left 40% damaged. Nothing was looted." },
      cell: { x: 0, y: 0 },
      baseid: "1234",
      now: 30,
    });
    const [notice] = await takeOutpostNotices(em, OWNER);
    expect(notice).toMatchObject({ kind: "yardAttacked", id: "1234", at: 30 });
    expect(notice!.detail.text).toBe("Bramble attacked your yard. It was left 40% damaged. Nothing was looted.");
    expect(unread.get(OWNER)).toBe(0);
  });

  test("an attack or takeover notice names its player for Add friend; an invitation's answer does not (#378)", async () => {
    const write = (type: string) =>
      writeOutpostNotice(em, {
        ownerId: OWNER,
        byUserId: ATTACKER,
        type,
        text: { subject: "s", message: "m" },
        cell: { x: 1, y: 2 },
        baseid: OUTPOST,
        now: 40,
      });
    await write(OUTPOST_ATTACKED);
    await write(YARD_ATTACKED);
    await write(OUTPOST_TAKEN);
    await write("inviteaccepted");
    expect(messages.map((message) => message.byuserid ?? null)).toEqual([ATTACKER, ATTACKER, ATTACKER, null]);
  });

  test("nobody else sees them: not the attacker, not a third player", async () => {
    await leave(OWNER, 10);
    expect(await takeOutpostNotices(em, ATTACKER)).toEqual([]);
    expect(await takeOutpostNotices(em, OTHER)).toEqual([]);
    expect(messages[0]).toMatchObject({ targetUnread: 1 });
  });
});

describe("an attack on a player's Inferno yard (Inferno WP 3.4)", () => {
  test("the words name the Inferno yard and its own resources", () => {
    expect(infernoAttackNoticeText("Bramble", 30.2, { r1: 1200, r2: 300 })).toEqual({
      subject: "Bramble attacked your Inferno yard",
      message: "It was left 30% damaged. 1,200 Bone and 300 Coal were looted.",
    });
    // Loot only: the damage is its own sentence, so the resource list never runs on after it (S3 browser check).
    expect(infernoAttackNoticeText("Bramble", 100, { r1: 4837, r2: 4546, r3: 1650, r4: 1141 }).message).toBe(
      "It was left 100% damaged. 4,837 Bone, 4,546 Coal, 1,650 Sulfur and 1,141 Magma were looted.",
    );
    expect(infernoAttackNoticeText("Bramble", 5, { r3: 10, r4: 2 }).message).toBe(
      "It was left 5% damaged. 10 Sulfur and 2 Magma were looted.",
    );
  });

  test("the owner is told once in the away notice, and the mailbox keeps it with the attacker named", async () => {
    await noticeInfernoAttack(em, {
      yard: { baseid: "7000", saveuserid: OWNER, damage: 30 } as never,
      attacker: { userid: ATTACKER, username: "Bramble" },
      loot: { r1: 1200 },
      housedLost: 6,
      now: 1_000,
    });
    expect(messages).toHaveLength(1);
    // The housed monsters are kept in the numbers, not told (owner, 27 Oct).
    expect(messages[0]).toMatchObject({
      message: "It was left 30% damaged. 1,200 Bone were looted.",
      attackstats: { damage: 30, loot: { r1: 1200 }, housedLost: 6 },
    });
    expect(messages[0]).toMatchObject({ messagetype: INFERNO_ATTACKED, coords: null, baseid: "7000", byuserid: ATTACKER });

    const jobs = await takeOutpostNotices(em, OWNER);
    expect(jobs.map((job) => [job.kind, job.id, job.detail.x])).toEqual([["infernoAttacked", "7000", null]]);
    expect(jobs[0]!.detail.text).toBe("Bramble attacked your Inferno yard. It was left 30% damaged. 1,200 Bone were looted.");
    expect(jobs[0]!.detail).toMatchObject({ subject: "Bramble attacked your Inferno yard", stats: { damage: 30 } });
    expect(await takeOutpostNotices(em, OWNER)).toEqual([]);
  });

  test("an attacker on their own yard is told nothing", async () => {
    await noticeInfernoAttack(em, {
      yard: { baseid: "7000", saveuserid: OWNER, damage: 30 } as never,
      attacker: { userid: OWNER, username: "Self" },
      loot: {},
      housedLost: 0,
      now: 1_000,
    });
    expect(messages).toHaveLength(0);
  });
});
