import { BaseType } from "../../enums/Base.js";
import { costOf } from "../../game-data/buildingCosts.js";
import { damagePercent, toCombatYard } from "../../game-rules/combat/index.js";
import { RESOURCE_KEYS } from "../base/economy/resourceBudget.js";
import { GRID } from "../bots/layout.js";
import { planBuild } from "../yard/build.js";
import { planBuildWalls, type WallCell } from "../yard/buildWalls.js";
import { finishBuildingJob } from "../yard/buildingJobs.js";
import { planFortify } from "../yard/fortify.js";
import { planUpgradeAction } from "../yard/upgrade.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { HATCHERY_TYPE, HCC_TYPE } from "../yard/hatchery.js";
import { PRACTICE_EXPANSION } from "./layout.js";
import { buildings, canClaim, refuse, type FiredTrap, type Seat, type Site, type World } from "./world.js";

export type ConstructionAction =
  | { kind: "build"; cell: number; type: number; x: number; y: number }
  | { kind: "upgrade" | "fortify"; cell: number; id: number };

/** All hatching happens at the home Hatcheries, so these would do nothing in an outpost. */
export const NO_USE_IN_OUTPOSTS: ReadonlySet<number> = new Set([HATCHERY_TYPE, HCC_TYPE]);

const builderOf = (w: World, slot: number, site: Site, cell: number): Seat => {
  const owner = w.seats[slot];
  if (!owner || site.id !== cell || site.kind !== "outpost" || site.owner !== slot) {
    return refuse("Choose your own outpost.");
  }
  if (site.grant !== undefined && canClaim(w, site.grant, site)) return refuse("This outpost is open for takeover.");
  return owner;
};

const checkGrid = ({ x, y }: { x: number; y: number }): void => {
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y) || x % GRID !== 0 || y % GRID !== 0) {
    refuse("Building positions must be on the five-unit yard grid.");
  }
};

const LEFT_OUT: Readonly<Record<string, string>> = {
  shortfall: "you need more resources",
  limit: "you have as many as an outpost can hold",
  placement: "the spot is taken or outside the yard",
};

/** A drawn line of wall Blocks, by the normal route's rules: one order, one charge, as many as can be built. */
export function drawWalls(
  w: World, slot: number, site: Site, action: { cell: number; type: number; cells: readonly WallCell[] },
): string {
  const owner = builderOf(w, slot, site, action.cell);
  for (const cell of action.cells) checkGrid(cell);
  const { report, slices } = planBuildWalls({
    type: BaseType.OUTPOST, resources: owner.economy.resources, buildingdata: buildings(site), buildinghealthdata: site.health,
  }, action);
  const buildingdata = { ...slices.buildingdata };
  for (const { id, x, y } of report.built) buildingdata[String(id)] = { ...buildingdata[String(id)]!, l: 1, x, y };
  const resources = { ...owner.economy.resources };
  for (const resource of RESOURCE_KEYS) resources[resource] -= report.cost[resource];
  const combat = toCombatYard({ buildingdata, buildinghealthdata: site.health, kind: "outpost" });
  owner.economy.resources = resources;
  site.buildings = buildingdata;
  site.damage = Math.max(0, Math.floor(damagePercent(combat, site.health)));
  // The reason that ended the line, rather than a spot skipped on the way.
  const why = report.refused.at(-1)?.reason;
  return `Built ${report.built.length}.` + (why ? ` ${report.refused.length} left out: ${LEFT_OUT[why] ?? "they can’t be built here"}.` : "");
}

/**
 * Validate and price the normal MR2 resource action, then complete just its
 * new job in the same turn. The event store wraps this in the world transaction.
 */
export function construct(w: World, slot: number, site: Site, action: ConstructionAction): string {
  const owner = builderOf(w, slot, site, action.cell);
  if (action.kind !== "fortify" && NO_USE_IN_OUTPOSTS.has(action.kind === "build" ? action.type : buildings(site)[String(action.id)]?.t ?? 0)) {
    return refuse("Monsters only hatch in your Dominion Yard. This building would do nothing here.");
  }
  if (action.kind === "build") checkGrid(action);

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

/**
 * Put fired traps back where they stood, at the normal build price. A trap
 * whose spot is taken or can't be paid for stays on the list.
 */
export function rebuildTraps(w: World, slot: number, site: Site): string {
  const owner = w.seats[slot];
  if (!owner || site.owner !== slot || site.kind === "wild") return refuse("Choose your own yard.");
  if (site.grant !== undefined && canClaim(w, site.grant, site)) return refuse("This outpost is open for takeover.");
  const fired = site.firedTraps ?? [];
  if (!fired.length) return refuse("No traps have fired here.");
  const main = site.kind === "main";
  const left: FiredTrap[] = [];
  let standing = buildings(site);
  let resources = owner.economy.resources;
  let short = false;
  for (const trap of fired) {
    try {
      const { report, slices } = planBuild({
        type: main ? BaseType.MAIN : BaseType.OUTPOST,
        ...(main && { storedata: { ENL: { q: PRACTICE_EXPANSION } } }),
        resources, buildingdata: standing, buildinghealthdata: site.health,
      }, { type: trap.t, x: trap.x, y: trap.y }, w.now);
      const { [String(report.id)]: built, ...others } = slices.buildingdata;
      // Keep the old number, so layouts saved before the battle still fit.
      const id = others[String(trap.id)] ? report.id : trap.id;
      standing = { ...others, [String(id)]: { ...built!, id, x: trap.x, y: trap.y, l: built!.l ?? 1 } };
      resources = { ...resources };
      for (const key of RESOURCE_KEYS) resources[key] -= report.cost[key];
    } catch (error) {
      if (!(error instanceof ClientSafeError)) throw error;
      short ||= RESOURCE_KEYS.some(key => resources[key] < (costOf(trap.t, main ? "main" : "outpost")?.costs[0]?.[RESOURCE_KEYS.indexOf(key)] as number ?? 0));
      left.push(trap);
    }
  }
  const rebuilt = fired.length - left.length;
  const why = short ? "You need more resources" : "Something stands in the way";
  if (!rebuilt) return refuse(`${why}. No traps were rebuilt.`);
  site.buildings = standing;
  owner.economy.resources = resources;
  if (left.length) site.firedTraps = left;
  else delete site.firedTraps;
  const health = toCombatYard({ buildingdata: standing, buildinghealthdata: site.health, kind: main ? "main" : "outpost" });
  site.damage = Math.max(0, Math.floor(damagePercent(health, site.health)));
  return `${rebuilt} ${rebuilt === 1 ? "trap" : "traps"} rebuilt.` + (left.length ? ` ${why} for the other ${left.length}.` : "");
}
