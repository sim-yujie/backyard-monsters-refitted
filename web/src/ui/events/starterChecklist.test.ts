// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { StarterChecklistStatus } from "@/api/events";
import { DISCORD_URL } from "@/config";
import { checklistPlacement, CHECKLIST_PLACEMENT, liveSteps, starterChecklistCard } from "./starterChecklist";

const status = (done: Partial<Record<string, boolean>> = {}): StarterChecklistStatus => ({
  endsAt: 10_000,
  steps: (["townHall", "hatchery", "tribe", "discord"] as const).map((id) => ({ id, done: done[id] === true })),
});

const ids = (element: HTMLElement, selector: string) =>
  [...element.querySelectorAll<HTMLElement>(selector)].map((item) => item.dataset["step"]);

describe("the starter checklist", () => {
  it("lists the four steps in order: Town Hall 2, Hatchery, a tribe, the Discord", () => {
    const element = starterChecklistCard(status().steps, { placement: "yard", onDiscord: vi.fn() });
    expect(ids(element, "[data-step]")).toEqual(["townHall", "hatchery", "tribe", "discord"]);
    expect(element.querySelector(".checklist__count")?.textContent).toBe("0/4");
  });

  it("ticks done steps in any order and counts them", () => {
    const element = starterChecklistCard(status({ hatchery: true, discord: true }).steps, {
      placement: "events",
      onDiscord: vi.fn(),
    });
    expect(ids(element, ".checklist__step--done")).toEqual(["hatchery", "discord"]);
    expect(element.querySelector(".checklist__count")?.textContent).toBe("2/4");
  });

  it("with Connect Discord on, Join opens that window and ticks nothing by itself", () => {
    const [onDiscord, onConnectDiscord] = [vi.fn(), vi.fn()];
    const element = starterChecklistCard(status().steps, { placement: "yard", onDiscord, onConnectDiscord });
    const join = element.querySelector<HTMLElement>(".checklist__join")!;
    expect(join.tagName).toBe("BUTTON");
    join.click();
    expect([onConnectDiscord.mock.calls.length, onDiscord.mock.calls.length]).toEqual([1, 0]);
  });

  it("Join opens the game's Discord invite in a new tab and reports the tap", () => {
    const onDiscord = vi.fn();
    const element = starterChecklistCard(status().steps, { placement: "yard", onDiscord });
    const join = element.querySelector<HTMLAnchorElement>(".checklist__join")!;
    expect(join.href).toBe(DISCORD_URL);
    expect(join.target).toBe("_blank");
    expect(join.rel).toContain("noopener");
    join.addEventListener("click", (event) => event.preventDefault());
    join.click();
    expect(onDiscord).toHaveBeenCalledOnce();
  });

  it("the yard card folds to one line and back", () => {
    const onFold = vi.fn();
    const open = starterChecklistCard(status().steps, { placement: "yard", folded: false, onFold, onDiscord: vi.fn() });
    expect(open.querySelector<HTMLElement>(".checklist__steps")!.hidden).toBe(false);
    open.querySelector<HTMLButtonElement>(".checklist__head")!.click();
    expect(onFold).toHaveBeenCalledWith(true);
    const folded = starterChecklistCard(status().steps, { placement: "yard", folded: true, onDiscord: vi.fn() });
    expect(folded.querySelector<HTMLElement>(".checklist__steps")!.hidden).toBe(true);
    expect(folded.querySelector(".checklist__head")?.getAttribute("aria-expanded")).toBe("false");
  });

  it("the yard's own buildings tick Town Hall 2 and the Hatchery before the next read", () => {
    const steps = liveSteps(status(), [
      { type: 14, level: 2 },
      { type: 13, level: 0 },
    ]);
    expect(steps.filter((step) => step.done).map((step) => step.id)).toEqual(["townHall"]);
    const built = liveSteps(status(), [{ type: 13, level: 1 }], true);
    expect(built.filter((step) => step.done).map((step) => step.id)).toEqual(["hatchery", "discord"]);
  });

  it("is on the yard unless the address asks for the Events page", () => {
    expect(CHECKLIST_PLACEMENT).toBe("yard");
    expect(checklistPlacement("")).toBe("yard");
    expect(checklistPlacement("?checklist=events")).toBe("events");
    expect(checklistPlacement("?checklist=nope")).toBe("yard");
  });
});

describe("the starter checklist as a component", () => {
  it("inline, it carries only its own classes, so any window can hold it", () => {
    const element = starterChecklistCard(status().steps, { placement: "events", onDiscord: vi.fn() });
    const classes = [element, ...element.querySelectorAll("*")].flatMap((node) => [...node.classList]);
    const foreign = classes.filter(
      (name) => !name.startsWith("checklist") && !name.startsWith("btn") && !name.startsWith("game-icon") && name !== "events-art",
    );
    expect(element.classList.contains("checklist--inline")).toBe(true);
    expect(foreign).toEqual([]);
  });
});
