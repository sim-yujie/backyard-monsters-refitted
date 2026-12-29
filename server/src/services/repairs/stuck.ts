import { COUNTDOWN_SLACK_SECONDS } from "../../config/RepairConfig.js";
import { costOf, fortifyStepsOf, maxLevel } from "../../game-data/buildingCosts.js";
import { labStep, monsterEntry, trainingStep } from "../../game-data/monsterCatalogue.js";
import { maxHp } from "../../game-rules/combat/stats.js";
import type { BuildingData, BuildingDataMap, BuildingHealthData } from "../../types/BuildingData.js";
import type { JsonObject } from "../../types/JsonObject.js";
import { BaseType } from "../../enums/Base.js";
import { clearedUpg, trainingEndsAt, trainingLevel } from "../yard/academy.js";
import {
  MAP_ROOM_TYPE,
  countdownsOf,
  finishBuildingJob,
  isDamaged,
  withCountdown,
  withoutCountdown,
  type BuildingCountdown,
} from "../yard/buildingJobs.js";
import type { BuildingJob } from "../yard/catchUpBuildings.js";
import { LAB_TYPE, labResearch } from "../yard/lab.js";
import { inRealm, monsterRealmOf, runningUnlock } from "../yard/locker.js";
import { damageOf, healed, healthLevelOf, wholeReading } from "../yard/repair.js";
import { prefabSeconds } from "../yard/starterKit.js";
import { busyWorkers, holdsWorker } from "../yardplanner/workers.js";
import { yardKindOf } from "../yardplanner/costs.js";

/**
 * What is stuck in a yard that has been caught up to now, and how to put it
 * right (docs/design/new-dashboard.md "Stuck"). Pure.
 *
 * Only what the yard itself proves is wrong. A job whose time is simply still
 * running is never here, and neither is one waiting for a damaged building:
 * the player presses Repair. The kinds:
 *
 * - `damageMark`: the building carries a damage mark that Repair cannot clear,
 *   because the health in it cannot be read. Its job never moves, and it can
 *   be neither repaired nor upgraded.
 * - `noHealth`: the same, on a building that has no health in the game, while a
 *   job waits on it.
 * - `noStep`: an upgrade or fortify to a level that does not exist. A worker is
 *   busy with nothing.
 * - `tooLong`: more time left than the whole job takes.
 */

export type StuckKind = "damageMark" | "noHealth" | "noStep" | "tooLong";
/** `restart`: the job goes on (or starts again) at its normal time. `free`: the job goes away. `finish`: it is done now. */
export type StuckFix = "restart" | "free" | "finish";

export interface StuckProblem {
  /** Names the thing and what is wrong with it: `building:12:tooLong`. */
  readonly id: string;
  readonly kind: StuckKind;
  /** "Sniper Tower, level 4". */
  readonly what: string;
  /** What is wrong, one plain sentence. */
  readonly why: string;
  /** What it was doing: "Upgrade to level 5", or null for no job. */
  readonly job: string | null;
  readonly fixes: readonly StuckFix[];
}

export interface StuckYard {
  type?: string;
  buildingdata?: BuildingDataMap | null;
  buildinghealthdata?: BuildingHealthData | null;
  lockerdata?: JsonObject | null;
  academy?: JsonObject | null;
}

/** "2d 4h", "35m", "under a minute". */
export const spanWords = (seconds: number): string => {
  const parts = [
    [Math.floor(seconds / 86_400), "d"],
    [Math.floor(seconds / 3600) % 24, "h"],
    [Math.floor(seconds / 60) % 60, "m"],
  ] as const;
  const first = parts.findIndex(([amount]) => amount > 0);
  if (first < 0) return "under a minute";
  return parts
    .slice(first, first + 2)
    .filter(([amount]) => amount > 0)
    .map(([amount, unit]) => `${amount.toLocaleString("en-US")}${unit}`)
    .join(" ");
};

