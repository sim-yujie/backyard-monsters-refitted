// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { AutoAttackPlanResponse, PlanSummary } from "@/api/autoAttack";
import type { WildMonsterCell } from "@/api/types";
import { RepeatPlanMemory } from "@/game/autoAttack/repeatPlanMemory";
import { AutoAttackControl, sameRunnablePlan } from "./AutoAttackControl";

/**
 * The Repeat attack button shows at once (patch 10.1, owner's fix C): the
 * session's last answer is shown while the server is asked again, a damage
 * change never hides the button, a failed ask is tried once more, and a tap
 * before the fresh answer waits for it and runs only the same plan.
 */

const CELL = { col: 241, row: 208 };
const OTHER_CELL = { col: 243, row: 210 };

const camp = (overrides: Partial<WildMonsterCell> = {}): WildMonsterCell => ({
  uid: 0,
  b: 1,
  i: 150,
  bid: "2000241208",
  n: "Abunakki",
  l: 35,
  dm: 0,
  d: 0,
  ...overrides,
});

const PLAN: PlanSummary = {
  tribe: "Abunakki",
  level: 35,
  recordedOn: { baseid: "2000240208", x: 240, y: 208 },
  recordedAt: 1_000_000,
  monsters: { C1: 100 },
  champions: [],
  bombs: [],
  siege: false,
};

const answerOf = (overrides: Partial<AutoAttackPlanResponse> = {}): AutoAttackPlanResponse =>
  ({
    error: 0,
    baseid: "2000241208",
    plan: PLAN,
    missing: [],
    moves: [],
    movesKey: null,
    noRoom: null,
    yards: {},
    outOfRange: false,
    underAttack: false,
    damage: 0,
    fresh: true,
    fee: 2_000_000,
    ...overrides,
  }) as AutoAttackPlanResponse;

const flush = async (): Promise<void> => {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
};

/** A plan route whose answers the test hands out one by one. */
const deferredPlan = () => {
  const waiting: { resolve: (answer: AutoAttackPlanResponse) => void; reject: (err: Error) => void }[] = [];
  const plan = vi.fn(
    () =>
      new Promise<AutoAttackPlanResponse>((resolve, reject) => {
        waiting.push({ resolve, reject });
      }),
  );
  const answer = async (value: AutoAttackPlanResponse) => {
    waiting.shift()!.resolve(value);
    await flush();
  };
  const fail = async () => {
    waiting.shift()!.reject(new Error("offline"));
    await flush();
  };
  return { plan, answer, fail };
};

const controlWith = (memory: RepeatPlanMemory) => {
  const server = deferredPlan();
  const onRepeat = vi.fn();
  const control = new AutoAttackControl({ plan: server.plan, onRepeat, memory });
  return { control, server, onRepeat };
};

