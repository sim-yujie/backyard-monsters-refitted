// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { HatchStack, PracticeAction, PracticeView, PracticeYard, YardArmy } from "@/api/dominionTypes";
import type { Yard, YardBuilding } from "@/game/yard/yardModel";
import { Hatchery } from "./Hatchery";

vi.hoisted(() => vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null));

const now = 1_800_000_000;
const home: PracticeYard = {
  id: 1, name: "Iron Mantis", kind: "main", mine: true, x: 0, y: 0, inRange: true,
  damage: 0, shieldUntil: 0, repairAt: 0, captureCost: 0, canCapture: false, kit: 0,
  buildingdata: { 9: { id: 9, t: 16, l: 3, x: 0, y: 0 } }, buildinghealthdata: {}, champion: [],
};
const outpost: PracticeYard = { ...home, id: 2, x: 4, y: 7, kind: "outpost", buildingdata: {} };

type Line = YardArmy["hatcheries"][number];
const line = (id: number, rest: Partial<Line> = {}): Line =>
  ({ id, level: 3, working: true, hatching: null, queue: [], stacks: 4, size: 20, ...rest });
const center = (level: number, queue: HatchStack[] = []): NonNullable<YardArmy["hcc"]> =>
  ({ level, working: true, queue, stacks: level > 1 ? 10 : 7, size: level > 2 ? 30 : 20, presets: level * 2 });
const army = (cell: number, rest: Partial<YardArmy> = {}): YardArmy => ({
  cell, kind: cell === 1 ? "main" : "outpost", housed: {}, capacity: cell === 1 ? 2_160 : 540, used: 0, flinger: 4, range: 9,
  shieldUntil: 0, underAttack: false, hatcheries: [], hcc: null, ...rest,
});
const homeArmy = army(1, { hatcheries: [40, 41, 42, 43, 44].map(id => line(id)), hcc: center(3) });

const state: PracticeView = {
  now, armies: [homeArmy], army: { housed: {}, capacity: 2_160, used: 0, queue: [], champions: [] },
  revision: 1, startsAt: now, endsAt: now + 86_400 * 14, day: 1,
  attacksLeft: 100, switchesLeft: 1, alias: home.name,
  resources: { r1: 23_050_000, r2: 23_050_000, r3: 23_050_000, r4: 23_050_000 }, cap: 23_050_000,
  size: 60, home: 1, cells: [home, outpost], yard: home, standings: [], log: [], message: "", repeatCell: null,
};
const withPost = (rest: Partial<YardArmy>, yard = home): PracticeView => ({ ...state, yard, armies: [homeArmy, army(2, rest)] });

let tab: Hatchery;
beforeEach(() => localStorage.clear());
afterEach(() => tab?.destroy());
const render = (view = state, at = now, type = 13, id = 41) => {
  const request = vi.fn(async (_action: PracticeAction) => view);
  const refresh = vi.fn();
  const upgrade = vi.fn();
  let shown = view;
  tab = new Hatchery({
    state: () => shown, pending: () => false, command: vi.fn(), request, open: vi.fn(),
    building: { id, type } as YardBuilding, yard: () => ({ kind: view.yard!.kind, buildings: [] } as unknown as Yard),
  }, { now: () => at, refresh, upgrade });
  document.body.append(tab.element);
  tab.show({ buildingId: id });
  return { ui: tab.element, request, refresh, upgrade, become: (next: PracticeView) => { shown = next; tab.show({}); } };
};

const click = (ui: HTMLElement, selector: string) => ui.querySelector<HTMLButtonElement>(selector)!.click();
const settled = () => new Promise(resolve => setTimeout(resolve));

it("uses the native HCC bench and hatch clock with no Shiny actions", () => {
  const { ui } = render({ ...state, armies: [{ ...homeArmy, hatcheries: homeArmy.hatcheries.map(one =>
    one.id === 42 ? { ...one, hatching: { id: "C12", readyAt: now + 240 } } : one) }] }, now + 8);
  expect(ui.querySelector(".hcc-bench .hatch-line--hcc")).not.toBeNull();
  expect(ui.querySelector('[data-hatchery="42"] .hatch-clock')?.textContent).toBe("3m 52s");
  expect(ui.querySelector('.hcc-switch [aria-label="Presets"]')).not.toBeNull();
  expect(ui.querySelector(".shiny-button")).toBeNull();
  expect(ui.querySelector<HTMLButtonElement>(".hatch-line__boost-link")?.disabled).toBe(true);
});

