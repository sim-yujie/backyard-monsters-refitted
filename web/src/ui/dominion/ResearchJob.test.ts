// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import type { PracticeView } from "@/api/dominionTypes";
import { effectLine, topRank } from "@/game/monsters/lab";
import { labAbility, maxTrainingLevel } from "@/game/monsters/monsterCatalogue";
import { BuildingCondition, type Yard, type YardBuilding } from "@/game/yard/yardModel";
import { MonsterBuilding, MonstersTabId } from "@/ui/monsters/monstersTab";
import { researchJob } from "./ResearchJob";

const building = (type: number, id = 1) => ({
  id, type, level: 4, condition: BuildingCondition.HEALTHY,
} as YardBuilding);

function fixture(target: YardBuilding, buildings = [target]) {
  const state = { now: 100, endsAt: 200, preparing: false } as PracticeView;
  const yard = { buildings } as unknown as Yard;
  const open = vi.fn();
  const command = vi.fn();
  const tab = researchJob({
    state: () => state, building: target, yard: () => yard, pending: () => false, open, command, request: vi.fn(),
  });
  document.body.append(tab.element);
  return { tab, state, open, command, root: tab.element };
}

const monster = (root: HTMLElement, id: string) =>
  root.querySelector<HTMLButtonElement>(`button[data-monster="${id}"]`)!;

afterEach(() => document.body.replaceChildren());

test("the Locker shows the unlocked surface roster and links to the selected monster after preparation", () => {
  const { tab, state, root, open, command } = fixture(building(MonsterBuilding.LOCKER));
  state.preparing = true;
  tab.show({ monster: "C2" });
  expect(root.querySelector(".locker__grid .locker-card--unlocked")).not.toBeNull();
  expect(root.querySelector("[data-monster^=IC]")).toBeNull();
  expect(monster(root, "C2").getAttribute("aria-pressed")).toBe("true");
  expect(root.querySelector(".locker-detail__blurb")?.hasAttribute("hidden")).toBe(true);
  root.querySelector<HTMLButtonElement>(".locker-detail__more")!.click();
  expect(root.querySelector(".locker-detail__blurb")?.hasAttribute("hidden")).toBe(false);
  const hatch = root.querySelector<HTMLButtonElement>(".locker-detail__hatch")!;
  expect(hatch.disabled).toBe(true);
  hatch.click();
  expect(open).not.toHaveBeenCalled();

  state.preparing = false;
  tab.tick();
  hatch.click();
  expect(open).toHaveBeenCalledWith(MonstersTabId.HATCH, { monster: "C2" });

  state.now = state.endsAt;
  tab.tick();
  expect(hatch.disabled).toBe(true);
  expect(command).not.toHaveBeenCalled();
});

test("the Academy reports max levels and shows each academy's condition", () => {
  const target = building(MonsterBuilding.ACADEMY);
  const damaged = { ...building(MonsterBuilding.ACADEMY, 2), condition: BuildingCondition.DAMAGED };
  const { tab, root, command } = fixture(target, [target, damaged]);
  tab.show({});
  expect(root.querySelectorAll(".train-slot")).toHaveLength(2);
  expect(root.querySelector(".train-slot--damaged")?.textContent).toContain("Needs repair");
  monster(root, "C14").click();
  const level = maxTrainingLevel("C14");
  expect(root.querySelector(".locker-detail__facts")?.textContent).toBe(`Level ${level} of ${level}`);
  expect(root.querySelector(".locker-detail__note")?.textContent).toContain("is fully trained");
  expect(root.querySelector("button.shiny-button")).toBeNull();
  expect(command).not.toHaveBeenCalled();
});

test("the Lab shows the real effect at the event's maximum rank without a research action", () => {
  const { tab, root, command } = fixture(building(MonsterBuilding.LAB));
  tab.show({ monster: "C5" });
  const ability = labAbility("C5")!;
  expect(root.querySelector(".locker-detail__stats")?.textContent).toBe(effectLine(ability, topRank(ability)));
  expect(root.querySelector(".locker-detail__note")?.textContent).toBe(`${ability.name} is fully researched.`);
  expect(root.querySelector(".locker-detail__action button")).toBeNull();
  expect(command).not.toHaveBeenCalled();
});
