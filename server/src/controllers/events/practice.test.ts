import { expect, test } from "bun:test";
import { normaliseJsonBody } from "../../middleware/jsonBody.js";
import { practiceController, practiceRequest, sharedRequest } from "./practice.js";

test("a practice request accepts only commands, never an account, world state or combat result", () => {
  const command = { kind: "attack" as const, cell: 133, drops: [{ id: "C12", count: 7, x: 450, y: 0 }] };
  const body = { revision: 4, action: command };
  expect(practiceRequest.parse(normaliseJsonBody(body))).toEqual(body);
  for (const input of [
    { ...body, userid: 200 }, { ...body, world: {} }, { ...body, revision: -1 },
    { ...body, action: { ...command, damage: 100 } },
    { ...body, action: { ...command, drops: [{ id: "C12", count: -2, x: 0, y: 0 }] } },
    { ...body, action: { kind: "advance", seconds: -1 } },
    { ...body, action: { kind: "advance", seconds: 86401 } },
    { ...body, action: { kind: "reset", account: "other" } },
    { ...body, action: { kind: "scout", cell: 1024 } },
    { ...body, action: { kind: "hatch", id: "__proto__", count: 1 } },
    { ...body, action: { kind: "hatch-remove", hatchery: "hcc", slot: 1, count: -5 } },
    { ...body, action: { kind: "hatch-preset-save", slot: 6, stacks: [["C1", 5]] } },
    { ...body, action: { kind: "hatch-preset-save", slot: 5, stacks: [["constructor", 1]] } },
    { ...body, action: "not-json" },
  ]) expect(practiceRequest.safeParse(normaliseJsonBody(input)).success).toBe(false);
});

test("hatching orders name a yard and its queue, and housed monsters can be juiced", () => {
  const body = (action: object) => normaliseJsonBody({ startsAt: 1900000000, revision: 1, action });
  for (const action of [
    { kind: "hatch", id: "C1", count: 3 },
    { kind: "hatch", cell: 5, hatchery: 15, id: "C1", count: 3 },
    { kind: "hatch-clear", cell: 5, hatchery: "hcc", remote: true },
    { kind: "hatch-preset-send", cell: 5, slot: 5, remote: true },
    { kind: "juice", cell: 5, monsters: { C1: 2, C12: 1 } },
    { kind: "begin-attack", cell: 5, shields: "keep" },
    { kind: "begin-attack", cell: 5, shields: "use", moves: "4>5:C1=2" },
    { kind: "repeat", cell: 5, recordedAt: 1900000000, fee: 1000000, moves: "4>5:C1=2" },
    { kind: "move-monsters", pairs: [{ from: 4, to: 5, moved: { C1: 2 } }] },
  ]) expect(sharedRequest.parse(body(action)).action).toEqual(action as never);
  for (const action of [
    { kind: "hatch", cell: 1024, id: "C1", count: 3 },
    { kind: "hatch", hatchery: "home", id: "C1", count: 3 },
    { kind: "juice", cell: 5, monsters: {} },
    { kind: "juice", cell: 5, monsters: { C1: -2 } },
    { kind: "juice", cell: 5, monsters: { constructor: 1 } },
    { kind: "begin-attack", cell: 5, shields: "spend" },
    { kind: "move-monsters", pairs: [] },
    { kind: "move-monsters", pairs: [{ from: 4, to: 5, moved: { C1: -2 } }] },
    { kind: "move-monsters", pairs: [{ from: 4, to: 1024, moved: { C1: 2 } }] },
  ]) expect(sharedRequest.safeParse(body(action)).success).toBe(false);
});

test("a drawn wall line is one order of a bounded number of whole spots", () => {
  const cells = (count: number) => Array.from({ length: count }, (_, i) => ({ x: i, y: 0 }));
  const body = (action: object) => normaliseJsonBody({ startsAt: 1900000000, revision: 1, action: { kind: "walls", cell: 5, type: 17, ...action } });
  expect(sharedRequest.safeParse(body({ cells: cells(400) })).success).toBe(true);
  for (const bad of [{ cells: [] }, { cells: cells(401) }, { cells: [{ x: 1, y: 2, l: 9 }] }, { cells: [{ x: 1e9, y: 0 }] }]) {
    expect(sharedRequest.safeParse(body(bad)).success).toBe(false);
  }
});

test("the shared event accepts live checkpoints and rejects private controls or planned combat", () => {
  const valid = { startsAt: 1900000000, revision: 7, action: {
    kind: "attack-progress" as const, cell: 133, attackId: "49eaf7b7-420a-4e18-a38f-0cd8c681dc24", tick: 101,
    events: [
      { kind: "fling" as const, monsters: { C12: 1 }, x: 460, y: 10, r: 100, t: 17 },
      { kind: "bomb" as const, id: "tw0", x: 20, y: 30, t: 55 },
      { kind: "bomb" as const, id: "gj3", x: 20, y: 30, t: 55 },
      { kind: "retreat" as const, t: 101 },
    ],
    finish: true,
  } };
  expect(sharedRequest.parse(normaliseJsonBody(valid))).toEqual(valid);
  for (const action of [
    { kind: "reset" }, { kind: "advance", seconds: 60 },
    { kind: "attack", cell: 133, drops: [{ id: "C12", count: 1, x: 460, y: 10, at: 10 }] },
    { ...valid.action, tick: -1 }, { ...valid.action, slot: 2 },
    { ...valid.action, events: [{ kind: "bomb", id: "tw3", t: 55, x: 20, y: 30 }] },
    { ...valid.action, events: [{ kind: "siege", weapon: "W1", t: 55, x: 20, y: 30 }] },
  ]) expect(sharedRequest.safeParse(normaliseJsonBody({ ...valid, action })).success).toBe(false);
});

test("private practice opens with no season date; the shared event does not", async () => {
  const before = { env: process.env.ENV, node: process.env.NODE_ENV, bots: process.env.DOMINION_PRACTICE_BOTS };
  Object.assign(process.env, { ENV: "local", NODE_ENV: "test", DOMINION_PRACTICE_BOTS: "true" });
  try {
    const status = async (shared: boolean, order = {}, account = {}) => {
      const ctx = { set() {}, status: 0, body: undefined as unknown, request: { body: order }, authUser: { userid: 1, ...account } };
      const noDatabase = () => { throw new Error("The database must not be reached."); };
      await practiceController(noDatabase, shared, () => null)(ctx as never, async () => {});
      if (ctx.status === 409) expect(ctx.body).toMatchObject({ errorDetails: { data: { reason: "smartMoveOff" } } });
      return ctx.status;
    };
    // Past the season check: the empty order itself is what is refused.
    expect(await status(false)).toBe(400);
    expect(await status(true)).toBe(404);
    // The account's Smart moving setting holds here too, and the refusal says why.
    for (const action of [{ kind: "smart-move", cell: 5 }, { kind: "begin-attack", cell: 5, moves: "4>5:C1=2" }]) {
      expect(await status(false, { revision: 1, action }, { smart_moving_off: true })).toBe(409);
    }
  } finally {
    for (const [key, value] of [["ENV", before.env], ["NODE_ENV", before.node], ["DOMINION_PRACTICE_BOTS", before.bots]] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
