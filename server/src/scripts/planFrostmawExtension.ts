import { readFileSync } from "node:fs";

import { catalogueEntry } from "../game-data/events/eventCatalogue.js";
import {
  HOUR,
  hasRun,
  readScheduleDoc,
  runByRef,
  runOf,
  runsBetween,
  type Run,
  type ScheduleDoc,
} from "../services/events/eventSchedule/scheduleDoc.js";

/** 1 Jan 2027 00:00 Singapore time, exclusive. */
export const FROSTMAW_TARGET_END = 1_798_732_800;

const USAGE =
  "Usage: bun --no-env-file src/scripts/planFrostmawExtension.ts <schedule.json> <run-ref> <game-id> <expected-old-end> <as-of>\n" +
  "Give the ScheduleDoc JSON from a local snapshot. Times are Unix seconds. Output is for review only.";

interface ExpectedRun {
  readonly ref: string;
  readonly gameId: string;
  readonly oldEnd: number;
  readonly asOf: number;
}

interface PatchOperation {
  readonly op: "test" | "replace";
  readonly path: string;
  readonly value: unknown;
}

const isSecond = (value: number): boolean => Number.isSafeInteger(value) && value >= 0;
const refuse = (reason: string) => ({ kind: "refuse" as const, reason });

const describeRun = ({ ref, event, gameId, startsAt, endsAt }: Run) => ({ ref, event, gameId, startsAt, endsAt });

/** Check generated runs and every explicit move, including those far from their pattern dates. */
const overlappingRuns = (doc: ScheduleDoc, run: Run): Run[] => {
  const relevant = { ...doc, series: doc.series.filter((series) => series.startsAt < run.endsAt) };
  const candidates = runsBetween(relevant, run.startsAt, run.endsAt);
  for (const series of doc.series) {
    for (const key of Object.keys(series.runs)) {
      const index = Number(key);
      if (String(index) === key && Number.isSafeInteger(index) && hasRun(series, index)) {
        candidates.push(runOf(series, index));
      }
    }
  }
  const overlaps = new Map<string, Run>();
  for (const other of candidates) {
    if (
      other.ref !== run.ref && !other.cancelled && other.startsAt < other.endsAt &&
      other.startsAt < run.endsAt && run.startsAt < other.endsAt
    ) {
      overlaps.set(other.ref, other);
    }
  }
  return [...overlaps.values()].sort((a, b) => a.startsAt - b.startsAt || a.ref.localeCompare(b.ref));
};

/**
 * Plan the one exception to the dashboard's lock on started runs. The forward
 * and reverse JSON Patches each guard the expected state of the stored occurrence.
 * The report describes the supplied snapshot at asOf. A later operator must
 * recheck the current document and its overlaps before applying any change.
 */