interface Job {
  readonly run: BuildingCountdown;
  /** The step's whole time, or null when the game has no such step or it cannot be told. */
  readonly full: number | null;
  /** The step does not exist, for certain: the building is known and the level is past its last. */
  readonly missing: boolean;
  readonly words: string;
}

const jobOn = (building: BuildingData, kind: ReturnType<typeof yardKindOf>): Job | null => {
  const [run] = countdownsOf(building);
  if (!run) return null;
  const type = Number(building.t);
  const known = costOf(type, kind) !== undefined;
  const level = Math.max(1, Math.floor(Number(building.l)) || 1);
  if (run.kind === "build") {
    const prefab = Math.floor(Number(building["prefab"])) || 0;
    const full = prefab > 0 ? prefabSeconds(type, prefab) : (costOf(type, kind)?.costs[0]?.[4] ?? 0);
    return { run, full: full > 0 ? full : null, missing: false, words: "Being built" };
  }
  if (run.kind === "upgrade") {
    const step = costOf(type, kind)?.costs[level];
    return { run, full: step?.[4] ?? null, missing: known && level >= maxLevel(type, kind), words: `Upgrade to level ${level + 1}` };
  }
  const fort = Math.max(0, Math.floor(Number(building.fort)) || 0);
  const steps = fortifyStepsOf(type, kind);
  return { run, full: steps[fort]?.[4] ?? null, missing: known && fort >= steps.length, words: `Fortify to level ${fort + 1}` };
};

const buildingName = (type: number, kind: ReturnType<typeof yardKindOf>): string => costOf(type, kind)?.name ?? `Building type ${type}`;
const tooLong = (left: number, full: number): boolean => left > full + COUNTDOWN_SLACK_SECONDS;
const longWords = (left: number, full: number): string => `It shows ${spanWords(left)} left, but the whole job takes ${full > 0 ? spanWords(full) : "no time"}.`;

const buildingProblem = (yard: StuckYard, key: string, building: BuildingData): StuckProblem | null => {
  const kind = yardKindOf(yard);
  const type = Number(building.t);
  const job = jobOn(building, kind);
  const what = `${buildingName(type, kind)}, level ${healthLevelOf(building)}`;
  const problem = (which: StuckKind, why: string, fixes: readonly StuckFix[]): StuckProblem => ({
    id: `building:${key}:${which}`,
    kind: which,
    what,
    why,
    job: job?.words ?? null,
    fixes,
  });
  // The Map Room's last step joins a world as it lands (`mapRoom.ts`), so it is never finished from here.
  const finish: StuckFix[] = job && job.full !== null && !tooLong(job.run.left, job.full) && type !== MAP_ROOM_TYPE ? ["finish"] : [];

  if (isDamaged(building, yard.buildinghealthdata) && damageOf(yard, key, building) === null && !wholeReading(yard, key, building)) {
    const waits = job ? " Its job waits and never moves." : " It cannot be repaired or upgraded.";
    if (maxHp(type, healthLevelOf(building), kind) > 0) return problem("damageMark", `It is marked as damaged, but the mark cannot be read, so Repair does nothing.${waits}`, ["restart", ...finish]);
    if (job) return problem("noHealth", `It is marked as damaged, but this building has no health in the game, so Repair does nothing.${waits}`, ["restart", ...finish]);
    return null;
  }
  if (!job) return null;
  if (job.missing) return problem("noStep", "This level does not exist. A worker is busy with nothing.", ["free"]);
  if (job.full !== null && tooLong(job.run.left, job.full)) return problem("tooLong", longWords(job.run.left, job.full), ["restart"]);
  return null;
};

