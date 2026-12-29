import type { EntityManager } from "@mikro-orm/postgresql";
import { z } from "zod";

import { REPAIR_LIMITS } from "../../config/RepairConfig.js";
import { runYardAction, type YardAnswer, type YardOutcome } from "../../controllers/yard/yardAction.js";
import type { Save } from "../../database/models/save.model.js";
import type { User } from "../../database/models/user.model.js";
import { BaseType } from "../../enums/Base.js";
import { isListed, monsterEntry } from "../../game-data/monsterCatalogue.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { builtEvents } from "../achievements/record.js";
import { REPORT_SUBJECT, TEAM_MESSAGE, TEAM_NOTICE, writeTeamMessage } from "../admin/supportMail.js";
import { housedCounts } from "../monsters/transferRules.js";
import { boardPointsOf } from "../maproom/v2/outpostEarned.js";
import { catchUpOutpostBuildings, type CompletedJob } from "../yard/catchUp.js";
import { catchUpLocker } from "../yard/catchUpLocker.js";
import { catchUpTraining } from "../yard/catchUpTraining.js";
import { capOf, fitCredit } from "../yard/credit.js";
import { highestAcademyLevels, housingCapacity, housingExpansionActive, housingUsedBy } from "../yard/housing.js";
import { yardRefusedErr } from "../yard/yardErrors.js";
import { workerCount } from "../yardplanner/workers.js";
import { yardKindOf, type ResourceAmounts } from "../yardplanner/costs.js";
import { alreadyErr, checkPress, givenToday, recordRepair, repairByRequest, seenOf, type Given, type RepairPreview, type RepairPress, type RepairRecord } from "./record.js";
import { findStuck, jobsNow, planStuck, type JobsNow, type StuckFix, type StuckProblem } from "./stuck.js";

/**
 * Repairs to a yard, from the owner's dashboard (docs/design/new-dashboard.md
 * "Repairs"). Each runs as a yard action (`runYardAction`), exactly like the
 * player's own: the row is locked, the yard is caught up to now, the repair is
 * worked out on that and written with its record in one transaction. The
 * player's game never sends its yard back, only actions, and each of those
 * waits for the same lock and reads the row again. So neither can undo the
 * other, whichever comes first. A yard under attack or in a raid is refused.
 *
 * The preview is the same action, which always refuses at the end: everything
 * is worked out under the lock and nothing is written.
 */

export type YardRepair =
  | { readonly kind: "stuck"; readonly baseid?: string; readonly problem: string; readonly fix: StuckFix }
  | ({ readonly kind: "resources" } & ResourceAmounts)
  | { readonly kind: "monsters"; readonly monsters: Readonly<Record<string, number>> };

export const RESOURCES = [
  ["r1", "Twigs"],
  ["r2", "Pebbles"],
  ["r3", "Putty"],
  ["r4", "Goo"],
] as const;

const num = (value: number): string => Math.floor(value).toLocaleString("en-US");

interface Plan {
  readonly preview: RepairPreview;
  readonly outcome: YardOutcome<null>;
  readonly given?: Given;
}

/** "Outpost at 12, 40", from the main yard's own list. */
export const yardName = (main: Pick<Save, "outposts" | "baseid" | "baseid_inferno">, baseid: string | undefined): string => {
  if (baseid === undefined || baseid === String(main.baseid)) return "Main yard";
  if (baseid === String(main.baseid_inferno)) return "Inferno yard";
  const [x, y] = (main.outposts ?? []).find(([, , id]) => String(id) === baseid) ?? [];
  return x === undefined ? "Outpost" : `Outpost at ${x}, ${y}`;
};

const STUCK_TITLES: Readonly<Record<StuckFix, string>> = {
  restart: "Set a stuck job going",
  free: "Remove a job that cannot end",
  finish: "Finish a stuck job",
};

const planStuckRepair = (save: Save, main: Save, repair: Extract<YardRepair, { kind: "stuck" }>, now: number): Plan => {
  const plan = planStuck(save, repair.problem, repair.fix, now);
  if (!plan) throw yardRefusedErr("notStuck", "This is not stuck any more. Nothing was done.");
  const { problem, finished } = plan;
  return {
    preview: {
      kind: "stuck",
      title: problem.job === null ? "Clear a damage mark" : STUCK_TITLES[repair.fix],
      yard: yardName(main, repair.baseid),
      changes: [{ label: "Where", before: problem.what, after: problem.what }, ...plan.changes],
      same: "Every other job, the resources, the monsters and the Shiny stay the same.",
      warnings: repair.fix === "finish" ? ["This gives the player the rest of the job's time for free."] : [],
      message: `We found something stuck in your yard (${problem.what}) and set it right. Reload the game if you do not see it yet.`,
      seen: seenOf([repair, problem.why, plan.changes]),
    },
    outcome: {
      report: null,
      slices: plan.slices,
      ...(finished && {
        points: finished.detail.points ?? 0,
        boardPoints: boardPointsOf(finished.t, finished.detail.points ?? 0),
        achievementEvents: builtEvents([finished]),
      }),
    },
  };
};

