import { describe, expect, test } from "bun:test";

import { errorFingerprint } from "../errors/errorText.js";
import {
  alarmEntries,
  alarmLine,
  assessStuck,
  reportTable,
  STUCK_RULES,
  stuckPeriod,
  stuckRules,
  type StuckCountRow,
} from "./tutorialStuck.js";

/** `n` players on `device`, stuck at `step` (null: finished or still moving). */
const row = (device: string, step: string | null, players: number): StuckCountRow => ({ device, step, players });

describe("the tutorial stuck-step alarm's thresholds", () => {
  test("a normal day (6-8% stuck, spread over the steps) raises nothing", () => {
    const report = assessStuck([
      row("pc", null, 60),
      row("phone", null, 30),
      row("pc", "collect", 2),
      row("phone", "build-sniper", 1),
      row("pc", "raid", 2),
      row("phone", "attack", 2),
      row("tablet", null, 5),
    ]);
    expect(report.started).toBe(102);
    expect(report.alarms).toEqual([]);
    expect(report.steps.map((s) => s.step)).toEqual(["collect", "build-sniper", "raid", "attack"]);
  });

  test("beta 11's dead end (most phone players at the practice attack) sounds for phones and for all", () => {
    const report = assessStuck([
      row("pc", null, 40),
      row("pc", "attack", 1),
      row("phone", null, 5),
      row("phone", "attack", 48),
    ]);
    expect(report.alarms).toEqual([
      { step: "attack", device: "all", stuck: 49, started: 94, share: 49 / 94 },
      { step: "attack", device: "phone", stuck: 48, started: 53, share: 48 / 53 },
    ]);
  });

  test("one device's dead end sounds even when it is too few of all players to show in the total", () => {
    const report = assessStuck([row("pc", null, 200), row("phone", null, 2), row("phone", "pick-camp", 8)]);
    expect(report.alarms.map((a) => `${a.step}/${a.device}`)).toEqual(["pick-camp/phone"]);
  });

  test("under the floor of players nothing sounds, however large the share", () => {
    const report = assessStuck([row("phone", "attack", 4), row("phone", null, 1)]);
    expect(report.alarms).toEqual([]);
    expect(assessStuck([row("phone", "attack", 5), row("phone", null, 1)]).alarms).toHaveLength(2);
  });

  test("just under the share nothing sounds; at it, it does", () => {
    expect(assessStuck([row("pc", "raid", 19), row("pc", null, 81)]).alarms).toEqual([]);
    expect(assessStuck([row("pc", "raid", 20), row("pc", null, 80)]).alarms.map((a) => a.device)).toEqual(["all", "pc"]);
  });

  test("players with no known device count in all devices, never as a device of their own", () => {
    const report = assessStuck([row("unknown", "welcome", 9), row("pc", null, 10)]);
    expect(report.alarms.map((a) => a.device)).toEqual(["all"]);
  });

  test("the floor and share can be set on the server", () => {
    expect(stuckRules({})).toEqual(STUCK_RULES);
    expect(stuckRules({ TUTORIAL_STUCK_MIN_PLAYERS: "3", TUTORIAL_STUCK_SHARE: "0.5" })).toEqual({
      ...STUCK_RULES,
      minPlayers: 3,
      share: 0.5,
    });
    expect(stuckRules({ TUTORIAL_STUCK_MIN_PLAYERS: "x", TUTORIAL_STUCK_SHARE: "7" })).toEqual(STUCK_RULES);
  });
});

describe("what the owner sees", () => {
  const report = assessStuck([row("phone", "attack", 10), row("phone", null, 2), row("pc", null, 50), row("pc", "collect", 1)]);

  test("one dashboard row per step, its line naming the groups, its details every step", () => {
    const at = new Date("2026-12-14T12:00:00Z");
    const [entry, ...rest] = alarmEntries(report, at);
    expect(rest).toEqual([]);
    expect(entry!.message).toBe("Tutorial: stuck at attack: phone 10 of 12 new players (83%)");
    expect(entry!.message).toBe(alarmLine("attack", report.alarms));
    expect(entry!.place).toBe("tutorial/attack");
    expect(entry!.source).toBe("server");
    expect(entry!.fingerprint).toBe(errorFingerprint("server", "Tutorial: stuck at attack", "tutorial/attack"));
    expect(entry!.stack).toContain("collect");
    expect(entry!.stack).toContain("attack");
  });

  test("the table says who counts", () => {
    expect(reportTable(report)).toContain("shown the guided start: 63 (PC 51, phone 12)");
    expect(reportTable(assessStuck([]))).toContain("Nobody is stuck.");
  });

  test("runs are counted in six-hour slots", () => {
    expect(stuckPeriod(new Date("2026-12-14T00:10:00Z"))).toBe("2026-12-14T00");
    expect(stuckPeriod(new Date("2026-12-14T11:59:00Z"))).toBe("2026-12-14T06");
    expect(stuckPeriod(new Date("2026-12-14T23:00:00Z"))).toBe("2026-12-14T18");
  });
});
