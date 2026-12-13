import { describe, expect, test } from "bun:test";

import type { TgMessage, TgUpdate } from "./botApi.js";
import { ForwardedMessages, handleUpdate, STALE_MS, type GmPostResult, type InboundDeps } from "./inbound.js";
import type { ForwardLine } from "./outbox.js";

/** The owner's Telegram messages into global chat: only the owner's chat, the GM path, and every "not posted". */

const OWNER = "777";
const GM = 2503;
const NOW = 1_800_000_000_000;

const message = (extra: Partial<TgMessage> = {}): TgMessage => ({
  message_id: 9,
  date: NOW / 1000,
  chat: { id: Number(OWNER), type: "private" },
  from: { id: Number(OWNER), username: "owner" },
  text: "hello players",
  ...extra,
});

const update = (extra: Partial<TgMessage> = {}): TgUpdate => ({ update_id: 1, message: message(extra) });

const setup = (options: { result?: GmPostResult; on?: boolean; speaker?: string | null } = {}) => {
  const posted: string[] = [];
  const replies: { text: string; replyTo: number }[] = [];
  const reactions: number[] = [];
  const warnings: string[] = [];
  const deps: InboundDeps = {
    chatId: OWNER,
    postAsGm: async (text) => {
      posted.push(text);
      return options.result ?? { posted: true, id: "abc" };
    },
    reply: async (text, replyTo) => {
      replies.push({ text, replyTo });
    },
    react: async (messageId) => {
      reactions.push(messageId);
    },
    enabled: () => options.on ?? true,
    speakerFor: () => options.speaker ?? null,
    now: () => NOW,
    warn: (text) => warnings.push(text),
  };
  return { deps, posted, replies, reactions, warnings };
};

describe("handleUpdate", () => {
  test("the owner's text is posted as the GM and marked with a thumbs-up", async () => {
    const { deps, posted, reactions, replies } = setup();
    expect(await handleUpdate(update(), deps)).toBe("posted");
    expect(posted).toEqual(["hello players"]);
    expect(reactions).toEqual([9]);
    expect(replies).toEqual([]);
  });

  test("any other chat is ignored and logged, with no answer", async () => {
    const { deps, posted, replies, warnings } = setup();
    const stranger = update({ chat: { id: 555, type: "private" }, from: { id: 555, username: "stranger" } });
    expect(await handleUpdate(stranger, deps)).toBe("other-chat");
    expect(posted).toEqual([]);
    expect(replies).toEqual([]);
    expect(warnings[0]).toContain("chat 555");
    expect(warnings[0]).toContain("@stranger");
  });

  test("a group the bot was added to is another chat too, even with the owner in it", async () => {
    const { deps, posted } = setup();
    expect(await handleUpdate(update({ chat: { id: -100123, type: "group" } }), deps)).toBe("other-chat");
    expect(posted).toEqual([]);
  });

  test("a sticker or photo is not posted and the owner is told", async () => {
    const { deps, posted, replies } = setup();
    expect(await handleUpdate(update({ text: undefined }), deps)).toBe("not-text");
    expect(posted).toEqual([]);
    expect(replies[0]!.text).toContain("only text");
  });

  test("/start and other commands get the help, not a chat line", async () => {
    const { deps, posted, replies } = setup();
    expect(await handleUpdate(update({ text: "/start" }), deps)).toBe("command");
    expect(posted).toEqual([]);
    expect(replies[0]!.text).toContain("global chat");
  });

  test("a message from while the server was away is not posted late", async () => {
    const { deps, posted, replies } = setup();
    expect(await handleUpdate(update({ date: (NOW - STALE_MS - 60_000) / 1000 }), deps)).toBe("stale");
    expect(posted).toEqual([]);
    expect(replies[0]!.text).toContain("11 minutes old");
  });

  test("switched off on the dashboard: not posted, and the owner is told", async () => {
    const { deps, posted, replies } = setup({ on: false });
    expect(await handleUpdate(update(), deps)).toBe("off");
    expect(posted).toEqual([]);
    expect(replies[0]!.text).toContain("switched off");
  });

  test("over 200 characters: not cut, not posted, the owner is told the count", async () => {
    const { deps, posted, replies } = setup();
    expect(await handleUpdate(update({ text: "a".repeat(201) }), deps)).toBe("too-long");
    expect(posted).toEqual([]);
    expect(replies[0]!.text).toContain("201 characters");
  });

  test("a line the chat server refuses: the owner gets the reason", async () => {
    const { deps, replies, reactions } = setup({ result: { posted: false, reason: "the GM account is muted in chat" } });
    expect(await handleUpdate(update(), deps)).toBe("refused");
    expect(reactions).toEqual([]);
    expect(replies[0]).toEqual({ text: "Not posted: the GM account is muted in chat.", replyTo: 9 });
  });

  test("a reply to a forwarded line starts with @name; new lines become spaces", async () => {
    const { deps, posted } = setup({ speaker: "Bob" });
    await handleUpdate(update({ text: "welcome\nback" }), deps);
    expect(posted).toEqual(["@Bob welcome back"]);
  });

  test("a message without a chat field or from a bot does nothing", async () => {
    const { deps, posted } = setup();
    expect(await handleUpdate({ update_id: 3 }, deps)).toBe("no-message");
    expect(await handleUpdate(update({ from: { id: 1, is_bot: true } }), deps)).toBe("from-bot");
    expect(posted).toEqual([]);
  });
});

describe("ForwardedMessages.speakerFor", () => {
  const line = (userId: number, name: string, body: string): ForwardLine => ({ userId, displayName: `[10] ${name}`, body });
  const forwarded = new ForwardedMessages(GM);
  forwarded.remember(500, [line(1, "Ann", "hi all")]);
  forwarded.remember(501, [line(1, "Ann", "anyone raiding?"), line(2, "Bob", "me later"), line(1, "Ann", "cool")]);
  forwarded.remember(502, [line(GM, "Sim", "hi"), line(3, "Cat", "hi GM")]);

  const replyTo = (id: number, quote?: string) => message({ reply_to_message: { message_id: id }, ...(quote && { quote: { text: quote } }) });

  test("a message with one speaker names them", () => {
    expect(forwarded.speakerFor(replyTo(500))).toBe("Ann");
  });

  test("several speakers: only a quoted part picks one", () => {
    expect(forwarded.speakerFor(replyTo(501))).toBeNull();
    expect(forwarded.speakerFor(replyTo(501, "me later"))).toBe("Bob");
    // A quote as Telegram shows the bold-name line, name and level included.
    expect(forwarded.speakerFor(replyTo(501, "Bob (Lv 10): me"))).toBe("Bob");
  });

  test("the GM's own lines are never the one replied to", () => {
    expect(forwarded.speakerFor(replyTo(502))).toBe("Cat");
  });

  test("not a reply, or a reply to a message it does not know: no name", () => {
    expect(forwarded.speakerFor(message())).toBeNull();
    expect(forwarded.speakerFor(replyTo(999))).toBeNull();
  });

  test("keeps only the newest messages", () => {
    const small = new ForwardedMessages(GM, 2);
    small.remember(1, [line(1, "Ann", "a")]);
    small.remember(2, [line(2, "Bob", "b")]);
    small.remember(3, [line(3, "Cat", "c")]);
    expect(small.speakerFor(replyTo(1))).toBeNull();
    expect(small.speakerFor(replyTo(3))).toBe("Cat");
  });
});
