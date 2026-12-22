import { expect, test } from "bun:test";
import { normaliseJsonBody } from "../../middleware/jsonBody.js";
import { sharedRequest, practiceRequest } from "./practice.js";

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

test("the shared event accepts live checkpoints and rejects private controls or planned combat", () => {
  const valid = { startsAt: 1900000000, revision: 7, action: {
    kind: "attack-progress" as const, cell: 133, attackId: "49eaf7b7-420a-4e18-a38f-0cd8c681dc24", tick: 101,
    events: [
      { kind: "fling" as const, monsters: { C12: 1 }, x: 460, y: 10, r: 100, t: 17 },
      { kind: "bomb" as const, id: "tw0", x: 20, y: 30, t: 55 },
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
