// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { AutoAttackPlanResponse, PlanSummary, RepeatAllowance } from "@/api/autoAttack";
import type { WildMonsterCell } from "@/api/types";
import { RepeatPlanMemory } from "@/game/autoAttack/repeatPlanMemory";
import { AutoAttackControl, repeatsBand, runsFromWindow } from "./AutoAttackControl";

/**
 * Repeat attack's cap in the camp window (owner, beta 12, spot A): "Repeats
 * left", "73 / 100", a smooth bar and "Next one back in 2h 10m" above the
 * button, the line hidden at 100 / 100; at 0 the button greys and says when
 * the next Repeat is back, and a tap does nothing. From the server's answer.
 */

const NOW = 1_800_000_000;
const CELL = { col: 241, row: 208 };

const camp = (): WildMonsterCell => ({ uid: 0, b: 1, i: 150, bid: "2000241208", n: "Abunakki", l: 35, dm: 0, d: 0 });

const PLAN: PlanSummary = {
  tribe: "Abunakki",
  level: 35,
  recordedOn: { baseid: "2000240208", x: 240, y: 208 },
  recordedAt: NOW - 3_600,
  monsters: { C1: 100 },
  champions: [],
  bombs: [],
  siege: false,
};

const allowance = (left: number, backIn: number | null = 2 * 3_600 + 600): RepeatAllowance => ({
  left,
  cap: 100,
  nextBackAt: backIn === null ? null : NOW + backIn,
});

const answerOf = (repeats: RepeatAllowance | undefined, overrides: Partial<AutoAttackPlanResponse> = {}): AutoAttackPlanResponse =>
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
    ...(repeats && { repeats }),
    ...overrides,
  }) as AutoAttackPlanResponse;

const flush = async (): Promise<void> => {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
};

const open = async (...answers: AutoAttackPlanResponse[]) => {
  let clock = NOW;
  const plan = vi.fn(async () => answers[Math.min(plan.mock.calls.length - 1, answers.length - 1)]!);
  const onRepeat = vi.fn();
  const control = new AutoAttackControl({ plan, onRepeat, memory: new RepeatPlanMemory(), now: () => clock });
  control.setCell(CELL, camp());
  await flush();
  const meter = control.meter;
  const text = (selector: string) => meter.querySelector<HTMLElement>(selector)!;
  return {
    control,
    plan,
    onRepeat,
    meter,
    label: () => text(".auto-attack-meter__label").textContent,
    count: () => text(".auto-attack-meter__count").textContent,
    fill: () => text(".auto-attack-meter__fill").style.width,
    next: () => text(".auto-attack-meter__next"),
    bar: () => text(".auto-attack-meter__bar"),
    words: () => control.button.querySelector("span")!.textContent,
    at: (seconds: number) => {
      clock = seconds;
      control.tick(seconds);
    },
  };
};

