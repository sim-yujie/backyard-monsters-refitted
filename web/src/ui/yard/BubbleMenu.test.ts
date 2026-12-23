// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TUT_FOLD_ATTRIBUTE, TutTarget } from "@/game/guide/targets";
import { BUBBLE_ITEMS, BUBBLE_MENU_KEY, BubbleMenu, bubbleMenuOn, planFan, type FanSizes } from "./BubbleMenu";
import { YardDock } from "./YardDock";

/** The bubble menu (owner's idea, beta 6 desk sample). */

/** A phone-on-its-side test that can be flipped, like rotating the phone. */
const fakeMedia = (matches: boolean) => {
  const listeners = new Set<() => void>();
  const media = {
    matches,
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  };
  return {
    media: media as unknown as MediaQueryList,
    set(next: boolean) {
      media.matches = next;
      for (const listener of listeners) listener();
    },
  };
};

const button = (dock: string, badge?: string): HTMLButtonElement => {
  const element = document.createElement("button");
  element.className = `yard-dock__button yard-dock__button--${dock}`;
  element.dataset["dock"] = dock;
  const disc = document.createElement("span");
  disc.className = "yard-dock__disc";
  element.append(disc);
  if (badge !== undefined) {
    const count = document.createElement("span");
    count.className = "yard-dock__badge";
    count.textContent = badge;
    count.hidden = badge === "";
    disc.append(count);
  }
  return element;
};

