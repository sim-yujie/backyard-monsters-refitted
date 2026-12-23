// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AchievementView } from "@/api/achievements";
import { ApiError } from "@/api/http";
import type { ShowcaseMedal } from "@/api/showcase";
import { medalRow, SHOWCASE_TEXT, showcasePlate, ShowcaseChooser, type ShowcaseApi } from "./showcase";

/** The achievement showcase (beta 13): the medals on the card and profile, and the picker. */

const entry = (id: number, name: string, shiny: number, status: "earned" | "locked" = "earned"): AchievementView => ({
  id,
  name,
  description: `About ${name}`,
  shiny,
  status,
  progress: { value: 1, target: 1 },
});

const LIST = [
  entry(1, "Moving Up", 5),
  entry(2, "Town Planner", 10),
  entry(3, "Backyard Boss", 15, "locked"),
  entry(22, "Top of the Heap", 25),
  // No painted medal yet: its stand-in picture.
  entry(28, "Night Watch", 10),
];
const of = (id: number): ShowcaseMedal => {
  const { name, shiny, description } = LIST.find((one) => one.id === id)!;
  return { id, name, shiny, description };
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
let host: HTMLElement;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
});
afterEach(() => host.remove());

const api = (list = LIST, save: ShowcaseApi["save"] = () => Promise.resolve([])) => ({
  state: vi.fn(() => Promise.resolve({ achievements: list, earned: 0, total: list.length, shinyEarned: 0, fresh: [] })),
  save: vi.fn(save),
});

const open = async (pinned: readonly ShowcaseMedal[], calls = api()) => {
  const changed = vi.fn();
  const chooser = new ShowcaseChooser(pinned, changed, calls);
  host.append(chooser.element);
  await chooser.load();
  return { calls, changed };
};
const pick = (id: number) => host.querySelector<HTMLButtonElement>(`.sc-pick[data-achievement="${id}"]`)!;
const note = () => host.querySelector(".sc-picker__note")!.textContent;
const slots = () => [...host.querySelectorAll(".sc-slot")].map((slot) => slot.querySelector(".sc-slot__name")!.textContent);

describe("the medals on a card and a profile", () => {
  it("a visitor sees nothing when nothing is pinned; the player is invited", () => {
    expect(medalRow([])).toBeNull();
    expect(showcasePlate([])).toBeNull();
    const edit = vi.fn();
    const plate = showcasePlate([], edit)!;
    expect(plate.tagName).toBe("BUTTON");
    expect(plate.textContent).toContain(SHOWCASE_TEXT.invite);
    plate.click();
    expect(edit).toHaveBeenCalledTimes(1);
  });

  it("names each medal, and one with no painting wears its stand-in picture", () => {
    const plate = showcasePlate([of(22), of(28)])!;
    expect(plate.tagName).toBe("DIV");
    expect([...plate.querySelectorAll(".sc-cell__name")].map((name) => name.textContent)).toEqual(["Top of the Heap", "Night Watch"]);
    expect(plate.querySelector('[data-achievement="28"] img')).not.toBeNull();
    expect(medalRow([of(22), of(28)])!.getAttribute("aria-label")).toBe("Showcase: Top of the Heap, Night Watch");
  });
});

describe("the picker", () => {
  it("lists only what is earned, the best medals first", async () => {
    await open([]);
    expect([...host.querySelectorAll<HTMLElement>(".sc-pick")].map((one) => one.dataset["achievement"])).toEqual(["22", "2", "28", "1"]);
    expect(slots()).toEqual([SHOWCASE_TEXT.pinHere, SHOWCASE_TEXT.pinHere, SHOWCASE_TEXT.pinHere]);
  });

  it("a tap pins, a tap on a pinned one takes it off, and the next pick fills its place", async () => {
    const { calls, changed } = await open([of(1), of(2)]);
    pick(22).click();
    await flush();
    expect(calls.save).toHaveBeenLastCalledWith([1, 2, 22]);
    expect(note()).toBe(SHOWCASE_TEXT.full);

    // Full: the fourth waits, and the words say why.
    pick(28).click();
    await flush();
    expect(calls.save).toHaveBeenCalledTimes(1);
    expect(note()).toBe(SHOWCASE_TEXT.fullFirst);

    host.querySelector<HTMLButtonElement>("button.sc-slot")!.click();
    await flush();
    expect(calls.save).toHaveBeenLastCalledWith([2, 22]);
    pick(28).click();
    await flush();
    expect(calls.save).toHaveBeenLastCalledWith([28, 2, 22]);
    expect(changed).toHaveBeenLastCalledWith([of(28), of(2), of(22)]);
  });

  it("taps made while a save is on its way go in the next one", async () => {
    let release = (): void => undefined;
    const calls = api(LIST, () => new Promise((resolve) => (release = () => resolve([]))));
    await open([], calls);
    pick(22).click();
    pick(1).click();
    pick(2).click();
    expect(calls.save.mock.calls).toEqual([[[22]]]);
    release();
    await flush();
    expect(calls.save.mock.calls).toEqual([[[22]], [[22, 1, 2]]]);
    release();
  });

  it("a refusal puts back what the server has and says its words", async () => {
    const calls = api(LIST, () => Promise.reject(new ApiError("You have not earned that achievement yet.", { status: 400 })));
    const { changed } = await open([of(1)], calls);
    pick(22).click();
    await flush();
    expect(slots()).toEqual(["Moving Up", SHOWCASE_TEXT.pinHere, SHOWCASE_TEXT.pinHere]);
    expect(changed).toHaveBeenLastCalledWith([of(1)]);
    expect(note()).toBe("You have not earned that achievement yet.");
  });

  it("with nothing earned it says so", async () => {
    await open([], api([LIST[2]!]));
    expect(host.querySelector(".sc-picker__none")?.textContent).toBe(SHOWCASE_TEXT.none);
    expect(host.querySelector(".sc-grid")).toBeNull();
  });
});
