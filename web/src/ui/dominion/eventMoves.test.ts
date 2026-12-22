// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PracticeCell, PracticeView, RepeatPlanView, SmartMoveView, YardArmy } from "@/api/dominionTypes";
import { noteSmartMoving } from "@/game/attack/smartMoveSetting";
import { NOTHING_IN_RANGE } from "@/game/attack/attackEntry";
import { SMART_MOVE_TEXT } from "@/ui/attack/smartMoveSheet";
import { armyYards, beforeEventAttack, eventAttackTarget, eventDistance, eventRepeatPlan, monsterPairs } from "./eventMoves";

const SIZE = 60;
const NOW = 1_000;
const army = (cell: number, extra: Partial<YardArmy> = {}): YardArmy => ({
  cell, kind: "outpost", housed: {}, capacity: 540, used: 0, flinger: 4, range: 8, shieldUntil: 0, underAttack: false,
  hatcheries: [], hcc: null, ...extra,
});
const camp = {
  id: 125, x: 5, y: 2, kind: "wild", name: "Kozu", level: 42, mine: false, inRange: true, damage: 0, reachedBy: [1, 124],
} as PracticeCell;
const world = (armies: YardArmy[]) => ({
  size: SIZE, now: NOW, armies, cells: [camp], cap: 100,
  resources: { r1: 0, r2: 0, r3: 0, r4: 0 }, army: { champions: [] },
}) as unknown as PracticeView;

afterEach(() => {
  noteSmartMoving(true);
  document.body.replaceChildren();
});

it("measures the short way over the map's edge", () => {
  expect(eventDistance({ x: 0, y: 5 }, { x: SIZE - 1, y: 5 }, SIZE)).toBe(1);
  expect(eventDistance({ x: 4, y: 0 }, { x: 4, y: SIZE - 2 }, SIZE)).toBe(2);
});

it("puts each army on its map cell and sends a move by cell", () => {
  expect(armyYards(world([army(1, { kind: "main" }), army(125, { housed: { C1: 4 }, underAttack: true })]))).toEqual([
    { baseid: "dominion-1", main: true, x: 1, y: 0, housed: {}, capacity: 540, attack: false },
    { baseid: "dominion-125", main: false, x: 5, y: 2, housed: { C1: 4 }, capacity: 540, attack: true },
  ]);
  expect(monsterPairs([{ from: "dominion-1", to: "dominion-125", moved: { C1: 2 } }])).toEqual([{ from: 1, to: 125, moved: { C1: 2 } }]);
});

it("knows the camp a plan was saved on, and counts the day's attacks", () => {
  const answer = {
    baseid: "125", plan: { recordedOn: { baseid: "7", x: 7, y: 0 } }, missing: [], repeats: { left: 3, cap: 100, nextBackAt: 5 },
  } as unknown as RepeatPlanView;
  expect(eventRepeatPlan(answer, "dominion-125")).toMatchObject({
    baseid: "dominion-125", plan: { recordedOn: { baseid: "dominion-7" } }, repeats: { left: 3, daily: true },
  });
});

it("brings only the armies whose Flinger reaches the camp", () => {
  const target = eventAttackTarget(world([
    army(1, { kind: "main", housed: { C1: 2 }, flinger: 2 }), army(124, { housed: { C1: 3 }, shieldUntil: NOW + 60 }), army(300, { housed: { C1: 50 } }),
  ]), camp, NOW);
  expect(target.roster.monsters).toEqual({ C1: 5 });
  expect(target.roster.flingerLevel).toBe(4);
  expect(target.roster.sources?.map(({ shield }) => shield?.ends)).toEqual([undefined, NOW + 60]);
});

describe("before a battle opens", () => {
  const smart = (extra: Partial<SmartMoveView>): PracticeView => ({
    smartMove: {
      baseid: "125", verdict: "ready", camp: { tribe: "Kozu", level: 42, damage: 0 }, monsters: { C1: 5 },
      moves: [], movesKey: null, missing: [], noRoom: null, yards: {}, ...extra,
    },
  }) as unknown as PracticeView;
  const run = (view: PracticeView, answer: PracticeView = smart({})) => {
    const calls = { smartMove: vi.fn(async () => answer), moveAndAttack: vi.fn(async () => undefined) };
    return { calls, done: beforeEventAttack(document.body, view, camp, () => NOW, calls) };
  };
  const press = async (words: string | RegExp) => {
    const button = await vi.waitFor(() => {
      const found = [...document.querySelectorAll("button")].find((b) => b.textContent!.trim().match(words));
      expect(found).toBeTruthy();
      return found!;
    });
    button.click();
  };
  const pair = [army(1, { kind: "main", housed: { C1: 2 } }), army(300, { housed: { C1: 50 } })];

  it("goes straight in when the army is here", async () => {
    const { calls, done } = run(world(pair));
    expect(await done).toEqual({});
    expect(calls.smartMove).toHaveBeenCalledWith(125);
  });

  it("does not ask with one yard, or with Smart moving off", async () => {
    const alone = run(world([pair[0]!]));
    expect(await alone.done).toEqual({});
    noteSmartMoving(false);
    const off = run(world(pair));
    expect(await off.done).toEqual({});
    expect(alone.calls.smartMove).not.toHaveBeenCalled();
    expect(off.calls.smartMove).not.toHaveBeenCalled();
  });

  it("offers the moves and opens the attack with them", async () => {
    const { calls, done } = run(world(pair), smart({
      verdict: "moves", moves: [{ from: "300", to: "1", monsters: { C1: 3 } }], movesKey: "300>1:C1=3",
      yards: { 300: { main: false, x: 0, y: 5 }, 1: { main: true, x: 1, y: 0 } },
    } as Partial<SmartMoveView>));
    await press(SMART_MOVE_TEXT.move);
    expect(await done).toEqual({});
    expect(calls.moveAndAttack).toHaveBeenCalledExactlyOnceWith(125, "300>1:C1=3", expect.anything());
  });

  it("says so when no army is in reach", async () => {
    expect(await run(world([army(1, { kind: "main" })])).done).toBe(NOTHING_IN_RANGE);
  });
});