it("lists surface monsters only and hatches one with Goo at its event level", () => {
  const { ui, request } = render();
  expect(ui.querySelector(".hatch__grid [data-monster^=IC]")).toBeNull();
  ui.querySelector<HTMLButtonElement>(".hatch__grid [data-monster=C14]")!.click();
  click(ui, '[aria-label="One more"]');
  click(ui, ".hatch-add__add");
  expect(request).toHaveBeenCalledWith({ kind: "hatch", hatchery: "hcc", id: "C14", count: 1 });
  expect(ui.querySelector<HTMLElement>(".hatch-info__level")?.textContent).toMatch(/Level/);
  expect(ui.querySelector<HTMLElement>(".hatch-magma")?.hidden ?? true).toBe(true);
});

it("still names and removes an Inferno monster an older world has queued", () => {
  const { ui, request } = render({ ...state, armies: [army(1, {
    housed: { IC5: 2 }, hatcheries: [line(41, { hatching: { id: "IC5", readyAt: now + 60 } })], hcc: center(3, [{ id: "IC7", count: 4 }]),
  })] });
  expect(ui.querySelector(".hatch-slot__name")?.textContent).toBe("Sabnox");
  click(ui, '[data-focus-key="slot-hcc-1"]');
  expect(request).toHaveBeenCalledWith({ kind: "hatch-remove", hatchery: "hcc", slot: 1, count: 1, monster: "IC7" });
});

it("disables orders while preparing and labels a paused hatchery", () => {
  const { ui, request } = render({ ...state, preparing: true, armies: [army(1, {
    hatcheries: [line(41, { working: false, hatching: { id: "C12", readyAt: 0 } })], hcc: center(3, [{ id: "C1", count: 5 }]),
  })] });
  expect(ui.querySelector(".hatch-now--damaged")?.textContent).toContain("D.A.V.E.");
  expect(ui.querySelector(".hatch-slot__name")?.textContent).toBe("Pokey");
  expect(ui.querySelector(".hatch-add__gate")?.textContent).toContain("event starts");
  click(ui, ".hatch-add__add");
  click(ui, ".hatch-clear");
  expect(request).not.toHaveBeenCalled();
});

it("clears the waiting queue or sends a Dominion preset through the native controls", async () => {
  const { ui, request } = render({ ...state, army: { ...state.army, hatchPresets: [[["C12", 7]]] },
    armies: [{ ...homeArmy, hcc: center(3, [{ id: "C12", count: 8 }]) }] });
  click(ui, "button.hatch-clear");
  expect(request).not.toHaveBeenCalled();
  click(ui, ".hatch-clear__yes");
  expect(request).toHaveBeenCalledWith({ kind: "hatch-clear", hatchery: "hcc" });
  await settled();
  click(ui, '.hcc-switch [aria-label="Presets"]');
  click(ui, ".hcc-send");
  expect(request).toHaveBeenCalledWith({ kind: "hatch-preset-send", slot: 0 });
});

it("saves a preset made in the native editor", () => {
  const { ui, request } = render();
  click(ui, '.hcc-switch [aria-label="Presets"]');
  click(ui, '[aria-label="Make preset 1"]');
  click(ui, '.hcc-set [aria-label="One more"]');
  click(ui, ".hcc-set .hatch-add__add");
  click(ui, ".hcc-edit__done");
  expect(request).toHaveBeenCalledWith({ kind: "hatch-preset-save", slot: 0, stacks: [["C1", 1]] });
});

