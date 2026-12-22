import type { PracticeYard, Stock } from "@/api/dominionTypes";
import type { CostStep } from "@/game/yard/buildingCostData";
import { costOf, fortifyStepsOf, kindOf, nameOf, OUTPOST_CORE_TYPE } from "@/game/yard/buildingCosts";

type PracticeBuilding = PracticeYard["buildingdata"][string];

/** The Hatchery and the HCC. The server sells them; hidden until the Hatch window can run an outpost's own. */
export const NOT_SOLD: ReadonlySet<number> = new Set([13, 16]);
export const buildCosts = (step: CostStep): Stock => {
  const [r1, r2, r3, r4] = step;
  return { r1, r2, r3, r4 };
};

const pricingType = (building: PracticeBuilding): number => building.t === 18 ? 17 : building.t;
const levelOf = (building: PracticeBuilding): number => building.t === 18 ? 2 : building.l ?? 1;
const standingCore = (yard: PracticeYard): number => Object.values(yard.buildingdata)
  .filter((b) => b.t === OUTPOST_CORE_TYPE)
  .reduce((best, b) => Math.max(best, levelOf(b)), 0);

const constructionRefusal = (yard: PracticeYard, pool: Stock, step: CostStep): string | null => {
  const buildings = Object.values(yard.buildingdata);
  if (standingCore(yard) === 0) return "Build a core first.";
  for (const [type, count, level] of step[5]) {
    const need = type === 14 ? OUTPOST_CORE_TYPE : type;
    const have = buildings.filter((building) => pricingType(building) === need && levelOf(building) >= level).length;
    if (have < count) return `Needs ${count} × ${nameOf(need, "outpost") || "building"} at level ${level}.`;
  }
  const costs = buildCosts(step);
  for (const key of ["r1", "r2", "r3", "r4"] as const) {
    if (costs[key] > pool[key]) return "You need more resources.";
  }
  return null;
};

export interface ConstructionOffer {
  readonly step: CostStep;
  readonly refusal: string | null;
}

export const developmentOffer = (
  yard: PracticeYard, pool: Stock, building: PracticeBuilding, kind: "upgrade" | "fortify",
): (ConstructionOffer & { readonly next: number }) | null => {
  const type = pricingType(building);
  if (kind === "upgrade" && NOT_SOLD.has(type)) return null;
  if (kind === "upgrade" && kindOf(type, "outpost") === "trap") return null;
  const at = kind === "upgrade" ? levelOf(building) : building.fort ?? 0;
  const step = kind === "upgrade" ? costOf(type, at, "outpost") : fortifyStepsOf(type, "outpost")[at];
  if (!step) return null;
  const damaged = Object.hasOwn(yard.buildinghealthdata, String(building.id)) || building.hp != null;
  return {
    step,
    refusal: damaged ? "Repair this building first." : constructionRefusal(yard, pool, step),
    next: at + 1,
  };
};
