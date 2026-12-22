import { getSession } from "@/api/auth";
import { ApiError } from "@/api/http";
import { LAYOUT_VERSION, type BuildingDataMap, type BuildingHealthData, type Layout, type Resources } from "@/api/types";
import { normaliseLayoutName } from "@/api/yardplanner";
import { YardPlanner, type YardPlannerOptions } from "@/app/scenes/YardPlanner";
import type { LayoutSlotStorage } from "@/app/scenes/YardPlannerLayouts";
import { browserStorage, draftKey } from "@/game/yard/planner/draft";

const SLOT_COUNT = 10;
const MAX_BUILDINGS = 1200;

type Position = { id: number; x: number; y: number };

export interface DominionPlannerOptions extends Pick<YardPlannerOptions,
  "yard" | "renderer" | "camera" | "canvas" | "overlay" | "notices" | "readOnlyToolbar" |
  "onApplied" | "onView" | "onInset" | "onExit" | "onPlanChanged" | "onHint"> {
  /** Event yard, for example "practice.home", "season-1900000000.home" or "season-1900000000.post-133". */
  scope: string;
  apply(positions: Position[]): Promise<{
    buildingdata: BuildingDataMap;
    buildinghealthdata?: BuildingHealthData;
    resources?: Resources;
  }>;
}

function readLayout(raw: string | null, slot: number): Layout | undefined {
  if (!raw) return;
  try {
    const layout = JSON.parse(raw) as Layout | null;
    if (!layout || layout.slot !== slot || layout.version !== LAYOUT_VERSION ||
      typeof layout.name !== "string" || !Number.isSafeInteger(layout.expansion) ||
      typeof layout.updatedAt !== "number" || !Array.isArray(layout.nodes) ||
      layout.nodes.length > MAX_BUILDINGS || !layout.nodes.every(node =>
        node && [node.id, node.t, node.x, node.y].every(Number.isSafeInteger))) return;
    if (layout.stored && (!Array.isArray(layout.stored) || layout.stored.length > MAX_BUILDINGS ||
      !layout.stored.every(node => node && [node.id, node.t].every(Number.isSafeInteger)))) return;
    return layout;
  } catch {
    return;
  }
}

/** Named slots are private to this account and event yard on this browser. */
function layoutSlots(account: number, scope: string): LayoutSlotStorage {
  const key = (slot: number) => `bymr.dominion.layout.${account}.${scope}.${slot}`;
  const storage = browserStorage();
  const unavailable = () => new Error("This browser is unable to save event layouts.");
  return {
    async list() {
      const layouts: Layout[] = [];
      for (let slot = 0; slot < SLOT_COUNT; slot++) {
        const layout = readLayout(storage?.getItem(key(slot)) ?? null, slot);
        if (layout) layouts.push(layout);
      }
      return { error: 0, slots: SLOT_COUNT, layouts };
    },
    async save(slot, name, payload) {
      if (!storage) throw unavailable();
      const layout: Layout = {
        name: normaliseLayoutName(name) || `Slot ${slot + 1}`,
        slot,
        version: payload.version,
        expansion: payload.expansion,
        nodes: payload.nodes,
        updatedAt: Math.floor(Date.now() / 1000),
        ...(payload.stored && { stored: payload.stored }),
      };
      try {
        storage.setItem(key(slot), JSON.stringify(layout));
      } catch {
        throw unavailable();
      }
      return layout;
    },
    async remove(slot) {
      if (!storage) throw unavailable();
      storage.removeItem(key(slot));
    },
  };
}

export function openDominionPlanner({ scope, apply, ...options }: DominionPlannerOptions): YardPlanner {
  const user = getSession();
  if (!user) throw new Error("Sign in to open the event layout planner.");
  const starts = new Map(options.yard.buildings.map(building => [building.id, building]));
  return new YardPlanner({
    ...options,
    onYardChanged: () => undefined,
    draftKey: draftKey(user.userId, `dominion.${scope}`),
    positionEdits: {
      storage: layoutSlots(user.userId, scope),
      async apply(payload) {
        if (payload.stored?.length || payload.fromStorage?.length) {
          throw new ApiError("Place every building before applying your layout.", { status: 409 });
        }
        const positions = payload.nodes.map(({ id, x, y }) => ({ id, x, y }));
        const changed = positions.filter(({ id, x, y }) => {
          const start = starts.get(id);
          return start?.x !== x || start.y !== y;
        }).length;
        return { error: 0, moved: changed, ...await apply(positions) };
      },
    },
  });
}
