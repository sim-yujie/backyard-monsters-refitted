// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { AutoAttackPlanResponse } from "@/api/autoAttack";
import type { WildMonsterCell } from "@/api/types";
import type { CampVerdict } from "@/game/autoAttack/campVerdict";
import { RepeatPlanMemory } from "@/game/autoAttack/repeatPlanMemory";
import { AutoAttackControl } from "./AutoAttackControl";

/** The map answers a camp's Repeat attack itself: no request, unless only the server can say. */

const CELL = { col: 241, row: 208 };
const camp = (more: Partial<WildMonsterCell> = {}): WildMonsterCell => ({ uid: 0, b: 1, i: 150, bid: "2000241208", n: "Abunakki", l: 35, dm: 0, d: 0, ...more });

const answerOf = (more: Partial<AutoAttackPlanResponse> = {}): AutoAttackPlanResponse => ({
  error: 0,
  baseid: "2000241208",
  plan: {
    tribe: "Abunakki",
    level: 35,
    recordedOn: { baseid: "2000240208", x: 240, y: 208 },
    recordedAt: 1_000_000,
    monsters: { C1: 100 },
    champions: [],
    bombs: [],
    siege: false,
  },
  missing: [],
  outOfRange: false,
  underAttack: false,
  damage: 0,
  fresh: true,
  fee: 2_000_000,
  repeats: { left: 90, cap: 100, nextBackAt: 2_000 },
  ...more,
});

const flush = async (): Promise<void> => {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
};

const controlWith = (first: CampVerdict | null) => {
  const says = { verdict: first };
  const plan = vi.fn(async () => answerOf());
  const onRepeat = vi.fn();
  const control = new AutoAttackControl({ plan, onRepeat, local: () => says.verdict, memory: new RepeatPlanMemory(), now: () => 1_000 });
  return { control, plan, onRepeat, says };
};

describe("AutoAttackControl answered by the map", () => {
  it("shows the button at once and runs on a tap, with no request", () => {
    const answer = answerOf();
    const { control, plan, onRepeat } = controlWith({ kind: "answer", answer, settled: true });
    control.setCell(CELL, camp());
    expect(control.button.hidden).toBe(false);
    expect(control.button.disabled).toBe(false);
    control.button.click();
    expect(onRepeat).toHaveBeenCalledWith(CELL, "2000241208", answer);
    expect(plan).not.toHaveBeenCalled();
  });

  it("turns as the map's facts do, and a due Repeat asks nothing", () => {
    const { control, plan, says } = controlWith({ kind: "answer", answer: answerOf({ missing: [{ kind: "monster", id: "C1", need: 100, have: 99 }] }), settled: true });
    control.setCell(CELL, camp());
    expect(control.button.disabled).toBe(true);
    says.verdict = { kind: "answer", answer: answerOf(), settled: true };
    control.tick(5_000);
    expect(control.button.disabled).toBe(false);
    expect(plan).not.toHaveBeenCalled();
  });

  it("does not draw again for the same answer", () => {
    const { control, says } = controlWith({ kind: "answer", answer: answerOf(), settled: true });
    control.setCell(CELL, camp());
    const line = control.detail.querySelector(".auto-attack-action__line")!.firstChild;
    says.verdict = { kind: "answer", answer: answerOf(), settled: true };
    control.recheck();
    expect(control.detail.querySelector(".auto-attack-action__line")!.firstChild).toBe(line);
  });

  it("asks the server once for the same facts when only it can say, and again when they change", async () => {
    const { control, plan, says } = controlWith({ kind: "ask", key: "a" });
    control.setCell(CELL, camp());
    await flush();
    says.verdict = { kind: "ask", key: "a" };
    control.tick(1_000);
    control.setCell(CELL, camp());
    await flush();
    expect(plan).toHaveBeenCalledTimes(1);
    expect(control.button.disabled).toBe(false);
    says.verdict = { kind: "ask", key: "b" };
    control.tick(1_001);
    expect(plan).toHaveBeenCalledTimes(2);
  });

  it("drops a server answer that comes back after the map could say itself", async () => {
    const { control, says } = controlWith({ kind: "ask", key: "a" });
    control.setCell(CELL, camp());
    says.verdict = { kind: "answer", answer: answerOf({ outOfRange: true }), settled: true };
    control.recheck();
    await flush();
    expect(control.button.disabled).toBe(true);
  });

  it("shows nothing while the book is on its way, then the answer", () => {
    const { control, plan, says } = controlWith({ kind: "wait" });
    control.setCell(CELL, camp());
    expect(control.button.hidden).toBe(true);
    says.verdict = { kind: "answer", answer: answerOf(), settled: true };
    control.recheck();
    expect(control.button.hidden).toBe(false);
    expect(plan).not.toHaveBeenCalled();
  });

  it("a tap right after a Repeat, before the new army is in, asks the server first", async () => {
    const { control, plan, onRepeat } = controlWith({ kind: "answer", answer: answerOf(), settled: false });
    plan.mockResolvedValue(answerOf({ missing: [{ kind: "monster", id: "C1", need: 100, have: 0 }] }));
    control.setCell(CELL, camp());
    control.button.click();
    await flush();
    expect(plan).toHaveBeenCalledTimes(1);
    expect(onRepeat).toHaveBeenCalledWith(CELL, "2000241208", expect.objectContaining({ missing: expect.any(Array) }), { confirm: true });
  });
});