const planResources = async (tx: EntityManager, save: Save, asked: ResourceAmounts, now: number): Promise<Plan> => {
  const today = await givenToday(tx, save.userid, now);
  const wanted = RESOURCES.filter(([key]) => asked[key] > 0);
  for (const [key, name] of wanted) {
    if (asked[key] > REPAIR_LIMITS.resource.once) throw yardRefusedErr("overLimit", `At most ${num(REPAIR_LIMITS.resource.once)} ${name} in one repair.`);
    const left = Math.max(0, REPAIR_LIMITS.resource.day - today[key]);
    if (asked[key] > left) throw yardRefusedErr("overDay", `This player can get ${num(left)} more ${name} today. The limit is ${num(REPAIR_LIMITS.resource.day)} in 24 hours.`);
  }
  const { credited, overflow } = fitCredit(save, asked);
  if (wanted.every(([key]) => credited[key] <= 0)) throw yardRefusedErr("full", "The player's storage is full, so nothing would arrive.");
  const held = (key: string): number => Math.max(0, Number(save.resources?.[key]) || 0);
  const cap = capOf(save);
  // Near a full storage the amount that fits moves with every pebble that comes in: a hundredth of the storage counts as the same.
  const roughly = (key: keyof ResourceAmounts): number | string => (overflow[key] > 0 ? `fits ${Math.round((credited[key] * 100) / Math.max(1, cap))}` : asked[key]);
  const given = Object.fromEntries(wanted.map(([key]) => [key, credited[key]])) as Given;
  return {
    preview: {
      kind: "resources",
      title: "Give back resources",
      yard: "Main yard",
      changes: wanted.map(([key, name]) => ({ label: name, before: num(held(key)), after: `${num(held(key) + credited[key])} (+${num(credited[key])})` })),
      same: "Buildings, jobs, monsters and Shiny stay the same.",
      warnings: wanted.filter(([key]) => overflow[key] > 0).map(([key, name]) => `Storage is full: only ${num(credited[key])} of ${num(asked[key])} ${name} fits. The other ${num(overflow[key])} is not given.`),
      message: `We have given you back what was lost: ${wanted.filter(([key]) => credited[key] > 0).map(([key, name]) => `${num(credited[key])} ${name}`).join(", ")}. Sorry for the trouble!`,
      seen: seenOf(["resources", wanted.map(([key]) => [key, asked[key], roughly(key)])]),
    },
    outcome: { report: null, credit: credited },
    given,
  };
};

const unlocked = (save: Pick<Save, "lockerdata">, id: string): boolean =>
  isListed(id) && Number((save.lockerdata?.[id] as { t?: unknown } | undefined)?.t) === 2;