/** The unlock, trainings and research of a main or Inferno yard; an outpost has none of its own. */
const monsterProblems = (yard: StuckYard, now: number): StuckProblem[] => {
  if (yard.type === BaseType.OUTPOST) return [];
  const found: StuckProblem[] = [];
  const name = (id: string): string => monsterEntry(id)?.name ?? id;
  const realm = monsterRealmOf(yard);

  const unlock = runningUnlock(yard.lockerdata, realm);
  const full = unlock ? monsterEntry(unlock.monster)?.time : undefined;
  if (unlock && full !== undefined) {
    const end = unlock.entry.e as unknown;
    const left = end === null || end === "" ? Number.NaN : Number(end) - now;
    const why = Number.isNaN(left) ? "Its end time cannot be read, so it never finishes and no other monster can be unlocked." : tooLong(left, full) ? longWords(left, full) : null;
    if (why) found.push({ id: `unlock:${unlock.monster}:tooLong`, kind: "tooLong", what: `Monster Locker: ${name(unlock.monster)}`, why, job: "Unlocking", fixes: ["restart"] });
  }

  for (const monster of Object.keys(yard.academy ?? {})) {
    const end = inRealm(monster, realm) ? trainingEndsAt(yard.academy, monster) : null;
    if (end === null || !monsterEntry(monster)) continue;
    const level = trainingLevel(yard.academy, monster);
    const step = trainingStep(monster, level);
    const what = `Monster Academy: ${name(monster)}, level ${level}`;
    const job = `Training to level ${level + 1}`;
    if (!step) found.push({ id: `training:${monster}:noStep`, kind: "noStep", what, why: "This level does not exist. The academy is busy with nothing.", job, fixes: ["free"] });
    else if (tooLong(end - now, step[1])) found.push({ id: `training:${monster}:tooLong`, kind: "tooLong", what, why: longWords(end - now, step[1]), job, fixes: ["restart"] });
  }

  for (const [key, building] of Object.entries(yard.buildingdata ?? {})) {
    if (Number(building?.t) !== LAB_TYPE) continue;
    const research = labResearch(building);
    const step = research && labStep(research.monster, research.rank);
    if (!research || !step || !tooLong(research.endsAt - now, step[1])) continue;
    found.push({
      id: `research:${key}:tooLong`,
      kind: "tooLong",
      what: `Monster Lab: ${name(research.monster)}`,
      why: longWords(research.endsAt - now, step[1]),
      job: `Research to rank ${research.rank}`,
      fixes: ["restart"],
    });
  }
  return found;
};

/** Everything stuck in a caught-up yard, buildings first. */
export const findStuck = (yard: StuckYard, now: number): StuckProblem[] => [
  ...Object.entries(yard.buildingdata ?? {}).flatMap(([key, building]) => {
    const problem = building && typeof building === "object" ? buildingProblem(yard, key, building) : null;
    return problem ? [problem] : [];
  }),
  ...monsterProblems(yard, now),
];

export interface RepairChange {
  readonly label: string;
  readonly before: string;
  readonly after: string;
}

export interface StuckPlan {
  readonly problem: StuckProblem;
  readonly slices: { buildingdata?: BuildingDataMap; buildinghealthdata?: BuildingHealthData; lockerdata?: JsonObject; academy?: JsonObject };
  readonly changes: readonly RepairChange[];
  /** The job `finish` completed, with its points. */
  readonly finished: BuildingJob | null;
}

/**
 * What `fix` does to problem `id`, or null when the yard no longer has that
 * problem or it has no such fix.
 */
