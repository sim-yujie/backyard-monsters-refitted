// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import type { PracticeAction, PracticeView, PracticeYard } from "@/api/dominionTypes";
import type { Yard, YardBuilding } from "@/game/yard/yardModel";
import { Hatchery } from "./Hatchery";

vi.hoisted(() => vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null));

const now = 1_800_000_000;
const home: PracticeYard = {
  id: 1, name: "Iron Mantis", kind: "main", mine: true, x: 0, y: 0, inRange: true,
  damage: 0, shieldUntil: 0, repairAt: 0, captureCost: 0, canCapture: false, kit: 0,
  buildingdata: {}, buildinghealthdata: {}, champion: [],
};
const outpost = { ...home, id: 2, kind: "outpost", name: "Outpost" } as const;
const state: PracticeView = {
  now,
  army: { housed: {}, capacity: 2_160, used: 0, queue: [], champions: [],
    hatcheries: Array.from({ length: 5 }, (_, index) => ({ id: 40 + index, working: true, occupied: false })),
  },
  armies: [],
  revision: 1, startsAt: now, endsAt: now + 86_400 * 14, day: 1,
  attacksLeft: 100, switchesLeft: 1, alias: home.name,
  resources: { r1: 23_050_000, r2: 23_050_000, r3: 23_050_000, r4: 23_050_000 }, cap: 23_050_000,
  size: 60, home: 1, cells: [home, outpost], yard: home, standings: [], log: [], message: "", repeatCell: null,
};

let tab: Hatchery;
const render = (view = state, at = now) => {
  const command = vi.fn(async (_action: PracticeAction) => view);
  const scout = vi.fn();
  tab = new Hatchery({
    state: () => view, pending: () => false, command: vi.fn(), open: vi.fn(),
    building: { type: 13 } as YardBuilding, yard: () => ({ kind: "main", buildings: [] } as unknown as Yard),
  }, { now: () => at, command, scout });
  document.body.append(tab.element);
  tab.show({});
  return { ui: tab.element, command, scout };
};
afterEach(() => tab?.destroy());

const click = (ui: HTMLElement, selector: string) => ui.querySelector<HTMLButtonElement>(selector)!.click();

it("uses the native HCC bench, yard switcher and hatch clock with no Shiny actions", () => {
  const hatcheries = state.army.hatcheries!.map((line, i) => i === 2 ? { ...line, occupied: true } : line);
  const queue = [{ id: "C12", count: 1, readyAt: now + 240 }];
  const { ui, scout } = render({ ...state, army: { ...state.army, hatcheries, queue } }, now + 8);
  expect(ui.querySelector(".hcc-bench .hatch-line--hcc")).not.toBeNull();
  expect(ui.querySelector('[data-hatchery="42"] .hatch-clock')?.textContent).toBe("3m 52s");
  expect(ui.querySelector('.hcc-switch [aria-label="Presets"]')).not.toBeNull();
  expect(ui.querySelector(".hcc-where__count")?.textContent).toBe("1/2");
  click(ui, '[aria-label="Next yard"]');
  expect(scout).toHaveBeenCalledWith(outpost.id);
  expect(ui.querySelector(".shiny-button")).toBeNull();
  expect(ui.querySelector<HTMLButtonElement>(".hatch-line__boost-link")?.disabled).toBe(true);
});

it("lists surface monsters only and hatches one with Goo at its event level", () => {
  const { ui, command } = render();
  expect(ui.querySelector(".hatch__grid [data-monster^=IC]")).toBeNull();
  const picked = ui.querySelector<HTMLButtonElement>(".hatch__grid [data-monster=C14]")!;
  picked.click();
  click(ui, '[aria-label="One more"]');
  click(ui, ".hatch-add__add");
  expect(command).toHaveBeenCalledWith({ kind: "hatch", id: "C14", count: 1 });
  expect(ui.querySelector<HTMLElement>(".hatch-info__level")?.textContent).toMatch(/Level/);
  expect(ui.querySelector<HTMLElement>(".hatch-magma")?.hidden ?? true).toBe(true);
});

it("still names and removes an Inferno monster an older world has queued", () => {
  const { ui, command } = render({ ...state, army: {
    ...state.army,
    housed: { IC5: 2 },
    hatcheries: [{ id: 41, working: true, occupied: true }],
    queue: [{ id: "IC5", count: 1, readyAt: now + 60 }, { id: "IC7", count: 4, readyAt: 0 }],
  } });
  expect(ui.querySelector(".hatch-slot__name")?.textContent).toBe("Sabnox");
  click(ui, '[data-focus-key="slot-hcc-1"]');
  expect(command).toHaveBeenCalledWith({ kind: "hatch-remove", hatchery: "hcc", slot: 1, count: 1, monster: "IC7" });
});

it("disables orders while preparing and labels a paused hatchery", () => {
  const { ui, command } = render({ ...state, preparing: true, army: {
    ...state.army,
    hatcheries: [{ id: 41, working: false, occupied: true }],
    queue: [{ id: "C12", count: 1, readyAt: 0 }, { id: "C1", count: 5, readyAt: 0 }],
  } });
  expect(ui.querySelector(".hatch-now--damaged")?.textContent).toContain("D.A.V.E.");
  expect(ui.querySelector(".hatch-slot__name")?.textContent).toBe("Pokey");
  expect(ui.querySelector(".hatch-add__gate")?.textContent).toContain("event starts");
  click(ui, ".hatch-add__add");
  click(ui, ".hatch-clear");
  expect(command).not.toHaveBeenCalled();
});

it("clears the waiting queue or sends a Dominion preset through the native controls", async () => {
  const { ui, command } = render({ ...state, army: {
    ...state.army,
    hatchPresets: [[["C12", 7]]],
    queue: [{ id: "C12", count: 8, readyAt: 0 }],
  } });
  click(ui, 'button.hatch-clear');
  expect(command).not.toHaveBeenCalled();
  click(ui, '.hatch-clear__yes');
  expect(command).toHaveBeenCalledWith({ kind: "hatch-clear" });
  await Promise.resolve();
  click(ui, '.hcc-switch [aria-label="Presets"]');
  click(ui, '.hcc-send');
  expect(command).toHaveBeenCalledWith({ kind: "hatch-preset-send", slot: 0 });
});

it("targets the real home Hatchery and the selected waiting stack from an outpost", async () => {
  const { ui, command } = render({ ...state, yard: outpost, army: {
    ...state.army,
    hatcheries: [{ id: 42, working: true, occupied: true }],
    queue: [{ id: "C12", count: 1, readyAt: now + 240 }, { id: "C1", count: 8, readyAt: 0 }],
  } });
  click(ui, '[data-focus-key="now-42"]');
  expect(command).toHaveBeenCalledWith({ kind: "hatch-remove", hatchery: 42, slot: 0, count: 1, monster: "C12" });
  await Promise.resolve();
  click(ui, '[data-focus-key="slot-hcc-1"]');
  expect(command).toHaveBeenCalledWith({ kind: "hatch-remove", hatchery: "hcc", slot: 1, count: 1, monster: "C1" });
});

it("saves a preset made in the native editor", () => {
  const { ui, command } = render();
  click(ui, '.hcc-switch [aria-label="Presets"]');
  click(ui, '[aria-label="Make preset 1"]');
  click(ui, '.hcc-set [aria-label="One more"]');
  click(ui, '.hcc-set .hatch-add__add');
  click(ui, '.hcc-edit__done');
  expect(command).toHaveBeenCalledWith({ kind: "hatch-preset-save", slot: 0, stacks: [["C1", 1]] });
});
