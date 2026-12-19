// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BaseLoadResponse } from "@/api/types";
import type { OutpostLabels } from "@/api/outpostLabels";
import { outpostLabels, resetOutpostLabels } from "@/game/yard/outpostLabels";
import { INFERNO_YARD, MAIN_YARD, outpostTarget, type OwnYardTarget } from "@/game/yard/ownYards";
import type { YardStore, YardUiBinding } from "@/game/yard/YardStore";
import { Notices } from "@/ui/maproom/Notices";
import { YardDock } from "./YardDock";
import { resetYardArrival, YardSwitcher } from "./YardSwitcher";

/**
 * The HUD's yard switcher (outposts WP5, #146): the open yard's title, the
 * outpost count, and a menu of the main yard and every outpost.
 */

const bindingFor = (
  outposts: BaseLoadResponse["outposts"],
  target: OwnYardTarget,
  outpostlabels?: unknown,
): YardUiBinding => {
  const store = {
    save: {
      outposts,
      ...(outpostlabels !== undefined && { outpostlabels }),
    } as BaseLoadResponse,
    target,
    kind: target.kind,
    // What the rest of the HUD reads once bound.
    caps: null,
    workers: { total: 1, busy: 0 },
    jobs: () => [],
    now: () => 0,
    isRunning: () => false,
    subscribe: () => () => undefined,
  };
  return {
    store: store as unknown as YardStore,
    scene: { selectBuilding: () => undefined },
    notices: new Notices(),
  };
};

const TWO: BaseLoadResponse["outposts"] = [
  [242, 209, "2000242209"],
  [240, 210, "2000240210"],
];

describe("YardSwitcher", () => {
  let onSelect: ReturnType<typeof vi.fn<(target: OwnYardTarget) => void>>;
  let switcher: YardSwitcher;

  beforeEach(() => {
    document.body.replaceChildren();
    resetOutpostLabels();
    resetYardArrival();
    onSelect = vi.fn<(target: OwnYardTarget) => void>();
    switcher = new YardSwitcher({ onSelect });
    document.body.append(switcher.element);
  });

  afterEach(() => switcher.destroy());

  const button = (): HTMLButtonElement =>
    switcher.element.querySelector<HTMLButtonElement>(".yard-switcher__button")!;
  const items = (): HTMLButtonElement[] => [
    ...switcher.element.querySelectorAll<HTMLButtonElement>(".yard-switcher__item"),
  ];
  const arrows = (): HTMLButtonElement[] => [
    ...switcher.element.querySelectorAll<HTMLButtonElement>(".yard-switcher__arrow"),
  ];

  it("is hidden until an own yard is bound", () => {
    expect(switcher.element.hidden).toBe(true);
    switcher.bind(bindingFor(TWO, MAIN_YARD));
    expect(switcher.element.hidden).toBe(false);
    switcher.bind(null);
    expect(switcher.element.hidden).toBe(true);
  });

  it("lists the main yard and each outpost, the open one marked", () => {
    switcher.bind(bindingFor(TWO, outpostTarget("2000242209", { col: 242, row: 209 })));
    // No name on the HUD (beta 9): the flag and the place in the order, Main being 1.
    expect(button().textContent).toBe("2/3");
    expect(button().querySelector("img")!.getAttribute("src")).toContain("outpost-");
    expect(button().getAttribute("aria-label")).toBe("Your yards: Outpost (242, 209), 2 of 3");
    button().click();
    // One line each: an unnamed outpost is its coordinates.
    expect(items().map((item) => item.textContent)).toEqual([
      "Main yard",
      "242, 209",
      "240, 210",
    ]);
    expect(items().map((item) => item.getAttribute("aria-current"))).toEqual([
      null,
      "true",
      null,
    ]);
  });

  it("lists only the main yard for a player with no outposts", () => {
    switcher.bind(bindingFor([], MAIN_YARD));
    // The house and 1/1, and no arrows: there is nowhere to step.
    expect(button().textContent).toBe("1/1");
    expect(button().querySelector("img")!.getAttribute("src")).toContain("townhall-");
    expect(arrows().map((arrow) => arrow.hidden)).toEqual([true, true]);
    button().click();
    expect(items().map((item) => item.textContent)).toEqual(["Main yard"]);
  });

  it("opens on a click, reports the yard picked, and ignores the open one", () => {
    switcher.bind(bindingFor(TWO, MAIN_YARD));
    button().click();
    expect(switcher.open).toBe(true);
    items()[0]!.click();
    expect(onSelect).not.toHaveBeenCalled();
    expect(switcher.open).toBe(false);

    button().click();
    items()[2]!.click();
    expect(onSelect).toHaveBeenCalledWith({
      baseid: "2000240210",
      kind: "outpost",
      cell: { col: 240, row: 210 },
    });
  });

  it("closes on Escape and on a press elsewhere", () => {
    switcher.bind(bindingFor(TWO, MAIN_YARD));
    button().click();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(switcher.open).toBe(false);
    button().click();
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(switcher.open).toBe(false);
  });

  it("caps the open list's height so its top stays below the World chat button", () => {
    const rect = (top: number, left: number, width: number, height: number): DOMRect =>
      ({
        top,
        left,
        width,
        height,
        right: left + width,
        bottom: top + height,
        x: left,
        y: top,
      }) as DOMRect;
    // The World chat tab at 140-164 on the left, and the Events button on the right.
    const chat = document.createElement("button");
    chat.className = "chat-box__tab";
    chat.getBoundingClientRect = () => rect(140, 30, 120, 24);
    const elsewhere = document.createElement("button");
    elsewhere.className = "guide-help--float";
    elsewhere.getBoundingClientRect = () => rect(150, 900, 32, 32);
    document.body.append(chat, elsewhere);
    switcher.bind(bindingFor(TWO, MAIN_YARD));
    const list = switcher.element.querySelector<HTMLElement>(".yard-switcher__list")!;
    // The list hangs from the switcher: its bottom is fixed at 660.
    list.getBoundingClientRect = () => rect(150, 25, 300, 510);
    // The capsule under it: the list opens upward (a list hanging down is the stylesheet's to cap).
    button().getBoundingClientRect = () => rect(668, 25, 120, 52);
    button().click();
    expect(list.style.maxHeight).toBe("min(60vh, 34rem, 488px)");

    // Nothing above it on the left (chat off): the CSS cap alone.
    chat.remove();
    button().click();
    button().click();
    expect(list.style.maxHeight).toBe("");
  });
});

