import { expect, it } from "vitest";
import type { PracticeView } from "@/api/dominionTypes";
import { hatchWalks } from "./hatchWalks";

const snapshot = (now: number, housed: Record<string, number> = {}): PracticeView => ({
  now, endsAt: 500,
  yard: { id: 40, mine: true, kind: "main",
    buildingdata: { a: { id: 31, t: 13 }, b: { id: 11, t: 13 }, c: { id: 22, t: 13 } } },
  army: {
    housed,
    hatcheries: [false, true, true].map(working => ({ working, occupied: true })),
    queue: [0, 60, 65].map(readyAt => ({ id: "C1", count: 1, readyAt })),
  },
} as unknown as PracticeView);

it("walks only confirmed gains from their actual slots, even after the server clears the queue", () => {
  const start = snapshot(55, { C1: 4 });
  const next = snapshot(65, { C1: 6 });
  next.army.queue = [];
  expect(hatchWalks(start, next)).toEqual([
    { monster: "C1", count: 1, cap: 4, hatcheries: [22] },
    { monster: "C1", count: 1, cap: 4, hatcheries: [31] },
  ]);
  expect(hatchWalks(next, next)).toEqual([]);
  expect(hatchWalks(start, snapshot(80, { C1: 4 }))).toEqual([]);
  expect(hatchWalks(start, snapshot(62, { C1: 5 }))).toEqual([
    { monster: "C1", count: 1, cap: 4, hatcheries: [22] },
  ]);
});

it("covers a practice time jump and never walks the pooled queue on a different yard", () => {
  const start = snapshot(55);
  start.army.queue.push({ id: "C12", count: 3, readyAt: 0 });
  const next = snapshot(400, { C1: 2, C12: 3 });
  const walks = hatchWalks(start, next);
  expect(walks.filter(w => w.monster === "C12").map(w => w.count)).toEqual([2, 1]);
  expect(hatchWalks({ ...start, preparing: true }, next)).toEqual([]);
  expect(hatchWalks(start, { ...next, now: 500 })).toEqual([]);
  for (const kind of ["main", "outpost"] as const) {
    const yard = { ...start.yard!, kind, mine: kind !== "main" };
    expect(hatchWalks({ ...start, yard }, { ...next, yard })).toEqual([]);
  }
});