describe("Repeats left above the Repeat attack button (beta 12)", () => {
  it("73 left: the label, 73 / 100, a smooth bar 73% full and when the next one is back", async () => {
    const view = await open(answerOf(allowance(73)));
    expect(view.meter.hidden).toBe(false);
    expect(view.label()).toBe("Repeats left");
    expect(view.count()).toBe("73 / 100");
    expect(view.fill()).toBe("73%");
    expect(view.next().hidden).toBe(false);
    expect(view.next().textContent).toBe("Next one back in 2h 10m");
    expect(view.bar().getAttribute("role")).toBe("meter");
    expect(view.bar().getAttribute("aria-valuenow")).toBe("73");
    expect(view.bar().getAttribute("aria-valuemax")).toBe("100");
    expect(view.meter.classList.contains("auto-attack-meter--high")).toBe(true);
    expect(view.meter.classList.contains("auto-attack-meter--low")).toBe(false);
    expect(view.control.button.disabled).toBe(false);
    expect(view.words()).toBe("Repeat attack");
  });

  it("100 / 100: the bar full, no 'next one back' line", async () => {
    const view = await open(answerOf(allowance(100, null)));
    expect(view.count()).toBe("100 / 100");
    expect(view.fill()).toBe("100%");
    expect(view.next().hidden).toBe(true);
  });

  it("green over 50 left, yellow 21 to 50, orange 20 or fewer, red-hatched at 0 (owner, 16 Dec)", () => {
    const band = (left: number) => repeatsBand({ left, cap: 100 });
    expect([100, 73, 51].map(band)).toEqual(["high", "high", "high"]);
    expect([50, 35, 21].map(band)).toEqual(["mid", "mid", "mid"]);
    expect([20, 10, 1].map(band)).toEqual(["low", "low", "low"]);
    expect(band(0)).toBe("empty");
    expect(repeatsBand({ left: 5, cap: 0 })).toBe("empty");
  });

  it("the meter carries one band class at a time: 73 green, 35 yellow, 10 orange, 0 empty", async () => {
    const bands = (view: Awaited<ReturnType<typeof open>>) =>
      ["high", "mid", "low", "empty"].filter((name) => view.meter.classList.contains(`auto-attack-meter--${name}`));
    expect(bands(await open(answerOf(allowance(73))))).toEqual(["high"]);
    expect(bands(await open(answerOf(allowance(35))))).toEqual(["mid"]);
    expect(bands(await open(answerOf(allowance(10))))).toEqual(["low"]);
    expect(bands(await open(answerOf(allowance(0))))).toEqual(["empty"]);
  });

  it("3 left: the bar turns orange, and the button still runs", async () => {
    const view = await open(answerOf(allowance(3, 47 * 60)));
    expect(view.count()).toBe("3 / 100");
    expect(view.fill()).toBe("3%");
    expect(view.meter.classList.contains("auto-attack-meter--low")).toBe(true);
    expect(view.next().textContent).toBe("Next one back in 47m");
    expect(view.control.button.disabled).toBe(false);
  });

  it("0 left: the button greys, says when the next Repeat is back, and a tap does nothing", async () => {
    const answer = answerOf(allowance(0));
    const view = await open(answer);
    expect(view.count()).toBe("0 / 100");
    expect(view.meter.classList.contains("auto-attack-meter--empty")).toBe(true);
    expect(view.control.button.disabled).toBe(true);
    expect(view.words()).toBe("Next Repeat in 2h 10m");
    expect(view.control.button.title).toBe("All 100 Repeats used. Attack by hand.");
    expect(runsFromWindow(answer)).toBe(false);
    view.control.button.click();
    expect(view.onRepeat).not.toHaveBeenCalled();
  });

  it("the countdown runs on the window's tick, and the server is asked again once when the next is due", async () => {
    const view = await open(answerOf(allowance(0, 120)), answerOf(allowance(1, 3_600)));
    expect(view.words()).toBe("Next Repeat in 2m");
    view.at(NOW + 61);
    expect(view.words()).toBe("Next Repeat in 1m");
    expect(view.next().textContent).toBe("Next one back in 1m");
    expect(view.plan).toHaveBeenCalledTimes(1);
    view.at(NOW + 120);
    await flush();
    expect(view.plan).toHaveBeenCalledTimes(2);
    expect(view.count()).toBe("1 / 100");
    expect(view.control.button.disabled).toBe(false);
    expect(view.words()).toBe("Repeat attack");
    // Further ticks before the next due time ask nothing more.
    view.at(NOW + 130);
    await flush();
    expect(view.plan).toHaveBeenCalledTimes(2);
  });

  it("no plan, or an older server without the count: no meter, the button as before", async () => {
    expect((await open(answerOf(allowance(73), { plan: null }))).meter.hidden).toBe(true);
    const older = await open(answerOf(undefined));
    expect(older.meter.hidden).toBe(true);
    expect(older.control.button.disabled).toBe(false);
    expect(older.words()).toBe("Repeat attack");
  });

  it("the cap greys the button ahead of any other refusal, and the base window's short phone words show the wait", async () => {
    const view = await open(answerOf(allowance(0, 47 * 60), { outOfRange: true }));
    expect(view.control.button.title).toMatch(/^All 100 Repeats used/);
    // The base window adds a short label for phones ("Repeat"); a tick fills it with the wait.
    const short = document.createElement("span");
    short.className = "yard-card__label yard-card__label--short";
    short.textContent = "Repeat";
    view.control.button.append(short);
    view.at(NOW);
    expect(short.textContent).toBe("47m");
  });
});
