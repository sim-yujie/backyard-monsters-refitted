// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import type { PracticeView, PracticeYard } from "@/api/dominionTypes";
import { Panels } from "./Panels";

const START = 1_900_000_000;
const END = START + 14 * 86400;
const home: PracticeYard = {
  id: 132, x: 4, y: 4, kind: "main", name: "Quartz Raven", mine: true,
  inRange: true, damage: 0, shieldUntil: 0, repairAt: 0, captureCost: 0,
  canCapture: false, kit: 0, buildingdata: {}, buildinghealthdata: {}, champion: [],
};
const fixture = (): PracticeView => ({
  revision: 4, now: START + 86400, startsAt: START, day: 2, endsAt: END,
  attacksLeft: 99, switchesLeft: 1, alias: home.name,
  resources: { r1: 960, r2: 960, r3: 960, r4: 960 }, cap: 1000,
  army: { housed: {}, capacity: 1000, used: 0, queue: [], champions: [] }, armies: [],
  size: 32, home: home.id, cells: [home], yard: home,
  standings: [
    { rank: 1, alias: "Quartz Raven", you: true, points: 8320, outposts: 1 },
    { rank: 1, alias: "Amber Wren", you: false, points: 8320, outposts: 0 },
  ],
  log: [{ at: START + 86400, message: "Amber Wren attacked your yard and left it at 16% damage." }],
  message: "", repeatCell: null,
});

let panels: Panels | undefined;
afterEach(() => {
  panels?.close();
  panels = undefined;
});

it("uses the native board, marks only the player's row in a tie, and the final board shows aliases only", () => {
  const state = fixture();
  const request = vi.fn(async () => state);
  panels = new Panels("shared", () => state, request);
  panels.show("standings");
  const popup = document.querySelector(".win-leaderboard");
  expect(popup?.textContent).toContain("Current Empire Points");
  expect(popup?.querySelectorAll(".leaderboard__row--you")).toHaveLength(1);
  expect(popup?.querySelectorAll(".leaderboard__row--medal-1")).toHaveLength(2);
  state.now = END;
  state.readings = 72;
  panels.render();
  expect(popup?.textContent).toContain("Final standings");
  expect(popup?.textContent).toContain("72/72 hourly readings");
  expect([...popup!.querySelectorAll(".leaderboard__name")].map(row => row.textContent)).toEqual(["Quartz RavenYou", "Amber Wren"]);
  expect(request).not.toHaveBeenCalled();
});

it("shows the native Defences list with an owned-yard replay and closes before launching it", () => {
  const state = fixture();
  state.lastBattle = { cell: home.id, yard: home, resources: state.resources, replay: {} };
  const watch = vi.fn(() => expect(document.querySelector(".dm-defences-popup")).toBeNull());
  const request = vi.fn(async () => state);
  panels = new Panels("practice", () => state, request, watch);
  panels.show("activity");
  const popup = document.querySelector(".win-defences");
  const row = popup?.querySelector(".defences-row");
  expect(row?.textContent).toContain("Amber Wren");
  expect(row?.textContent).toContain("Yard at 16% damage");
  row?.querySelector<HTMLButtonElement>(".defences-row__watch")?.click();
  expect(watch).toHaveBeenCalledOnce();
  expect(request).not.toHaveBeenCalled();
});

it("keeps the activity entry without offering a defence replay from an attack on another yard", () => {
  const state = fixture();
  state.lastBattle = { cell: 135, yard: { ...home, id: 135, mine: false }, resources: state.resources, replay: {} };
  const watch = vi.fn();
  panels = new Panels("practice", () => state, async () => state, watch);
  panels.show("activity");
  expect(document.querySelector(".defences-row")?.textContent).toContain("Amber Wren");
  expect(document.querySelector(".defences-row__watch")).toBeNull();
  expect(watch).not.toHaveBeenCalled();
});

it("puts the practice shortcuts in Practice Time and advances only the remaining hatch time", async () => {
  const state = fixture();
  state.resources.r4 = 23_050_000;
  const request = vi.fn(async () => state);
  let now = state.now;
  panels = new Panels("practice", () => state, request, undefined, () => now);
  const modal = HTMLDialogElement.prototype;
  const open = modal.showModal;
  modal.showModal = vi.fn();
  try {
    panels.show("clock");
    const click = (label: string) => [...document.querySelectorAll("button")].find(b => b.textContent?.includes(label))!.click();
    click("Hatch 7 D.A.V.E.");
    await Promise.resolve();
    expect(request).toHaveBeenCalledWith({ kind: "hatch", id: "C12", count: 7 });
    state.army.capacity = 2160;
    state.army.queue = [...Array.from({ length: 5 }, () => ({ id: "C12", count: 1, readyAt: state.now + 240 })),
      { id: "C12", count: 2, readyAt: 0 }];
    panels.render();
    expect(document.body.textContent).toContain("Next hatch");
    now += 7;
    click("Full batch");
    expect(request).toHaveBeenCalledWith({ kind: "advance", seconds: 473 });
  } finally {
    modal.showModal = open;
  }
});

it("shows a season someone else won like any other, with no word about the title", () => {
  const state = { ...fixture(), now: END, readings: 72 };
  state.standings = [
    { rank: 1, alias: "Amber Wren", you: false, points: 9000, outposts: 2 },
    { rank: 2, alias: "Quartz Raven", you: true, points: 8320, outposts: 1 },
  ];
  panels = new Panels("shared", () => state, async () => state);
  panels.show("standings");
  const popup = document.querySelector(".win-leaderboard")!;
  expect(popup.querySelectorAll(".leaderboard__row")).toHaveLength(2);
  expect(popup.textContent).not.toMatch(/title|\bbots?\b|username|notice board/i);
});
