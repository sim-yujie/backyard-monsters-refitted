import { describe, expect, mock, test } from "bun:test";

/** `/worldmapv2/sight`'s two forms: what changed for a map that says what it holds, the lists for one that does not. */

const changes = { sv: "a.0.b", ally: { d: "AQE=" } };
const asked: string[] = [];
const sight = {
  sv: "a.0.b",
  sources: [{ x: 1, y: 2, reach: 3, kind: "own" }],
  revealed: [{ x: 1, y: 2 }],
  zone: () => new Map(),
  since: (have: string) => {
    asked.push(have);
    return changes;
  },
};
mock.module("../../../services/maproom/sight/sightService.js", () => ({
  getPlayerSight: async () => sight,
  getPlayerSightView: async () => sight,
}));
const { getSight } = await import("./getSight.js");

const call = async (body: unknown) => {
  const ctx = { authUser: { userid: 1 }, request: { body } } as never as Parameters<typeof getSight>[0];
  await getSight(ctx, async () => {});
  return ctx.body;
};

describe("POST /worldmapv2/sight", () => {
  test("with `have`, what changed since it", async () => {
    expect(await call({ have: "a.0.c" })).toEqual({ error: 0, ...changes });
    expect(await call({ have: "" })).toEqual({ error: 0, ...changes });
    expect(asked).toEqual(["a.0.c", ""]);
  });

  test("without (a page from before), the whole lists as they always were", async () => {
    const lists = { error: 0, sv: sight.sv, sources: sight.sources, revealed: sight.revealed };
    expect(await call({})).toEqual(lists);
    expect(await call(undefined)).toEqual(lists);
  });
});
