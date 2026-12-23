import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import * as conversations from "../../services/mail/conversations.js";
import * as messageReports from "../../services/mail/messageReports.js";
import * as modMail from "../../services/mail/modMail.js";
import * as teamThreads from "../../services/mail/teamThreads.js";

mock.module("../../server.js", () => ({ postgres: { em: {} } }));
const { getConversation, getConversations, reportPlayerMessage } = await import("./conversations.js");

/** Whose messages a request reads: always the signed-in player's, whatever ids its body carries. */

const person = { userid: 7, thread: 0, name: "Bram", pic: null, photo: null, level: 3, deleted: 0, mod: 0, gm: 0, seen: null } as const;
const conversation = { with: person, me: { pic: null, photo: null }, messages: [], more: 0, replythread: 0, trucethread: 0 } as const;
const context = (body: unknown) =>
  ({ authUser: { userid: 5, blockedUsers: [7] }, request: { body }, status: 0, body: undefined as any }) as any;

afterEach(() => mock.restore());

describe("the conversation routes", () => {
  test("read as the signed-in player, never as an id from the page", async () => {
    spyOn(modMail, "blocksIgnoringStaff").mockResolvedValue([]);
    const list = spyOn(conversations, "listConversations").mockResolvedValue([]);
    const read = spyOn(conversations, "readConversation").mockResolvedValue({ ...conversation, messages: [] });
    await getConversations(context({ userid: 9 }), undefined as never);
    expect(list.mock.calls[0]![1]).toBe(5);
    await getConversation(context({ with: "7", userid: 9, me: 9 }), undefined as never);
    expect(read.mock.calls[0]![1]).toBe(5);
    expect(read.mock.calls[0]![2]).toEqual({ userid: 7, thread: 0, before: undefined });
  });

  test("a blocked player can be read but not answered", async () => {
    spyOn(modMail, "blocksIgnoringStaff").mockResolvedValue([7]);
    spyOn(conversations, "readConversation").mockResolvedValue({ ...conversation, messages: [] });
    const ctx = context({ with: 7 });
    await getConversation(ctx, undefined as never);
    expect(ctx.body.conversation).toMatchObject({ blocked: 1, answerable: 0 });
  });

  test("the game team is answered only in a bug report's thread; the game's notices never", async () => {
    spyOn(modMail, "blocksIgnoringStaff").mockResolvedValue([]);
    spyOn(conversations, "readConversation").mockResolvedValue({ ...conversation, messages: [] });
    const may = spyOn(teamThreads, "mayAnswerTeam").mockResolvedValue(false);
    const team = context({ with: -1, thread: 12 });
    await getConversation(team, undefined as never);
    expect(team.body.conversation.answerable).toBe(0);
    expect(may.mock.calls[0]!.slice(1)).toEqual([5, 12]);
    const game = context({ with: 0 });
    await getConversation(game, undefined as never);
    expect(game.body.conversation.answerable).toBe(0);
  });

  test("nobody there is a 404", async () => {
    spyOn(modMail, "blocksIgnoringStaff").mockResolvedValue([]);
    spyOn(conversations, "readConversation").mockResolvedValue(null);
    const ctx = context({ with: 7 });
    await getConversation(ctx, undefined as never);
    expect(ctx.status).toBe(404);
  });

  test("a body that is not a conversation is refused", async () => {
    for (const body of [{}, { with: "x" }, { with: -5 }, { with: 7, before: "" }]) {
      await expect(getConversation(context(body), undefined as never)).rejects.toThrow();
    }
  });

  test("a report is the signed-in player's, by the message's id alone; what they may not report is a 404", async () => {
    const report = spyOn(messageReports, "reportMessage").mockResolvedValue({
      stored: false, verified: true, reported: 7, channel: "mail:5-7", text: "rude",
    });
    const ctx = context({ message: "m1", userid: 9, reported: 8 });
    await reportPlayerMessage(ctx, undefined as never);
    expect(report.mock.calls[0]!.slice(1)).toEqual([5, "m1"]);
    expect(ctx.body).toEqual({ error: 0, stored: false });
    report.mockResolvedValue(null);
    for (const body of [{ message: "m2" }, {}, { message: "" }]) {
      const refused = context(body);
      await reportPlayerMessage(refused, undefined as never);
      expect(refused.status).toBe(404);
    }
  });
});