it("runs an outpost's own Hatcheries, each with its own queue and housing", async () => {
  const { ui, request, upgrade } = render(withPost({
    housed: { C1: 8 }, used: 80,
    hatcheries: [
      line(5, { level: 2, stacks: 3, hatching: { id: "C12", readyAt: now, stalled: true } }),
      line(7, { level: 2, stacks: 3, hatching: { id: "C1", readyAt: now + 5 }, queue: [{ id: "C2", count: 20 }, { id: "C5", count: 4 }] }),
    ],
  }, outpost), now, 13, 7);
  // No Control Center: no presets, no yard switcher, a tab for each Hatchery and the one clicked is open.
  expect(ui.querySelector(".hcc-strip")).toBeNull();
  expect(ui.querySelector('[data-focus-key="tab-7"]')?.getAttribute("aria-selected")).toBe("true");
  expect(ui.querySelector(".hatch-housing__value")?.textContent).toContain("540");
  expect(ui.querySelector(".hatch-line__waiting")?.textContent).toBe("24 waiting of 60");
  click(ui, '[aria-label="One more"]');
  click(ui, ".hatch-add__add");
  expect(request).toHaveBeenLastCalledWith({ kind: "hatch", cell: 2, hatchery: 7, id: "C1", count: 1 });
  await settled();
  click(ui, '[data-focus-key="slot-7-2"]');
  expect(request).toHaveBeenLastCalledWith({ kind: "hatch-remove", cell: 2, hatchery: 7, slot: 2, count: 1, monster: "C5" });
  click(ui, ".hatch-slot__upgrade");
  expect(upgrade).toHaveBeenCalledWith(7);
  click(ui, '[data-focus-key="tab-5"]');
  expect(ui.querySelector(".hatch-now--stalled")?.textContent).toContain("Needs housing");
});

it("shows event hatch times on the waiting stacks", () => {
  const { ui } = render({ ...state, armies: [{ ...homeArmy, hcc: center(3, [{ id: "C12", count: 8 }]) }] });
  expect(ui.querySelector(".hatch-slot__note")?.textContent).toBe("4m 0s each");
});

it("keeps the switcher locked in an outpost and uses the outposts' shared presets there", () => {
  const { ui, request } = render({
    ...withPost({ hatcheries: [line(5), line(7)], hcc: center(2) }, outpost),
    army: { ...state.army, hatchPresets: [[["C12", 7]]], outPresets: [[["C2", 30]]] },
  }, now, 16, 9);
  expect(ui.querySelector(".hcc-stepper--locked")).not.toBeNull();
  click(ui, '.hcc-switch [aria-label="Presets"]');
  // Level 2 offers four.
  expect(ui.querySelectorAll(".hcc-row")).toHaveLength(4);
  expect(ui.querySelector(".hcc-row__stacks")?.textContent).toBe("×30");
  click(ui, ".hcc-send");
  expect(request).toHaveBeenCalledWith({ kind: "hatch-preset-send", cell: 2, slot: 0 });
});

it("runs an outpost with a Control Center from home, and drops it when it is lost", async () => {
  const view: PracticeView = {
    ...state, cells: [home, outpost, { ...outpost, id: 3, x: 5 }],
    armies: [homeArmy, army(2, {
      hatcheries: [line(5, { hatching: { id: "C1", readyAt: now + 5 } })], hcc: center(1, [{ id: "C2", count: 6 }]),
    }), army(3, { hatcheries: [line(5)] })],
  };
  const { ui, request, refresh, become } = render(view, now + 6);
  // The outpost without a Control Center is not among them.
  expect(ui.querySelector(".hcc-where__count")?.textContent).toBe("1/2");
  tab.tick();
  expect(refresh).not.toHaveBeenCalled();
  click(ui, '[aria-label="Next yard"]');
  expect(ui.classList.contains("hcc-remote")).toBe(true);
  expect(ui.querySelector(".hcc-housing__yard")?.textContent).toBe("Outpost (4, 7)");
  expect(ui.querySelector(".hcc-housing__now")?.textContent).toBe("0/540");
  click(ui, '[aria-label="One more"]');
  click(ui, ".hatch-add__add");
  expect(request).toHaveBeenLastCalledWith({ kind: "hatch", cell: 2, remote: true, hatchery: "hcc", id: "C1", count: 1 });
  await settled();
  tab.tick();
  tab.tick();
  expect(refresh).toHaveBeenCalledTimes(1);
  // From a level 3 home the outposts' list offers six.
  click(ui, '.hcc-switch [aria-label="Presets"]');
  expect(ui.querySelectorAll(".hcc-row")).toHaveLength(6);

  click(ui, ".hcc-stepper__where");
  expect([...ui.querySelectorAll(".hcc-yardcard__why")].map(why => why.textContent)).toEqual(["No HCC"]);
  become({ ...view, armies: [homeArmy] });
  expect(ui.classList.contains("hcc-remote")).toBe(false);
  expect(ui.querySelector(".hcc-housing__now")?.textContent).toBe("0/2,160");
});
