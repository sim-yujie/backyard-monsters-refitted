// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AutoAttackPlanResponse } from "@/api/autoAttack";
import type { MapCell, PlayerCell, TakeoverQuoteResponse, WildMonsterCell } from "@/api/types";
import { attackRefusal, WIPED_OUT } from "@/game/attack/attackEntry";
import type { AttackRoster } from "@/game/attack/attackTarget";
import { AutoAttackControl } from "./AutoAttackControl";
import { BaseWindow, baseActions, baseKindOf, campHealth, healthTone, takeoverBlockedReason, type BaseWindowOptions } from "./BaseWindow";
import { TakeoverControl } from "./TakeoverControl";

/**
 * The map's base window (owner, 1 Dec 2026, direction a): which plates show
 * and which can be pressed at 0%, 45%, 90%, 99% and 100% damage, when Take
 * over cannot be paid for, on another player's yard, with no Repeat plan and
 * with a refused one; and Repeat attack starting from the window itself.
 */

const NOW = 1_800_000_000;

const camp = (dm: number, overrides: Partial<WildMonsterCell> = {}): WildMonsterCell => ({
  uid: 0,
  b: 1,
  i: 150,
  bid: "2000241210",
  n: "Dreadnaut",
  l: 36,
  dm,
  d: dm >= 90 ? 1 : 0,
  ...overrides,
});

const player = (overrides: Partial<PlayerCell> = {}): PlayerCell => ({
  uid: 77,
  b: 2,
  i: 150,
  bid: "3510",
  aid: null,
  n: "Bramblefoot",
  l: 24,
  v: 123_456,
  dm: 0,
  d: 0,
  lo: 0,
  p: 0,
  mine: 0,
  pic_square: null,
  pi: 0,
  fr: 0,
  ...overrides,
});

const plan = (overrides: Partial<AutoAttackPlanResponse> = {}): AutoAttackPlanResponse => ({
  error: 0,
  baseid: "2000241210",
  plan: {
    tribe: "Dreadnaut",
    level: 36,
    recordedOn: { baseid: "2000241210", x: 241, y: 210 },
    recordedAt: Date.now() / 1000 - 3600,
    monsters: { C12: 6 },
    champions: [{ t: 3, l: 6 }],
    bombs: [],
    siege: false,
  },
  missing: [],
  moves: [],
  movesKey: null,
  outOfRange: false,
  underAttack: false,
  damage: 45,
  fee: 2_000_000,
  ...overrides,
});

const quote = (overrides: Partial<TakeoverQuoteResponse> = {}): TakeoverQuoteResponse => ({
  error: 0,
  baseid: "2000241210",
  kind: "camp",
  eligible: true,
  reason: null,
  resources: 6_000_000,
  shiny: 974,
  affordable: { resources: true, shiny: true },
  now: NOW,
  ...overrides,
});

