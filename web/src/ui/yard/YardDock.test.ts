// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BaseLoadResponse } from "@/api/types";
import { INFERNO_YARD, MAIN_YARD, outpostTarget, type OwnYardTarget } from "@/game/yard/ownYards";
import type { YardChange, YardListener, YardStore, YardUiBinding } from "@/game/yard/YardStore";
import { Notices } from "@/ui/maproom/Notices";
import { dockButton, dockButtonsFor, YardDock, type YardDockOptions } from "./YardDock";

/**
 * The yard's round buttons (#171, option B): which show on the main yard, an
 * outpost and a visit, and what each press reports.
 */

const T0 = 1_800_000_000;

interface Fake {
  save: BaseLoadResponse;
  listeners: Set<YardListener>;
  emit(change?: Partial<YardChange>): void;
}

const fakeBinding = (
  target: OwnYardTarget,
  openMonsters?: ReturnType<typeof vi.fn>,
): { binding: YardUiBinding; fake: Fake } => {
  const listeners = new Set<YardListener>();
  const fake: Fake = {
    save: {
      savetime: T0,
      currenttime: T0,
      // A full Twig Snapper: something to collect.
      buildingdata: { "1": { X: 0, Y: 0, id: 1, t: 1, st: 720, pr: 0 } },
      buildinghealthdata: {},
      storedata: {},
      outposts: [[242, 209, "2000242209"]],
    } as unknown as BaseLoadResponse,
    listeners,
    emit: (change = {}) => {
      for (const listener of [...listeners]) {
        listener({ reason: "refresh", completed: [], predicted: [], ...change });
      }
    },
  };
  const store = {
    get save() {
      return fake.save;
    },
    target,
    kind: target.kind,
    resources: {},
    caps: null,
    now: () => T0,
    isRunning: () => false,
    subscribe: (listener: YardListener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return {
    binding: {
      store: store as unknown as YardStore,
      scene: { selectBuilding: () => {}, ...(openMonsters ? { openMonsters } : {}) },
      notices: new Notices(),
    },
    fake,
  };
};

const OUTPOST = outpostTarget("2000242209", { col: 242, row: 209 });

describe("dockButtonsFor", () => {
  const own: Pick<YardDockOptions, "onBuild" | "onLayout" | "onYardSelect"> = {
    onBuild: () => {},
    onLayout: () => {},
    onYardSelect: () => {},
  };

  it("shows everything on the main yard", () => {
    const { binding } = fakeBinding(MAIN_YARD, vi.fn());
    expect(dockButtonsFor(own, binding)).toEqual({
      build: true,
      layout: true,
      collect: true,
      kits: false,
      switcher: true,
      home: false,
      attack: false,
    });
  });

  it("drops Collect all on an outpost, which banks by itself (#146)", () => {
    const { binding } = fakeBinding(OUTPOST, vi.fn());
    expect(dockButtonsFor(own, binding)).toMatchObject({
      build: true,
      collect: false,
      switcher: true,
    });
  });

  it("hides the switcher in the Inferno, which has no outposts (owner, 2 Dec)", () => {
    const { binding } = fakeBinding(INFERNO_YARD, vi.fn());
    expect(dockButtonsFor(own, binding)).toMatchObject({ build: true, collect: true, switcher: false });
  });

  it("shows only the ways out and the attack on a visit", () => {
    expect(dockButtonsFor({ onHome: () => {}, onAttack: () => {} }, null)).toEqual({
      build: false,
      layout: false,
      collect: false,
      kits: false,
      switcher: false,
      home: true,
      attack: true,
    });
  });

  it("shows Kits on an own outpost only (#188)", () => {
    const withKits = { ...own, onKits: () => {} };
    expect(dockButtonsFor(withKits, fakeBinding(OUTPOST, vi.fn()).binding).kits).toBe(true);
    expect(dockButtonsFor(withKits, fakeBinding(MAIN_YARD, vi.fn()).binding).kits).toBe(false);
    expect(dockButtonsFor(withKits, null).kits).toBe(false);
    expect(dockButtonsFor(own, fakeBinding(OUTPOST, vi.fn()).binding).kits).toBe(false);
  });

  it("waits for the own yard's binding before Collect all and the switcher", () => {
    expect(dockButtonsFor(own, null)).toMatchObject({ build: true, collect: false, switcher: false });
  });
});

describe("YardDock", () => {
  let dock: YardDock | null = null;
  let options: {
    onMap: ReturnType<typeof vi.fn>;
    onLayout: ReturnType<typeof vi.fn>;
    onBuild: ReturnType<typeof vi.fn>;
    onYardSelect: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.replaceChildren();
    options = { onMap: vi.fn(), onLayout: vi.fn(), onBuild: vi.fn(), onYardSelect: vi.fn() };
  });

  afterEach(() => {
    dock?.destroy();
    dock = null;
    vi.useRealTimers();
  });

  const button = (name: string): HTMLButtonElement =>
    dock!.element.querySelector<HTMLButtonElement>(`[data-dock="${name}"]`)!;
  const collect = (): HTMLElement => dock!.element.querySelector<HTMLElement>(".yard-collect")!;

  it("draws Kits on an outpost, in Collect all's place, and reports its press (#188)", () => {
    const onKits = vi.fn();
    dock = new YardDock({ ...options, onKits }).mount(document.body);
    expect(button("kits").hidden).toBe(true);

    dock.bind(fakeBinding(OUTPOST, vi.fn()).binding);
    expect(button("kits").hidden).toBe(false);
    expect(button("kits").querySelector(".yard-dock__label")!.textContent).toBe("Kits");
    button("kits").click();
    expect(onKits).toHaveBeenCalledTimes(1);

    dock.bind(fakeBinding(MAIN_YARD, vi.fn()).binding);
    expect(button("kits").hidden).toBe(true);
  });

  it("is real buttons with their words, reporting each press", () => {
    dock = new YardDock(options).mount(document.body);
    for (const [name, word] of [
      ["map", "Map"],
      ["layout", "Layout"],
      ["build", "Build"],
    ] as const) {
      expect(button(name).tagName).toBe("BUTTON");
      expect(button(name).type).toBe("button");
      expect(button(name).querySelector(".yard-dock__label")!.textContent).toBe(word);
    }
    button("map").click();
    expect(options.onMap).toHaveBeenCalledOnce();
    button("layout").click();
    expect(options.onLayout).toHaveBeenCalledOnce();
    // Build waits for the yard's store.
    expect(button("build").disabled).toBe(true);
    dock.setBuild({ disabled: false, carrying: false, open: false });
    button("build").click();
    expect(options.onBuild).toHaveBeenCalledOnce();
  });

  it("shows Collect all and the switcher on the main yard, and no Monsters button (owner, 15 Dec 2026)", () => {
    const { binding } = fakeBinding(MAIN_YARD, vi.fn());
    dock = new YardDock(options).mount(document.body);
    expect(collect().hidden).toBe(true);

    dock.bind(binding);
    expect(collect().hidden).toBe(false);
    expect(collect().querySelector(".yard-collect__amount")!.textContent).toBe("720");
    expect(dock.element.querySelector<HTMLElement>(".yard-switcher")!.hidden).toBe(false);
    // Each monster building opens its own window: the dock is one button shorter.
    expect(button("monsters")).toBeNull();
    expect(dock.element.textContent).not.toContain("Monsters");

    dock.bind(null);
    expect(collect().hidden).toBe(true);
    expect(dock.element.querySelector<HTMLElement>(".yard-switcher")!.hidden).toBe(true);
  });

  it("has no Collect all on an outpost, and keeps the switcher", () => {
    const { binding } = fakeBinding(OUTPOST, vi.fn());
    dock = new YardDock(options).mount(document.body);
    dock.bind(binding);
    expect(collect().hidden).toBe(true);
    expect(dock.element.querySelector<HTMLElement>(".yard-switcher")!.hidden).toBe(false);
    expect(dock.shown.collect).toBe(false);
  });

  it("hides the switcher in the Inferno and keeps it hidden until the main yard binds", () => {
    dock = new YardDock(options).mount(document.body);
    dock.bind(fakeBinding(INFERNO_YARD, vi.fn()).binding);
    expect(dock.element.querySelector<HTMLElement>(".yard-switcher")!.hidden).toBe(true);
    dock.bind(fakeBinding(MAIN_YARD, vi.fn()).binding);
    expect(dock.element.querySelector<HTMLElement>(".yard-switcher")!.hidden).toBe(false);
  });

  it("offers Home and Attack on a visit, and no Build or Layout", () => {
    const onHome = vi.fn();
    const onAttack = vi.fn();
    dock = new YardDock({ onMap: vi.fn(), onHome, onAttack }).mount(document.body);
    expect(button("build")).toBeNull();
    // No planner in someone else's yard (owner report 2026-10-22), and
    // setting its state is a no-op rather than an error.
    expect(button("layout")).toBeNull();
    dock.setLayout({ disabled: false, open: false, label: "Layout", title: "Open the Yard Planner (P)" });
    expect(button("layout")).toBeNull();
    expect(dock.element.querySelector(".yard-switcher")).toBeNull();
    button("home").click();
    expect(onHome).toHaveBeenCalledOnce();
    expect(button("attack").disabled).toBe(true);
    dock.setAttack({ disabled: false, title: "Attack Kozu's yard" });
    expect(button("attack").title).toBe("Attack Kozu's yard");
    button("attack").click();
    expect(onAttack).toHaveBeenCalledOnce();
  });

  it("an attack starting shows on the Attack button itself, not in a notice (owner, 13 Nov 2026)", () => {
    dock = new YardDock({ onMap: vi.fn(), onHome: vi.fn(), onAttack: vi.fn() }).mount(document.body);
    dock.setAttack({ disabled: true, title: "Starting the attack on Kozu…", busy: true });
    expect(button("attack").disabled).toBe(true);
    expect(button("attack").getAttribute("aria-busy")).toBe("true");
    expect(button("attack").classList.contains("yard-dock__button--busy")).toBe(true);
    expect(button("attack").title).toBe("Starting the attack on Kozu…");
    // It could not start: the button is back, no longer busy.
    dock.setAttack({ disabled: false, title: "Attack Kozu's yard" });
    expect(button("attack").disabled).toBe(false);
    expect(button("attack").hasAttribute("aria-busy")).toBe(false);
    expect(button("attack").classList.contains("yard-dock__button--busy")).toBe(false);
  });

  it("tags every button for Bob's pointer, and makes a matching one for a package (#227)", () => {
    dock = new YardDock(options).mount(document.body);
    for (const name of ["build", "map", "layout"]) {
      expect(button(name).getAttribute("data-tut")).toBe(`dock-${name}`);
    }
    expect(dock.element.querySelector(".yard-collect__button")?.getAttribute("data-tut")).toBe("collect-all");

    const onClick = vi.fn();
    const goals = dockButton("goals", "Goals", document.createElement("span"), onClick);
    dock.placeInRow(goals.element);
    expect(goals.element.getAttribute("data-tut")).toBe("dock-goals");
    expect(goals.element.dataset["dock"]).toBe("goals");
    goals.element.click();
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("paints every button's name in its picture, keeping the word for screen readers (owner, 15 Dec 2026)", () => {
    const { binding } = fakeBinding(MAIN_YARD, vi.fn());
    dock = new YardDock(options).mount(document.body);
    dock.bind(binding);
    for (const name of ["map", "layout", "build", "more"]) {
      const disc = button(name).querySelector<HTMLElement>(".yard-dock__disc")!;
      expect(button(name).classList.contains("yard-dock__button--painted"), name).toBe(true);
      expect(disc.dataset["art"], name).toBe(name);
      // No line icon or loose picture left in the disc: only the badge may be.
      expect([...disc.children].every((child) => child.classList.contains("yard-dock__badge") || child.classList.contains("yard-dock__word")), name).toBe(true);
      expect(button(name).querySelector(".yard-dock__label")!.textContent, name).not.toBe("");
    }
    const core = collect().querySelector<HTMLElement>(".yard-collect__core")!;
    expect(collect().classList.contains("yard-collect--painted")).toBe(true);
    expect(core.dataset["art"]).toBe("collect");
    // The amount stays real text on the painted face.
    expect(core.querySelector(".yard-collect__amount")).not.toBeNull();
  });

  it("paints a visit's Home and Attack too, and a dock button another package adds", () => {
    dock = new YardDock({ onMap: vi.fn(), onHome: vi.fn(), onAttack: vi.fn() }).mount(document.body);
    expect(button("home").querySelector<HTMLElement>(".yard-dock__disc")!.dataset["art"]).toBe("home");
    expect(button("attack").querySelector<HTMLElement>(".yard-dock__disc")!.dataset["art"]).toBe("attack");
    // A name without a painted picture keeps its own art and its sign.
    const other = dockButton("inferno-portal", "Portal", document.createElement("img"), vi.fn());
    expect(other.element.classList.contains("yard-dock__button--painted")).toBe(false);
    expect(other.disc.querySelector("img")).not.toBeNull();
  });

  it("turns Build into Stop while a building is in hand", () => {
    dock = new YardDock(options).mount(document.body);
    dock.setBuild({ disabled: false, carrying: true, open: true });
    expect(button("build").querySelector(".yard-dock__label")!.textContent).toBe("Stop");
    // Its painted picture says STOP too (owner, 15 Dec 2026: the names are in the art).
    expect(button("build").querySelector<HTMLElement>(".yard-dock__disc")!.dataset["art"]).toBe("stop");
    expect(button("build").getAttribute("aria-expanded")).toBe("true");
    expect(button("build").title).toMatch(/without building it/);
    dock.setBuild({ disabled: false, carrying: false, open: false });
    expect(button("build").querySelector(".yard-dock__label")!.textContent).toBe("Build");
    expect(button("build").querySelector<HTMLElement>(".yard-dock__disc")!.dataset["art"]).toBe("build");
    expect(button("build").getAttribute("aria-expanded")).toBe("false");
  });

  it("names Layout with what it does, or what would unlock it", () => {
    dock = new YardDock(options).mount(document.body);
    dock.setLayout({ disabled: true, open: false, label: "Layout", title: "Build a Yard Planner first." });
    expect(button("layout").disabled).toBe(true);
    expect(button("layout").getAttribute("aria-label")).toBe("Layout. Build a Yard Planner first.");
    dock.setLayout({ disabled: false, open: true, label: "Close layout", title: "Leave the layout planner (P)" });
    expect(button("layout").getAttribute("aria-pressed")).toBe("true");
    expect(button("layout").querySelector(".yard-dock__label")!.textContent).toBe("Close layout");
  });

  it("stops listening to the store when unbound or destroyed", () => {
    const { binding, fake } = fakeBinding(MAIN_YARD, vi.fn());
    dock = new YardDock(options).mount(document.body);
    dock.bind(binding);
    expect(fake.listeners.size).toBe(1);
    dock.bind(binding);
    expect(fake.listeners.size).toBe(1);
    dock.destroy();
    dock = null;
    expect(fake.listeners.size).toBe(0);
  });
});
