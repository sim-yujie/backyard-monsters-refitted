// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { CampState, KitFilter, NO_FILTER } from "@/game/maproom/mapFilter";
import { countText, MapFilterControl, MAX_IDLE_PILLS, nextIdleCount } from "./MapFilterControl";

describe("MapFilterControl", () => {
  let control: MapFilterControl | null = null;

  afterEach(() => {
    control?.destroy();
    control?.toggle.remove();
    control?.element.remove();
    control?.nav.remove();
    control = null;
  });

  const setup = () => {
    const onFilterChange = vi.fn();
    const onJump = vi.fn();
    const onOpen = vi.fn();
    const onNextIdle = vi.fn();
    const onStopIdle = vi.fn();
    control = new MapFilterControl({ onFilterChange, onJump, onOpen, onNextIdle, onStopIdle });
    document.body.append(control.toggle, control.element, control.nav);
    const chip = (group: string, label: string) =>
      [...control!.element.querySelectorAll(`[aria-label="${group}"] button`)].find((b) => b.textContent!.replace("✕", "") === label) as HTMLButtonElement;
    return { control, onFilterChange, onJump, onOpen, onNextIdle, onStopIdle, chip };
  };

  it("shows nothing about workers where outposts have none", () => {
    control = new MapFilterControl({ onFilterChange: vi.fn(), onJump: vi.fn(), workers: false });
    document.body.append(control.toggle, control.element, control.nav);
    control.setOpen(true);
    expect(control.element.textContent).not.toMatch(/idle|worker/i);
    expect(control.element.querySelector('[aria-label="Starter Kit"]')).not.toBeNull();
    expect(control.nav.hidden).toBe(true);
  });

  it("starts with nothing filtered, closed, with a plain Filter button", () => {
    const { control, chip } = setup();
    expect(control.value).toEqual(NO_FILTER);
    expect(control.open).toBe(false);
    expect(control.toggle.getAttribute("aria-expanded")).toBe("false");
    expect(control.toggle.getAttribute("aria-label")).toBe("Filter");
    expect(chip("Starter Kit", "All").getAttribute("aria-pressed")).toBe("true");
    expect(control.element.querySelector<HTMLButtonElement>(".mr2-filter__clear")!.disabled).toBe(true);
  });

  it("opens from the Filter button, asks for its numbers, and stays open while picking", () => {
    const { control, onFilterChange, onOpen, chip } = setup();
    control.toggle.click();
    expect(control.open).toBe(true);
    expect(onOpen).toHaveBeenCalledTimes(1);

    chip("Starter Kit", "Mega").click();
    expect(onFilterChange).toHaveBeenLastCalledWith(expect.objectContaining({ kit: KitFilter.MEGA }));
    chip("Monster camps", "Destroyed").click();
    expect(onFilterChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ kit: KitFilter.MEGA, camps: CampState.DESTROYED }),
    );
    expect(control.open).toBe(true);
    expect(control.toggle.classList.contains("mr2-filter__toggle--active")).toBe(true);
    expect(control.toggle.getAttribute("aria-label")).toBe("Filter (2 on)");
    expect(control.toggle.querySelector(".mr2-filter__badge")!.textContent).toBe("2");

    control.element.querySelector<HTMLButtonElement>(".mr2-filter__clear")!.click();
    expect(onFilterChange).toHaveBeenLastCalledWith(NO_FILTER);
    expect(control.toggle.classList.contains("mr2-filter__toggle--active")).toBe(false);
  });

  it("picks tribes one by one, and all four means All again", () => {
    const { control, onFilterChange, chip } = setup();
    chip("Tribe", "Kozu").click();
    expect(onFilterChange).toHaveBeenLastCalledWith(expect.objectContaining({ tribes: ["Kozu"] }));
    expect(chip("Tribe", "All").getAttribute("aria-pressed")).toBe("false");
    chip("Tribe", "Legionnaire").click();
    expect(control.value.tribes).toEqual(["Legionnaire", "Kozu"]);
    chip("Tribe", "Abunakki").click();
    chip("Tribe", "Dreadnaut").click();
    expect(control.value.tribes).toEqual([]);
    expect(chip("Tribe", "All").getAttribute("aria-pressed")).toBe("true");
  });

  it("lists idle outposts as jump buttons, and turns on idle only", () => {
    const { control, onJump, onFilterChange } = setup();
    control.setIdleOutposts([{ cell: { col: 12, row: 40 }, label: "North farm" }], 3);
    const jump = control.element.querySelector<HTMLButtonElement>(".mr2-filter__jump")!;
    expect(jump.textContent).toBe("North farm");
    expect(control.element.querySelector(".mr2-filter__next")!.textContent).toBe("Next idle1 idle");
    jump.click();
    expect(onJump).toHaveBeenCalledWith({ col: 12, row: 40 });

    control.element.querySelector<HTMLButtonElement>(".mr2-filter__switch")!.click();
    expect(onFilterChange).toHaveBeenLastCalledWith(expect.objectContaining({ idleOnly: true }));

    control.setIdleOutposts([], 3);
    expect(control.element.textContent).toContain("All 3 workers busy.");
  });

  const outposts = (count: number) =>
    Array.from({ length: count }, (_, i) => ({ cell: { col: 200 + i, row: 210 }, label: `Outpost ${String(i).padStart(3, "0")}` }));
  const shownPills = (control: MapFilterControl) => {
    const list = control.element.querySelector<HTMLElement>(".mr2-filter__idle")!;
    return list.hidden ? [] : [...list.querySelectorAll(".mr2-filter__jump")].map((b) => b.textContent);
  };

  it("shows a jump button per idle outpost up to 12, and Next idle alone above that", () => {
    const { control } = setup();
    const next = control.element.querySelector<HTMLButtonElement>(".mr2-filter__next")!;
    control.setIdleOutposts(outposts(MAX_IDLE_PILLS), 20);
    expect(MAX_IDLE_PILLS).toBe(12);
    expect(shownPills(control)).toHaveLength(12);
    expect(shownPills(control)[0]).toBe("Outpost 000");
    expect(next.hidden).toBe(false);
    expect(next.textContent).toContain("12 idle");

    control.setIdleOutposts(outposts(13), 20);
    expect(shownPills(control)).toEqual([]);
    expect(next.hidden).toBe(false);
    expect(next.textContent).toContain("13 idle");

    control.setIdleOutposts(outposts(300), 300, 3);
    expect(shownPills(control)).toEqual([]);
    expect(next.textContent).toContain("3 of 300");
    expect(next.getAttribute("aria-label")).toBe("Next idle outpost, 3 of 300");

    // Back down to 12 or fewer (workers got busy): the buttons come back.
    control.setIdleOutposts(outposts(5), 300, 1);
    expect(shownPills(control)).toHaveLength(5);
    expect(next.textContent).toContain("1 of 5");

    control.setIdleOutposts([], 300);
    expect(next.hidden).toBe(true);
    expect(control.element.textContent).toContain("All 300 workers busy.");
  });

  it("counts idle before the first press, then how far the run has got", () => {
    expect(nextIdleCount(47, 0)).toBe("47 idle");
    expect(nextIdleCount(47, 3)).toBe("3 of 47");
    expect(nextIdleCount(300, 300)).toBe("300 of 300");
  });

  it("asks the scene for the next idle outpost from the panel and from the map", () => {
    const { control, onNextIdle } = setup();
    control.setIdleOutposts(outposts(40), 40);
    control.element.querySelector<HTMLButtonElement>(".mr2-filter__next")!.click();
    control.nav.querySelector<HTMLButtonElement>(".mr2-idle-nav__next")!.click();
    expect(onNextIdle).toHaveBeenCalledTimes(2);
  });

  it("shows Next idle on the map while the panel is shut and idle only is on or a run began", () => {
    const { control, onStopIdle, onFilterChange } = setup();
    control.setIdleOutposts(outposts(40), 40);
    expect(control.nav.hidden).toBe(true);

    control.toggle.click();
    control.element.querySelector<HTMLButtonElement>(".mr2-filter__switch")!.click();
    // Open: the panel has its own Next idle.
    expect(control.nav.hidden).toBe(true);
    control.setOpen(false);
    expect(control.nav.hidden).toBe(false);
    expect(control.nav.textContent).toContain("40 idle");

    control.setIdleOutposts(outposts(40), 40, 2);
    expect(control.nav.textContent).toContain("2 of 40");
    control.setIdleOutposts([], 40, 0);
    expect(control.nav.hidden).toBe(true);
    control.setIdleOutposts(outposts(40), 40, 2);

    // Its close says what it does: "Show all" ends the run and turns idle only off.
    const close = control.nav.querySelector<HTMLButtonElement>(".mr2-idle-nav__close")!;
    expect(close.textContent).toBe("Show all");
    expect(close.getAttribute("aria-label")).toBe("Close Next idle and turn off Only idle workers");
    close.click();
    expect(onStopIdle).toHaveBeenCalledTimes(1);
    expect(onFilterChange).toHaveBeenLastCalledWith(expect.objectContaining({ idleOnly: false }));
    control.setIdleOutposts(outposts(40), 40, 0);
    expect(control.nav.hidden).toBe(true);

    // A run begun from the panel with idle only off (a phone shuts the panel): it shows too.
    control.setIdleOutposts(outposts(40), 40, 1);
    expect(control.nav.hidden).toBe(false);
    // Idle only is off here, so the close only ends the run.
    expect(close.textContent).toBe("Done");
    expect(close.getAttribute("aria-label")).toBe("Close Next idle");
    control.nav.querySelector<HTMLButtonElement>(".mr2-idle-nav__close")!.click();
    expect(onStopIdle).toHaveBeenCalledTimes(2);
    expect(control.nav.hidden).toBe(true);
  });

  it("closes on a press elsewhere, Escape or its close button, not on a press inside", () => {
    const { control } = setup();
    control.toggle.click();
    control.element.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(control.open).toBe(true);
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(control.open).toBe(false);

    control.toggle.click();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(control.open).toBe(false);

    control.toggle.click();
    control.element.querySelector<HTMLButtonElement>("[aria-label='Close the filter']")!.click();
    expect(control.open).toBe(false);
  });

  it("shows a first state without telling the scene", () => {
    const { control, onFilterChange } = setup();
    control.setFilter({ ...NO_FILTER, kit: KitFilter.ULTRA });
    expect(onFilterChange).not.toHaveBeenCalled();
    expect(control.toggle.getAttribute("aria-label")).toBe("Filter (1 on)");
  });

  it("says what stays bright, group by group", () => {
    expect(countText(null, NO_FILTER)).toMatch(/Nothing filtered/);
    expect(countText({ outposts: 1, camps: 5 }, { ...NO_FILTER, idleOnly: true })).toBe("Matches on the map: 1 outpost");
    expect(countText({ outposts: 2, camps: 1 }, { ...NO_FILTER, idleOnly: true, tribes: ["Kozu"] })).toBe(
      "Matches on the map: 2 outposts and 1 camp",
    );
  });
});
