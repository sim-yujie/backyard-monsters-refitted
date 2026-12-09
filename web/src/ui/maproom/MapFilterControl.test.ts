// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { CampState, KitFilter, NO_FILTER } from "@/game/maproom/mapFilter";
import { countText, MapFilterControl } from "./MapFilterControl";

describe("MapFilterControl", () => {
  let control: MapFilterControl | null = null;

  afterEach(() => {
    control?.destroy();
    control?.toggle.remove();
    control?.element.remove();
    control = null;
  });

  const setup = () => {
    const onFilterChange = vi.fn();
    const onJump = vi.fn();
    const onOpen = vi.fn();
    control = new MapFilterControl({ onFilterChange, onJump, onOpen });
    document.body.append(control.toggle, control.element);
    const chip = (group: string, label: string) =>
      [...control!.element.querySelectorAll(`[aria-label="${group}"] button`)].find((b) => b.textContent!.replace("✕", "") === label) as HTMLButtonElement;
    return { control, onFilterChange, onJump, onOpen, chip };
  };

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
    expect(control.element.textContent).toContain("Jump to an idle outpost (1 of 3 workers idle)");
    jump.click();
    expect(onJump).toHaveBeenCalledWith({ col: 12, row: 40 });

    control.element.querySelector<HTMLButtonElement>(".mr2-filter__switch")!.click();
    expect(onFilterChange).toHaveBeenLastCalledWith(expect.objectContaining({ idleOnly: true }));

    control.setIdleOutposts([], 3);
    expect(control.element.textContent).toContain("All 3 workers busy.");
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
