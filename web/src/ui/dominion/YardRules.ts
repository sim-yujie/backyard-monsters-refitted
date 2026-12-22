import type { PracticeYard, Stock } from "@/api/dominionTypes";
import { OUTPOST_BUILD_CATALOGUE, OUTPOST_BUILDABLE_TYPES } from "@/game/yard/buildCatalogue";
import type { CostStep } from "@/game/yard/buildingCostData";
import { costOf, fortifyStepsOf, kindOf, nameOf, OUTPOST_CORE_TYPE, quantityOf } from "@/game/yard/buildingCosts";

type PracticeBuilding = PracticeYard["buildingdata"][string];

export const BUILD_CATEGORIES = OUTPOST_BUILD_CATALOGUE.filter((category) => category.types.length);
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

export const buildOffer = (yard: PracticeYard, pool: Stock, type: number): ConstructionOffer | null => {
  if (!OUTPOST_BUILDABLE_TYPES.has(type)) return null;
  const step = costOf(type, 0, "outpost");
  if (!step) return null;
  const have = Object.values(yard.buildingdata).filter((building) => pricingType(building) === type).length;
  const allowed = quantityOf(type, standingCore(yard), "outpost");
  const refusal = allowed > 0 && have >= allowed ? `This outpost already has the maximum of ${allowed}.`
    : constructionRefusal(yard, pool, step);
  return { step, refusal };
};

export const developmentOffer = (
  yard: PracticeYard, pool: Stock, building: PracticeBuilding, kind: "upgrade" | "fortify",
): (ConstructionOffer & { readonly next: number }) | null => {
  const type = pricingType(building);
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