describe("the Repeat button from the session's memory (patch 10.1)", () => {
  it("the first open waits for the server; the second open shows the button at once", async () => {
    const memory = new RepeatPlanMemory();
    const first = controlWith(memory);
    first.control.setCell(CELL, camp());
    expect(first.control.button.hidden).toBe(true);
    expect(first.control.view.status).toBe("loading");
    await first.server.answer(answerOf());
    expect(first.control.button.hidden).toBe(false);
    first.control.destroy();

    const second = controlWith(memory);
    second.control.setCell(CELL, camp());
    // Before the server answers: the plan and its button are there already.
    expect(second.control.button.hidden).toBe(false);
    expect(second.control.button.disabled).toBe(false);
    expect(second.control.view).toMatchObject({ status: "answered", settled: false });
    // Still asked in the background, as before.
    expect(second.server.plan).toHaveBeenCalledTimes(1);
    await second.server.answer(answerOf());
    expect(second.control.view).toMatchObject({ status: "answered", settled: true });
  });

  it("a damage change asks again without hiding the button", async () => {
    const { control, server } = controlWith(new RepeatPlanMemory());
    control.setCell(CELL, camp());
    await server.answer(answerOf());
    const seen: boolean[] = [];
    const watch = new MutationObserver(() => seen.push(control.button.hidden));
    watch.observe(control.button, { attributes: true });

    control.setCell(CELL, camp({ dm: 30 }));
    expect(control.button.hidden).toBe(false);
    expect(control.view).toMatchObject({ status: "answered", settled: false });
    await server.answer(answerOf({ damage: 30, fresh: false }));
    await flush();
    watch.disconnect();
    expect(server.plan).toHaveBeenCalledTimes(2);
    expect(seen).not.toContain(true);
    expect(control.view).toMatchObject({ status: "answered", settled: true });
  });

  it("a failed ask is tried once more, at once", async () => {
    const { control, server } = controlWith(new RepeatPlanMemory());
    control.setCell(CELL, camp());
    await server.fail();
    expect(server.plan).toHaveBeenCalledTimes(2);
    await server.answer(answerOf());
    expect(control.button.hidden).toBe(false);
  });

  it("two failed asks: nothing remembered stays hidden, as before", async () => {
    const { control, server } = controlWith(new RepeatPlanMemory());
    control.setCell(CELL, camp());
    await server.fail();
    await server.fail();
    expect(server.plan).toHaveBeenCalledTimes(2);
    expect(control.view.status).toBe("failed");
    expect(control.button.hidden).toBe(true);
  });

  it("another camp of the same tribe and level shows a plan that could run, with its own id", async () => {
    const memory = new RepeatPlanMemory();
    const first = controlWith(memory);
    first.control.setCell(CELL, camp());
    await first.server.answer(answerOf());

    const other = controlWith(memory);
    other.control.setCell(OTHER_CELL, camp({ bid: "2000243210", dm: 5 }));
    expect(other.control.button.hidden).toBe(false);
    const view = other.control.view;
    if (view.status !== "answered") throw new Error("expected an answer");
    expect(view.answer.baseid).toBe("2000243210");
    expect(view.answer.damage).toBe(5);
    // The other camp's "fresh" is not this one's: no Damaged chip until the server says.
    expect(other.control.damageChip.hidden).toBe(true);
  });

  it("a refused answer is not shown for another camp: out of range there says nothing of here", async () => {
    const memory = new RepeatPlanMemory();
    const first = controlWith(memory);
    first.control.setCell(CELL, camp());
    await first.server.answer(answerOf({ outOfRange: true }));

    const other = controlWith(memory);
    other.control.setCell(OTHER_CELL, camp({ bid: "2000243210" }));
    expect(other.control.view.status).toBe("loading");
    expect(other.control.button.hidden).toBe(true);
  });

  it("a refusal the window knows but the memory does not (a new kind) is not shown for another camp either", () => {
    const memory = new RepeatPlanMemory();
    // As the control remembers it: runnable only if the window's own refusal check passes.
    memory.remember({ baseid: "2000241208", tribe: "Abunakki", level: 35 }, answerOf(), false);
    expect(memory.recall({ baseid: "2000243210", tribe: "Abunakki", level: 35 }, 0)).toBeNull();
    expect(memory.recall({ baseid: "2000241208", tribe: "Abunakki", level: 35 }, 0)?.sameCamp).toBe(true);
  });

  it("forgotten when a Repeat lands for the tribe and level, or a hand attack starts", async () => {
    const memory = new RepeatPlanMemory();
    memory.remember({ baseid: "2000241208", tribe: "Abunakki", level: 35 }, answerOf(), true);
    memory.remember({ baseid: "2000250208", tribe: "Kozu", level: 30 }, answerOf({ baseid: "2000250208" }), true);
    memory.forgetKind("Abunakki", 35);
    expect(memory.recall({ baseid: "2000241208", tribe: "Abunakki", level: 35 }, 0)).toBeNull();
    expect(memory.recall({ baseid: "2000250208", tribe: "Kozu", level: 30 }, 0)?.sameCamp).toBe(true);
    memory.forgetAll();
    expect(memory.recall({ baseid: "2000250208", tribe: "Kozu", level: 30 }, 0)).toBeNull();
  });
});

