import type { Layout, LayoutNode, LayoutPayload, LayoutStoredNode } from "@/api/types";
import { LAYOUT_VERSION } from "@/api/types";
import type { MoveEntry, StoreEntry } from "./commands";
import type { Plan } from "./plan";
import { inBounds, Occupancy, snap, type PlanNode } from "./placement";

/**
 * Turning a plan into a saved layout and back.
 *
 * A layout node is `id`, `t`, `x`, `y`, `l`, `fort` in yard units: the same
 * units a `buildingdata` row uses, with the position fields in lower case
 * because that is what the server's schema asks for. So the format the client
 * saves is the format the server applies, with no translation layer to get out
 * of step. Mushrooms are never written: they are obstacles the planner cannot
 * move and the yard reseeds them on its own (`BASE.as:5097-5109`).
 *
 * ## Loading is not the reverse of saving
 *
 * A layout can name a building the yard no longer has, the yard can have
 * buildings the layout never saw (built since), and the layout can have been
 * designed for a bigger plot than the account currently owns (design §8, Q8).
 * None of these is an error. The saved spots win (owner, 6 Dec 2026, "Clear
 * first"): the layout loads exactly, and a building it does not name that
 * stands on one of its spots goes into the drawer, where the player sees it
 * and places it before Apply. Two buildings never end up on one spot.
 *
 * ## Half-finished plans
 *
 * A layout may be saved with buildings still in the drawer (owner decision
 * 2026-10-05, reversing Q14 (c)). Those go in `stored`, by id and type, and
 * loading the layout puts them back in the drawer. Apply is unchanged: it
 * stays blocked until the drawer holds nothing but decorations.
 */

/**
 * The `data` field for a save or an apply. A decoration put down out of
 * storage is no building yet, so it goes in `fromStorage` rather than
 * `nodes` (#128); a slot save drops those. Buildings in the drawer go in
 * `stored` — save only, Apply ignores it — except the drawer's stacks out
 * of storage, which are no buildings either.
 */
export const payloadFor = (plan: Plan): LayoutPayload => {
  const fromStorage = plan.fromStorageNodes().map((node) => ({ t: node.type, x: node.x, y: node.y }));
  const stored: LayoutStoredNode[] = plan
    .storedNodes()
    .filter((node) => !node.fromStorage && !node.fixed)
    .map((node) => ({ id: node.id, t: node.type }));
  return {
    version: LAYOUT_VERSION,
    expansion: plan.expansion,
    nodes: plan
      .buildings()
      .filter((node) => !node.fromStorage)
      .map(toLayoutNode),
    ...(fromStorage.length > 0 ? { fromStorage } : {}),
    ...(stored.length > 0 ? { stored } : {}),
  };
};

const toLayoutNode = (node: PlanNode): LayoutNode => ({
  id: node.id,
  t: node.type,
  x: node.x,
  y: node.y,
  ...(node.level !== 1 ? { l: node.level } : {}),
  ...(node.fort ? { fort: node.fort } : {}),
});

/** Why a building did not end up where a loaded layout wanted it. */
export const MissReason = {
  /** Outside the plot for the expansion level the account has now. */
  BOUNDS: "bounds",
  /** The cells are held by a building that cannot move, or that the layout put there first. */
  BLOCKED: "blocked",
  /** The layout does not name it (built since) and it stood on a saved spot. */
  NEW: "new",
} as const;
export type MissReason = (typeof MissReason)[keyof typeof MissReason];

export interface LoadMiss {
  readonly id: number;
  readonly type: number;
  readonly reason: MissReason;
  /** True when the load put it in the drawer, false when it stayed where it stood. */
  readonly stored: boolean;
}

export interface LoadMissing {
  readonly id: number;
  /** Building type as the layout recorded it. */
  readonly t: number;
  /** Yard units, snapped, as the layout recorded them. */
  readonly x: number;
  readonly y: number;
}

export interface LoadResult {
  /** Before-and-after positions, so a load is one entry on the undo stack. */
  readonly entries: MoveEntry[];
  /** Buildings on the plot that the layout keeps in the drawer: lifted first. */
  readonly lifts: StoreEntry[];
  /** Buildings in the drawer that the layout puts on the plot: put down last. */
  readonly places: StoreEntry[];
  /** Saved nodes that could not go to their saved spot: left where they stood, or in the drawer. */
  readonly didNotFit: LoadMiss[];
  /** Buildings the layout does not name that stood on its spots: now in the drawer. */
  readonly cleared: LoadMiss[];
  /** Saved nodes this yard has no building for, with where they stood. */
  readonly missing: LoadMissing[];
  /** The expansion level the layout was designed for. */
  readonly expansion: number;
}

