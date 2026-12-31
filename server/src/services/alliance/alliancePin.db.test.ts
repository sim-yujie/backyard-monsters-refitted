import { afterAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";

import ormConfig from "../../mikro-orm.config.js";
import { AllianceMessageType } from "../../enums/Alliance.js";
import { ChatControlType } from "../../enums/Chat.js";
import { memoryRedis } from "../../testing/memoryRedis.js";
import type { ChatClient } from "../../chat/chatState.js";

/**
 * The pinned message of an alliance's chat (beta 14) against a real Postgres:
 * who may pin, one at a time, what survives and what does not, and what the
 * room hears.
 *
 * Opt-in, like the other `*.db.test.ts`: runs only when ALLIANCE_TEST_DB names
 * a throwaway copy of the `bym` schema, and refuses the shared `bym`. Rows use
 * ids 994_700 and up and are deleted after.
 */
const dbName = process.env.ALLIANCE_TEST_DB;
const enabled = Boolean(dbName) && dbName !== "bym";
const orm = enabled ? await MikroORM.init({ ...ormConfig, dbName, pool: { min: 0, max: 6 } }) : null;

const published: { channel: string; payload: any }[] = [];
const redis = memoryRedis();
mock.module("../../server.js", () => ({
  postgres: {
    orm,
    get em() {
      if (!orm) throw new Error("ALLIANCE_TEST_DB is not set");
      return orm.em.fork();
    },
  },
  redis: {
    ...redis,
    publish: async (channel: string, payload: string) => {
      published.push({ channel, payload: JSON.parse(payload) });
      return 0;
    },
  },
}));

const { mayPin, pinAllianceMessage, readAlliancePin, unpinAllianceMessage } = await import("./alliancePin.js");
const { addAllianceMessage, ALLIANCE_MESSAGE_LIMIT, getAllianceMessages } = await import("./allianceMessages.js");
const { setAllianceRank } = await import("./membership.js");
const { Alliance } = await import("../../database/models/alliance.model.js");
const { User } = await import("../../database/models/user.model.js");
const { AllianceRole } = await import("../../enums/Alliance.js");
const { changePin, dropPinsOfBanned, pinOnJoin, tellPinRights } = await import("../../chat/chatPins.js");
const { ClientMessageType } = await import("../../chat/chatProtocol.js");
const { clients } = await import("../../chat/chatState.js");
const { ChannelType } = await import("../../enums/Chat.js");
const { SPAM_LIMITS } = await import("../../config/SpamLimitConfig.js");

const BASE = 994_700;
const [ALLIANCE, OTHER] = [BASE + 1, BASE + 2];
const [LEADER, OFFICER, MEMBER, STRANGER, SPAMMER] = [BASE + 1, BASE + 2, BASE + 3, BASE + 4, BASE + 5];
const USERS = [LEADER, OFFICER, MEMBER, STRANGER, SPAMMER];
const ROOM = `chat:alliance:${ALLIANCE}`;

const em = () => orm!.em.fork();
const sql = <R = Record<string, any>>(query: string, params: unknown[] = []) => em().execute<R[]>(query, params);

const clear = async () => {
  await sql(`DELETE FROM bym.alliance WHERE id IN (?, ?)`, [ALLIANCE, OTHER]);
  await sql(`DELETE FROM bym."user" WHERE userid IN (${USERS.join(",")})`);
};

const say = async (userId: number, body: string, allianceId = ALLIANCE, type = AllianceMessageType.MESSAGE) =>
  await addAllianceMessage({ allianceId, userId, body, type }, em());

const clientOf = (userId: number, extra: Partial<ChatClient> = {}) => {
  const sent: any[] = [];
  const client = {
    ws: { data: { userId }, send: (data: string) => sent.push(JSON.parse(data)), close: () => {} },
    userId,
    displayName: `p${userId}`,
    username: `p${userId}`,
    picSquare: null,
    channels: new Map([[ROOM, { type: ChannelType.Alliance, allianceId: ALLIANCE }]]),
    lastMsgAt: 0,
    ...extra,
  } as unknown as ChatClient;
  return { client, sent };
};
const pinFrames = () => published.filter(({ payload }) => payload.type === "pinned");

describe.skipIf(!enabled)("the pinned message of an alliance's chat", () => {
  beforeEach(async () => {
    await clear();
    published.length = 0;
    clients.clear();
    for (const id of USERS) {
      await sql(`INSERT INTO bym."user" (userid, username, email, password, blocked_users) VALUES (?, ?, ?, 'x', '[]')`, [id, `zz_pin_${id}`, `zz_pin_${id}@test.invalid`]);
    }
    for (const [id, leader] of [[ALLIANCE, LEADER], [OTHER, STRANGER]] as const) {
      await sql(
        `INSERT INTO bym.alliance (id, name, leader_userid, leader_name, world_id, created_at, type) VALUES (?, ?, ?, '', 'w', now(), 'midas')`,
        [id, `zz_pin_${id}`, leader]
      );
    }
    for (const [id, alliance, rank] of [
      [LEADER, ALLIANCE, "leader"],
      [OFFICER, ALLIANCE, "officer"],
      [MEMBER, ALLIANCE, "member"],
      [SPAMMER, ALLIANCE, "officer"],
      [STRANGER, OTHER, "leader"],
    ] as const) {
      await sql(`UPDATE bym."user" SET alliance_id = ?, alliance_role = ? WHERE userid = ?`, [alliance, rank, id]);
    }
  });

  afterAll(async () => {
    await clear();
    await orm?.close();
  });

  test("the Leader and Officers pin any member's message; Members and other alliances may not", async () => {
    const line = await say(MEMBER, "War at 8 tonight");
    expect(await pinAllianceMessage(em(), ALLIANCE, MEMBER, line.id)).toEqual({ ok: false, reason: "rights" });
    expect(await pinAllianceMessage(em(), ALLIANCE, STRANGER, line.id)).toEqual({ ok: false, reason: "rights" });
    expect(await readAlliancePin(em(), ALLIANCE)).toEqual({ rev: 0, pin: null });

    expect(await pinAllianceMessage(em(), ALLIANCE, OFFICER, line.id)).toMatchObject({ ok: true, changed: true });
    const [entry] = await getAllianceMessages(ALLIANCE, em());
    // The pin names the line exactly as the history does: same id, same time.
    expect(await readAlliancePin(em(), ALLIANCE)).toEqual({
      rev: 1,
      pin: { id: entry!.id!, userId: MEMBER, displayName: `zz_pin_${MEMBER}`, body: "War at 8 tonight", ts: entry!.ts, by: `zz_pin_${OFFICER}` },
    });
    expect(await mayPin(em(), ALLIANCE, LEADER)).toBe(true);
    expect(await mayPin(em(), ALLIANCE, MEMBER)).toBe(false);
    expect(await mayPin(em(), OTHER, LEADER)).toBe(false);
  });

  test("a new pin replaces the old one; an unpin takes off only the one it names; the message stays", async () => {
    const [first, second] = [await say(MEMBER, "one"), await say(LEADER, "two")];
    await pinAllianceMessage(em(), ALLIANCE, OFFICER, first.id);
    await pinAllianceMessage(em(), ALLIANCE, LEADER, second.id);
    expect((await readAlliancePin(em(), ALLIANCE)).pin?.body).toBe("two");

    expect(await unpinAllianceMessage(em(), ALLIANCE, OFFICER, first.id)).toMatchObject({ ok: true, changed: false });
    expect((await readAlliancePin(em(), ALLIANCE)).pin?.body).toBe("two");
    expect(await unpinAllianceMessage(em(), ALLIANCE, MEMBER, second.id)).toEqual({ ok: false, reason: "rights" });
    expect(await unpinAllianceMessage(em(), ALLIANCE, OFFICER, second.id)).toEqual({ ok: true, changed: true, state: { rev: 3, pin: null } });
    expect((await getAllianceMessages(ALLIANCE, em())).map((line) => line.body)).toEqual(["one", "two"]);

    // The next pin counts on, so an open chat box never takes it for an old one.
    expect(await pinAllianceMessage(em(), ALLIANCE, OFFICER, first.id)).toMatchObject({ state: { rev: 4 } });
  });

  test("the chat's own lines, another alliance's messages and unknown ones cannot be pinned", async () => {
    const shout = await say(MEMBER, "", ALLIANCE, AllianceMessageType.JOINED);
    const foreign = await say(STRANGER, "secret", OTHER);
    for (const id of [shout.id, foreign.id, 999_999_999]) {
      expect(await pinAllianceMessage(em(), ALLIANCE, LEADER, id)).toEqual({ ok: false, reason: "gone" });
    }
    const [entry] = await getAllianceMessages(ALLIANCE, em());
    expect(entry).not.toHaveProperty("id");
  });

  test("many pins at once leave exactly one, and the same pin twice changes nothing", async () => {
    const lines = await Promise.all(["a", "b", "c", "d"].map((body) => say(MEMBER, body)));
    const results = await Promise.all(lines.map((line, at) => pinAllianceMessage(em(), ALLIANCE, at % 2 ? LEADER : OFFICER, line.id)));
    expect(results.map((result) => result.ok && result.state.rev).sort()).toEqual([1, 2, 3, 4]);
    const last = results.find((result) => result.ok && result.state.rev === 4);
    expect(await readAlliancePin(em(), ALLIANCE)).toEqual((last as any).state);

    const pinned = Number((last as any).state.pin.id);
    expect(await pinAllianceMessage(em(), ALLIANCE, LEADER, pinned)).toMatchObject({ ok: true, changed: false, state: { rev: 4 } });
  });

  test("the pin outlives its line in the history, its author's leaving and its pinner's leaving", async () => {
    const line = await say(MEMBER, "keep me");
    await pinAllianceMessage(em(), ALLIANCE, OFFICER, line.id);
    await sql(
      `INSERT INTO bym.alliance_message (alliance_id, user_id, body, created_at) SELECT ?, ?, 'x', now() FROM generate_series(1, ?)`,
      [ALLIANCE, LEADER, ALLIANCE_MESSAGE_LIMIT]
    );
    await say(LEADER, "newest");
    expect((await getAllianceMessages(ALLIANCE, em())).some((entry) => entry.body === "keep me")).toBe(false);
    await sql(`UPDATE bym."user" SET alliance_id = NULL, alliance_role = NULL WHERE userid IN (?, ?)`, [MEMBER, OFFICER]);
    expect((await readAlliancePin(em(), ALLIANCE)).pin).toMatchObject({ body: "keep me", by: `zz_pin_${OFFICER}` });
  });

  test("it goes with the alliance", async () => {
    const line = await say(MEMBER, "bye");
    await pinAllianceMessage(em(), ALLIANCE, OFFICER, line.id);
    await sql(`DELETE FROM bym.alliance WHERE id = ?`, [ALLIANCE]);
    expect(await sql(`SELECT 1 FROM bym.alliance_pin WHERE alliance_id = ?`, [ALLIANCE])).toEqual([]);
  });

  test("a banned player's pin comes off for everyone, and none of theirs can be pinned", async () => {
    const line = await say(MEMBER, "rude");
    await pinAllianceMessage(em(), ALLIANCE, OFFICER, line.id);
    await sql(`UPDATE bym."user" SET banned = true WHERE userid = ?`, [MEMBER]);
    expect((await readAlliancePin(em(), ALLIANCE)).pin).toBeNull();
    await dropPinsOfBanned(MEMBER);
    expect(pinFrames()).toEqual([{ channel: ROOM, payload: { type: "pinned", channel: ROOM, rev: 2, pin: null } }]);
    expect(await pinAllianceMessage(em(), ALLIANCE, LEADER, line.id)).toEqual({ ok: false, reason: "gone" });
  });

  test("on the chat connection: the room hears a change once, a refusal goes to the asker alone", async () => {
    const line = await say(MEMBER, "hello");
    const officer = clientOf(OFFICER);
    const member = clientOf(MEMBER);
    const pin = { type: ClientMessageType.Pin, channel: ROOM, id: String(line.id) } as const;

    await changePin(member.client, pin);
    expect(member.sent).toEqual([{ type: "error", code: "pin_refused", reason: "rights" }]);
    await changePin(officer.client, { ...pin, id: "1; DROP" });
    expect(officer.sent.pop()).toEqual({ type: "error", code: "pin_refused", reason: "gone" });
    await changePin(officer.client, { ...pin, channel: `chat:alliance:${OTHER}` });
    expect(officer.sent.pop()).toEqual({ type: "error", code: "not_in_channel" });
    await changePin(clientOf(OFFICER, { mutedUntil: Date.now() + 60_000 }).client, pin);
    expect(pinFrames()).toEqual([]);

    await changePin(officer.client, pin);
    await changePin(officer.client, pin);
    expect(pinFrames()).toHaveLength(1);
    expect(pinFrames()[0]).toMatchObject({ channel: ROOM, payload: { channel: ROOM, rev: 1, pin: { body: "hello" } } });
    // Asked again with nothing to change: the asker alone is told what is pinned.
    expect(officer.sent).toEqual([expect.objectContaining({ type: "pinned", rev: 1 })]);

    expect(await pinOnJoin({ type: ChannelType.Alliance, allianceId: ALLIANCE }, MEMBER)).toMatchObject({ mayPin: false, pinned: { rev: 1 } });
    expect(await pinOnJoin({ type: ChannelType.Global }, MEMBER)).toEqual({});
  });

  test("pins and unpins share an hourly limit", async () => {
    const line = await say(MEMBER, "again");
    const { client, sent } = clientOf(SPAMMER);
    for (let at = 0; at <= SPAM_LIMITS.alliancePin.max; at += 1) {
      await changePin(client, { type: at % 2 ? ClientMessageType.Unpin : ClientMessageType.Pin, channel: ROOM, id: String(line.id) });
    }
    expect(sent).toEqual([{ type: "error", code: "pin_refused", reason: "tooFast" }]);
  });

  test("a new rank reaches the player's open chat box", async () => {
    const [leader, member, alliance] = [
      await em().findOneOrFail(User, { userid: LEADER }),
      await em().findOneOrFail(User, { userid: MEMBER }),
      await em().findOneOrFail(Alliance, { id: ALLIANCE }),
    ];
    await sql(`UPDATE bym."user" SET alliance_role = 'member' WHERE userid = ?`, [SPAMMER]);
    await setAllianceRank(leader, member, alliance, AllianceRole.OFFICER);
    expect(published.map(({ payload }) => payload)).toContainEqual({ type: ChatControlType.AllianceRank, userId: MEMBER });

    const { client, sent } = clientOf(MEMBER);
    clients.set(MEMBER, client);
    await tellPinRights(MEMBER);
    expect(sent).toEqual([{ type: "pin_rights", channel: ROOM, may: true }]);
  });
});
