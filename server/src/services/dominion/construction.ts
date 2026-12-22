import { BaseType } from "../../enums/Base.js";
import { costOf } from "../../game-data/buildingCosts.js";
import { damagePercent, toCombatYard } from "../../game-rules/combat/index.js";
import { RESOURCE_KEYS } from "../base/economy/resourceBudget.js";
import { GRID } from "../bots/layout.js";
import { planBuild } from "../yard/build.js";
import { finishBuildingJob } from "../yard/buildingJobs.js";
import { planFortify } from "../yard/fortify.js";
import { planUpgradeAction } from "../yard/upgrade.js";
import { buildings, canClaim, refuse, type Site, type World } from "./world.js";

export type ConstructionAction =
  | { kind: "build"; cell: number; type: number; x: number; y: number }
  | { kind: "upgrade" | "fortify"; cell: number; id: number };

/**
 * Validate and price the normal MR2 resource action, then complete just its
 * new job in the same turn. The event store wraps this in the world transaction.
 */
export function construct(w: World, slot: number, site: Site, action: ConstructionAction): string {
  const owner = w.seats[slot];
  if (!owner || site.id !== action.cell || site.kind !== "outpost" || site.owner !== slot) {
    return refuse("Choose your own outpost.");
  }
  if (site.grant !== undefined && canClaim(w, site.grant, site)) {
    return refuse("This outpost is open for takeover.");
  }
  if (action.kind === "build" && (
    !Number.isSafeInteger(action.x) || !Number.isSafeInteger(action.y) || action.x % GRID !== 0 || action.y % GRID !== 0
  )) {
    return refuse("Building positions must be on the five-unit yard grid.");
  }

  const before = {
    type: BaseType.OUTPOST,
    resources: owner.economy.resources,
    buildingdata: buildings(site),
    buildinghealthdata: site.health,
  };
  const plan = action.kind === "build" ? planBuild(before, action, w.now) :
    action.kind === "upgrade" ? planUpgradeAction(before, action.id, w.now) : planFortify(before, action.id, w.now);
  const key = String(plan.report.id);
  const planned = plan.slices.buildingdata[key]!;
  const timer = action.kind === "build" ?
    ("finished" in plan.report && plan.report.finished ? null : "cB") :
    action.kind === "upgrade" ? (plan.report.seconds > 0 ? "cU" : null) : "cF";
  const finished = timer ? finishBuildingJob(planned, timer, w.now, "outpost").building : planned;
  const building = action.kind === "build" ? { ...finished, x: action.x, y: action.y, l: finished.l ?? 1 } : finished;
  const buildingdata = { ...plan.slices.buildingdata, [key]: building };
  const resources = { ...owner.economy.resources };
  for (const resource of RESOURCE_KEYS) resources[resource] -= plan.report.cost[resource];
  const combat = toCombatYard({ buildingdata, buildinghealthdata: site.health, kind: "outpost" });
  const damage = Math.max(0, Math.floor(damagePercent(combat, site.health)));

  // Main-yard points already omit the value of event outpost construction.
  // The updated layout contributes its new level to the owner's outpost score.
  owner.economy.resources = resources;
  site.buildings = buildingdata;
  site.damage = damage;
  const name = costOf(building.t, "outpost")?.name ?? "Building";
  if (action.kind === "build") return `${name} built.`;
  if (action.kind === "upgrade") return `${name} upgraded to level ${building.l}.`;
  return `${name} fortified to level ${building.fort}.`;
}