const ARMED: AttackRoster = {
  monsters: { C12: 13 },
  levels: {},
  champions: [],
  flingerLevel: 4,
  catapultLevel: 0,
  resources: null,
  sources: [],
  siege: null,
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const open: BaseWindow[] = [];
afterEach(() => {
  for (const one of open.splice(0)) one.close();
  document.body.replaceChildren();
});

interface Setup {
  readonly answer?: AutoAttackPlanResponse;
  readonly price?: TakeoverQuoteResponse | (() => TakeoverQuoteResponse);
  readonly options?: Partial<BaseWindowOptions>;
  /** The quote call itself (one that never answers: the price still being asked). */
  readonly quoteCall?: () => Promise<TakeoverQuoteResponse>;
}

const show = async (payload: MapCell, setup: Setup = {}) => {
  const onRepeat = vi.fn();
  const onAttack = vi.fn();
  const repeat = new AutoAttackControl({ plan: () => Promise.resolve(setup.answer ?? plan()), onRepeat });
  const takeover = new TakeoverControl({
    quote: setup.quoteCall ?? (() => Promise.resolve(typeof setup.price === "function" ? setup.price() : (setup.price ?? quote()))),
    takeOver: () => Promise.reject(new Error("not in a test")),
    onTaken: vi.fn(),
    modal: () => document.body,
  });
  const base = new BaseWindow({
    onClose: vi.fn(),
    onBookmark: vi.fn(),
    canBookmark: () => true,
    onViewYard: vi.fn(),
    attackRefusal: (cell) => attackRefusal(cell, ARMED, NOW),
    onAttack,
    reach: () => ({ text: "In range · next to your outpost", inRange: true }),
    ownFlinger: () => ({ level: 4, reach: 10 }),
    onRangeToggle: vi.fn(),
    onMessage: vi.fn(),
    onTruce: vi.fn(),
    extraAction: [repeat, takeover],
    ...setup.options,
  }).mount(document.body);
  open.push(base);
  base.show({ col: 241, row: 210 }, payload);
  await settle();
  await settle();
  base.refresh();
  const root = base.element;
  /** The main row's plates in sight, by their words, with whether each can be pressed. */
  const plates = (): { words: string; on: boolean; primary: boolean }[] =>
    [...root.querySelectorAll<HTMLButtonElement>(".base-window__foot .yard-card__row--main > button")]
      .filter((one) => !one.hidden)
      .map((one) => ({
        // The words a computer shows (a phone shows the short ones).
        words: (one.querySelector(".yard-card__label--long")?.textContent ?? one.textContent ?? "").trim(),
        on: !one.disabled,
        primary: one.classList.contains("btn--primary"),
      }));
  const side = () => root.querySelector(".base-window__side")?.textContent ?? "";
  return { base, root, plates, side, onRepeat, onAttack, takeover };
};

describe("the button table (baseActions)", () => {
  it("a live camp: Attack orange, Repeat attack when there is a plan, Look inside", () => {
    expect(baseActions({ kind: "camp", repeatShown: true, takeoverShown: true })).toEqual({ order: ["attack", "repeat", "look"], primary: "attack" });
    expect(baseActions({ kind: "camp", repeatShown: false, takeoverShown: true })).toEqual({ order: ["attack", "look"], primary: "attack" });
  });

  it("a destroyed camp: Take over first and orange, Attack and Look inside, no Repeat attack", () => {
    expect(baseActions({ kind: "destroyed", repeatShown: true, takeoverShown: true })).toEqual({ order: ["takeover", "attack", "look"], primary: "takeover" });
  });

  it("a player's yard: Attack and Look inside, Take over first only while an outpost's one chance runs", () => {
    expect(baseActions({ kind: "player", repeatShown: false, takeoverShown: false })).toEqual({ order: ["attack", "look"], primary: "attack" });
    expect(baseActions({ kind: "player", repeatShown: false, takeoverShown: true })).toEqual({ order: ["takeover", "attack", "look"], primary: "takeover" });
  });

  it("the game's destroyed starts at 90%, by the flag or the damage", () => {
    expect(baseKindOf(camp(0))).toBe("camp");
    expect(baseKindOf(camp(89))).toBe("camp");
    expect(baseKindOf(camp(90))).toBe("destroyed");
    expect(baseKindOf(camp(99, { d: 0 }))).toBe("destroyed");
    expect(baseKindOf(player())).toBe("player");
    expect(baseKindOf({ i: 40 })).toBe("none");
    expect(baseKindOf(undefined)).toBe("none");
  });
});

describe("a camp's plates by its damage (owner, 1 Dec 2026)", () => {
  it("0%: Attack, Repeat attack and Look inside, all usable, Attack orange", async () => {
    const { plates, root } = await show(camp(0), { answer: plan({ damage: 0 }) });
    expect(plates()).toEqual([
      { words: "Attack", on: true, primary: true },
      { words: "Repeat attack", on: true, primary: false },
      { words: "Look inside", on: true, primary: false },
    ]);
    // A health bar (owner, 2 Dec 2026): full at 0% damage, green.
    expect(root.querySelector(".base-window__bar-caption")?.textContent).toBe("100%·Take over at 10%");
    expect(root.querySelector<HTMLElement>(".base-window__bar .yard-card__bar-fill")?.style.width).toBe("100%");
    expect(root.querySelector(".base-window__bar")?.classList.contains("base-window__bar--good")).toBe(true);
    expect(root.querySelector(".base-window__bar")?.getAttribute("aria-valuenow")).toBe("100");
    // The fee in the plan's head, before anything is spent.
    expect(root.querySelector(".base-window__fee")?.getAttribute("aria-label")).toBe("Repeat fee: 2,000,000 putty");
  });

  it("45%: the same plates, the health bar drained to 55%", async () => {
    const { plates, root } = await show(camp(45));
    expect(plates().map((one) => [one.words, one.on])).toEqual([
      ["Attack", true],
      ["Repeat attack", true],
      ["Look inside", true],
    ]);
    expect(root.querySelector<HTMLElement>(".base-window__bar .yard-card__bar-fill")?.style.width).toBe("55%");
    expect(root.querySelector(".base-window__bar-caption")?.textContent).toBe("55%·Take over at 10%");
    expect(root.querySelector(".base-window__bar")?.classList.contains("base-window__bar--good")).toBe(true);
  });

  it("90%: Repeat attack goes, Take over comes orange, Attack still usable", async () => {
    const { plates, side } = await show(camp(90), { answer: plan({ damage: 90 }) });
    expect(plates()).toEqual([
      { words: "Take over", on: true, primary: true },
      { words: "Attack", on: true, primary: false },
      { words: "Look inside", on: true, primary: false },
    ]);
    // 10% health, red; "Ready" right below says it can be taken.
    expect(side()).toContain("10%");
    expect(side()).toContain("Ready");
    expect(side()).toContain("You pick how to pay next.");
  });

  it("99%: Take over and Attack both usable", async () => {
    const { plates } = await show(camp(99), { answer: plan({ damage: 99 }) });
    expect(plates().map((one) => [one.words, one.on])).toEqual([
      ["Take over", true],
      ["Attack", true],
      ["Look inside", true],
    ]);
  });

  it("100%: Attack still shows but cannot be pressed, and says why", async () => {
    const { plates, root, onAttack } = await show(camp(100), { answer: plan({ damage: 100 }) });
    // An empty health bar, hatched, "0% · Destroyed".
    expect(root.querySelector<HTMLElement>(".base-window__bar .yard-card__bar-fill")?.style.width).toBe("0%");
    expect(root.querySelector(".base-window__bar")?.classList.contains("base-window__bar--empty")).toBe(true);
    expect(root.querySelector(".base-window__bar-caption")?.textContent).toBe("0%·Destroyed");
    expect(plates().map((one) => [one.words, one.on])).toEqual([
      ["Take over", true],
      ["Attack", false],
      ["Look inside", true],
    ]);
    const attack = root.querySelector<HTMLButtonElement>(".base-window__attack");
    expect(attack?.title).toBe(WIPED_OUT);
    attack?.click();
    expect(onAttack).not.toHaveBeenCalled();
    // Said once, right over the plates.
    expect(root.querySelector(".base-window__foot-note")?.textContent).toBe(WIPED_OUT);
    expect(root.querySelector<HTMLElement>(".mr2-cell__note")?.hidden).toBe(true);
  });

  it("Take over the player cannot pay for: greyed, a Blocked pill and the price it needs", async () => {
    const { plates, side, root } = await show(camp(95), {
      answer: plan({ damage: 95 }),
      price: quote({ affordable: { resources: false, shiny: false } }),
    });
    expect(plates()[0]).toEqual({ words: "Take over", on: false, primary: true });
    expect(side()).toContain("Can't afford");
    expect(root.querySelector(".base-window__foot-note")?.textContent).toBe("Need 6.0M each or 974 Shiny");
    expect(root.querySelector(".base-window__takeover")?.getAttribute("title")).toBe("Need 6.0M each or 974 Shiny");
    expect(root.querySelector(".base-window__bar")?.classList.contains("base-window__bar--low")).toBe(true);
    expect(root.querySelector(".base-window__bar-caption")?.textContent).toBe("5%");
  });

  it("Take over given back once the price is met", async () => {
    let rich = false;
    const { base, plates, takeover } = await show(camp(95), {
      answer: plan({ damage: 95 }),
      price: () => quote({ affordable: { resources: rich, shiny: rich } }),
    });
    expect(plates()[0]).toMatchObject({ words: "Take over", on: false });
    // Resources banked; the map asks the price again (after an attack, say).
    rich = true;
    takeover.refresh();
    await settle();
    await settle();
    base.refresh();
    expect(plates()[0]).toMatchObject({ words: "Take over", on: true, primary: true });
  });
});

describe("Repeat attack in the window", () => {
  it("each champion's tile shows its health as a bar with the percent, and nothing without figures", async () => {
    const base = plan();
    const withHealth = (champions: NonNullable<AutoAttackPlanResponse["plan"]>["champions"]) =>
      plan({ plan: { ...base.plan!, champions } });
    await show(camp(0), { answer: withHealth([{ t: 3, l: 6, hp: 21_000, max: 60_000 }, { t: 5, l: 2 }]) });
    const tiles = [...document.querySelectorAll<HTMLElement>(".base-window__tile--champion")];
    expect(tiles[0]!.querySelector(".champion-health")!.textContent).toBe("35%");
    expect(tiles[0]!.title).toContain("21,000 / 60,000 health");
    expect(tiles[1]!.querySelector(".champion-health")).toBeNull();
  });

  it("no plan: no Repeat attack, the column says how to get one", async () => {
    const { plates, side } = await show(camp(0), { answer: plan({ plan: null, damage: 0 }) });
    expect(plates().map((one) => one.words)).toEqual(["Attack", "Look inside"]);
    expect(side()).toContain("No Repeat plan yet");
  });

  it("refused (monsters short): Repeat attack greyed, the short tile marked and the reason under the army", async () => {
    const { plates, side, root } = await show(camp(45), {
      answer: plan({ missing: [{ kind: "monster", id: "C12", need: 6, have: 2 }] }),
    });
    expect(plates().find((one) => one.words === "Repeat attack")?.on).toBe(false);
    expect(root.querySelector(".base-window__tile--short .base-window__short")?.textContent).toBe("−4");
    expect(root.querySelector<HTMLElement>(".base-window__side-note")?.hidden).toBe(false);
    expect(side()).toMatch(/short/i);
  });

  it("refused (someone else attacking, out of range): greyed with the reason", async () => {
    for (const refusal of [{ underAttack: true }, { outOfRange: true }]) {
      const { plates, side } = await show(camp(45), { answer: plan(refusal) });
      expect(plates().find((one) => one.words === "Repeat attack")?.on).toBe(false);
      expect(side()).toMatch(/attacking this camp right now|out of your Flingers' range/);
    }
  });

  it("phones get short words: Repeat and Look", async () => {
    const { root } = await show(camp(45));
    const short = [...root.querySelectorAll(".base-window__foot .yard-card__label--short")].map((one) => one.textContent);
    expect(short).toEqual(["Repeat", "Look"]);
  });

  it("a press hands the answer to the map (which starts it at once) and the window steps aside", async () => {
    const { root, onRepeat } = await show(camp(45));
    const button = root.querySelector<HTMLButtonElement>(".base-window__repeat");
    button?.click();
    await settle();
    expect(onRepeat).toHaveBeenCalledTimes(1);
    expect(onRepeat.mock.calls[0]?.[2]).toMatchObject({ baseid: "2000241210", missing: [] });
    expect(root.isConnected).toBe(false);
  });

  it("moves first: a line says so before the sheet shows them", async () => {
    const { side } = await show(camp(45), {
      answer: plan({ moves: [{ from: "a", to: "b", monsters: { C12: 6 } }], movesKey: "k" }),
    });
    expect(side()).toContain("1 move needed first");
  });

  it("a camp scratched below 1% reads under full health, not 100%", async () => {
    const { root } = await show(camp(0), { answer: plan({ damage: 0, fresh: false }) });
    expect(root.querySelector(".base-window__bar-caption")?.textContent).toBe("<100%·Take over at 10%");
  });
});

describe("a camp on a wide screen (owner, 21 Dec 2026, layout A)", () => {
  /** A screen `width` by `height`: answers the window's own queries, and can be turned. */
  const screen = (wide: boolean) => {
    const heard = new Set<() => void>();
    const state = { wide };
    vi.stubGlobal("matchMedia", (query: string) => ({
      get matches() {
        return query.includes("min-height: 500.02px") ? state.wide : false;
      },
      media: query,
      addEventListener: (_: string, fn: () => void) => heard.add(fn),
      removeEventListener: (_: string, fn: () => void) => heard.delete(fn),
    }));
    return {
      turn(to: boolean) {
        state.wide = to;
        for (const fn of [...heard]) fn();
      },
      heard,
    };
  };
  const short = plan({ canRepeat: false, missing: [{ kind: "monster", id: "C12", need: 6, have: 2 }] } as Partial<AutoAttackPlanResponse>);
  const columnOf = (root: HTMLElement, selector: string) =>
    root.querySelector(selector)?.closest(".base-window__about, .base-window__side")?.classList.contains("base-window__about") ? "camp" : "plan";

  afterEach(() => vi.unstubAllGlobals());

  it("health and what is missing under the camp's name; the army and Repeats left with the plan", async () => {
    screen(true);
    const { root } = await show(camp(45), { answer: short });
    expect(columnOf(root, ".base-window__bar")).toBe("camp");
    expect(columnOf(root, ".base-window__bar-caption")).toBe("camp");
    expect(columnOf(root, ".base-window__side-note")).toBe("camp");
    expect(columnOf(root, ".base-window__army")).toBe("plan");
    expect(columnOf(root, ".auto-attack-meter")).toBe("plan");
  });

  it("a phone keeps them in the plan's column, in the old order, and a turn moves them both ways", async () => {
    const page = screen(false);
    const { root, base } = await show(camp(45), { answer: short });
    const order = () => [...root.querySelector(".base-window__side")!.children].map((one) => one.className.split(" ").find((name) => /bar$|caption|side-body|side-note|meter$/.test(name))).filter(Boolean);
    const before = order();
    expect(before[0]).toBe("yard-card__bar");
    page.turn(true);
    expect(columnOf(root, ".base-window__bar")).toBe("camp");
    page.turn(false);
    expect(order()).toEqual(before);
    base.close();
    expect(page.heard.size).toBe(0);
  });

  it("another player's yard and a destroyed camp stay as they were", async () => {
    screen(true);
    expect(columnOf((await show(camp(95))).root, ".base-window__bar")).toBe("plan");
  });
});

describe("Repeats left in the window (beta 12, spot A)", () => {
  const capped = { left: 0, cap: 100, nextBackAt: Math.floor(Date.now() / 1000) + 2 * 3_600 + 600 };
  const meter = (root: HTMLElement) => root.querySelector<HTMLElement>(".auto-attack-meter")!;
  const shownMeter = (root: HTMLElement) => {
    const one = meter(root);
    return !one.hidden && !one.classList.contains("base-window__detail-hidden");
  };

  it("last in the plan's column, right above the plates, with the count and when the next is back", async () => {
    const { root } = await show(camp(45), { answer: plan({ repeats: { left: 73, cap: 100, nextBackAt: capped.nextBackAt } }) });
    expect(meter(root).parentElement?.classList.contains("base-window__side")).toBe(true);
    expect(meter(root).parentElement?.lastElementChild).toBe(meter(root));
    expect(shownMeter(root)).toBe(true);
    expect(meter(root).textContent).toContain("73 / 100");
    expect(meter(root).textContent).toContain("Next one back in 2h 10m");
  });

  it("at 0: Repeat attack greyed with the wait, no refusal box under the army; Attack still works", async () => {
    const { root, plates } = await show(camp(45), { answer: plan({ repeats: capped }) });
    expect(plates().find((one) => one.words.startsWith("Next Repeat in"))).toMatchObject({ on: false });
    expect(plates().find((one) => one.words === "Attack")?.on).toBe(true);
    expect(root.querySelector<HTMLElement>(".base-window__side-note")?.hidden).toBe(true);
    expect(meter(root).textContent).toContain("0 / 100");
    // The reason over the plates, once (a computer: the meter is in the column).
    expect(root.querySelector(".base-window__foot-note")?.textContent).toBe("All 100 Repeats used. Attack by hand.");
  });

  it("no plan, or a destroyed camp: no meter", async () => {
    expect(shownMeter((await show(camp(45), { answer: plan({ plan: null, repeats: capped }) })).root)).toBe(false);
    expect(shownMeter((await show(camp(95), { answer: plan({ repeats: capped }) })).root)).toBe(false);
  });

  it("a phone on its side: one line over the plates, and at 0 the reason is not said twice", async () => {
    const listeners: (() => void)[] = [];
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("max-height: 500px"),
      media: query,
      addEventListener: (_: string, fn: () => void) => listeners.push(fn),
      removeEventListener: vi.fn(),
    }));
    try {
      const { root } = await show(camp(45), { answer: plan({ repeats: capped }) });
      expect(meter(root).classList.contains("auto-attack-meter--row")).toBe(true);
      // Beside the reasons, in one line over the plates.
      expect(meter(root).parentElement?.classList.contains("base-window__note-row")).toBe(true);
      expect(meter(root).nextElementSibling?.classList.contains("base-window__foot-note")).toBe(true);
      expect(shownMeter(root)).toBe(true);
      expect(root.querySelector<HTMLElement>(".base-window__foot-note")?.textContent ?? "").not.toContain("Repeats used");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("another player's yard", () => {
  it("titled Main yard: Attack and View yard, no Repeat attack or Take over, the social row under", async () => {
    const { plates, root, side } = await show(player());
    expect(root.querySelector(".panel__title")?.textContent).toBe("Main yard");
    expect(plates().map((one) => one.words)).toEqual(["Attack", "View yard"]);
    expect(side()).toContain("No shield · open to attack");
    const second = root.querySelector<HTMLElement>(".yard-card__row--second");
    expect(second?.hidden).toBe(false);
    expect(second?.textContent).toContain("Message");
  });

  it("a friend: no Friends pill among the plates (the badge by the name says it); Add friend is a plate", async () => {
    const chip = () => {
      const one = document.createElement("span");
      one.className = "chip";
      one.textContent = "Friends";
      return one;
    };
    const friend = await show(player({ fr: 1 }), { options: { addFriend: chip } });
    expect(friend.root.querySelector(".yard-card__row--second")?.textContent).not.toContain("Friends");
    const add = () => {
      const one = document.createElement("button");
      one.textContent = "Add friend";
      return one;
    };
    const stranger = await show(player(), { options: { addFriend: add } });
    expect(stranger.root.querySelector(".yard-card__row--second")?.textContent).toContain("Add friend");
  });

  it("protected: Attack greyed, the shield in the status column", async () => {
    const { plates, side, root } = await show(player({ p: 1, pe: NOW + 3600 }));
    expect(plates().find((one) => one.words === "Attack")?.on).toBe(false);
    expect(side()).toContain("Protected");
    // Said big in the status column: not again over the plates.
    expect(root.querySelector<HTMLElement>(".base-window__foot-note")?.hidden).toBe(true);
  });

  it("an outpost's one chance: Take over first and orange, its countdown in the status", async () => {
    const { plates } = await show(player({ b: 3, bid: "out-1" }), {
      price: quote({ baseid: "out-1", kind: "outpost", grantExpiresAt: Date.now() / 1000 + 300 }),
    });
    expect(plates()[0]).toMatchObject({ words: "Take over", primary: true });
  });
});

describe("takeoverBlockedReason", () => {
  it("nothing when either price can be paid", () => {
    expect(takeoverBlockedReason(quote({ affordable: { resources: false, shiny: true } }), "", "")).toBeNull();
  });

  it("out of range in the range chip's words", () => {
    expect(
      takeoverBlockedReason(quote({ eligible: false, reason: "outOfRange" }), "", "Out of range · 2 cells too far"),
    ).toBe("Out of range: 2 cells too far");
  });

  it("Shiny left out while it is locked", () => {
    expect(takeoverBlockedReason(quote({ affordable: { resources: false, shiny: false }, shinyLocked: true }), "", "")).toBe(
      "Need 6.0M each",
    );
  });
});

describe("windows opened over it", () => {
  it("steps out of sight while Attack's army window (any popup) is over it, and back when it goes", async () => {
    const { root } = await show(camp(45));
    const backdrop = root.parentElement!;
    const other = document.createElement("div");
    other.className = "popup-backdrop";
    document.body.append(other);
    await settle();
    expect(backdrop.classList.contains("base-window__backdrop--under")).toBe(true);
    other.remove();
    await settle();
    expect(backdrop.classList.contains("base-window__backdrop--under")).toBe(false);
  });
});

describe("the live map's changes", () => {
  it("a shield going: Attack held a moment with no reason shown, then back; one friend badge throughout", async () => {
    const { base, root, plates } = await show(player({ fr: 1, p: 1, pe: NOW + 3600 }), { options: { attackRefusal: (cell) => attackRefusal(cell, ARMED, NOW) } });
    expect(root.querySelectorAll(".base-window__badge")).toHaveLength(1);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    try {
      base.update(player({ fr: 1, p: 0 }), true);
      // The guard holds Attack: greyed, but nothing to say over the plates.
      expect(plates().find((one) => one.words === "Attack")?.on).toBe(false);
      expect(root.querySelector<HTMLElement>(".base-window__foot-note")?.hidden).toBe(true);
      vi.advanceTimersByTime(5_000);
      // The panel's own timer redrew it: the window laid out again.
      expect(plates().find((one) => one.words === "Attack")?.on).toBe(true);
      expect(root.querySelectorAll(".base-window__badge")).toHaveLength(1);
      expect(root.querySelector(".mr2-cell__title")?.querySelector(".mr2-cell__friend")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("Take over's price still being asked: no reason over the plates", async () => {
    const { root, plates, side } = await show(camp(95), {
      answer: plan({ damage: 95 }),
      quoteCall: () => new Promise<TakeoverQuoteResponse>(() => undefined),
    });
    expect(plates()[0]).toMatchObject({ words: "Take over", on: false });
    expect(side()).toContain("Checking the price…");
    expect(root.querySelector<HTMLElement>(".base-window__foot-note")?.hidden).toBe(true);
  });
});

describe("the camp's health (owner, 2 Dec 2026)", () => {
  it("health is 100 minus damage, clamped", () => {
    expect([0, 45, 90, 100, 120, -5].map(campHealth)).toEqual([100, 55, 10, 0, 0, 100]);
  });

  it("the map's own colours: green over half, amber to a quarter, red below", () => {
    expect([100, 51, 50, 26, 25, 10, 0].map(healthTone)).toEqual(["good", "good", "hurt", "hurt", "low", "low", "low"]);
  });

  it("the take-over mark and zone at 10% health", async () => {
    const { root } = await show(camp(45));
    expect(root.querySelector<HTMLElement>(".base-window__bar-marker")?.style.left).toBe("10%");
    expect(root.querySelector<HTMLElement>(".base-window__bar-zone")?.style.width).toBe("10%");
  });
});

it("keeps a pressed Attack button attached across an event camp refresh", async () => {
  const { root, base } = await show(camp(0), { options: { event: true } });
  const attack = root.querySelector<HTMLButtonElement>(".base-window__attack")!;
  attack.focus();
  const observer = new MutationObserver(() => {});
  observer.observe(attack.parentElement!, { childList: true });
  base.update(camp(0));
  base.refresh();
  const detached = observer.takeRecords().some(record => [...record.removedNodes].includes(attack));
  observer.disconnect();
  expect(detached).toBe(false);
  expect(document.activeElement).toBe(attack);
});
