// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { PracticeView } from "@/api/dominionTypes";
import { FIRST_LOOK_MS, RETRY_MS } from "@/game/yard/plugins/damageWindow";
import { RepairOffer } from "./RepairOffer";

const view = (hurt: number, change: object = {}): PracticeView => ({
  now: 1000, endsAt: 9000, size: 32, resources: {}, armies: [], army: { housed: {}, champions: [], queue: [], capacity: 0, used: 0 },
  yard: {
    id: 3, kind: "main", mine: true, name: "Home", champion: [],
    buildingdata: Object.fromEntries([1, 2, 3].map(id => [id, { id, t: 20, l: 1, x: id * 100, y: 0 }])),
    buildinghealthdata: Object.fromEntries([1, 2, 3].slice(0, hurt).map(id => [id, 5])),
    ...("yard" in change ? change.yard as object : {}),
  },
  ...Object.fromEntries(Object.entries(change).filter(([key]) => key !== "yard")),
}) as unknown as PracticeView;

let state: PracticeView;
let busy = false;
const start = vi.fn();
let offer: RepairOffer;
const shown = () => document.querySelector(".damage-window");
const press = () => document.querySelector<HTMLButtonElement>(".damage-window__start")!.click();
const see = (next: PracticeView) => { state = next; offer.update(); };

beforeEach(() => {
  vi.useFakeTimers();
  document.body.replaceChildren();
  busy = false;
  start.mockClear();
  offer = new RepairOffer({ state: () => state, busy: () => busy, container: document.body, start });
});
afterEach(() => { offer.destroy(); vi.useRealTimers(); });

it("offers the repairs of a damaged own yard, without the Shop's answer, and starts them", () => {
  see(view(2));
  expect(shown()).toBeNull();
  vi.advanceTimersByTime(FIRST_LOOK_MS);
  expect(document.querySelector(".damage-window__number")?.textContent).toBe("2");
  const answers = [...document.querySelectorAll(".damage-window__actions button")];
  expect(answers.map((one) => one.textContent)).toEqual(["Repair now"]);
  press();
  expect(start).toHaveBeenCalledOnce();
  expect(shown()).toBeNull();
});

it("waits while something else has the screen", () => {
  busy = true;
  see(view(1));
  vi.advanceTimersByTime(FIRST_LOOK_MS + 3 * RETRY_MS);
  expect(shown()).toBeNull();
  busy = false;
  vi.advanceTimersByTime(RETRY_MS);
  expect(shown()).not.toBeNull();
});

it("asks once per attack, and again when a new attack damages the yard", () => {
  see(view(1));
  vi.advanceTimersByTime(FIRST_LOOK_MS);
  press();
  see(view(1));
  vi.advanceTimersByTime(60_000);
  expect(shown()).toBeNull();
  see(view(0));
  see(view(1));
  vi.advanceTimersByTime(FIRST_LOOK_MS);
  expect(shown()).not.toBeNull();
});

it.each([
  ["a rival's yard", { yard: { mine: false } }], ["preparation", { preparing: true }], ["a finished season", { now: 9000 }],
])("never opens in %s", (_, change) => {
  see(view(3, change));
  vi.advanceTimersByTime(60_000);
  expect(shown()).toBeNull();
});