describe("the capsule's arrows and the name on arrival (beta 9, design E)", () => {
  let onSelect: ReturnType<typeof vi.fn<(target: OwnYardTarget) => void>>;
  let switcher: YardSwitcher;

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
    resetOutpostLabels();
    resetYardArrival();
    onSelect = vi.fn<(target: OwnYardTarget) => void>();
    switcher = new YardSwitcher({ onSelect });
    document.body.append(switcher.element);
  });

  afterEach(() => {
    switcher.destroy();
    vi.useRealTimers();
  });

  const prev = (): HTMLButtonElement => switcher.element.querySelector(".yard-switcher__arrow--prev")!;
  const next = (): HTMLButtonElement => switcher.element.querySelector(".yard-switcher__arrow--next")!;
  const flash = (): HTMLElement => switcher.element.querySelector(".yard-switcher__flash")!;
  const LAST = outpostTarget("2000240210", { col: 240, row: 210 });

  it("steps to the next yard in the list's order, and goes round at the ends", () => {
    switcher.bind(bindingFor(TWO, MAIN_YARD));
    expect(next().title).toBe("Next yard: Outpost (242, 209)");
    next().click();
    expect(onSelect).toHaveBeenLastCalledWith({ baseid: "2000242209", kind: "outpost", cell: { col: 242, row: 209 } });

    switcher.bind(bindingFor(TWO, MAIN_YARD));
    vi.advanceTimersByTime(3000);
    prev().click();
    expect(onSelect).toHaveBeenLastCalledWith(LAST);

    switcher.bind(bindingFor(TWO, LAST));
    vi.advanceTimersByTime(3000);
    expect(next().title).toBe("Next yard: Main yard");
    next().click();
    expect(onSelect).toHaveBeenLastCalledWith(MAIN_YARD);
  });

  it("waits after a press, so a double tap steps once", () => {
    switcher.bind(bindingFor(TWO, MAIN_YARD));
    next().click();
    next().click();
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(next().disabled).toBe(true);
    // The yard did not go (the planner was open): the arrows wake again.
    vi.advanceTimersByTime(3000);
    expect(next().disabled).toBe(false);
  });

  it("shows the yard's name for about 1.5 s on arriving at another yard, then hides it", () => {
    switcher.bind(bindingFor(TWO, MAIN_YARD));
    // The game just opened: no arrival.
    expect(flash().hidden).toBe(true);
    switcher.bind(null);
    switcher.bind(bindingFor(TWO, MAIN_YARD));
    // Back from the map to the same yard: none either.
    expect(flash().hidden).toBe(true);

    switcher.bind(bindingFor(TWO, LAST));
    expect(flash().hidden).toBe(false);
    expect(flash().textContent).toBe("Outpost (240, 210)");
    vi.advanceTimersByTime(1400);
    expect(flash().hidden).toBe(false);
    vi.advanceTimersByTime(200);
    expect(flash().classList.contains("yard-switcher__flash--out")).toBe(true);
    vi.advanceTimersByTime(500);
    expect(flash().hidden).toBe(true);
  });

  it("from the Inferno shows no count; Next opens the main yard", () => {
    switcher.bind(bindingFor(TWO, INFERNO_YARD));
    expect(switcher.element.querySelector<HTMLElement>(".yard-switcher__count")!.hidden).toBe(true);
    next().click();
    expect(onSelect).toHaveBeenLastCalledWith(MAIN_YARD);
  });
});

