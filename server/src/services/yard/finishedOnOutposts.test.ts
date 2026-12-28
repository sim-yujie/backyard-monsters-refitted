import { describe, expect, mock, test } from "bun:test";

mock.module("../../server.js", () => ({ postgres: { em: {} }, redis: {} }));
const { outpostJobs } = await import("./finishedOnOutposts.js");

const job = (id: number, t: number, level: number, kind = "build") => ({ kind, id, t, at: 1_000 + id, detail: { from: 0, level } }) as never;

describe("an outpost's jobs in the main yard's notice", () => {
  test("the same thing several times is one, with its count and its place", () => {
    expect(outpostJobs("2000243206", [job(1, 17, 5), job(2, 17, 5), job(3, 20, 2), job(4, 20, 3, "upgrade")])).toMatchObject([
      { kind: "build", id: "1", t: 17, at: 1_002, detail: { level: 5, count: 2, outpost: [243, 206] } },
      { kind: "build", id: "3", t: 20, detail: { level: 2 } },
      { kind: "upgrade", id: "4", t: 20, detail: { level: 3 } },
    ]);
  });

  test("a whole Starter Kit is a number", () => {
    const kit = Array.from({ length: 165 }, (_, i) => job(i, 17 + (i % 9), 4));
    expect(outpostJobs("2000243206", kit)).toEqual([
      { kind: "build", id: "165 buildings", t: null, at: 1_164, detail: { count: 165, outpost: [243, 206] } },
    ]);
  });

  test("nothing finished is nothing told", () => {
    expect(outpostJobs("2000243206", [])).toEqual([]);
  });
});
