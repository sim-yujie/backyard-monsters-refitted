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
  message: "",
});

let panels: Panels | undefined;
afterEach(() => {
  panels?.close();
  panels = undefined;
});

it("pins one sheet on the board, marks only the player's row in a tie, and the final board shows aliases only", () => {
  const state = fixture();
  const request = vi.fn(async () => state);
  panels = new Panels("shared", () => state, request);
  panels.show("standings");
  const popup = document.querySelector(".dm-board");
  expect(popup?.querySelector(".panel__title")?.textContent).toBe("Leaderboard");
  expect(popup?.querySelectorAll(".dm-rank--you")).toHaveLength(1);
  expect([...popup!.querySelectorAll<HTMLImageElement>(".dm-rank__medal")].map(medal => medal.alt)).toEqual(["1", "1"]);
  state.now = END;
  state.readings = 72;
  panels.render();
  expect(popup?.textContent).toContain("Final standings");
  expect(popup?.textContent).toContain("72/72 hourly readings");
  expect(popup?.textContent).toContain("You earned the Dominion Champion title");
  expect([...popup!.querySelectorAll("li .dm-rank__name")].map(row => row.textContent)).toEqual(["Quartz RavenYou", "Amber Wren"]);
  expect(request).not.toHaveBeenCalled();
});

it("gives nothing to tap on the leaderboard but its close button", () => {
  const state = fixture();
  panels = new Panels("shared", () => state, async () => state);
  panels.show("standings");
  const controls = [...document.querySelectorAll(".dm-board :is(button, a, [tabindex], [role='button'])")];
  expect(controls.map(node => node.getAttribute("aria-label"))).toEqual(["Close"]);
});

it("says when the leaderboard opens before the event begins", () => {
  const state = { ...fixture(), preparing: true, standings: [] };
  panels = new Panels("preparation", () => state, async () => state);
  panels.show("activity");
  expect(document.querySelector(".panel")).toBeNull();
  panels.show("standings");
  expect(document.querySelector(".dm-sheet")?.textContent).toBe("The leaderboard opens when the event begins.");
  expect(document.querySelector(".dm-sheet__list")).toBeNull();
});

it("waits for the final readings of a shared world", () => {
  const state = { ...fixture(), now: END, readings: 70 };
  panels = new Panels("shared", () => state, async () => state);
  panels.show("standings");
  expect(document.querySelector(".dm-sheet")?.textContent).toBe("Final standings are being calculated.");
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
  const popup = document.querySelector(".dm-board")!;
  expect(popup.querySelectorAll("li.dm-rank")).toHaveLength(2);
  expect(popup.textContent).not.toMatch(/title|\bbots?\b|username|notice board/i);
});
