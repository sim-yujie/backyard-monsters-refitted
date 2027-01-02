// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import type * as Auth from "@/api/auth";
import type { PracticeView } from "@/api/dominionTypes";
import { EventHud } from "./EventHud";
import { forgetDial } from "./WarDial";

vi.mock("@/api/auth", async importOriginal => {
  const api = await importOriginal<typeof Auth>();
  return {
    ...api,
    getSession: () => ({ userId: 42, username: "My Actual Account", picSquare: "" }),
  };
});

vi.mock("@/api/ownPhoto", () => ({
  watchOwnPhoto: (_userid: number, show: (photo: string) => void) => {
    show("/profile-photo.png");
    return () => undefined;
  },
  watchOwnCard: () => () => undefined,
}));

const view: PracticeView = {
  revision: 10,
  now: 4_000,
  startsAt: 2_000,
  day: 1,
  endsAt: 1_200_000,
  attacksLeft: 100,
  switchesLeft: 1,
  alias: "Bogjaw",
  resources: { r1: 23_050_000, r2: 23_050_000, r3: 23_050_000, r4: 23_050_000 },
  cap: 23_050_000,
  army: { housed: {}, capacity: 1_200, used: 0, queue: [], champions: [] }, armies: [],
  size: 32,
  home: 132,
  cells: [],
  yard: {
    id: 132, kind: "main", name: "Bogjaw", x: 4, y: 4, mine: true, inRange: true,
    damage: 0, shieldUntil: 0, repairAt: 0, captureCost: 0, canCapture: false, kit: 0,
    buildingdata: {}, buildinghealthdata: {}, champion: [],
  },
  standings: [],
  log: [],
  message: "",
 
};

let hud: EventHud | undefined;
afterEach(() => {
  hud?.destroy();
  hud = undefined;
  forgetDial();
});

function named(label: string): HTMLButtonElement {
  const button = [...document.querySelectorAll("button")].find(node =>
    // A dock button shows a short word on its picture; its full name is the hidden label.
    (node.querySelector(".yard-dock__label") ?? node).textContent?.trim() === label || node.getAttribute("aria-label") === label);
  expect(button).toBeDefined();
  return button!;
}

test("the home yard shows what each resource makes an hour, other yards and the preparation do not", () => {
  hud = new EventHud({ mode: "practice", onReturn: vi.fn(), onSignOut: vi.fn(), onLayout: vi.fn() }).mount(document.body);
  const rates = () => [...document.querySelectorAll<HTMLElement>(".hud__rate")].filter(node => !node.hidden).map(node => node.textContent);
  const income = { r1: 12_400, r2: 12_400, r3: 12_400, r4: 6_200 };
  hud.update({ ...view, income });
  expect(rates()).toHaveLength(4);
  expect(rates()[0]).toMatch(/^\+12.4.*\/h$/);
  hud.update({ ...view, income, yard: { ...view.yard!, kind: "outpost" } });
  expect(rates()).toEqual([]);
  hud.update({ ...view, income, preparing: true });
  expect(rates()).toEqual([]);
});

test("preparation keeps the real account chip and disabled native dock controls", () => {
  const onReturn = vi.fn();
  const onMap = vi.fn();
  const onLayout = vi.fn();
  hud = new EventHud({ mode: "preparation", onReturn, onSignOut: vi.fn(), onMap, onLayout }).mount(document.body);
  hud.update(view);

  const account = document.querySelector<HTMLButtonElement>(".account-menu__button--pill")!;
  expect(account.disabled).toBe(false);
  expect(account.textContent).toContain("My Actual Account");
  expect(account.querySelector("img")?.getAttribute("src")).toBe("/profile-photo.png");
  expect(hud.hud.amountOf("r4")).toBe(23_050_000);
  for (const label of ["Map", "Friends", "Shop", "Build"]) {
    const button = named(label);
    // Still tappable: a tap says why it is greyed out.
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.disabled).toBe(false);
    expect(button.hidden).toBe(false);
    button.click();
    expect(document.querySelector(".why-bubble")?.textContent).toMatch(/^(Available when the event begins|Return to your main yard to use .+)\.$/);
  }
  expect(onMap).not.toHaveBeenCalled();
  expect(document.querySelector(".dominion-yard-hud, .dominion-switcher__practice")).toBeNull();
  expect(document.querySelector(".yard-switcher__count")?.textContent).toContain("Preparation");
  named("Layout").click();
  document.querySelector<HTMLButtonElement>(".yard-switcher__button")!.click();
  named("Return to Main yard").click();
  expect(onLayout).toHaveBeenCalledOnce();
  expect(onReturn).toHaveBeenCalledOnce();
});