export const planFrostmawExtension = (snapshot: unknown, expected: ExpectedRun) => {
  if (
    typeof expected.ref !== "string" || !/^[a-z0-9-]+\.(0|[1-9]\d*)$/i.test(expected.ref) ||
    !Number.isSafeInteger(Number(expected.ref.slice(expected.ref.lastIndexOf(".") + 1))) ||
    typeof expected.gameId !== "string" || expected.gameId.trim() === "" ||
    !isSecond(expected.oldEnd) || !isSecond(expected.asOf)
  ) {
    return refuse("Give the expected occurrence ref, game ID, old end and as-of time.");
  }

  let doc: ScheduleDoc;
  try {
    if (typeof snapshot !== "object" || snapshot === null) return refuse("Snapshot must be a ScheduleDoc JSON object.");
    doc = readScheduleDoc(snapshot);
  } catch (error) {
    return refuse(`Unreadable schedule snapshot: ${error instanceof Error ? error.message : String(error)}`);
  }

  const found = runByRef(doc, expected.ref);
  if (!found || found.run.event !== "frostmaw") return refuse("The expected ref does not name a Frostmaw occurrence.");
  const { series, run } = found;
  if (run.cancelled) return refuse("The Frostmaw occurrence is cancelled.");
  if (!run.frozen) return refuse("The Frostmaw occurrence is unfrozen.");
  const frozen = series.runs[String(run.k)];
  const { startsAt, endsAt, numbers, gameId } = frozen;
  if (startsAt === undefined || endsAt === undefined || numbers === undefined || !gameId || startsAt >= endsAt) {
    return refuse("The frozen Frostmaw entry is missing its original window, numbers or game ID.");
  }
  if (gameId !== expected.gameId) return refuse("The frozen game ID differs from the expected game ID.");
  if (expected.asOf < startsAt) return refuse("The Frostmaw occurrence has yet to start at the as-of time.");
  if (expected.asOf >= endsAt) return refuse("The Frostmaw occurrence has already ended at the as-of time.");
  if (endsAt > FROSTMAW_TARGET_END) return refuse("The target end would shorten the Frostmaw occurrence.");
  if (
    expected.oldEnd <= startsAt || expected.oldEnd > FROSTMAW_TARGET_END ||
    (endsAt !== expected.oldEnd && endsAt !== FROSTMAW_TARGET_END)
  ) {
    return refuse("The frozen occurrence does not have the expected old end.");
  }

  const { minHours, maxHours } = catalogueEntry("frostmaw");
  const proposedHours = (FROSTMAW_TARGET_END - startsAt) / HOUR;
  if (proposedHours < minHours || proposedHours > maxHours) return refuse("The proposed length is outside Frostmaw's schedule limits.");

  const after = { ...run, endsAt: FROSTMAW_TARGET_END };
  const overlaps = overlappingRuns(doc, after);
  const conflict = overlaps.find((other) => other.event === "frostmaw");
  if (conflict) return refuse(`The proposed Frostmaw window overlaps ${conflict.ref}.`);
  const nextSeries = { ...series, runs: { ...series.runs, [run.k]: { ...frozen, endsAt: FROSTMAW_TARGET_END } } };
  const projected = runsBetween({ ...doc, series: [nextSeries] }, 0, FROSTMAW_TARGET_END + 1).find((other) => other.ref === run.ref);
  if (projected?.gameId !== gameId || !projected.frozen || projected.startsAt !== startsAt || projected.endsAt !== FROSTMAW_TARGET_END) {
    return refuse("The schedule resolver could not verify the same frozen occurrence at the target end.");
  }

  const report = {
    asOf: expected.asOf,
    occurrence: describeRun(run),
    targetExclusiveEnd: FROSTMAW_TARGET_END,
    overlaps: overlaps.map(describeRun),
    verification: {
      frozen: projected.frozen,
      gameId: projected.gameId,
      startsAt: projected.startsAt,
      activeThrough: projected.endsAt - 1,
      inactiveFrom: projected.endsAt,
    },
  };
  if (endsAt === FROSTMAW_TARGET_END) return { kind: "noop" as const, ...report };

  const seriesIndex = doc.series.indexOf(series);
  const seriesPath = `/series/${seriesIndex}`;
  const occurrencePath = `${seriesPath}/runs/${run.k}`;
  // The reader normalizes its output. Guard the original JSON so even fields
  // the current reader discards survive application and rollback.
  const original = (snapshot as ScheduleDoc).series[seriesIndex].runs[String(run.k)];
  const guard: readonly PatchOperation[] = [
    { op: "test", path: `${seriesPath}/id`, value: series.id },
    { op: "test", path: `${seriesPath}/event`, value: series.event },
  ];
  const patch: readonly PatchOperation[] = [
    ...guard,
    { op: "test", path: occurrencePath, value: original },
    { op: "replace", path: `${occurrencePath}/endsAt`, value: FROSTMAW_TARGET_END },
  ];
  const rollback: readonly PatchOperation[] = [
    ...guard,
    { op: "test", path: occurrencePath, value: { ...original, endsAt: FROSTMAW_TARGET_END } },
    { op: "replace", path: `${occurrencePath}/endsAt`, value: endsAt },
  ];
  return { kind: "propose" as const, ...report, patch, rollback };
};

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") {
    console.log(USAGE);
  } else {
    try {
      const [path, ref, gameId, oldEnd, asOf] = args;
      if (args.length !== 5 || !path || !/^\d+$/.test(oldEnd) || !/^\d+$/.test(asOf)) throw new Error(USAGE);
      const snapshot: unknown = JSON.parse(readFileSync(path, "utf8"));
      const plan = planFrostmawExtension(snapshot, { ref, gameId, oldEnd: Number(oldEnd), asOf: Number(asOf) });
      console.log(JSON.stringify(plan, null, 2));
      if (plan.kind === "refuse") process.exitCode = 1;
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    }
  }
}
