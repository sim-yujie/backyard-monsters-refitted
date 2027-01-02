import { describe, expect, it, vi } from "vitest";
import type { RepeatPlansResponse } from "@/api/autoAttack";
import { PlanBook } from "./planBook";
import { REPEAT_CAP } from "./rules/cap";
import type { SavedPlan } from "./rules/verdict";

const plan = (level: number, recordedAt: number, monsters: Record<string, number> = { C1: 5 }): SavedPlan => ({
  tribe: "Kozu",
  level,
  recordedOn: { baseid: "1000240208", x: 240, y: 208 },
  recordedAt,
  monsters,
  champions: [],
  bombs: [],
  siege: false,
  flings: [{ m: monsters }],
});

const answer = (plans: SavedPlan[], starts: number[] = []): RepeatPlansResponse => ({
  error: 0,
  plans,
  starts,
  stamp: [Math.max(0, ...plans.map((one) => one.recordedAt)), starts.at(-1) ?? 0],
});

const bookOf = (...answers: (RepeatPlansResponse | Error)[]) => {
  const fetcher = vi.fn(async () => {
    const next = answers.length > 1 ? answers.shift()! : answers[0]!;
    if (next instanceof Error) throw next;
    return next;
  });
  return { book: new PlanBook({ userId: 1, fetcher }), fetcher };
};

describe("the plan book", () => {
  it("is asked for once, however often the map opens", async () => {
    const { book, fetcher } = bookOf(answer([plan(35, 100)]));
    await Promise.all([book.load(), book.load()]);
    await book.load();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(book.planFor("Kozu", 35)?.recordedAt).toBe(100);
    expect(book.planFor("kozu ", 35)?.recordedAt).toBe(100);
    expect(book.planFor("Kozu", 36)).toBeNull();
  });

  it("takes the plan a hand attack saved, and the next load's stamp asks nothing", async () => {
    const { book, fetcher } = bookOf(answer([plan(35, 100), plan(30, 90)]));
    await book.load();
    book.take(plan(35, 200, { C2: 9 }));
    expect(book.planFor("Kozu", 35)?.monsters).toEqual({ C2: 9 });
    expect(book.planFor("Kozu", 30)?.recordedAt).toBe(90);
    book.noteStamp([200, 0]);
    book.noteStamp(undefined);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("is asked for again when a load says another device saved a plan or repeated", async () => {
    const { book, fetcher } = bookOf(answer([plan(35, 100)], [50]), answer([plan(35, 300)], [50]), answer([plan(35, 300)], [50, 60]));
    await book.load();
    book.noteStamp([100, 50]);
    expect(fetcher).toHaveBeenCalledTimes(1);
    book.noteStamp([300, 50]);
    await vi.waitFor(() => expect(book.planFor("Kozu", 35)?.recordedAt).toBe(300));
    book.noteStamp([300, 60]);
    await vi.waitFor(() => expect(book.starts).toEqual([50, 60]));
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("counts a Repeat's start itself, and asks only when the server counts another number", async () => {
    const { book, fetcher } = bookOf(answer([plan(35, 100)], [1_000]));
    await book.load();
    book.noteStart(1_100, REPEAT_CAP - 2);
    expect(book.starts).toEqual([1_000, 1_100]);
    expect(fetcher).toHaveBeenCalledTimes(1);
    book.noteStart(1_200, REPEAT_CAP - 9);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("does not let an answer from before a plan was saved drop that plan", async () => {
    let first!: (value: RepeatPlansResponse) => void;
    const fetcher = vi
      .fn<() => Promise<RepeatPlansResponse>>()
      .mockImplementationOnce(() => new Promise((resolve) => (first = resolve)))
      .mockResolvedValue(answer([plan(35, 200)]));
    const book = new PlanBook({ userId: 1, fetcher });
    const loading = book.load();
    book.take(plan(35, 200));
    first(answer([]));
    await loading;
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(book.planFor("Kozu", 35)?.recordedAt).toBe(200);
  });

  it("failed: says so, is asked for again at the next map, and a held book outlives a failed re-ask", async () => {
    const { book } = bookOf(new Error("offline"), answer([plan(35, 100)]), new Error("offline"));
    await book.load();
    expect([book.ready, book.failed]).toEqual([false, true]);
    await book.load();
    expect([book.ready, book.failed]).toEqual([true, false]);
    await book.reload();
    expect(book.ready).toBe(true);
    expect(book.planFor("Kozu", 35)).not.toBeNull();
  });
});
