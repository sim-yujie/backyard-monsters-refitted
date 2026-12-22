import type { BaseLoadResponse } from "@/api/types";
import { HATCHERY_TYPE, hatchMonsters, housingFits, readHatchYard } from "@/game/monsters/hatchPlan";
import { labAbilitiesOf, labRealmOf, labSlot, researchGate, type LabContext } from "@/game/monsters/lab";
import { LOCKER_TYPE, lockerRows, runningUnlock, startGate, upgradingLocker } from "@/game/monsters/lockerModel";
import { monsterRealmOf } from "@/game/monsters/realm";
import { academySlots, trainRows, type TrainingContext } from "@/game/monsters/training";
import { overCap } from "./storage";
import type { YardBuilding } from "./yardModel";

/**
 * Which of the player's own monster buildings are idle: nothing is being made
 * in them, although they could start something now. The login tip suggests one
 * (`game/loginPrompt/loginTips.ts`).
 *
 * - Hatchery: empty, with nothing queued for it, and at least one unlocked
 *   monster still fits in housing. Not with housing full, nor while it holds
 *   a finished monster: there is nothing to do in it then.
 * - Monster Locker: no unlock running, and a monster its level can unlock.
 * - Monster Academy: no training in this one, and a monster it can train.
 * - Monster Lab: no research running, and a power-up it can research.
 *
 * Being short of putty or goo leaves it idle (saving up for the job is still
 * worth a word); a price no silo here can ever hold does not. A building
 * being built, upgraded, fortified or repaired, or damaged, is never idle.
 * The Juicer has no job that runs, so it has nothing to be idle from.
 */

export type IdleJob = "hatch" | "unlock" | "train" | "research";

/** Building id to the job it could be doing. */
export type IdleBuildings = ReadonlyMap<number, IdleJob>;

export const NO_IDLE: IdleBuildings = new Map();

/** What the rule reads: the yard store, or anything shaped like it. */
export type IdleContext = Omit<TrainingContext, "save"> & Pick<LabContext, "kind"> & { readonly save: BaseLoadResponse };

/** Built, whole and with no countdown or repair of its own. */
const free = (building: YardBuilding, save: BaseLoadResponse): boolean =>
  building.level >= 1 &&
  building.countdown === null &&
  building.hp === null &&
  !building.raw.rE &&
  !(save.buildinghealthdata && String(building.id) in save.buildinghealthdata);

/** Whether a gate leaves the job open: none, or only a price the stores can still grow to. */
const startable = (gate: { readonly reason: string; readonly overCap?: true } | null): boolean =>
  gate === null || (gate.reason === "shortfall" && !gate.overCap);

const idleHatcheries = (context: IdleContext): number[] => {
  const { save } = context;
  const yard = readHatchYard(save, context.now());
  // Once there is a Control Centre only its queue feeds the hatcheries: broken, or with monsters still to hand out, none is idle.
  if (yard.hcc && (!yard.hcc.works || yard.shared.length > 0)) return [];
  const empty = yard.hatcheries.filter((one) => one.state === "idle" && one.queue.length === 0);
  if (empty.length === 0) return [];
  const fits = hatchMonsters(save, monsterRealmOf(context.yard.kind), yard.hcc !== null).some(
    (row) => row.state.kind === "ready" && housingFits(yard, row.monster.id) > 0,
  );
  return fits ? empty.map((one) => one.id) : [];
};

const idleLockers = (context: IdleContext): number[] => {
  const lockers = context.yard.buildings.filter((one) => one.type === LOCKER_TYPE);
  if (lockers.length === 0 || runningUnlock(context) || upgradingLocker(context) !== null) return [];
  const open = lockerRows(context).some(
    (row) => row.state.kind === "available" && startable(startGate(row.monster, context)),
  );
  return open ? lockers.map((one) => one.id) : [];
};

const idleAcademies = (context: IdleContext): number[] => {
  const idle = academySlots(context).filter((slot) => slot.state.kind === "idle");
  if (idle.length === 0) return [];
  // The lowest level still to train at a price the silos can hold: an academy trains up to its own level.
  const lowest = trainRows(context).reduce(
    (low, row) =>
      row.step && !row.training && !overCap(row.step[0], context.caps?.r3) ? Math.min(low, row.level) : low,
    Number.POSITIVE_INFINITY,
  );
  return idle.filter((slot) => slot.level >= lowest).map((slot) => slot.id);
};

const idleLab = (context: IdleContext): number[] => {
  const lab = labSlot(context);
  if (lab?.state.kind !== "idle") return [];
  const open = labAbilitiesOf(labRealmOf(context)).some((ability) => startable(researchGate(ability, context)));
  return open ? [lab.id] : [];
};

/** Every idle monster building of the player's own yard; none on anybody else's. */
export const idleBuildings = (context: IdleContext): IdleBuildings => {
  if (context.yard.foreign) return NO_IDLE;
  const byId = new Map(context.yard.buildings.map((one) => [one.id, one]));
  const idle = new Map<number, IdleJob>();
  const add = (ids: readonly number[], job: IdleJob): void => {
    for (const id of ids) {
      const building = byId.get(id);
      if (building && free(building, context.save)) idle.set(id, job);
    }
  };
  if (context.yard.buildings.some((one) => one.type === HATCHERY_TYPE)) add(idleHatcheries(context), "hatch");
  add(idleLockers(context), "unlock");
  add(idleAcademies(context), "train");
  add(idleLab(context), "research");
  return idle;
};
