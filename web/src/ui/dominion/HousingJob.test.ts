// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import type { PracticeAction, PracticeView, PracticeYard } from "@/api/dominionTypes";
import { readYard } from "@/game/yard/yardModel";
import type { EventJobContext } from "./EventJob";
import { eventYardLoad } from "./eventYardLoad";
import { bunkerJob, housingJob, juiceJob } from "./HousingJob";

vi.hoisted(() => vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null));

const running: ReturnType<typeof bunkerJob>[] = [];
afterEach(() => {
  for (const view of running.splice(0)) view.destroy();
  document.body.replaceChildren();
});

function fixture(type: number, more: Partial<EventJobContext> = {}) {
  const tile: PracticeYard = {
    id: 17, x: 17, y: 0, kind: "outpost", name: "Bogjaw", mine: true,
    inRange: true, damage: 0, shieldUntil: 0, repairAt: 0, canCapture: false, captureCost: 0, kit: 1,
    buildingdata: {
      "1": { id: 1, t: type, l: 3, x: 0, y: 0, ...(type === 22 && { m: { C1: 3 } }) },
    },
    buildinghealthdata: {}, champion: [],
  };
  const state: PracticeView = {
    revision: 3, now: 10, startsAt: 0, day: 1, endsAt: 1000, attacksLeft: 100,
    switchesLeft: 1, size: 32, cells: [tile], home: 1, yard: tile,
    alias: "Bogjaw", resources: { r1: 10, r2: 10, r3: 300_000, r4: 10 }, cap: 300_000,
    // Home houses something else. This outpost's windows show its own Housing.
    army: { housed: { C12: 5 }, capacity: 2160, used: 800, queue: [], champions: [] },
    armies: [{
      cell: 17, kind: "outpost", housed: { C1: 8 }, capacity: 2345, used: 40, flinger: 1, range: 1,
      shieldUntil: 0, underAttack: false, hatcheries: [], hcc: null,
    }],
    standings: [], log: [], message: "", repeatCell: null,
  };
  const yard = readYard(eventYardLoad(state, tile));
  const open = vi.fn();
  const command = vi.fn(async () => undefined);
  const request = vi.fn(async (_action: PracticeAction): Promise<PracticeView> => state);
  const ctx: EventJobContext = {
    state: () => state, building: yard.buildings[0]!, yard: () => yard,
    pending: () => false, command, request, open, ...more,
  };
  const tab = type === 22 ? bunkerJob(ctx) : type === 9 ? juiceJob(ctx) : housingJob(ctx);
  running.push(tab);
  document.body.append(tab.element);
  tab.show({ buildingId: 1 });
  return { state, tab, open, command, request };
}

function button(selector: string): HTMLButtonElement {
  return document.querySelector<HTMLButtonElement>(selector)!;
}

it("shows the open yard's housing and opens the Hatchery for a selected monster", () => {
  const { open, command, state, tab } = fixture(15);
  expect(document.querySelector(".housing-space__figures")?.textContent).toBe("40/2,345");
  expect(document.querySelector(".housing-living__badge")?.textContent).toBe("×8");
  expect(button(".housing-space__block").getAttribute("aria-current")).toBe("true");
  expect(document.querySelector(".housing-living__move")).toBeNull();
  button(".housing-living__tile").click();
  expect(open).toHaveBeenLastCalledWith("hatch", { monster: "C1" });

  state.preparing = true;
  tab.show({});
  expect(button(".housing-living__hatch").disabled).toBe(true);
  expect(command).not.toHaveBeenCalled();
});

it("stocks one species from the yard's own housing and confirms a destructive removal", async () => {
  const { command } = fixture(22);
  expect(document.querySelector(".bunker__room [role=meter]")).not.toBeNull();
  expect(document.querySelector(".bunker__buy, .shiny-button")).toBeNull();
  button(".bunker__part--in .bunker__fill").click();
  button(".bunker__move").click();
  expect(command).toHaveBeenLastCalledWith({ kind: "garrison", cell: 17, id: 1, monster: "C1", count: 11 });
  await vi.waitFor(() => expect(button(".bunker__part--out .bunker__fill").disabled).toBe(false));

  button(".bunker__part--out .bunker__fill").click();
  button(".bunker__take").click();
  expect(command).toHaveBeenCalledTimes(1);
  expect(document.querySelector(".bunker__question")?.textContent).toContain("nothing is refunded");
  expect(document.querySelector(".bunker__part--in .bunker__note")?.textContent).toContain("From this yard's housing.");
  button(".bunker__yes").click();
  expect(command).toHaveBeenLastCalledWith({ kind: "garrison", cell: 17, id: 1, monster: "C1", count: 0 });
});

it("disables both directions of stocking during preparation", () => {
  const { state, tab, command } = fixture(22);
  state.preparing = true;
  tab.show({});
  expect(button(".bunker__part--in .bunker__fill").disabled).toBe(true);
  expect(button(".bunker__take").disabled).toBe(true);
  expect(document.querySelector(".bunker__part--in .bunker__note")?.textContent).toContain("when the event begins");
  expect(command).not.toHaveBeenCalled();
});

it("offers moving monsters from Housing only where the yard can", () => {
  const moveMonsters = vi.fn();
  fixture(15, { moveMonsters });
  button(".housing-living__move").click();
  expect(moveMonsters).toHaveBeenCalledOnce();
});

it("juices the open yard's housed monsters at its Juicer's rate, once confirmed", async () => {
  const { state, tab, request } = fixture(9);
  state.armies[0]!.housed["IC1"] = 2;
  request.mockResolvedValue({ ...state, juiceResult: { juiced: { C1: 8 }, goo: 500, lost: 20, rate: 1 } });
  tab.show({});
  expect(document.querySelector(".housing-juice__note")?.textContent).toBe("Returns 100% of hatch cost in goo. No undo.");
  // There is no Magma to pay for an Inferno monster.
  expect([...document.querySelectorAll<HTMLElement>(".housing-juice__row")].map(row => row.dataset["monster"])).toEqual(["C1"]);
  button(".housing-juice__fill").click();
  button(".housing-juice__go").click();
  expect(request).not.toHaveBeenCalled();
  button(".housing-juice__yes").click();
  expect(request).toHaveBeenCalledExactlyOnceWith({ kind: "juice", cell: 17, monsters: { C1: 8 } });
  await vi.waitFor(() => expect(document.querySelector(".monsters-status")?.textContent).toMatch(/Juiced 8 monsters.*500.*was lost/));
});

it("says why a damaged or missing Juicer can't work", () => {
  const { state, tab } = fixture(9);
  state.yard!.buildinghealthdata = { 1: 1 };
  tab.show({});
  expect(document.querySelector(".housing-juice__note--bad")).not.toBeNull();
  expect(document.querySelector(".housing-juice__go")).toBeNull();
});

it("shows the native Juicer roster with disabled controls before the event", () => {
  const { state, tab, command } = fixture(9);
  state.preparing = true;
  tab.show({});
  expect(document.querySelector(".housing-juice__have")?.textContent).toBe("8 housed");
  expect(button(".housing-juice__fill").disabled).toBe(true);
  const juice = button(".housing-juice__go");
  expect(juice.disabled).toBe(true);
  juice.dispatchEvent(new MouseEvent("click"));
  expect(document.querySelector(".housing-juice__confirm")).toBeNull();
  expect(command).not.toHaveBeenCalled();
  expect(document.querySelector(".housing-juice__note")?.textContent).toContain("when the event begins");
});
