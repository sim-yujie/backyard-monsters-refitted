// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import type { PracticeView, PracticeYard } from "@/api/dominionTypes";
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

function fixture(type: number) {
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
  const ctx: EventJobContext = {
    state: () => state, building: yard.buildings[0]!, yard: () => yard,
    pending: () => false, command, open,
  };
  const tab = type === 22 ? bunkerJob(ctx) : type === 9 ? juiceJob(ctx) : housingJob(ctx);
  running.push(tab);
  document.body.append(tab.element);
  tab.show({ buildingId: 1 });
  return { state, tab, open, command };
}

function button(selector: string): HTMLButtonElement {
  return document.querySelector<HTMLButtonElement>(selector)!;
}

it("shows the open yard's housing and opens the Hatchery for a selected monster", () => {
  const { open, command, state, tab } = fixture(15);
  expect(document.querySelector(".housing-space__figures")?.textContent).toBe("40/2,345");
  expect(document.querySelector(".housing-living__badge")?.textContent).toBe("×8");
  expect(button(".housing-space__block").getAttribute("aria-current")).toBe("true");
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

it("shows the native Juicer roster with disabled controls and the event's bunker rules", () => {
  const { state, tab, command } = fixture(9);
  expect(document.querySelector(".housing-juice__note")?.textContent).toContain(
    "Remove surface monsters from a Bunker to earn Goo",
  );
  expect(document.querySelector(".housing-juice__have")?.textContent).toBe("8 housed");
  expect(button(".housing-juice__fill").disabled).toBe(true);
  const juice = button(".housing-juice__go");
  expect(juice.disabled).toBe(true);
  juice.dispatchEvent(new MouseEvent("click"));
  expect(document.querySelector(".housing-juice__confirm")).toBeNull();
  expect(command).not.toHaveBeenCalled();

  state.preparing = true;
  tab.show({});
  expect(document.querySelector(".housing-juice__note")?.textContent).toContain("when the event begins");
});
