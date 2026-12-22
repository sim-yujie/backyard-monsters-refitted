import type { EntityManager } from "@mikro-orm/postgresql";
import { applyDominionBlueprint, type DominionPosition } from "./blueprint.js";

import { switchChampion } from "./economy.js";
import { moveBuilding } from "./layout.js";
import type { PracticeView } from "./practiceTypes.js";
import { dominionPhase } from "./rules.js";
import { buildings, DOMINION_HOME_SEED, HOME, newWorld, refuse, viewWorld, type Preparation } from "./world.js";

export type PlanAction =
  | { kind: "open" }
  | { kind: "layout"; positions: DominionPosition[] }
  | { kind: "move"; id: number; x: number; y: number }
  | { kind: "champion"; type: number };

/** Serialize edits with each other and with the registration cutoff. */
export async function prepare(
  em: EntityManager, userid: number, start: number, now: number, revision: number, action: PlanAction,
): Promise<PracticeView> {
  if (dominionPhase(start, now)?.phase !== "registration") return refuse("Preparation has closed.");
  return em.transactional(async tx => {
    const [row] = await tx.execute<{ preparation: Preparation | null }[]>(`
      SELECT e.preparation FROM bym.dominion_entry e
      JOIN bym.dominion_season s USING (starts_at)
      WHERE e.starts_at = ? AND e.userid = ? AND NOT s.drawn
      FOR SHARE OF s FOR UPDATE OF e
    `, [start, userid]);
    if (!row) return refuse("Register before preparing your yard.");
    const plan = row.preparation ?? { revision: 0, seed: DOMINION_HOME_SEED, champion: 1, positions: [] };
    if (action.kind !== "open" && revision !== plan.revision) return refuse("Your plan changed. Reopen the planner.");
    let message = "Changes save automatically until registration closes.";
    const world = newWorld(start, [{ alias: "Your yard", bot: false, preparation: plan }]);
    const home = world.sites[HOME]!;
    if (action.kind === "layout") {
      home.buildings = applyDominionBlueprint(buildings(home), action.positions);
      plan.positions = action.positions;
      message = "Starting layout saved.";
    } else if (action.kind === "champion" && action.type !== plan.champion) {
      try { switchChampion(world.seats[0]!.economy, action.type); }
      catch { return refuse("Choose a starting champion. Krallen is always active."); }
      plan.champion = action.type;
      message = "Starting champion saved. Day 1 still includes one switch.";
    } else if (action.kind === "move") {
      const { id, x, y } = action;
      home.buildings = moveBuilding(buildings(home), id, x, y);
      plan.positions = [...plan.positions.filter(pos => pos.id !== id), { id, x, y }];
      message = "Starting layout saved.";
    }
    if (action.kind !== "open") plan.revision++;
    if (!row.preparation || action.kind !== "open") {
      await tx.execute(`UPDATE bym.dominion_entry SET preparation = ?::jsonb WHERE starts_at = ? AND userid = ?`,
        [JSON.stringify(plan), start, userid]);
    }
    world.revision = plan.revision;
    const view = viewWorld(world, home, message);
    // Do not preview map positions, a draw or opponents before the start.
    return { ...view, preparing: true, cells: [], ground: [], standings: [] };
  });
}