const planMonsters = async (tx: EntityManager, save: Save, asked: Readonly<Record<string, number>>, now: number): Promise<Plan> => {
  const wanted = Object.entries(asked).filter(([, count]) => count > 0).sort(([a], [b]) => a.localeCompare(b));
  const name = (id: string): string => monsterEntry(id)?.name ?? id;
  const locked = wanted.find(([id]) => !unlocked(save, id));
  if (locked) throw yardRefusedErr("locked", `The player has not unlocked ${name(locked[0])}.`);

  const levels = highestAcademyLevels([save.academy]);
  const housed = housedCounts(save.monsters);
  const space = housingUsedBy(Object.fromEntries(wanted), levels);
  if (space > REPAIR_LIMITS.monsterSpace.once) {
    throw yardRefusedErr("overLimit", `These take ${num(space)} housing space. At most ${num(REPAIR_LIMITS.monsterSpace.once)} in one repair.`);
  }
  const left = Math.max(0, REPAIR_LIMITS.monsterSpace.day - (await givenToday(tx, save.userid, now)).space);
  if (space > left) throw yardRefusedErr("overDay", `These take ${num(space)} housing space. This player can get ${num(left)} more today.`);
  const used = housingUsedBy(housed, levels);
  const free = Math.max(0, housingCapacity(save, housingExpansionActive(save.storedata, now)) - used);
  if (space > free) throw yardRefusedErr("full", `These take ${num(space)} housing space and only ${num(free)} is free. Give fewer, or ask the player to make room.`);

  const next = { ...((save.monsters?.housed as Record<string, unknown> | undefined) ?? {}) };
  for (const [id, count] of wanted) next[id] = (housed[id] ?? 0) + count;
  return {
    preview: {
      kind: "monsters",
      title: "Give back monsters",
      yard: "Main yard",
      changes: [
        ...wanted.map(([id, count]) => ({ label: name(id), before: num(housed[id] ?? 0), after: `${num((housed[id] ?? 0) + count)} (+${num(count)})` })),
        { label: "Housing space used", before: num(used), after: num(used + space) },
      ],
      same: "The hatcheries, the resources and the Shiny stay the same.",
      warnings: [],
      message: `We have given you back what was lost: ${wanted.map(([id, count]) => `${num(count)} ${name(id)}`).join(", ")}. They are in your Housing. Sorry for the trouble!`,
      seen: seenOf(["monsters", wanted, space]),
    },
    outcome: { report: null, slices: { monsters: { ...(save.monsters ?? {}), housed: next } } },
    given: { space },
  };
};

/** Sends the owner's text to the player, into the report's thread when the repair came from their report. */
const tell = async (tx: EntityManager, userid: number, title: string, press: RepairPress, now: number): Promise<void> => {
  if (press.message === null) return;
  const [report] =
    press.reportId === null
      ? []
      : await tx.execute<{ mail_thread_id: number | null }[]>(`SELECT mail_thread_id FROM bym.bug_report WHERE id = ? AND userid = ?`, [press.reportId, userid]);
  const before = report?.mail_thread_id == null ? null : Number(report.mail_thread_id);
  const threadid = await writeTeamMessage(tx, {
    userid,
    threadid: before,
    subject: report ? REPORT_SUBJECT : title,
    text: press.message,
    type: report ? TEAM_MESSAGE : TEAM_NOTICE,
    now,
  });
  if (report && threadid !== before) await tx.execute(`UPDATE bym.bug_report SET mail_thread_id = ? WHERE id = ?`, [threadid, press.reportId]);
};

export interface YardRepairDone {
  readonly record: RepairRecord;
  readonly already: boolean;
  /** The yard action's own answer, for what follows a commit (`yardRoute.ts`); null when already done. */
  readonly answer: YardAnswer | null;
}

const refusalOf = (answer: YardAnswer): ClientSafeError => {
  const { error, ...data } = answer.body;
  return new ClientSafeError({ message: String(error), status: answer.status, data, isClientFriendly: true });
};

const AnyBody = z.object({});

/** Works `repair` out under the lock. With `press` it is done and recorded; without, everything is rolled back. */
const run = async (em: EntityManager, user: User, repair: YardRepair, press: RepairPress | null): Promise<{ preview: RepairPreview | null; record: RepairRecord | null; answer: YardAnswer }> => {
  let preview: RepairPreview | null = null;
  let record: RepairRecord | null = null;
  const answer = await runYardAction(
    em,
    user,
    {
      schema: AnyBody,
      outposts: "allow",
      inferno: "allow",
      run: async ({ save, main, now, em: anyTx }) => {
        const tx = anyTx as EntityManager;
        // A second copy of the press waited for the lock: its first copy is done, whatever the yard looks like now.
        if (press && (await repairByRequest(tx, press.requestId))) throw alreadyErr();
        const plan =
          repair.kind === "stuck"
            ? planStuckRepair(save, main ?? save, repair, now)
            : repair.kind === "resources"
              ? await planResources(tx, save, repair, now)
              : await planMonsters(tx, save, repair.monsters, now);
        preview = plan.preview;
        if (!press) throw yardRefusedErr("preview", "Only a look.");
        await checkPress(tx, press, plan.preview);
        record = await recordRepair(tx, user, plan.preview, press, now, { given: plan.given });
        await tell(tx, user.userid, plan.preview.title, press, now);
        return plan.outcome;
      },
    },
    repair.kind === "stuck" && repair.baseid !== undefined ? { baseid: repair.baseid } : {}
  );
  return { preview, record, answer };
};

