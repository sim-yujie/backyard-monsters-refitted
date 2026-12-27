import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { DAY, HOUR, readScheduleDoc, runByRef, type RunChange, type ScheduleDoc, type Series } from "../services/events/eventSchedule/scheduleDoc.js";
import { buildGameSchedule } from "../services/events/eventSchedule/scheduleGame.js";
import { frostWindowAt } from "../services/raids/frostRaid.js";
import { FROSTMAW_TARGET_END, planFrostmawExtension } from "./planFrostmawExtension.js";

const sec = (iso: string) => Date.parse(iso) / 1000;
const PATTERN_START = sec("2026-12-15T16:00:00Z");
const START = PATTERN_START + HOUR;
const OLD_END = sec("2026-12-29T16:00:00Z");
const AS_OF = sec("2026-12-21T03:00:00Z");
const TARGET = FROSTMAW_TARGET_END;
const EXPECTED = { ref: "frostmaw.1", gameId: "frozen-frostmaw-game-id", oldEnd: OLD_END, asOf: AS_OF };

const frozen = {
  frozen: true,
  startsAt: START,
  endsAt: OLD_END,
  gameId: EXPECTED.gameId,
  numbers: { gapHours: 21, ringDays: [1, 3, 6, 7, 8] },
  retainedMetadata: { marker: "preserve" },
} as const;

const frostmaw = (change: RunChange = frozen): Series => ({
  id: "frostmaw",
  event: "frostmaw",
  repeat: "yearly",
  startsAt: PATTERN_START - 365 * DAY,
  endsAt: OLD_END - 365 * DAY,
  until: null,
  numbers: { gapHours: 23, chance: 15 },
  runs: { 0: { cancelled: true }, 1: change, 2: { numbers: { chance: 10 } } },
});

const oneOff = (id: string, startsAt: number, event: Series["event"] = "frostmaw"): Series => ({
  id,
  event,
  repeat: "once",
  startsAt,
  endsAt: startsAt + 10 * DAY,
  until: null,
  numbers: {},
  runs: {},
});

const snapshot = (...series: Series[]) => ({ format: 1, series, known: ["frostmaw"] as const, metadata: ["preserve"] });
type Proposal = Extract<ReturnType<typeof planFrostmawExtension>, { kind: "propose" }>;

const proposal = (doc: unknown): Proposal => {
  const plan = planFrostmawExtension(doc, EXPECTED);
  if (plan.kind !== "propose") throw new Error(JSON.stringify(plan));
  return plan;
};

/** Run just the test and replace operations the review tool emits, on a copy. */
const patched = (doc: ScheduleDoc, patch: Proposal["patch"]): ScheduleDoc => {
  const copy = structuredClone(doc);
  for (const operation of patch) {
    const parts = operation.path.slice(1).split("/");
    const key = parts.pop()!;
    const parent = parts.reduce<Record<string, unknown>>(
      (value, part) => value[part] as Record<string, unknown>,
      copy as unknown as Record<string, unknown>,
    );
    if (operation.op === "test") expect(parent[key]).toEqual(operation.value);
    else parent[key] = operation.value;
  }
  return copy;
};

