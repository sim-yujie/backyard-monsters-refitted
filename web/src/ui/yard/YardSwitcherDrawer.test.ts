// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BaseLoadResponse } from "@/api/types";
import { resetOutpostLabels } from "@/game/yard/outpostLabels";
import { MAIN_YARD, outpostTarget, type OwnYardTarget } from "@/game/yard/ownYards";
import type { YardStore, YardUiBinding } from "@/game/yard/YardStore";
import { Notices } from "@/ui/maproom/Notices";
import { resetYardArrival, YardSwitcher, type YardsDrawer } from "./YardSwitcher";

/**
 * The new HUD (owner, 16 Dec 2026): the yard switcher's list opens in World
 * chat's My yards tab, and under the capsule as before while chat is off.
 */

const bindingFor = (outposts: BaseLoadResponse["outposts"], target: OwnYardTarget): YardUiBinding => {
  const store = {
    save: { outposts } as BaseLoadResponse,
    target,
    kind: target.kind,
    caps: null,
    workers: { total: 1, busy: 0 },
    jobs: () => [],
    now: () => 0,
    isRunning: () => false,
    subscribe: () => () => undefined,
  };
  return { store: store as unknown as YardStore, scene: { selectBuilding: () => undefined }, notices: new Notices() };
};

const TWO: BaseLoadResponse["outposts"] = [
  [242, 209, "2000242209"],
  [240, 210, "2000240210"],
];

/** A chat drawer as the yard scene wires World chat's: a page shown on open, put away on close. */
const fakeDrawer = (chatOn = true) => {
  const page = document.createElement("div");
  const listeners = new Set<(shown: boolean) => void>();
  const state = { shown: false, available: false, chatOn };
  const tell = (shown: boolean) => {
    state.shown = shown;
    for (const listener of listeners) listener(shown);
  };
  const drawer: YardsDrawer = {
    page: () => (state.chatOn ? page : null),
    open: vi.fn(() => tell(true)),
    close: vi.fn(() => tell(false)),
    watch: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setAvailable: (available) => {
      state.available = available;
    },
  };
  return { drawer, page, state, tell };
};

describe("YardSwitcher in the chat drawer", () => {
  let onSelect: ReturnType<typeof vi.fn<(target: OwnYardTarget) => void>>;
  let switcher: YardSwitcher;
  let fake: ReturnType<typeof fakeDrawer>;

  const button = (): HTMLButtonElement => switcher.element.querySelector<HTMLButtonElement>(".yard-switcher__button")!;
  const list = (): HTMLElement => document.querySelector<HTMLElement>(".yard-switcher__list")!;
  const items = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>(".yard-switcher__item")];

  const make = (chatOn = true) => {
    fake = fakeDrawer(chatOn);
    switcher = new YardSwitcher({ onSelect, drawer: fake.drawer });
    document.body.append(switcher.element, fake.page);
    switcher.bind(bindingFor(TWO, MAIN_YARD));
  };

  beforeEach(() => {
    document.body.replaceChildren();
    resetOutpostLabels();
    resetYardArrival();
    onSelect = vi.fn<(target: OwnYardTarget) => void>();
  });

  afterEach(() => switcher.destroy());

  it("offers the My yards tab while an own yard is bound", () => {
    make();
    expect(fake.state.available).toBe(true);
    switcher.bind(null);
    expect(fake.state.available).toBe(false);
  });

  it("opens the chat on My yards from the capsule, the list in its page", () => {
    make();
    button().click();
    expect(fake.drawer.open).toHaveBeenCalledOnce();
    expect(list().parentElement).toBe(fake.page);
    expect(list().hidden).toBe(false);
    expect(button().getAttribute("aria-expanded")).toBe("true");
    expect(items().map((item) => item.textContent)).toEqual(["Main yard", "242, 209", "240, 210"]);
  });

  it("shows the list when the chat's own My yards tab is picked, and hides it with the Chat tab", () => {
    make();
    fake.tell(true);
    expect(list().hidden).toBe(false);
    fake.tell(false);
    expect(list().hidden).toBe(true);
    expect(button().getAttribute("aria-expanded")).toBe("false");
  });

  it("folds the chat when a yard is picked, and the capsule folds it again", () => {
    make();
    button().click();
    items()[1]!.click();
    expect(fake.drawer.close).toHaveBeenCalledOnce();
    expect(onSelect).toHaveBeenCalledWith(outpostTarget("2000242209", { col: 242, row: 209 }));
    button().click();
    button().click();
    expect(fake.drawer.close).toHaveBeenCalledTimes(2);
  });

  it("stays open in the drawer on a press elsewhere (the chat decides)", () => {
    make();
    button().click();
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(list().hidden).toBe(false);
    expect(fake.drawer.close).not.toHaveBeenCalled();
  });

  it("opens under the capsule as before while World chat is off", () => {
    make(false);
    button().click();
    expect(fake.drawer.open).not.toHaveBeenCalled();
    expect(list().parentElement).toBe(switcher.element);
    expect(list().hidden).toBe(false);
  });
});