describe("outpost names and pins (beta 7)", () => {
  const THREE: BaseLoadResponse["outposts"] = [
    [439, 461, "101"],
    [438, 462, "102"],
    [436, 464, "103"],
  ];
  let rename: ReturnType<
    typeof vi.fn<(baseid: string, name: string) => Promise<OutpostLabels>>
  >;
  let pin: ReturnType<typeof vi.fn<(baseid: string, pin: boolean) => Promise<OutpostLabels>>>;
  let switcher: YardSwitcher;

  beforeEach(() => {
    document.body.replaceChildren();
    resetOutpostLabels();
    resetYardArrival();
    rename = vi.fn<(baseid: string, name: string) => Promise<OutpostLabels>>();
    pin = vi.fn<(baseid: string, pin: boolean) => Promise<OutpostLabels>>();
    switcher = new YardSwitcher({ onSelect: () => undefined, api: { rename, pin } });
    document.body.append(switcher.element);
  });

  afterEach(() => switcher.destroy());

  const q = <T extends Element>(selector: string): T =>
    switcher.element.querySelector<T>(selector)!;
  const all = <T extends Element>(selector: string): T[] => [
    ...switcher.element.querySelectorAll<T>(selector),
  ];
  const names = (): string[] => all(".yard-switcher__name").map((one) => one.textContent ?? "");
  const open = (): void => q<HTMLButtonElement>(".yard-switcher__button").click();
  const rowOf = (name: string): HTMLElement =>
    all<HTMLElement>(".yard-switcher__row").find(
      (row) => row.querySelector(".yard-switcher__name")?.textContent === name,
    )!;
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it("shows a name with the coordinates muted beside it, and pinned outposts first in pin order", () => {
    switcher.bind(
      bindingFor(THREE, outpostTarget("103", { col: 436, row: 464 }), {
        names: { "102": "Gold mine", "103": "Front line" },
        pins: ["103", "101"],
      }),
    );
    // Pinned first: the open outpost is second in the order; its name is the tooltip's.
    expect(q(".yard-switcher__count").textContent).toBe("2/4");
    expect(q(".yard-switcher__count").classList.contains("yard-switcher__count--long")).toBe(false);
    expect(q(".yard-switcher__button").getAttribute("aria-label")).toBe("Your yards: Front line, 2 of 4");
    open();
    expect(names()).toEqual(["Main yard", "Front line", "439, 461", "Gold mine"]);
    expect(all(".yard-switcher__cell").map((one) => one.textContent)).toEqual([
      "436, 464",
      "438, 462",
    ]);
    expect(all(".yard-switcher__pin").map((one) => one.getAttribute("aria-pressed"))).toEqual([
      "true",
      "true",
      "false",
    ]);
    // The main yard has no pin and no rename.
    expect(
      all(".yard-switcher__row")[0]!.querySelectorAll(".yard-switcher__action"),
    ).toHaveLength(0);
    expect(q(".yard-switcher__pins").textContent).toContain("2/20");
  });

  it("pinning moves the outpost to the top, after the main yard", async () => {
    switcher.bind(bindingFor(THREE, MAIN_YARD));
    open();
    pin.mockResolvedValue({ names: {}, pins: ["103"] });
    rowOf("436, 464").querySelector<HTMLButtonElement>(".yard-switcher__pin")!.click();
    expect(pin).toHaveBeenCalledWith("103", true);
    await settle();
    expect(names()).toEqual(["Main yard", "436, 464", "439, 461", "438, 462"]);
    expect(outpostLabels().pins).toEqual(["103"]);

    pin.mockResolvedValue({ names: {}, pins: [] });
    rowOf("436, 464").querySelector<HTMLButtonElement>(".yard-switcher__pin")!.click();
    expect(pin).toHaveBeenLastCalledWith("103", false);
    await settle();
    expect(names()).toEqual(["Main yard", "439, 461", "438, 462", "436, 464"]);
  });

  it("refuses a 21st pin without asking the server", () => {
    const many: BaseLoadResponse["outposts"] = Array.from({ length: 21 }, (_, i) => [
      i,
      i,
      String(500 + i),
    ]);
    switcher.bind(
      bindingFor(many, MAIN_YARD, { names: {}, pins: many!.slice(0, 20).map((one) => one[2]) }),
    );
    open();
    rowOf("20, 20").querySelector<HTMLButtonElement>(".yard-switcher__pin")!.click();
    expect(pin).not.toHaveBeenCalled();
    expect(q(".yard-switcher__error").textContent).toBe("Pinned 20 already. Unpin one first.");
  });

  it("renames in place: Enter saves, the list and the HUD title follow", async () => {
    switcher.bind(bindingFor(THREE, outpostTarget("101", { col: 439, row: 461 })));
    open();
    rowOf("439, 461").querySelector<HTMLButtonElement>(".yard-switcher__rename")!.click();
    const input = q<HTMLInputElement>(".yard-switcher__input");
    expect(input.maxLength).toBe(24);
    expect(input.placeholder).toBe("439, 461");
    rename.mockResolvedValue({ names: { "101": "Home front" }, pins: [] });
    input.value = "  Home   front ";
    input.form!.requestSubmit();
    expect(rename).toHaveBeenCalledWith("101", "Home front");
    await settle();
    expect(all(".yard-switcher__input")).toHaveLength(0);
    expect(names()).toEqual(["Main yard", "Home front", "438, 462", "436, 464"]);
    expect(q(".yard-switcher__button").getAttribute("aria-label")).toBe("Your yards: Home front, 2 of 4");
    expect(switcher.open).toBe(true);
  });

  it("Escape in the box keeps the old name and the list open; an unchanged name is not sent", () => {
    switcher.bind(bindingFor(THREE, MAIN_YARD, { names: { "102": "Gold mine" }, pins: [] }));
    open();
    rowOf("Gold mine").querySelector<HTMLButtonElement>(".yard-switcher__rename")!.click();
    q<HTMLInputElement>(".yard-switcher__input").value = "Something else";
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(switcher.open).toBe(true);
    expect(all(".yard-switcher__input")).toHaveLength(0);
    expect(names()).toContain("Gold mine");

    rowOf("Gold mine").querySelector<HTMLButtonElement>(".yard-switcher__rename")!.click();
    q<HTMLInputElement>(".yard-switcher__input").form!.requestSubmit();
    expect(rename).not.toHaveBeenCalled();
  });

  it("an empty name goes back to the coordinates; a refusal shows the server's words and keeps the box", async () => {
    switcher.bind(bindingFor(THREE, MAIN_YARD, { names: { "102": "Gold mine" }, pins: [] }));
    open();
    rowOf("Gold mine").querySelector<HTMLButtonElement>(".yard-switcher__rename")!.click();
    rename.mockRejectedValueOnce(new Error("That name has a word that is not allowed."));
    q<HTMLInputElement>(".yard-switcher__input").value = "rude";
    q<HTMLInputElement>(".yard-switcher__input").form!.requestSubmit();
    await settle();
    expect(q(".yard-switcher__error").textContent).toBe(
      "That name has a word that is not allowed.",
    );
    expect(q<HTMLInputElement>(".yard-switcher__input").value).toBe("rude");

    rename.mockResolvedValue({ names: {}, pins: [] });
    q<HTMLInputElement>(".yard-switcher__input").value = "";
    q<HTMLInputElement>(".yard-switcher__input").form!.requestSubmit();
    expect(rename).toHaveBeenLastCalledWith("102", "");
    await settle();
    expect(names()).toEqual(["Main yard", "439, 461", "438, 462", "436, 464"]);
  });

  // No stopwatch here: a wall-clock limit failed at random on a busy test
  // machine (beta 9 audit, 21 Nov 2026), and a slow build shows in the layout
  // check and in play long before it would trip a generous limit.
  it("lists 800 outposts as 801 one-line rows, and only while open", () => {
    const outposts: BaseLoadResponse["outposts"] = Array.from({ length: 800 }, (_, i) => [
      100 + (i % 40),
      200 + Math.floor(i / 40),
      String(10_000 + i),
    ]);
    switcher.bind(
      bindingFor(outposts, MAIN_YARD, { names: { "10005": "Fifth" }, pins: ["10799"] }),
    );
    expect(all(".yard-switcher__row")).toHaveLength(0);
    open();
    expect(all(".yard-switcher__row")).toHaveLength(801);
    expect(names().slice(0, 3)).toEqual(["Main yard", "139, 219", "100, 200"]);
    // The heading counts every yard, Main included, as the capsule's "/801" does.
    expect(q(".yard-switcher__outposts").textContent).toBe("801 yards");
    expect(q(".yard-switcher__outposts").getAttribute("title")).toBe("801 yards: your main yard and 800 outposts");
    // "121/801" (Main, the pin, then 10000 on) takes the smaller size, so the capsule stays clear of More on a phone.
    switcher.bind(bindingFor(outposts, outpostTarget("10118"), { names: {}, pins: ["10799"] }));
    expect(q(".yard-switcher__count").textContent).toBe("121/801");
    expect(q(".yard-switcher__count").classList.contains("yard-switcher__count--long")).toBe(true);
  });

  it("marks the rows as scrolled down, so the top ones fade under the heading", () => {
    switcher.bind(bindingFor(THREE, MAIN_YARD, { names: {}, pins: [] }));
    open();
    const rows = q<HTMLElement>(".yard-switcher__rows");
    expect(rows.classList.contains("yard-switcher__rows--scrolled")).toBe(false);
    rows.scrollTop = 40;
    rows.dispatchEvent(new Event("scroll"));
    expect(rows.classList.contains("yard-switcher__rows--scrolled")).toBe(true);
    rows.scrollTop = 0;
    rows.dispatchEvent(new Event("scroll"));
    expect(rows.classList.contains("yard-switcher__rows--scrolled")).toBe(false);
  });
});