/**
 * Works out where a saved layout would put each building.
 *
 * Nothing is written: the caller pushes the returned entries through the
 * command stack, which is what makes a load undoable like any other edit.
 *
 * ## Clear first (owner, 6 Dec 2026)
 *
 * The scratch grid is filled in this order, each step checked against what is
 * already in it, so no two buildings ever share a cell:
 *
 * 1. What cannot move (the Trojan Horse), where it stands.
 * 2. Every saved node at its saved spot, first named first. One whose spot is
 *    off the plot or already taken waits for step 4.
 * 3. Every building the layout does not name, where it stands, unless a saved
 *    node now holds its cells: then it goes in the drawer
 *    ({@link LoadResult.cleared}).
 * 4. The saved nodes from step 2 that did not fit: where they stand if those
 *    cells are still free, else in the drawer ({@link LoadResult.didNotFit}).
 *
 * Before 6 Dec 2026 step 3 came first and step 4 never checked its cells, so
 * a building built after the save blocked its saved spot and a blocked one
 * stayed on top of whatever had just moved there.
 *
 * ## The drawer
 *
 * A building the layout keeps in the drawer is lifted ({@link LoadResult.lifts})
 * and is no obstacle; so is one the load sends there. A saved node whose
 * building is in the drawer now is put down ({@link LoadResult.places}) where
 * it fits and stays in the drawer where it does not. The caller applies lifts,
 * then moves, then places, so each lands on cells the step before has
 * cleared. A stored entry whose building the yard no longer has is dropped
 * quietly: it stood nowhere, so there is no spot to report.
 *
 * ## Old planned upgrades
 *
 * A layout saved before 2026-11-03 may carry a `plan` (a planned upgrade) on
 * its nodes. The planner no longer plans upgrades, so it is not read.
 */
export const planLoad = (plan: Plan, layout: Layout): LoadResult => {
  const named = new Set<number>();
  for (const node of layout.nodes) {
    if (plan.get(node.id)) named.add(node.id);
  }
  const lifts: StoreEntry[] = [];
  for (const saved of layout.stored ?? []) {
    const node = plan.get(saved.id);
    if (!node || node.fixed) continue;
    named.add(node.id);
    if (!node.stored) lifts.push({ id: node.id, x: node.x, y: node.y, store: true });
  }

  // 1. What cannot move.
  const grid = new Occupancy();
  for (const node of plan.all()) {
    if (node.fixed) grid.stamp(node);
  }

  const entries: MoveEntry[] = [];
  const places: StoreEntry[] = [];
  const didNotFit: LoadMiss[] = [];
  const cleared: LoadMiss[] = [];
  const missing: LoadMissing[] = [];
  const waiting: { node: PlanNode; reason: MissReason }[] = [];
  const seen = new Set<number>();

  // 2. The saved spots.
  for (const saved of layout.nodes) {
    const node = plan.get(saved.id);
    const x = snap(Number(saved.x) || 0);
    const y = snap(Number(saved.y) || 0);

    if (!node || node.fixed) {
      missing.push({ id: saved.id, t: saved.t, x, y });
      continue;
    }
    // A layout naming one building twice gets its first spot.
    if (seen.has(node.id)) continue;
    seen.add(node.id);

    if (!inBounds(node, x, y, plan.plot)) {
      waiting.push({ node, reason: MissReason.BOUNDS });
      continue;
    }
    if (grid.blockedBy(node, x, y) !== null) {
      waiting.push({ node, reason: MissReason.BLOCKED });
      continue;
    }

    grid.stamp(node, x, y);
    if (node.stored) {
      places.push({ id: node.id, x, y, store: false });
    } else if (node.x !== x || node.y !== y) {
      entries.push({ id: node.id, fromX: node.x, fromY: node.y, toX: x, toY: y });
    }
  }

  // 3. What the layout does not name: stays unless it stands on a saved spot.
  for (const node of plan.all()) {
    if (node.fixed || named.has(node.id)) continue;
    if (grid.blockedBy(node, node.x, node.y) === null) {
      grid.stamp(node);
      continue;
    }
    lifts.push({ id: node.id, x: node.x, y: node.y, store: true });
    cleared.push({ id: node.id, type: node.type, reason: MissReason.NEW, stored: true });
  }

  // 4. Saved nodes that did not fit: where they stand if that is free, else the drawer.
  for (const { node, reason } of waiting) {
    if (!node.stored && grid.blockedBy(node, node.x, node.y) === null) {
      grid.stamp(node);
      didNotFit.push({ id: node.id, type: node.type, reason, stored: false });
      continue;
    }
    if (!node.stored) lifts.push({ id: node.id, x: node.x, y: node.y, store: true });
    didNotFit.push({ id: node.id, type: node.type, reason, stored: true });
  }

  return {
    entries,
    lifts,
    places,
    didNotFit,
    cleared,
    missing,
    expansion: layout.expansion,
  };
};

/**
 * A slot's line in the layouts list: how many buildings it places, how many it
 * keeps in the drawer when there are any, the plot it was drawn for and when.
 */
export const layoutMeta = (layout: Layout): string => {
  const stored = layout.stored?.length ?? 0;
  return [
    `${layout.nodes.length} buildings`,
    ...(stored > 0 ? [`${stored} in storage`] : []),
    `expansion ${layout.expansion}`,
    layoutDate(layout.updatedAt),
  ].join(" · ");
};

/**
 * A layout's `updatedAt` as a short local date.
 *
 * The field is typed as a number or a string because the server has not settled
 * which it sends; seconds, milliseconds and an ISO string all land here.
 */
export const layoutDate = (updatedAt: number | string): string => {
  const date =
    typeof updatedAt === "number"
      ? new Date(updatedAt < 1e11 ? updatedAt * 1000 : updatedAt)
      : new Date(updatedAt);
  if (Number.isNaN(date.getTime())) return "unknown";
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
};