test("the war dial has Collect's place on the home yard, rests before the start and goes with the season", () => {
  const onBoard = vi.fn();
  hud = new EventHud({ mode: "shared", onReturn: vi.fn(), onSignOut: vi.fn(), onLayout: vi.fn(), onKits: vi.fn(), onBoard, now: () => view.now }).mount(document.body);
  const slot = () => document.querySelector<HTMLElement>(".yard-collect")!;
  const dial = () => slot().querySelector<HTMLButtonElement>(".war-dial")!;
  hud.update({ ...view, attacksLeft: 46 });
  expect(document.querySelectorAll(".yard-collect")).toHaveLength(1);
  expect(dial().getAttribute("aria-label")).toBe("46 of 100 attacks left today");
  hud.update({ ...view, attacksLeft: 45 });
  expect(dial().textContent).toBe("45");
  hud.update({ ...view, yard: { ...view.yard!, kind: "outpost" } });
  expect(slot().hidden).toBe(true);
  hud.update({ ...view, preparing: true });
  expect(slot().hidden).toBe(false);
  expect(dial().textContent).toBe("");
  hud.update({ ...view, now: view.endsAt });
  expect(slot().hidden).toBe(true);

  const board = named("Leaderboard");
  expect(board.hasAttribute("aria-disabled")).toBe(false);
  board.click();
  expect(onBoard).toHaveBeenCalledOnce();
});

test.each([["during the event", view.now], ["after the season", view.endsAt]])("Return to Main yard works %s", (_when, now) => {
  const onReturn = vi.fn();
  hud = new EventHud({ mode: "shared", onReturn, onSignOut: vi.fn(), onLayout: vi.fn() }).mount(document.body);
  hud.update({ ...view, now });
  document.querySelector<HTMLButtonElement>(".yard-switcher__button")!.click();
  named("Return to Main yard").click();
  expect(onReturn).toHaveBeenCalledOnce();
});

test("practice starts in preparation and restores event controls after launch", () => {
  const onStart = vi.fn();
  const onTime = vi.fn();
  const onMap = vi.fn();
  hud = new EventHud({
    mode: "practice", onReturn: vi.fn(), onSignOut: vi.fn(), onLayout: vi.fn(), onMap,
    onStart, onTime,
  }).mount(document.body);
  hud.update({ ...view, preparing: true });
  expect(document.querySelector('[aria-label="Practice Time"]')).toBeNull();
  expect(named("Map").getAttribute("aria-disabled")).toBe("true");
  named("Start Practice").click();
  expect(onStart).toHaveBeenCalledOnce();

  hud.update(view);
  expect(document.querySelector('[aria-label="Start Practice"]')).toBeNull();
  expect(named("Practice Time").disabled).toBe(false);
  named("Map").click();
  named("Practice Time").click();
  expect(onMap).toHaveBeenCalledOnce();
  expect(onTime).toHaveBeenCalledOnce();
  expect(named("Friends").getAttribute("aria-disabled")).toBe("true");
});

test("settings, sound and log out stay available in the event", () => {
  const onSignOut = vi.fn();
  hud = new EventHud({ mode: "shared", onReturn: vi.fn(), onSignOut, onLayout: vi.fn() }).mount(document.body);
  hud.update({ ...view }, { unseen: 2 });
  document.querySelector<HTMLButtonElement>(".account-menu__button--pill")!.click();
  const menu = document.querySelector(".account-menu")!;
  expect(menu.querySelector(".account-menu__settings")).not.toBeNull();
  expect(menu.querySelectorAll('input[type="range"]').length).toBeGreaterThan(0);
  expect(menu.querySelector(".account-menu__friends, .account-menu__leaderboard")).toBeNull();
  named("Log out").click();
  expect(onSignOut).toHaveBeenCalledOnce();
  expect(document.querySelector('[data-dock="defences"] .yard-dock__badge')?.textContent).toBe("2");
});

test("the switcher only lists owned event yards and keeps permanent outpost actions out of the event", () => {
  const onSelectYard = vi.fn();
  const onReturn = vi.fn();
  hud = new EventHud({ mode: "shared", onReturn, onSignOut: vi.fn(), onSelectYard, onLayout: vi.fn() }).mount(document.body);
  const outpost = { ...view.yard!, kind: "outpost" as const, id: 0, x: 0, y: 0 };
  hud.update({ ...view, cells: [outpost, { ...outpost, id: 1, mine: false }] });
  const trigger = document.querySelector<HTMLButtonElement>(".yard-switcher__button")!;
  trigger.click();
  const rows = document.querySelectorAll<HTMLButtonElement>(".yard-switcher__item");
  expect(rows).toHaveLength(3);
  expect(document.querySelector(".yard-switcher__action, .dominion-switcher__practice")).toBeNull();
  rows[2]!.click();
  expect(onSelectYard).toHaveBeenCalledWith(0);
  expect(onReturn).not.toHaveBeenCalled();
  hud.update({ ...view, yard: outpost, cells: [outpost] });
  trigger.click();
  named("Dominion Yard").click();
  expect(onSelectYard).toHaveBeenLastCalledWith(view.home);
});

