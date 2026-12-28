import type { Save } from "../../../database/models/save.model.js";
import type { BuildingData, BuildingDataMap, BuildingHealthData } from "../../../types/BuildingData.js";
import { getCurrentDateTime } from "../../../utils/getCurrentDateTime.js";
import { maskYardForViewer } from "../../base/viewMask.js";
import { withoutStaleGift } from "../../raids/giftFlag.js";
import { heldUntil, visitedRow, yardNow, type TimedRow } from "../yardNow.js";

/**
 * A yard as every visitor sees it at one moment, in the parts that change
 * while they look: what stands, what is busy and how hurt it is
 * (`docs/design/yard-clock.md` §9). One shape for the load of a visit and for
 * what is pushed to a visit under way (`chat/yardGateway.ts`), so the two can
 * be compared.
 */

/** The columns {@link visitorYard} reads. */
export const VISITOR_YARD_FIELDS = [
  "basesaveid",
  "type",
  "savetime",
  "createtime",
  "attackid",
  "attacks",
  "aiattacks",
  "buildingdata",
  "buildinghealthdata",
  "yardclock",
] as const;

type VisitedSave = TimedRow & Pick<Save, "type"> & { aiattacks?: Save["aiattacks"] };

/** The buildings by their key, and the health readings by building id, both masked. */
export interface VisitorYard {
  buildings: BuildingDataMap;
  health: BuildingHealthData;
}

/** What a visitor is sent of `save`'s buildings and health now. */
export const visitorYard = (save: VisitedSave, now: number = getCurrentDateTime()): VisitorYard => {
  const buildingdata = withoutStaleGift(save.buildingdata, save.aiattacks, now) ?? {};
  const seen = visitedRow({ ...save, buildingdata }, now) as Partial<Save>;
  maskYardForViewer(seen, save, true);
  return { buildings: seen.buildingdata ?? {}, health: seen.buildinghealthdata ?? {} };
};

/** The next second this yard looks different without anyone writing it: a job's end, or the end of the attack that holds it still. */
export const nextLook = (save: VisitedSave, now: number): number | null => heldUntil(save, now) ?? yardNow(save, now).next;

/** One building as sent, with its health reading; null once it is gone. */
export type SeenBuilding = readonly [key: string, building: BuildingData | null, health: number | null];

/** A short mark of each building as it was last sent, by its key: what a visit's changes are found by. */
export type YardMarks = ReadonlyMap<string, string>;

const healthOf = ({ health }: VisitorYard, key: string, building: BuildingData): number | null => health[String(building.id ?? key)] ?? null;

/** What a harvester holds and its cycle, which count on at every read: not a change to tell. */
const steady = ({ st: _st, cP: _cP, rCP: _rCP, ...building }: BuildingData): object => building;

export const marksOf = (yard: VisitorYard): YardMarks =>
  new Map(
    Object.entries(yard.buildings).map(([key, building]) => [
      key,
      Bun.hash(JSON.stringify([steady(building), healthOf(yard, key, building)])).toString(36),
    ])
  );

/** All of a yard's marks in one, for a visit's ticket. */
export const markOf = (marks: YardMarks): string => Bun.hash(JSON.stringify([...marks].sort())).toString(36);

/** The buildings of `yard` that are not as `before` says, and those that are gone. */
export const changesSince = (before: YardMarks, yard: VisitorYard, marks: YardMarks): SeenBuilding[] => [
  ...[...marks]
    .filter(([key, mark]) => before.get(key) !== mark)
    .map(([key]): SeenBuilding => [key, yard.buildings[key]!, healthOf(yard, key, yard.buildings[key]!)]),
  ...[...before.keys()].filter((key) => !marks.has(key)).map((key): SeenBuilding => [key, null, null]),
];
