import type { CreepSnapshot } from "@/game/combat/rules";
import type { Point } from "@/game/yard/YardGrid";
import type { AbilityBitSpec } from "../../abilityBits";
import type { LabFxBuilding, LabFxContext, LabFxCreep, LabFxDrawn } from "../kit";

/**
 * A pretend battle screen for the batch-2 abilities' tests: creeps and
 * buildings the test sets, and every piece the ability throws. Tests only.
 */
export interface FakeCreep {
  monsterId: string;
  rank: number;
  at: Point;
  friendly?: boolean;
  swingGap?: number;
  /** The parts of the engine's snapshot the ability reads. */
  snapshot: Partial<CreepSnapshot> | null;
}

export const fakeContext = (options: { classic?: boolean; low?: boolean; weakenedTowers?: () => number[] } = {}) => {
  const creeps = new Map<number, FakeCreep>();
  const buildings = new Map<number, LabFxBuilding & { standing: boolean }>();
  const emitted: AbilityBitSpec[] = [];
  const flat: AbilityBitSpec[] = [];
  const drawn: LabFxDrawn[] = [];
  const marks: LabFxDrawn[] = [];
  const flashes: number[] = [];
  const view = (id: number, creep: FakeCreep): LabFxCreep => ({
    id,
    monsterId: creep.monsterId,
    rank: creep.rank,
    friendly: creep.friendly ?? false,
    swingGap: creep.swingGap ?? 32,
    at: creep.at,
    snapshot: creep.snapshot as CreepSnapshot | null,
  });
  const context: LabFxContext = {
    take: "b",
    classic: options.classic ?? false,
    low: options.low ?? false,
    flashes: true,
    sheet: { cells: [], columns: 1, reach: {} },
    host: {
      creepAt: (id) => creeps.get(id)?.at ?? null,
      creep: (id) => {
        const creep = creeps.get(id);
        return creep ? view(id, creep) : null;
      },
      creeps: () => [...creeps].map(([id, creep]) => view(id, creep)),
      ground: (ix, iy) => ({ x: ix, y: iy }),
      buildingsNear: () => [],
      building: (id) => buildings.get(id) ?? null,
      flashBuilding: () => {},
      battle: () => ({ weakenedTowers: options.weakenedTowers ?? (() => []) }) as never,
    },
    emit: (_tick, spec) => {
      emitted.push(spec);
      return true;
    },
    emitFlat: (_tick, spec) => {
      emitted.push(spec);
      flat.push(spec);
      return true;
    },
    splashHurts: () => ({ hurts: [], building: -1 }),
    flashCreep: (id) => {
      flashes.push(id);
    },
    flashBuilding: (id) => {
      flashes.push(-id);
    },
    // A first-seen note (no pieces, nothing hit) goes apart from what was drawn.
    record: (entry) => {
      if (entry.pieces === 0 && entry.hits === 0 && entry.strikes === 0) marks.push(entry);
      else drawn.push(entry);
    },
  };
  return { context, creeps, buildings, emitted, flat, drawn, marks, flashes };
};
