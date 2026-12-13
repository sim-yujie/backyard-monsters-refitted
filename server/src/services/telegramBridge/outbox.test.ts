import { describe, expect, test } from "bun:test";

import { failed, FakeClock, FakeTelegram } from "../../testing/fakeTelegram.js";
import { TG_MAX_TEXT } from "./botApi.js";
import { formatLine, formatLineHtml, MAX_BODY, MAX_LINES_PER_MESSAGE, MAX_WAITING, MIN_GAP_MS, TelegramOutbox, type ForwardLine } from "./outbox.js";

/** Global chat lines to the owner's Telegram: format, one message a second, batching, failures. */

const line = (n: number, extra: Partial<ForwardLine> = {}): ForwardLine => ({
  userId: 100 + n,
  displayName: `[${n}] player${n}`,
  body: `line ${n}`,
  ...extra,
});

const setup = (options: { enabled?: () => boolean } = {}) => {
  const clock = new FakeClock();
  const telegram = new FakeTelegram();
  const sentLines: { messageId: number; lines: readonly ForwardLine[] }[] = [];
  const failures: string[] = [];
  const outbox = new TelegramOutbox({
    api: telegram,
    chatId: "42",
    clock,
    ...options,
    onSent: (messageId, lines) => sentLines.push({ messageId, lines }),
    onFailure: (reason) => failures.push(reason),
  });
  return { clock, telegram, outbox, sentLines, failures };
};

describe("formatLine / formatLineHtml", () => {
  test("the name in bold, then level and role, then the words, on one line", () => {
    expect(formatLineHtml(line(12))).toBe("<b>player12</b> (Lv 12): line 12");
    expect(formatLineHtml(line(60, { gm: true, body: "hello\n  all" }))).toBe("<b>player60</b> (Lv 60, GM): hello all");
    expect(formatLineHtml(line(30, { mod: true }))).toBe("<b>player30</b> (Lv 30, Mod): line 30");
    expect(formatLineHtml(line(1, { displayName: "Bob" }))).toBe("<b>Bob</b>: line 1");
  });

  test("formatLine is the same line as Telegram shows it, without markup (for matching a quote)", () => {
    expect(formatLine(line(12))).toBe("player12 (Lv 12): line 12");
    expect(formatLine(line(60, { gm: true }))).toBe("player60 (Lv 60, GM): line 60");
  });

  test("a player's name and words are escaped, so they never become markup", () => {
    const sneaky = line(5, { displayName: "[5] <b>Al&Co</b>", body: '<a href="x">click</a> & <i>' });
    expect(formatLineHtml(sneaky)).toBe('<b>&lt;b&gt;Al&amp;Co&lt;/b&gt;</b> (Lv 5): &lt;a href="x"&gt;click&lt;/a&gt; &amp; &lt;i&gt;');
    expect(formatLine(sneaky)).toBe('<b>Al&Co</b> (Lv 5): <a href="x">click</a> & <i>');
  });

  test("an overlong line is cut, so even fully escaped it fits one Telegram message", () => {
    const text = formatLineHtml(line(9, { body: "&".repeat(5_000) }));
    expect(text.endsWith("…")).toBe(true);
    expect(text.length).toBeLessThan(TG_MAX_TEXT);
    expect(text.split("&amp;")).toHaveLength(MAX_BODY);
  });
});

