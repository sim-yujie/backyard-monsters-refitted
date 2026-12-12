import { describe, expect, test } from "bun:test";

import { failed, FakeClock, FakeTelegram } from "../../testing/fakeTelegram.js";
import { formatLine, MAX_LINES_PER_MESSAGE, MAX_WAITING, MIN_GAP_MS, TelegramOutbox, type ForwardLine } from "./outbox.js";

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

describe("formatLine", () => {
  test("name as chat shows it, then the words, on one line", () => {
    expect(formatLine(line(12))).toBe("[12] player12: line 12");
    expect(formatLine(line(60, { gm: true, body: "hello\n  all" }))).toBe("[60] player60 (GM): hello all");
    expect(formatLine(line(30, { mod: true }))).toBe("[30] player30 (Mod): line 30");
  });
});

describe("TelegramOutbox", () => {
  test("a line in a quiet chat goes at once, to the owner's chat, as plain text", async () => {
    const { clock, telegram, outbox, sentLines } = setup();
    outbox.push(line(1));
    await clock.advance(0);
    expect(telegram.sent).toEqual([{ chatId: "42", text: "[1] player1: line 1" }]);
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
    expect(telegram.sent[1]!.text).toBe("[2] player2: line 2\n[3] player3: line 3");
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
    expect(telegram.sent[1]!.text).toBe("[1] player1: line 1");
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
    expect(telegram.sent.every((m) => m.text === "[1] player1: line 1")).toBe(true);
  });

  test("a message Telegram refuses outright is dropped, so it cannot block the rest", async () => {
    const { clock, telegram, outbox, failures } = setup();
    telegram.sendAnswers.push(failed(400));
    outbox.push(line(1));
    await clock.advance(0);
    outbox.push(line(2));
    await clock.advance(2_000);
    expect(telegram.sent.map((m) => m.text)).toEqual(["[1] player1: line 1", "[2] player2: line 2"]);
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
    expect(telegram.sent[1]!.text.split("\n")[0]).toBe("(11 lines left out: chat was too busy)");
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