/** Lets the menu's MutationObservers run. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const setup = (sideways = false) => {
  const dock = document.createElement("div");
  const right = document.createElement("div");
  dock.append(right);
  const monsters = button("monsters", "");
  const layout = button("layout");
  right.append(layout, monsters);
  document.body.append(dock);
  const flip = fakeMedia(sideways);
  const menu = new BubbleMenu({ host: right, scope: dock, media: flip.media });
  const names = () => menu.items.map((item) => item.dataset["dock"]);
  return { dock, right, monsters, layout, menu, flip, names };
};

afterEach(() => {
  document.body.replaceChildren();
  localStorage.removeItem(BUBBLE_MENU_KEY);
  vi.useRealTimers();
});

describe("bubbleMenuOn", () => {
  it("follows the switch unless this browser says on or off", () => {
    expect(bubbleMenuOn(localStorage, true)).toBe(true);
    expect(bubbleMenuOn(localStorage, false)).toBe(false);
    localStorage.setItem(BUBBLE_MENU_KEY, "off");
    expect(bubbleMenuOn(localStorage, true)).toBe(false);
    localStorage.setItem(BUBBLE_MENU_KEY, "on");
    expect(bubbleMenuOn(localStorage, false)).toBe(true);
    expect(bubbleMenuOn(null, true)).toBe(true);
  });
});

describe("BubbleMenu", () => {
  it("holds Layout, Goals, Defences, Alliance, Reports and Daydream, nearest More first; a new one only needs its name", () => {
    expect(BUBBLE_ITEMS).toEqual(["layout", "goals", "defences", "alliance", "reports", "daydream"]);
  });

  it("no longer holds Quests or the Alerts bell: both moved onto the Notice Board (owner, 15 Dec 2026)", () => {
    expect(BUBBLE_ITEMS).not.toContain("quests");
    expect(BUBBLE_ITEMS).not.toContain("bell");
  });

  it("gathers Layout into the fan and leaves Monsters on the bottom row", () => {
    const { menu, right, monsters, layout, names } = setup();

    expect(menu.isGrid).toBe(false);
    expect(names()).toEqual(["layout"]);
    expect(layout.parentElement).not.toBe(right);
    expect(monsters.parentElement).toBe(right);
    expect(menu.element.parentElement).toBe(right);
    expect(menu.element.hidden).toBe(false);
  });

  it("gathers buttons put in later, wherever they land, in the list's order", async () => {
    const { menu, monsters, names } = setup();
    const alliance = button("alliance");
    monsters.after(alliance);
    await settle();
    // Reports and Defences go in after Alliance, which is in the fan by now.
    alliance.after(button("reports"));
    alliance.after(button("defences"));
    monsters.after(button("goals"));
    await settle();

    expect(names()).toEqual(["layout", "goals", "defences", "alliance", "reports"]);
    const ks = menu.items.map((item) => item.style.getPropertyValue("--bubble-k"));
    expect(ks).toEqual(["1", "2", "3", "4", "5"]);
  });

  it("places only the shown bubbles, and hides More when none is shown", async () => {
    const { menu, layout, monsters } = setup();
    const defences = button("defences");
    defences.hidden = true;
    const alliance = button("alliance");
    monsters.after(defences, alliance);
    await settle();

    expect(alliance.style.getPropertyValue("--bubble-k")).toBe("2");
    defences.hidden = false;
    await settle();
    expect(defences.style.getPropertyValue("--bubble-k")).toBe("2");
    expect(alliance.style.getPropertyValue("--bubble-k")).toBe("3");

    layout.hidden = true;
    defences.hidden = true;
    alliance.hidden = true;
    await settle();
    expect(menu.element.hidden).toBe(true);
  });

  it("adds up the badges inside it on More", async () => {
    const { menu, monsters } = setup();
    const goals = button("goals", "6");
    const alliance = button("alliance", "2");
    const bell = button("reports", "");
    monsters.after(goals, alliance, bell);
    await settle();

    const badge = menu.button.querySelector(".bubble-menu__badge") as HTMLElement;
    expect(badge.hidden).toBe(false);
    expect(badge.textContent).toBe("8");
    expect(menu.button.getAttribute("aria-label")).toBe("More. 8 things are waiting");

    (bell.querySelector(".yard-dock__badge") as HTMLElement).textContent = "1";
    (bell.querySelector(".yard-dock__badge") as HTMLElement).hidden = false;
    await settle();
    expect(badge.textContent).toBe("9");

    goals.hidden = true;
    await settle();
    expect(badge.textContent).toBe("3");
  });

  it("a press opens it and keeps it open; a press on a bubble does its job and shuts it", () => {
    vi.useFakeTimers();
    const { menu, layout } = setup();
    const pressed = vi.fn();
    layout.addEventListener("click", pressed);
    const fan = menu.element.querySelector(".bubble-menu__fan") as HTMLElement;

    expect(fan.hidden).toBe(true);
    menu.button.click();
    expect(menu.isOpen).toBe(true);
    expect(fan.hidden).toBe(false);
    expect(menu.button.getAttribute("aria-expanded")).toBe("true");
    expect(menu.element.classList.contains("bubble-menu--open")).toBe(true);

    layout.click();
    expect(pressed).toHaveBeenCalledOnce();
    expect(menu.isOpen).toBe(false);
    expect(menu.element.classList.contains("bubble-menu--open")).toBe(false);
    // Hidden once the bubbles have folded back, so the keyboard skips them.
    vi.advanceTimersByTime(400);
    expect(fan.hidden).toBe(true);
  });

  it("a second press, Escape or a press elsewhere shuts it", () => {
    vi.useFakeTimers();
    const { menu } = setup();
    menu.button.click();
    // Not the second half of a double press (live bug #94).
    vi.advanceTimersByTime(400);
    menu.button.click();
    expect(menu.isOpen).toBe(false);

    menu.button.click();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(menu.isOpen).toBe(false);

    menu.button.click();
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(menu.isOpen).toBe(false);
  });

  it("a double-click or double-tap leaves the fan open: its second press is not a press (live bug #94)", () => {
    vi.useFakeTimers();
    const { menu } = setup();
    const press = (detail: number) =>
      menu.button.dispatchEvent(new MouseEvent("click", { bubbles: true, detail }));

    press(1);
    press(2);
    expect(menu.isOpen).toBe(true);
    // A third quick press is not one either; a fresh single press still shuts it.
    press(3);
    expect(menu.isOpen).toBe(true);
    vi.advanceTimersByTime(400);
    press(1);
    expect(menu.isOpen).toBe(false);

    // Safari's double-tap: two presses that both say 1, 150 ms apart.
    vi.advanceTimersByTime(1000);
    press(1);
    vi.advanceTimersByTime(150);
    press(1);
    expect(menu.isOpen).toBe(true);
    vi.advanceTimersByTime(400);
    press(1);
    expect(menu.isOpen).toBe(false);
    vi.advanceTimersByTime(1000);

    // Opened by the mouse resting on it, a double-click pins it open.
    const enter = new Event("pointerenter") as Event & { pointerType: string };
    enter.pointerType = "mouse";
    menu.element.dispatchEvent(enter);
    vi.advanceTimersByTime(200);
    expect(menu.isOpen).toBe(true);
    press(1);
    press(2);
    const leave = new Event("pointerleave") as Event & { pointerType: string };
    leave.pointerType = "mouse";
    menu.element.dispatchEvent(leave);
    vi.advanceTimersByTime(500);
    expect(menu.isOpen).toBe(true);
  });

  it("opens while the mouse rests on it and shuts when it leaves, unless pressed open", () => {
    vi.useFakeTimers();
    const { menu } = setup();
    const pointer = (type: string, pointerType = "mouse") => {
      const event = new Event(type) as Event & { pointerType: string };
      event.pointerType = pointerType;
      menu.element.dispatchEvent(event);
    };

    pointer("pointerenter", "touch");
    vi.advanceTimersByTime(200);
    expect(menu.isOpen).toBe(false);

    pointer("pointerenter");
    vi.advanceTimersByTime(200);
    expect(menu.isOpen).toBe(true);
    pointer("pointerleave");
    vi.advanceTimersByTime(100);
    pointer("pointerenter");
    vi.advanceTimersByTime(500);
    expect(menu.isOpen).toBe(true);
    pointer("pointerleave");
    vi.advanceTimersByTime(500);
    expect(menu.isOpen).toBe(false);

    menu.button.click();
    pointer("pointerleave");
    vi.advanceTimersByTime(500);
    expect(menu.isOpen).toBe(true);
  });

  it("points Bob's pointer at More while a bubble is folded away", () => {
    const { menu } = setup();
    const fan = menu.element.querySelector(".bubble-menu__fan") as HTMLElement;
    expect(fan.getAttribute(TUT_FOLD_ATTRIBUTE)).toBe(TutTarget.DOCK_MORE);
    expect(menu.button.dataset["tut"]).toBe(TutTarget.DOCK_MORE);
  });

  it("on a phone on its side stands the bubbles in rows of three, and in a column again upright", async () => {
    const { menu, right, monsters, layout, flip } = setup();
    monsters.after(button("goals"), button("defences"), button("alliance"), button("reports"));
    await settle();
    menu.button.click();

    flip.set(true);
    expect(menu.isGrid).toBe(true);
    expect(menu.isOpen).toBe(false);
    expect(menu.element.classList.contains("bubble-menu--grid")).toBe(true);
    // Still in the fan: the phone's Menu is gone, so nothing goes back to the dock.
    expect(layout.parentElement).not.toBe(right);
    expect(menu.element.hidden).toBe(false);
    const places = menu.items.map((item) => [
      item.style.getPropertyValue("--bubble-col"),
      item.style.getPropertyValue("--bubble-row"),
    ]);
    expect(places).toEqual([
      ["0", "0"],
      ["1", "0"],
      ["2", "0"],
      ["0", "1"],
      ["1", "1"],
    ]);

    flip.set(false);
    expect(menu.isGrid).toBe(false);
    expect(menu.element.classList.contains("bubble-menu--grid")).toBe(false);
  });

  it("starts sideways in rows, its buttons in the fan", () => {
    const { menu, right, layout } = setup(true);
    expect(menu.isGrid).toBe(true);
    expect(layout.parentElement).not.toBe(right);
    expect(menu.element.hidden).toBe(false);
  });
});

describe("YardDock with the bubble menu", () => {
  it("puts the own yard's Layout in the fan, and Alliance when the scene adds it", async () => {
    const dock = new YardDock(
      { onMap: vi.fn(), onLayout: vi.fn(), onBuild: vi.fn() },
      true,
    ).mount(document.body);
    const more = dock.element.querySelector(".bubble-menu") as HTMLElement;
    const fan = dock.element.querySelector(".bubble-menu__fan") as HTMLElement;
    expect(more).not.toBeNull();
    expect(fan.querySelector('[data-dock="layout"]')).not.toBeNull();

    dock.placeInRow(button("alliance", "1"));
    await settle();
    expect(fan.querySelector('[data-dock="alliance"]')).not.toBeNull();
    expect(more.querySelector(".bubble-menu__badge")?.textContent).toBe("1");
    dock.destroy();
  });

  it("has no phone Menu with the fan on, and wears yard-dock--bubbles for the layout", () => {
    const on = new YardDock({ onMap: vi.fn(), onLayout: vi.fn(), onBuild: vi.fn() }, true).mount(
      document.body,
    );
    expect(on.element.classList.contains("yard-dock--bubbles")).toBe(true);
    expect(on.element.querySelector('[data-dock="menu"]')).toBeNull();
    expect(on.element.querySelector(".yard-menu")).toBeNull();
    expect(on.element.querySelector('.yard-dock__left > [data-dock="map"]')).not.toBeNull();
    on.destroy();

    const off = new YardDock({ onMap: vi.fn(), onLayout: vi.fn(), onBuild: vi.fn() }, false).mount(
      document.body,
    );
    expect(off.element.classList.contains("yard-dock--bubbles")).toBe(false);
    expect(off.element.querySelector('[data-dock="menu"]')).not.toBeNull();
    off.destroy();
  });

  it("keeps the old bottom row with the switch off, and has none on a visit", () => {
    const off = new YardDock(
      { onMap: vi.fn(), onLayout: vi.fn(), onBuild: vi.fn() },
      false,
    ).mount(document.body);
    expect(off.element.querySelector(".bubble-menu")).toBeNull();
    expect(
      off.element.querySelector('.yard-dock__right > [data-dock="layout"]'),
    ).not.toBeNull();
    off.destroy();

    const visit = new YardDock({ onMap: vi.fn(), onHome: vi.fn() }, true).mount(document.body);
    expect(visit.element.querySelector(".bubble-menu")).toBeNull();
    visit.destroy();
  });
});

describe("the bubbles' column (bubble-menu.css)", () => {
  const css = readFileSync(
    resolve(dirname(fileURLToPath(import.meta.url)), "../styles/bubble-menu.css"),
    "utf8",
  ).replace(/\r\n/g, "\n");

  it("stands straight up from More, not in an arc (owner, beta 6)", () => {
    const open = css.match(/\.bubble-menu--open \.bubble-menu__fan > \.yard-dock__button \{[^}]*\}/)?.[0] ?? "";
    expect(open).toMatch(/transform: translateY\(calc\(\(calc\(var\(--bubble-start\) \* var\(--bubble-zoom, 1\)\) \+ \(var\(--bubble-k, 1\) - 1\) \* calc\(var\(--bubble-step\) \* var\(--bubble-zoom, 1\)\)\) \* -1\)\)/);
    expect(css).not.toMatch(/--bubble-curve/);
  });

  it("lets a bubble take presses only once it has flown clear of More, and at once with reduced motion (live bug #94)", () => {
    const open = css.match(/\.bubble-menu--open \.bubble-menu__fan > \.yard-dock__button \{[^}]*\}/)?.[0] ?? "";
    // Flies out 40 ms after the one before it...
    expect(open).toMatch(/transition-delay: calc\(\(var\(--bubble-k, 1\) - 1\) \* 40ms\);/);
    // ...and takes presses its own delay plus 80 ms later (85% of the way out).
    expect(open).toMatch(
      /animation: bubble-menu-land 0s linear calc\(\(var\(--bubble-k, 1\) - 1\) \* 40ms \+ 80ms\) both;/,
    );
    const land = css.match(/@keyframes bubble-menu-land \{[\s\S]*?\n\}/)?.[0] ?? "";
    expect(land).toMatch(/from \{\s*pointer-events: none;\s*\}/);
    expect(land).toMatch(/to \{\s*pointer-events: auto;\s*\}/);
    // Only presses wait: the landing touches nothing a player sees.
    expect(land).not.toMatch(/opacity|transform|visibility/);
    const reduced = css.match(/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\n\}/)?.[0] ?? "";
    expect(reduced).toMatch(/animation: none;/);
  });

  it("keeps the sideways phone's rows running right from More (owner, beta 6)", () => {
    expect(css).toMatch(/\.bubble-menu--grid\.bubble-menu--open \.bubble-menu__fan > \.yard-dock__button \{\s*transform: translate\(\s*calc\(var\(--bubble-dx, var\(--bubble-col, 0\)\) \* calc\(var\(--bubble-pitch\) \* var\(--bubble-zoom, 1\)\)\),/);
  });
});

describe("planFan: the fan measures its room (old-layout fix, beta 9)", () => {
  // bubble-menu.css on a phone held upright, and on one on its side.
  const upright: FanSizes = { columnStart: 76, columnStep: 60, gridStart: 84, gridStep: 86, pitch: 88, disc: 52 };
  const sideways: FanSizes = { ...upright, columnStart: 84, columnStep: 64 };
  const places = (plan: ReturnType<typeof planFan>, count: number) =>
    Array.from({ length: count }, (_, index) => [
      plan.grid ? plan.direction * (index % plan.columns) + plan.offset : 0,
      plan.grid ? Math.floor(index / plan.columns) : index,
    ]);

  it("keeps the owner's column where it fits (390x844: More's middle 658 px down, the bar 109)", () => {
    expect(planFan(8, { up: 541, left: 235, right: 139 }, upright, false).grid).toBe(false);
  });

  it("stands eight bubbles in rows of three running left of More on a 390x664 phone", () => {
    const plan = planFan(8, { up: 361, left: 235, right: 139 }, upright, false);
    expect(plan).toEqual({ grid: true, columns: 3, direction: -1, offset: 0 });
    expect(places(plan, 8)).toEqual([[0, 0], [-1, 0], [-2, 0], [0, 1], [-1, 1], [-2, 1], [0, 2], [-1, 2]]);
  });

  it("keeps a short fan in its column there: five bubbles fit", () => {
    expect(planFan(5, { up: 361, left: 235, right: 139 }, upright, false).grid).toBe(false);
  });

  it("on a phone on its side keeps rows of three running right when they fit", () => {
    expect(planFan(8, { up: 400, left: 546, right: 282 }, sideways, true)).toEqual({
      grid: true,
      columns: 3,
      direction: 1,
      offset: 0,
    });
  });

  it("on a short phone on its side makes the rows wider, moved back over More where the right is narrow", () => {
    // 844x390: More's middle 318 px down, the bar ends 59 px down.
    const plan = planFan(8, { up: 251, left: 546, right: 282 }, sideways, true);
    expect(plan).toEqual({ grid: true, columns: 4, direction: 1, offset: -1 });
    expect(places(plan, 8).map(([dx]) => dx)).toEqual([-1, 0, 1, 2, -1, 0, 1, 2]);
  });

  it("lifts the first row so its words clear Collect all under it, and not for one off to the side", () => {
    // 980x551: Collect all's ring left of More reaches 35 px above More's middle.
    const room = { up: 379, left: 600, right: 300, label: 22, obstacles: [{ left: -150, right: -40, up: 35 }] };
    const plan = planFan(8, room, { ...upright, disc: 56 }, false);
    expect(plan).toMatchObject({ grid: true, columns: 3, direction: -1, offset: 0, lift: 93 });
    // Upright phone: Collect all is right of More, the rows run left.
    const phone = { up: 361, left: 235, right: 139, label: 22, obstacles: [{ left: 53, right: 133, up: 45 }] };
    expect(planFan(8, phone, upright, false).lift).toBeUndefined();
  });

  it("falls back to its usual shape when it cannot measure (no layout, as in these tests)", () => {
    expect(planFan(8, null, upright, false).grid).toBe(false);
    expect(planFan(8, null, sideways, true)).toEqual({ grid: true, columns: 3, direction: 1, offset: 0 });
    expect(planFan(8, { up: 300, left: 100, right: 100 }, { ...upright, pitch: Number.NaN }, false).grid).toBe(false);
  });
});