export const previewYardRepair = async (em: EntityManager, user: User, repair: YardRepair): Promise<RepairPreview> => {
  const { preview, answer } = await run(em, user, repair, null);
  if (preview && answer.body.reason === "preview") return preview;
  throw refusalOf(answer);
};

export const confirmYardRepair = async (em: EntityManager, user: User, repair: YardRepair, press: RepairPress): Promise<YardRepairDone> => {
  const { record, answer } = await run(em, user, repair, press);
  if (answer.status !== 200 || !record) throw refusalOf(answer);
  return { record, already: false, answer };
};

/** What the catch-up in a repair finished, for the player's own notices. */
export const completedOf = (answer: YardAnswer): CompletedJob[] => (answer.body["completed"] ?? []) as CompletedJob[];

/* ── What there is to repair ────────────────────────────────────────── */

export interface YardLook {
  /** Null for the main yard. */
  readonly baseid: string | null;
  readonly name: string;
  readonly problems: readonly StuckProblem[];
  readonly jobs: JobsNow;
  readonly workers: number;
}

type LookRow = Pick<Save, "baseid" | "type" | "savetime" | "buildingdata" | "buildinghealthdata" | "lockerdata" | "academy" | "storedata">;

const LOOK_COLUMNS = `baseid, type, savetime, buildingdata, buildinghealthdata, lockerdata, academy, storedata`;

/** The row as of `now`, on a copy: what has ended by now is not stuck. */
const asOfNow = (row: LookRow, now: number): LookRow => {
  const copy = { ...row, points: "0" };
  const from = Number(row.savetime) > 0 ? Number(row.savetime) : now;
  catchUpLocker(copy, from, now);
  catchUpOutpostBuildings(copy, from, now);
  catchUpTraining(copy, from, now);
  return copy;
};

/**
 * Looks through every yard of the player for something stuck. Reads only, no
 * lock: the rows are taken as of now without writing them. What it offers is
 * worked out again, exactly, by the preview.
 */
export const lookAtYards = async (em: EntityManager, userid: number, now: number): Promise<YardLook[]> => {
  const [main] = await em.execute<(LookRow & Pick<Save, "outposts" | "baseid_inferno">)[]>(
    `SELECT ${LOOK_COLUMNS.split(", ").map((column) => `s.${column}`).join(", ")}, s.outposts, s.baseid_inferno
       FROM bym."user" u JOIN bym.save s ON s.basesaveid = u.save_basesaveid WHERE u.userid = ? AND s.type = ?`,
    [userid, BaseType.MAIN]
  );
  if (!main) return [];
  const others = [...(Number(main.baseid_inferno) > 0 ? [String(main.baseid_inferno)] : []), ...(main.outposts ?? []).map(([, , id]) => String(id))];
  const rows = others.length
    ? await em.execute<LookRow[]>(`SELECT ${LOOK_COLUMNS} FROM bym.save WHERE userid = ? AND type IN (?, ?) AND baseid IN (${others.map(() => "?").join(", ")})`, [
        userid,
        BaseType.OUTPOST,
        BaseType.INFERNO,
        ...others,
      ])
    : [];
  return [main, ...rows].map((row) => {
    const yard = asOfNow(row, now);
    const baseid = row === main ? undefined : String(row.baseid);
    return {
      baseid: baseid ?? null,
      name: yardName(main as unknown as Save, baseid),
      problems: findStuck(yard, now),
      jobs: jobsNow(yard),
      workers: workerCount(row.storedata, yardKindOf(row)),
    };
  });
};

export interface GiveFacts {
  readonly resources: { readonly cap: number; readonly held: Readonly<Record<string, number>> };
  /** The monsters the player has unlocked, with the housing space one takes. */
  readonly monsters: readonly { readonly id: string; readonly name: string; readonly housed: number; readonly space: number }[];
  readonly shiny: number;
}

/** What the player holds, for the give-back form; as last saved. */
export const giveFacts = (save: Save): GiveFacts => {
  const levels = highestAcademyLevels([save.academy]);
  const housed = housedCounts(save.monsters);
  return {
    resources: { cap: capOf(save), held: Object.fromEntries(RESOURCES.map(([key]) => [key, Math.max(0, Number(save.resources?.[key]) || 0)])) },
    monsters: Object.keys(save.lockerdata ?? {})
      .filter((id) => unlocked(save, id))
      .sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)))
      .map((id) => ({ id, name: monsterEntry(id)!.name, housed: housed[id] ?? 0, space: housingUsedBy({ [id]: 1 }, levels) })),
    shiny: Number(save.credits),
  };
};