describe("TelegramOutbox", () => {
  test("a line in a quiet chat goes at once, to the owner's chat, as HTML", async () => {
    const { clock, telegram, outbox, sentLines } = setup();
    outbox.push(line(1));
    await clock.advance(0);
    expect(telegram.sent).toEqual([{ chatId: "42", text: "<b>player1</b> (Lv 1): line 1", parseMode: "HTML" }]);
    expect(sentLines[0]!.lines).toEqual([line(1)]);
  });

  test("lines that come within a second of a message wait and go together", async () => {
    const { clock, telegram, outbox } = setup();
    outbox.push(line(1));
    await clock.advance(0);
    outbox.push(line(2));
    outbox.push(line(3));
    await clock.advance(MIN_GAP_MS - 1);
    expect(telegram.sent).toHaveLength(1);
    await clock.advance(1);
    expect(telegram.sent).toHaveLength(2);
    expect(telegram.sent[1]!.text).toBe("<b>player2</b> (Lv 2): line 2\n<b>player3</b> (Lv 3): line 3");
  });

  test("a busy chat gives at most one message per gap, however many lines", async () => {
    const { clock, telegram, outbox } = setup();
    for (let second = 0; second < 10; second++) {
      for (let i = 0; i < 5; i++) outbox.push(line(second * 5 + i));
      await clock.advance(1000);
    }
    await clock.advance(5000);
    const sentAt = telegram.sent.length;
    expect(sentAt).toBeLessThanOrEqual(Math.ceil(15_000 / MIN_GAP_MS) + 1);
    expect(telegram.sent.map((m) => m.text).join("\n").split("\n")).toHaveLength(50);
  });

  test("one message holds at most MAX_LINES_PER_MESSAGE lines and 4,096 characters", async () => {
    const { clock, telegram, outbox } = setup();
    for (let i = 0; i < MAX_LINES_PER_MESSAGE + 5; i++) outbox.push(line(i, { body: "x".repeat(150) }));
    await clock.advance(0);
    const first = telegram.sent[0]!.text;
    expect(first.length).toBeLessThanOrEqual(4096);
    expect(first.split("\n").length).toBeLessThanOrEqual(MAX_LINES_PER_MESSAGE);
    await clock.advance(10 * MIN_GAP_MS);
    expect(telegram.sent.map((m) => m.text).join("\n").split("\n")).toHaveLength(MAX_LINES_PER_MESSAGE + 5);
  });

  test("Telegram's slow down (429) is obeyed to the second and the lines are kept", async () => {
    const { clock, telegram, outbox, failures } = setup();
    telegram.sendAnswers.push(failed(429, 7));
    outbox.push(line(1));
    await clock.advance(0);
    expect(failures).toHaveLength(1);
    await clock.advance(6_999);
    expect(telegram.sent).toHaveLength(1);
    await clock.advance(1);
    expect(telegram.sent).toHaveLength(2);
    expect(telegram.sent[1]!.text).toBe("<b>player1</b> (Lv 1): line 1");
  });

  test("Telegram down: the lines are kept and tried again after 2 s, then 4 s", async () => {
    const { clock, telegram, outbox } = setup();
    telegram.sendAnswers.push(failed(0), failed(502));
    outbox.push(line(1));
    await clock.advance(0);
    await clock.advance(1_999);
    expect(telegram.sent).toHaveLength(1);
    await clock.advance(1);
    expect(telegram.sent).toHaveLength(2);
    await clock.advance(3_999);
    expect(telegram.sent).toHaveLength(2);
    await clock.advance(1);
    expect(telegram.sent).toHaveLength(3);
    expect(telegram.sent.every((m) => m.text === "<b>player1</b> (Lv 1): line 1")).toBe(true);
  });

  test("a message Telegram refuses outright is dropped, so it cannot block the rest", async () => {
    const { clock, telegram, outbox, failures } = setup();
    telegram.sendAnswers.push(failed(400));
    outbox.push(line(1));
    await clock.advance(0);
    outbox.push(line(2));
    await clock.advance(2_000);
    expect(telegram.sent.map((m) => m.text)).toEqual(["<b>player1</b> (Lv 1): line 1", "<b>player2</b> (Lv 2): line 2"]);
    expect(failures[0]).toContain("dropped");
  });

  test("past MAX_WAITING the oldest lines are left out and the next message says how many", async () => {
    const { clock, telegram, outbox } = setup();
    telegram.sendAnswers.push(failed(0));
    outbox.push(line(0));
    await clock.advance(0);
    for (let i = 1; i <= MAX_WAITING + 10; i++) outbox.push(line(i));
    expect(outbox.size).toBe(MAX_WAITING);
    await clock.advance(2_000);
    expect(telegram.sent[1]!.text.split("\n")[0]).toBe("<i>(11 lines left out: chat was too busy)</i>");
  });

  test("switched off on the dashboard: nothing is taken or sent", async () => {
    let on = true;
    const { clock, telegram, outbox } = setup({ enabled: () => on });
    outbox.push(line(1));
    on = false;
    await clock.advance(0);
    outbox.push(line(2));
    await clock.advance(5_000);
    expect(telegram.sent).toHaveLength(0);
    expect(outbox.size).toBe(0);
  });

  test("stop clears the timer and what waits", async () => {
    const { clock, telegram, outbox } = setup();
    outbox.push(line(1));
    outbox.stop();
    await clock.advance(5_000);
    expect(telegram.sent).toHaveLength(0);
    expect(clock.pending).toBe(0);
  });
});
