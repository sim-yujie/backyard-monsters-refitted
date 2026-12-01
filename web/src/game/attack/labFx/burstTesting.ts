import type { Point } from "@/game/yard/YardGrid";
import type { AbilityBitSpec } from "../abilityBits";
import type { LabFxBuilding, LabFxContext, LabFxCreep, LabFxDrawn, LabFxSheet } from "./kit";

/**
 * A battle screen stand-in for the instant abilities' tests (batch 3): it
 * keeps what an effect throws and records, and holds the creeps and buildings
 * the test puts on it. Test-only.
 */
export interface FakeScreen {
  readonly context: LabFxContext;
  readonly upright: { tick: number; spec: AbilityBitSpec }[];
  readonly flat: { tick: number; spec: AbilityBitSpec }[];
  readonly drawn: LabFxDrawn[];
  readonly flashes: { creeps: number[]; buildings: number[] };
  readonly creeps: Map<number, LabFxCreep>;
  readonly buildings: Map<number, LabFxBuilding & { standing: boolean }>;
}

export const fakeCreep = (id: number, monsterId: string, rank: number, at: Point, extra: Partial<LabFxCreep> = {}): LabFxCreep => ({
  id,
  monsterId,
  rank,
  friendly: false,
  swingGap: 32,
  at,
  snapshot: null,
  ...extra,
});

export const fakeScreen = (
  sheet: LabFxSheet,
  options: { classic?: boolean; low?: boolean; flashes?: boolean; zoom?: number } = {},
): FakeScreen => {
  const upright: FakeScreen["upright"] = [];
  const flat: FakeScreen["flat"] = [];
  const drawn: LabFxDrawn[] = [];
  const flashes = { creeps: [] as number[], buildings: [] as number[] };
  const creeps = new Map<number, LabFxCreep>();
  const buildings = new Map<number, LabFxBuilding & { standing: boolean }>();
  const context: LabFxContext = {
    take: "b",
    classic: options.classic ?? false,
    low: options.low ?? false,
    flashes: options.flashes ?? !(options.classic ?? false),
    sheet,
    host: {
      creepAt: (id) => creeps.get(id)?.at ?? null,
      creep: (id) => creeps.get(id) ?? null,
      creeps: () => creeps.values(),
      ground: (ix, iy) => ({ x: ix - iy, y: (ix + iy) / 2 }),
      buildingsNear: (at, reach, skip) =>
        [...buildings.values()]
          .filter((one) => one.id !== skip && one.standing && Math.hypot(one.at.x - at.x, one.at.y - at.y) < reach)
          .sort((one, other) => Math.hypot(one.at.x - at.x, one.at.y - at.y) - Math.hypot(other.at.x - at.x, other.at.y - at.y)),
      building: (id) => buildings.get(id) ?? null,
      flashBuilding: () => {},
      battle: () => null,
      zoom: () => options.zoom ?? 1,
    },
    emit: (tick, spec) => {
      upright.push({ tick, spec });
      return true;
    },
    emitFlat: (tick, spec) => {
      flat.push({ tick, spec });
      return true;
    },
    splashHurts: () => ({ hurts: [], building: -1 }),
    flashCreep: (id) => {
      if (options.flashes ?? !(options.classic ?? false)) flashes.creeps.push(id);
    },
    flashBuilding: (id) => {
      if (options.flashes ?? !(options.classic ?? false)) flashes.buildings.push(id);
    },
    record: (entry) => drawn.push(entry),
  };
  return { context, upright, flat, drawn, flashes, creeps, buildings };
};