export const planStuck = (yard: StuckYard, id: string, fix: StuckFix, now: number): StuckPlan | null => {
  const problem = findStuck(yard, now).find((one) => one.id === id);
  if (!problem?.fixes.includes(fix)) return null;
  const [part, name] = id.split(":") as [string, string];
  const seconds = (raw: number | undefined): number => Math.max(1, Math.floor(raw ?? 0));

  if (part === "unlock") {
    const full = seconds(monsterEntry(name)?.time);
    return {
      problem,
      slices: { lockerdata: { ...yard.lockerdata, [name]: { t: 1, s: now, e: now + full } } },
      changes: [{ label: "Time left", before: "Stuck", after: `${spanWords(full)}, the normal time` }],
      finished: null,
    };
  }
  if (part === "training") {
    const entry = yard.academy![name] as JsonObject;
    if (fix === "free") {
      const { time: _time, duration: _duration, ...rest } = entry;
      const buildingdata = clearedUpg(yard.buildingdata, name);
      return {
        problem,
        slices: { academy: { ...yard.academy, [name]: rest }, ...(buildingdata && { buildingdata }) },
        changes: [{ label: "Academy", before: "Busy", after: "Free" }],
        finished: null,
      };
    }
    const full = seconds(trainingStep(name, trainingLevel(yard.academy, name))?.[1]);
    return {
      problem,
      slices: { academy: { ...yard.academy, [name]: { ...entry, time: now + full, duration: full } } },
      changes: [{ label: "Time left", before: "Stuck", after: `${spanWords(full)}, the normal time` }],
      finished: null,
    };
  }

  const building = yard.buildingdata![name]!;
  const put = (next: BuildingData): BuildingDataMap => ({ ...yard.buildingdata, [name]: next });
  if (part === "research") {
    const research = labResearch(building)!;
    const full = seconds(labStep(research.monster, research.rank)?.[1]);
    return {
      problem,
      slices: { buildingdata: put({ ...building, upt: now + full, upd: full } as BuildingData) },
      changes: [{ label: "Time left", before: "Stuck", after: `${spanWords(full)}, the normal time` }],
      finished: null,
    };
  }

  const kind = yardKindOf(yard);
  const job = jobOn(building, kind);
  const workers = (next: BuildingDataMap): RepairChange[] => {
    const [before, after] = [busyWorkers(yard.buildingdata), busyWorkers(next)];
    return before === after ? [] : [{ label: "Busy workers", before: String(before), after: String(after) }];
  };
  const marked = problem.kind === "damageMark" || problem.kind === "noHealth";
  const changes: RepairChange[] = [];
  const slices: { buildingdata?: BuildingDataMap; buildinghealthdata?: BuildingHealthData } = {};
  let next = building;
  let finished: BuildingJob | null = null;
  if (marked) {
    next = healed(next);
    const health = { ...yard.buildinghealthdata };
    delete health[name];
    delete health[String(building.id ?? name)];
    slices.buildinghealthdata = health;
    changes.push({ label: "Damage mark", before: "Cannot be read", after: "Gone, at full health" });
  }
  if (fix === "finish" && job) {
    const done = finishBuildingJob({ ...next, id: building.id ?? Number(name) }, job.run.field, now, kind);
    next = done.building;
    finished = done.job;
    changes.push({ label: job.words, before: `Stuck, ${spanWords(job.run.left)} left`, after: "Finished" });
  } else if (fix === "free" && job) {
    next = withoutCountdown(next, job.run.field);
    changes.push({ label: job.words, before: "Running", after: "Gone. The level stays the same" });
  } else if (job && problem.kind === "tooLong") {
    const full = seconds(job.full ?? 0);
    next = withCountdown(next, job.run.field, full);
    changes.push({ label: job.words, before: `${spanWords(job.run.left)} left`, after: `${spanWords(full)} left, the normal time` });
  } else if (job) {
    changes.push({ label: job.words, before: "Stopped", after: `Goes on, ${spanWords(job.run.left)} left` });
  }
  slices.buildingdata = put(next);
  changes.push(...workers(slices.buildingdata));
  return { problem, slices, changes, finished };
};

export interface JobsNow {
  /** Jobs whose time is running normally. */
  readonly running: number;
  /** Jobs waiting for the player to press Repair. */
  readonly waiting: number;
  /** Workers on a job. */
  readonly busy: number;
}

/** The yard's ordinary jobs, to say why nothing here can finish them. */
export const jobsNow = (yard: StuckYard): JobsNow => {
  let [running, waiting, busy] = [0, 0, 0];
  for (const building of Object.values(yard.buildingdata ?? {})) {
    if (!building || typeof building !== "object") continue;
    if (holdsWorker(building)) busy++;
    if (countdownsOf(building).length === 0) continue;
    if (isDamaged(building, yard.buildinghealthdata)) waiting++;
    else running++;
  }
  return { running, waiting, busy };
};