describe("offline Frostmaw extension plan", () => {
  test("changes only the frozen end, preserves progress identity and can roll back", () => {
    const other = oneOff("christmas", OLD_END, "christmas");
    const before = snapshot(other, frostmaw());
    const plan = proposal(before);
    const after = patched(before, plan.patch);
    expect(TARGET).toBe(sec("2027-01-01T00:00:00+08:00"));
    expect(plan.occurrence).toEqual({ ref: EXPECTED.ref, event: "frostmaw", gameId: EXPECTED.gameId, startsAt: START, endsAt: OLD_END });
    expect(plan.overlaps.map((run) => run.ref)).toEqual(["christmas.0"]);
    expect(plan.verification).toEqual({ frozen: true, gameId: EXPECTED.gameId, startsAt: START, activeThrough: TARGET - 1, inactiveFrom: TARGET });
    expect(after).toEqual(snapshot(other, frostmaw({ ...frozen, endsAt: TARGET })));
    expect(before).toEqual(snapshot(other, frostmaw()));
    expect(patched(after, plan.rollback)).toEqual(before);
    expect(() => patched(before, plan.rollback)).toThrow();

    const original = readScheduleDoc(before);
    const current = readScheduleDoc(after);
    expect(runByRef(current, EXPECTED.ref)?.run).toMatchObject({ frozen: true, gameId: EXPECTED.gameId, startsAt: START, endsAt: TARGET });
    expect(runByRef(current, "frostmaw.2")?.run).toEqual(runByRef(original, "frostmaw.2")?.run);
    const beforeWindows = buildGameSchedule(original, AS_OF, DAY).frost;
    const afterWindows = buildGameSchedule(current, AS_OF, DAY).frost;
    const beforeWindow = frostWindowAt(OLD_END - 1, beforeWindows);
    const afterWindow = frostWindowAt(OLD_END, afterWindows);
    if (!beforeWindow) throw new Error("Fixture has no original active Frostmaw window");
    expect(afterWindow).toEqual({ ...beforeWindow, endsAt: TARGET });
    expect(afterWindow).toMatchObject({ gapHours: 21, chance: 15, ringDays: [1, 3, 6, 7, 8] });
    expect(frostWindowAt(OLD_END, beforeWindows)).toBeNull();
    expect(frostWindowAt(TARGET - 1, afterWindows)).toBe(afterWindow);
    expect(frostWindowAt(TARGET, afterWindows)).toBeNull();
  });

  test("an active run already at the target is a no-op after the original end", () => {
    const alreadyExtended = snapshot(frostmaw({ ...frozen, endsAt: TARGET }));
    const plan = planFrostmawExtension(alreadyExtended, { ...EXPECTED, asOf: OLD_END + 1 });
    expect(plan).toMatchObject({ kind: "noop", targetExclusiveEnd: TARGET });
    expect(plan).not.toHaveProperty("patch");
    expect(plan).not.toHaveProperty("rollback");
    expect(planFrostmawExtension(alreadyExtended, { ...EXPECTED, asOf: TARGET })).toMatchObject({ kind: "refuse", reason: expect.stringContaining("ended") });
  });

  test.each([
    ["wrong event", snapshot({ ...frostmaw(), event: "christmas" }), {}, "does not name"],
    ["wrong ref", snapshot(frostmaw()), { ref: "frostmaw.0" }, "cancelled"],
    ["aliased ref", snapshot(frostmaw()), { ref: "frostmaw.01" }, "expected occurrence"],
    ["wrong game ID", snapshot(frostmaw()), { gameId: "other" }, "game ID differs"],
    ["unfrozen", snapshot(frostmaw({ ...frozen, frozen: undefined })), {}, "unfrozen"],
    ["incomplete freeze", snapshot(frostmaw({ ...frozen, startsAt: undefined })), {}, "frozen Frostmaw entry"],
    ["ended", snapshot(frostmaw()), { asOf: OLD_END }, "ended"],
    ["future", snapshot(frostmaw()), { asOf: START - 1 }, "has yet to start"],
    ["shortening", snapshot(frostmaw({ ...frozen, endsAt: TARGET + 1 })), {}, "shorten"],
    ["unexpected old end", snapshot(frostmaw()), { oldEnd: OLD_END + 1 }, "expected old end"],
    ["malformed time", snapshot(frostmaw()), { asOf: AS_OF + 0.5 }, "as-of time"],
    ["malformed document", { format: 9, series: [] }, {}, "Unreadable"],
    ["overlong window", snapshot(frostmaw({ ...frozen, startsAt: START - 60 * DAY })), {}, "schedule limits"],
  ] as const)("refuses %s", (_name, doc, overrides, reason) => {
    expect(planFrostmawExtension(doc, { ...EXPECTED, ...overrides })).toMatchObject({ kind: "refuse", reason: expect.stringContaining(reason) });
  });

  test("refuses generated or moved overlapping Frostmaw runs", () => {
    const repeat = { ...oneOff("other-frostmaw", OLD_END - 365 * DAY), repeat: "yearly" } as const;
    const late = { ...oneOff("moved-frostmaw", TARGET + 365 * DAY), runs: { 0: { startsAt: OLD_END, endsAt: TARGET } } };
    for (const other of [repeat, late]) {
      expect(planFrostmawExtension(snapshot(frostmaw(), other), EXPECTED)).toMatchObject({
        kind: "refuse",
        reason: expect.stringContaining(`overlaps ${other.id}`),
      });
    }
  });

  test("ignores cancelled runs and windows touching the proposed exclusive end", () => {
    const cancelled = { ...oneOff("cancelled", OLD_END), runs: { 0: { cancelled: true } } } as const;
    expect(proposal(snapshot(frostmaw(), cancelled, oneOff("adjacent", TARGET))).overlaps).toEqual([]);
  });

  test("the CLI reads a local file, reports the patch and leaves the snapshot intact", () => {
    const dir = mkdtempSync(join(tmpdir(), "frostmaw-plan-"));
    try {
      const path = join(dir, "schedule.json");
      const doc = snapshot(frostmaw());
      const json = JSON.stringify(doc);
      writeFileSync(path, json);
      const cli = fileURLToPath(new URL("./planFrostmawExtension.ts", import.meta.url));
      const args = [process.execPath, "--no-env-file", cli, path, EXPECTED.ref, EXPECTED.gameId, String(OLD_END)];
      const ok = Bun.spawnSync([...args, String(AS_OF)]);
      expect(ok.exitCode).toBe(0);
      expect(ok.stderr.toString()).toBe("");
      expect(JSON.parse(ok.stdout.toString())).toEqual(proposal(doc));
      const ended = Bun.spawnSync([...args, String(OLD_END)]);
      expect(ended.exitCode).toBe(1);
      expect(JSON.parse(ended.stdout.toString())).toMatchObject({ kind: "refuse" });
      expect(readFileSync(path, "utf8")).toBe(json);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