test("the arrows walk the player's Dominion yards, go round, and never leave the event", () => {
  const onSelectYard = vi.fn();
  const onReturn = vi.fn();
  hud = new EventHud({ mode: "shared", onReturn, onSignOut: vi.fn(), onSelectYard, onLayout: vi.fn() }).mount(document.body);
  const outposts = [7, 9].map(id => ({ ...view.yard!, kind: "outpost" as const, id, x: id, y: 0 }));
  const at = (yard: PracticeView["yard"]) => hud!.update({ ...view, yard, cells: outposts });
  const text = () => document.querySelector(".yard-switcher__count")!.textContent;

  // The main yard alone: nowhere to step.
  hud.update(view);
  expect(named("Next yard").hidden).toBe(true);

  at(view.yard);
  expect(named("Next yard").hidden).toBe(false);
  named("Next yard").click();
  expect(onSelectYard).toHaveBeenLastCalledWith(7);
  // On its way: a second press waits, and the arrival wakes it.
  expect(named("Next yard").disabled).toBe(true);
  at(outposts[0]!);
  expect(text()).toContain("Outpost 1/2");
  named("Next yard").click();
  expect(onSelectYard).toHaveBeenLastCalledWith(9);
  at(outposts[1]!);
  expect(text()).toContain("Outpost 2/2");
  named("Next yard").click();
  expect(onSelectYard).toHaveBeenLastCalledWith(view.home);
  at(view.yard);
  named("Previous yard").click();
  expect(onSelectYard).toHaveBeenLastCalledWith(9);
  expect(onReturn).not.toHaveBeenCalled();
});

test("an arrow whose yard never comes wakes again", () => {
  vi.useFakeTimers();
  try {
    hud = new EventHud({ mode: "shared", onReturn: vi.fn(), onSignOut: vi.fn(), onSelectYard: vi.fn(), onLayout: vi.fn() }).mount(document.body);
    hud.update({ ...view, cells: [{ ...view.yard!, kind: "outpost", id: 7 }] });
    named("Next yard").click();
    expect(named("Next yard").disabled).toBe(true);
    vi.advanceTimersByTime(3_000);
    expect(named("Next yard").disabled).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

test("Look inside allows wild camps from Day 1 and respects damage, reservations and daily limits", () => {
  const onAttack = vi.fn();
  hud = new EventHud({ mode: "practice", onReturn: vi.fn(), onSignOut: vi.fn(), onLayout: vi.fn(), onAttack }).mount(document.body);
  const camp = { ...view.yard!, id: 0, mine: false, kind: "wild" as const };
  const attack = document.querySelector<HTMLButtonElement>('[data-dock="attack"]')!;
  hud.update({ ...view, yard: camp });
  expect(attack.hidden).toBe(false);
  attack.click();
  expect(onAttack).toHaveBeenCalledOnce();
  for (const yard of [{ ...camp, kind: "main" as const }, { ...camp, inRange: false },
    { ...camp, damage: 100 }, { ...camp, shieldUntil: view.now + 1 }, { ...camp, battleEndsAt: view.now + 1 }]) {
    hud.update({ ...view, yard });
    expect(attack.getAttribute("aria-disabled")).toBe("true");
  }
  hud.update({ ...view, yard: camp, attacksLeft: 0 });
  expect(attack.getAttribute("aria-disabled")).toBe("true");
});

test("Reports, a moderators' button, is not there", () => {
  hud = new EventHud({ mode: "shared", onReturn: vi.fn(), onSignOut: vi.fn(), onLayout: vi.fn(), onActivity: vi.fn() }).mount(document.body);
  hud.update(view, { unseen: 2 });
  expect(document.querySelector('[data-dock="reports"]')).toBeNull();
  expect(document.querySelector('[data-dock="defences"] .yard-dock__badge')?.textContent).toBe("2");
});

test("an own yard shows its shield's time left, and an outpost its land and height", () => {
  hud = new EventHud({ mode: "shared", onReturn: vi.fn(), onSignOut: vi.fn(), onLayout: vi.fn() }).mount(document.body);
  const shield = () => document.querySelector<HTMLElement>(".hud-status__shield");
  const home = view.yard!;
  hud.update({ ...view, yard: { ...home, shieldUntil: view.now + 7200 } });
  expect(shield()!.hidden).toBe(false);
  expect(shield()!.textContent).toBe("2h");
  expect(document.querySelector(".hud-status__boosts")).toHaveProperty("hidden", true);
  expect(document.querySelector(".outpost-bonus")).toBeNull();
  hud.update({ ...view, yard: { ...home, shieldUntil: 0 } });
  expect(shield()!.hidden).toBe(true);

  const post = { ...home, id: 7, kind: "outpost" as const, height: 140, lf: 2 as const };
  hud.update({ ...view, yard: post });
  expect(document.querySelectorAll(".outpost-bonus")).toHaveLength(1);
  expect(document.querySelector(".outpost-bonus__list, .outpost-bonus__panel")?.parentElement?.textContent).toMatch(/Height/);
  hud.update({ ...view, yard: { ...post, mine: false, shieldUntil: view.now + 60 } });
  expect(document.querySelector(".outpost-bonus, .hud-status")).toBeNull();
});
