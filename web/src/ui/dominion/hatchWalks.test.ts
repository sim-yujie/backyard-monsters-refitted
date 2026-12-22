import { expect, it } from "vitest";
import type { PracticeView, YardArmy } from "@/api/dominionTypes";
import { hatchWalks } from "./hatchWalks";

type Line = Pick<YardArmy["hatcheries"][number], "id" | "working" | "hatching" | "queue">;
const line = (id: number, monster: string, readyAt: number, rest: Partial<Line> = {}): Line =>
  ({ id, working: true, hatching: { id: monster, readyAt }, queue: [], ...rest });

const snapshot = (now: number, housed: Record<string, number> = {}, kind = "main"): PracticeView => ({
  now, endsAt: 500, yard: { id: 40, mine: true, kind },
  armies: [
    { cell: 7, housed: {}, hatcheries: [line(11, "C1", 60)], hcc: null },
    { cell: 40, housed, hcc: { queue: [] },
      hatcheries: [line(11, "C1", 0, { working: false }), line(22, "C1", 60), line(31, "C1", 65)] },
  ],
} as unknown as PracticeView);

it.each(["main", "outpost"])("walks only confirmed gains from their actual slots in the open %s", kind => {
  const start = snapshot(55, { C1: 4 }, kind);
  const next = snapshot(65, { C1: 6 }, kind);
  next.armies[1]!.hatcheries = [];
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

it("covers a practice time jump through the shared queue or a Hatchery's own", () => {
  const start = snapshot(55);
  start.armies[1]!.hcc!.queue.push({ id: "C12", count: 3 });
  const next = snapshot(400, { C1: 2, C12: 3 });
  const walks = hatchWalks(start, next);
  expect(walks.filter(w => w.monster === "C12").map(w => w.count)).toEqual([2, 1]);
  expect(hatchWalks({ ...start, preparing: true }, next)).toEqual([]);
  expect(hatchWalks(start, { ...next, now: 500 })).toEqual([]);

  const own = snapshot(55);
  own.armies[1]!.hcc = null;
  own.armies[1]!.hatcheries[2]!.queue = [{ id: "C12", count: 3 }];
  expect(hatchWalks(own, next).filter(w => w.monster === "C12")).toEqual([
    { monster: "C12", count: 3, cap: 0, hatcheries: [31] },
  ]);
});

it("never walks another yard's monsters or a rival's", () => {
  const start = snapshot(55);
  const next = snapshot(62, { C1: 1 });
  expect(hatchWalks(start, { ...next, yard: { ...next.yard!, id: 7 } })).toEqual([]);
  const rival = { ...start.yard!, mine: false };
  expect(hatchWalks({ ...start, yard: rival }, { ...next, yard: rival })).toEqual([]);
});