describe("the list keeps its place from yard to yard (owner, 28 Nov 2026)", () => {
  // 51 outposts, as a player with many: Main is row 0, then 10000 on.
  const MANY: BaseLoadResponse["outposts"] = Array.from({ length: 51 }, (_, i) => [
    100 + i,
    200,
    String(10_000 + i),
  ]);
  // The rows' box is 100-500 on screen; each row is 46 px (2 px apart counted in), after a 4 px pad.
  const VIEW_TOP = 100;
  const VIEW_HEIGHT = 400;
  const ROW = 46;
  const rowTop = (index: number, scrollTop: number): number => VIEW_TOP + 4 + index * ROW - scrollTop;
  let switcher: YardSwitcher;
  let onSelect: ReturnType<typeof vi.fn<(target: OwnYardTarget) => void>>;

  beforeEach(() => {
    document.body.replaceChildren();
    resetOutpostLabels();
    resetYardArrival();
    // jsdom lays nothing out: the rows get the box above, each row its place in it.
    const rect = (top: number, height: number): DOMRect =>
      ({ top, left: 0, width: 300, height, right: 300, bottom: top + height, x: 0, y: top }) as DOMRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains("yard-switcher__rows")) return rect(VIEW_TOP, VIEW_HEIGHT);
      // A row, or what is in it (the open yard is marked on its button), at the row's place.
      const row = this.closest<HTMLElement>(".yard-switcher__row");
      if (row) {
        const rows = row.closest<HTMLElement>(".yard-switcher__rows")!;
        return rect(rowTop(Number(row.dataset["index"]), rows.scrollTop), ROW - 2);
      }
      return rect(0, 0);
    });
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.classList.contains("yard-switcher__rows") && !this.closest("[hidden]") ? VIEW_HEIGHT : 0;
    });
    onSelect = vi.fn<(target: OwnYardTarget) => void>();
    switcher = new YardSwitcher({ onSelect });
    document.body.append(switcher.element);
  });

  afterEach(() => {
    switcher.destroy();
    vi.restoreAllMocks();
  });

  const rows = (): HTMLElement => switcher.element.querySelector<HTMLElement>(".yard-switcher__rows")!;
  const open = (): void => switcher.element.querySelector<HTMLButtonElement>(".yard-switcher__button")!.click();
  const targetAt = (index: number): OwnYardTarget => switcher.entries[index]!.target;
  /** The scene goes to another yard: the dock, and its switcher, are built again. */
  const arriveAt = (target: OwnYardTarget): void => {
    switcher.destroy();
    switcher = new YardSwitcher({ onSelect });
    document.body.append(switcher.element);
    switcher.bind(bindingFor(MANY, target));
  };

  it("opens the first time with the open yard's row in view", () => {
    switcher.bind(bindingFor(MANY, MAIN_YARD));
    open();
    expect(rows().scrollTop).toBe(0);

    resetYardArrival();
    arriveAt(targetAt(20));
    open();
    // Row 20 (1024-1068 unscrolled) brought up to the bottom edge (500), no further.
    expect(rows().scrollTop).toBe(rowTop(20, 0) + ROW - 2 - (VIEW_TOP + VIEW_HEIGHT));
    const current = switcher.element.querySelector('[aria-current="true"]');
    expect(current?.closest(".yard-switcher__row")?.getAttribute("data-index")).toBe("20");
  });

  it("opens again where it was left after a yard is picked from it", () => {
    switcher.bind(bindingFor(MANY, MAIN_YARD));
    open();
    rows().scrollTop = 600;
    rows().dispatchEvent(new Event("scroll"));
    // At that scroll row 16 sits at 240-284, inside the 100-500 view.
    switcher.element.querySelector<HTMLButtonElement>('.yard-switcher__row[data-index="16"] .yard-switcher__item')!.click();
    expect(switcher.open).toBe(false);
    expect(onSelect).toHaveBeenLastCalledWith(targetAt(16));

    arriveAt(targetAt(16));
    open();
    expect(rows().scrollTop).toBe(600);
    expect(rows().classList.contains("yard-switcher__rows--scrolled")).toBe(true);
  });

  it("after the arrows moved on, scrolls just enough to show the open yard's row", () => {
    switcher.bind(bindingFor(MANY, MAIN_YARD));
    open();
    rows().scrollTop = 600;
    open(); // the middle again: closed

    // Several yards on, below the view: its bottom brought to the bottom edge.
    arriveAt(targetAt(30));
    open();
    expect(rows().scrollTop).toBe(rowTop(30, 0) + ROW - 2 - (VIEW_TOP + VIEW_HEIGHT));
    const below = rows().scrollTop;
    open();

    // Still in view: the list stays exactly where it was.
    arriveAt(targetAt(28));
    open();
    expect(rows().scrollTop).toBe(below);
    open();

    // Back up above the view: its top brought just under the fade at the top edge.
    arriveAt(targetAt(5));
    open();
    expect(rows().scrollTop).toBe(rowTop(5, 0) - VIEW_TOP - 14);
  });
});

describe("the dock's switcher", () => {
  it("rides with the round buttons only when the scene can switch yards", () => {
    const plain = new YardDock({ onMap: () => {}, onLayout: () => {} });
    expect(plain.element.querySelector(".yard-switcher")).toBeNull();
    plain.destroy();

    const dock = new YardDock({ onMap: () => {}, onLayout: () => {}, onYardSelect: () => {} });
    const element = dock.element.querySelector<HTMLElement>(".yard-switcher")!;
    expect(element.hidden).toBe(true);
    dock.bind(bindingFor(TWO, MAIN_YARD));
    expect(element.hidden).toBe(false);
    dock.destroy();
  });
});
