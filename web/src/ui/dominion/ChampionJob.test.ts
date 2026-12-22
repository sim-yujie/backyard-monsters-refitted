// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import type { PracticeAction, PracticeView } from "@/api/dominionTypes";
import type { Yard, YardBuilding } from "@/game/yard/yardModel";
import { MonstersTabId, type MonstersTab } from "@/ui/monsters/monstersTab";
import { championJob } from "./ChampionJob";

const cage = { id: 1, type: 114 } as YardBuilding;
const chamber = { id: 2, type: 119 } as YardBuilding;
let job: MonstersTab;
afterEach(() => job?.destroy());

const setup = (building: YardBuilding, hasChamber = true) => {
  const state = {
    now: 100,
    endsAt: 200,
    switchesLeft: 0,
    preparing: true,
    army: {
      champions: [
        { t: 1, l: 6, hp: 8000, maxHp: 10000, active: true },
        { t: 5, l: 5, hp: 10000, maxHp: 10000, active: true },
        { t: 7, l: 6, hp: 10000, maxHp: 10000, active: false },
      ],
    },
  } as PracticeView;
  const yard = { kind: "main", buildings: hasChamber ? [cage, chamber] : [cage] } as unknown as Yard;
  const command = vi.fn(async (action: PracticeAction) => {
    if (action.kind !== "champion") return;
    const type = action.type;
    for (const champion of state.army.champions) champion.active = champion.t === 5 || champion.t === type;
  });
  const open = vi.fn();
  job = championJob({ state: () => state, building, yard: () => yard, pending: () => false, command, request: vi.fn(), open });
  document.body.append(job.element);
  job.show({});
  return { command, open, state, node: job.element };
};
const button = (node: HTMLElement, name: string): HTMLButtonElement =>
  [...node.querySelectorAll("button")].find(button => (button.getAttribute("aria-label") ?? button.textContent) === name)!;

it("shows the native Cage, links to the Chamber, and lists all ability slots unlocked without currency controls", () => {
  const { node, command, open } = setup(cage);
  expect(node.querySelector(".champion__header--hero")?.textContent).toContain("Gorgo");
  expect(node.querySelector(".champion__part--special")?.textContent).toContain("Krallen");
  expect(node.querySelectorAll(".building-health__bar")).toHaveLength(2);
  button(node, "Choose champion").click();
  expect(open).toHaveBeenCalledWith(MonstersTabId.FREEZE);
  button(node, "Abilities").click();
  expect(node.querySelectorAll(".crystal-slot--unlocked")).toHaveLength(15);
  expect(node.querySelector(".crystal-abilities__held, .crystal-row__unlock")).toBeNull();
  expect(command).not.toHaveBeenCalled();
});

it("selects Krampus during preparation with no daily allowance and leaves Krallen active", async () => {
  const { node, state, command } = setup(chamber);
  expect(button(node, "Select Krallen")).toBeUndefined();
  button(node, "Select Krampus").click();
  expect(command).toHaveBeenCalledWith({ kind: "champion", type: 7 });
  await Promise.resolve();
  expect(node.querySelector('[data-champion="G7"]')?.classList.contains("chamber-card--caged")).toBe(true);
  expect(node.querySelector('[data-champion="G5"]')?.classList.contains("chamber-card--caged")).toBe(true);
  state.preparing = false;
  job.show({});
  expect(button(node, "Select Gorgo").disabled).toBe(true);
  button(node, "Select Gorgo").click();
  expect(command).toHaveBeenCalledOnce();
});

it("offers the champion row from the Cage when a Chamber is unavailable", () => {
  const { node, open } = setup(cage, false);
  button(node, "Choose champion").click();
  expect(button(node, "Select Krampus").disabled).toBe(false);
  expect(open).not.toHaveBeenCalled();
});