describe("a tap before the fresh answer (patch 10.1)", () => {
  /** A control showing a remembered answer, its fresh one still out. */
  const remembered = (shown = answerOf()) => {
    const memory = new RepeatPlanMemory();
    memory.remember({ baseid: "2000241208", tribe: "Abunakki", level: 35 }, shown, true);
    const made = controlWith(memory);
    made.control.setCell(CELL, camp());
    return made;
  };

  it("the same plan, still able to run: it runs with the fresh answer", async () => {
    const { control, server, onRepeat } = remembered();
    control.button.click();
    expect(onRepeat).not.toHaveBeenCalled();
    const fresh = answerOf({ damage: 3 });
    await server.answer(fresh);
    expect(onRepeat).toHaveBeenCalledTimes(1);
    expect(onRepeat).toHaveBeenCalledWith(CELL, "2000241208", fresh);
  });

  it("taps while waiting do nothing more", async () => {
    const { control, server, onRepeat } = remembered();
    control.button.click();
    control.button.click();
    await server.answer(answerOf());
    expect(onRepeat).toHaveBeenCalledTimes(1);
  });

  it("a newer plan: its sheet opens, nothing runs unseen", async () => {
    const { control, server, onRepeat } = remembered();
    control.button.click();
    const fresh = answerOf({ plan: { ...PLAN, recordedAt: PLAN.recordedAt + 60 } });
    await server.answer(fresh);
    expect(onRepeat).toHaveBeenCalledWith(CELL, "2000241208", fresh, { confirm: true });
  });

  it("now refused (a monster short): the sheet, with the refusal", async () => {
    const { control, server, onRepeat } = remembered();
    control.button.click();
    const fresh = answerOf({ missing: [{ kind: "monster", id: "C1", need: 100, have: 40 }] });
    await server.answer(fresh);
    expect(onRepeat).toHaveBeenCalledWith(CELL, "2000241208", fresh, { confirm: true });
  });

  it("the window closes on the tap: the tap still counts", async () => {
    const { control, server, onRepeat } = remembered();
    control.button.click();
    control.destroy();
    await server.answer(answerOf());
    expect(onRepeat).toHaveBeenCalledTimes(1);
  });

  it("the server cannot be reached twice: the flow is opened to ask for itself", async () => {
    const { control, server, onRepeat } = remembered();
    control.button.click();
    await server.fail();
    await server.fail();
    expect(onRepeat).toHaveBeenCalledWith(CELL, "2000241208", null);
  });

  it("after the fresh answer, a tap runs at once, as before", async () => {
    const { control, server, onRepeat } = remembered();
    const fresh = answerOf();
    await server.answer(fresh);
    control.button.click();
    expect(onRepeat).toHaveBeenCalledWith(CELL, "2000241208", fresh);
  });
});

describe("sameRunnablePlan", () => {
  it("the same plan at the same fee, runnable", () => {
    expect(sameRunnablePlan(answerOf(), answerOf({ damage: 20 }))).toBe(true);
  });
  it("another fee, another camp it was played on, moves to make, or no plan: not the same", () => {
    expect(sameRunnablePlan(answerOf(), answerOf({ fee: 2_500_000 }))).toBe(false);
    expect(sameRunnablePlan(answerOf(), answerOf({ plan: { ...PLAN, recordedOn: { baseid: "1", x: 1, y: 1 } } }))).toBe(false);
    expect(sameRunnablePlan(answerOf(), answerOf({ moves: [{ from: "a", to: "b", monsters: { C1: 1 } }], movesKey: "k" }))).toBe(false);
    expect(sameRunnablePlan(answerOf(), answerOf({ plan: null }))).toBe(false);
  });
});
