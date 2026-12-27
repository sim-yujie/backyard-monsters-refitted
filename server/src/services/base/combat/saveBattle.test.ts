import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { Context } from "koa";
import type { User } from "../../../database/models/user.model.js";
import type { AbandonedOutcome } from "./abandonedAttack.js";

/**
 * `COMBAT_SAVE_VALIDATION` over the replay's mismatches (issue #23, C7): `off`
 * says nothing, `log` warns and writes one `Report` row, `reject` does both
 * and refuses. An honest save says nothing in any mode.
 */

const warn = mock((..._args: unknown[]) => {});
const error = mock((..._args: unknown[]) => {});
const info = mock((..._args: unknown[]) => {});
const reports: string[] = [];
let reportFails = false;

mock.module("../../../utils/logger.js", () => ({
  logger: { warn, error, info, debug: mock(() => {}) },
}));

mock.module("../reportManager.js", () => ({
  logReport: async (_user: unknown, message: string) => {
    if (reportFails) throw new Error("database gone");
    reports.push(message);
  },
  logAttackViolation: async () => {},
  logBanReport: async () => {},
}));

const { flingsLeftOut, recordBattleMismatches, saveReplayDeadline } = await import("./saveBattle.js");
const { FINALISE_REPLAY_DEADLINE_MS, SAVE_REPLAY_DEADLINE_MS } = await import("./replayRunner.js");
const { DEFAULT_COMBAT_VALIDATION_MODE } = await import("../../../config/CombatConfig.js");

const ctx = { ip: "127.0.0.1" } as unknown as Context;
const user = { userid: 2505, username: "agenttester" } as unknown as User;
const base = { baseid: "1234", basesaveid: 9 };

const battle: AbandonedOutcome = {
  tick: 2_000,
  buildinghealthdata: { "1": 400 },
  damage: 12.5,
  destroyed: 0,
  firedTraps: [],
  attackloot: { r1: 40, r2: 0, r3: 0, r4: 0 },
  defenderDelta: { r1: -40, r2: 0, r3: 0, r4: 0 },
  flung: { C1: 4 },
  attackerchampion: undefined,
  championsFlung: [],
  attackersiege: undefined,
  attackreport: "",
  bunkerLosses: {},
  bunkerGarrisons: {},
  defenderChampions: [],
};

/** What an honest client sends for that battle. */
const honest = {
  damage: 12.5,
  destroyed: 0,
  buildinghealthdata: { "1": 400 },
  buildingdata: { "1": { id: 1, t: 14 } },
  attackloot: { r1: 40, r2: 0, r3: 0, r4: 0 },
};
const crafted = { ...honest, damage: 100, attackloot: { r1: 1e9, r2: 0, r3: 0, r4: 0 } };
const stored = { "1": { id: 1, t: 14 } };
/** An honest save but for a siege stock the replay did not end with. */
const otherSiege = { ...honest, attackersiege: { jars: { quantity: 3 } } };

const mismatchLines = () =>
  warn.mock.calls.filter((call) => (call[1] as { event?: string })?.event === "attack-replay-mismatch");

beforeEach(() => {
  warn.mockClear();
  error.mockClear();
  info.mockClear();
  reports.length = 0;
  reportFails = false;
});

describe("recordBattleMismatches", () => {
  test("says nothing about an honest save, in any mode", async () => {
    for (const mode of ["off", "log", "reject"] as const) {
      await recordBattleMismatches(ctx, user, base, honest, battle, stored, mode);
    }
    expect(mismatchLines()).toEqual([]);
    expect(reports).toEqual([]);
  });

  test("names a yard with no row by what it is, so the base id alone is never read as a save's", async () => {
    await recordBattleMismatches(ctx, user, { baseid: "201", rowless: "descent" }, crafted, battle, stored, "log");
    await recordBattleMismatches(ctx, user, { baseid: "201" }, crafted, battle, stored, "log");
    expect(reports).toEqual([
      "Attack save on base 201 flagged (log): disagrees with the replay on damage, attackloot [descent]",
      "Attack save on base 201 flagged (log): disagrees with the replay on damage, attackloot",
    ]);
    expect(mismatchLines()[0]![1]).toMatchObject({ baseid: "201", rowless: "descent" });
  });

  test("off: a crafted save goes unremarked", async () => {
    await recordBattleMismatches(ctx, user, base, crafted, battle, stored, "off");
    expect(mismatchLines()).toEqual([]);
    expect(reports).toEqual([]);
  });

  test("log: one warning and one Report row, and the save goes on", async () => {
    await recordBattleMismatches(ctx, user, base, crafted, battle, stored, "log");

    expect(mismatchLines()).toHaveLength(1);
    expect(mismatchLines()[0]![1]).toMatchObject({ outcome: "flagged", mode: "log", fields: ["damage", "attackloot"] });
    expect(reports).toEqual(["Attack save on base 1234 flagged (log): disagrees with the replay on damage, attackloot [save 9]"]);
  });

  test("the warning carries each side's loot and champions' health, so a disagreement can be told apart (24 Nov 2026)", async () => {
    const fought: AbandonedOutcome = {
      ...battle,
      attackloot: { r1: 56, r2: 0, r3: 0, r4: 0 },
      championsFlung: [5],
      attackerchampion: [{ t: 5, l: 1, hp: 18_400.6 } as never],
      defenderChampions: [{ t: 3, hp: 900 }],
    };
    const save = { ...honest, attackerchampion: [{ t: 5, l: 1, hp: 18_400 }], champion: [{ t: 3, hp: 1200 }] };
    await recordBattleMismatches(ctx, user, base, save, fought, stored, "log");

    expect(mismatchLines()[0]![1]).toMatchObject({
      fields: ["attackloot", "champion"],
      sent: { damage: 12.5, loot: { r1: 40, r2: 0, r3: 0, r4: 0 }, champions: { "5": 18_400 }, caged: { "3": 1200 } },
      derived: { damage: 12.5, loot: { r1: 56, r2: 0, r3: 0, r4: 0 }, champions: { "5": 18_400 }, caged: { "3": 900 } },
    });
  });

  test("reject: the same warning and row, then the save is refused", async () => {
    const caught = await recordBattleMismatches(ctx, user, base, crafted, battle, stored, "reject").then(
      () => undefined,
      (err: unknown) => err as { data?: { reason?: string; fields?: string[] } }
    );

    expect(caught?.data).toEqual({ reason: "replayMismatch", fields: ["damage", "attackloot"] });
    expect(mismatchLines()[0]![1]).toMatchObject({ outcome: "rejected", mode: "reject" });
    expect(reports).toHaveLength(1);
  });

  test("reject without refusing (the Descent, owner 12 Nov 2026): the same warning and row, overruled, not thrown", async () => {
    const overruled = await recordBattleMismatches(ctx, user, base, crafted, battle, stored, "reject", { refuse: false });

    expect(overruled).toBe(true);
    expect(mismatchLines()).toHaveLength(1);
    expect(mismatchLines()[0]![1]).toMatchObject({ outcome: "rejected", mode: "reject", fields: ["damage", "attackloot"] });
    expect(reports).toEqual([
      "Attack save on base 1234 rejected (reject): disagrees with the replay on damage, attackloot [save 9]",
    ]);
  });

  test("not overruled when nothing would be refused: an honest save, log mode, a siege stock alone", async () => {
    const quiet = { refuse: false } as const;
    expect(await recordBattleMismatches(ctx, user, base, honest, battle, stored, "reject", quiet)).toBe(false);
    expect(await recordBattleMismatches(ctx, user, base, crafted, battle, stored, "log", quiet)).toBe(false);
    expect(await recordBattleMismatches(ctx, user, base, otherSiege, battle, stored, "reject", quiet)).toBe(false);
    expect(await recordBattleMismatches(ctx, user, base, crafted, battle, stored, "off", quiet)).toBe(false);
  });

  test("the default mode refuses a crafted save, with the message the client words alike (#201)", async () => {
    const caught = await recordBattleMismatches(
      ctx,
      user,
      base,
      crafted,
      battle,
      stored,
      DEFAULT_COMBAT_VALIDATION_MODE
    ).then(() => undefined, (err: unknown) => err as { message?: string; data?: { reason?: string } });

    expect(caught?.data?.reason).toBe("replayMismatch");
    expect(caught?.message).toBe(
      "The server replayed this battle and got a different result, so it did not take this save."
    );
    expect(mismatchLines()[0]![1]).toMatchObject({ outcome: "rejected", mode: "reject" });
  });

  test("reject: a siege stock alone is logged, never refused (#201)", async () => {
    await recordBattleMismatches(ctx, user, base, otherSiege, battle, stored, "reject");

    expect(mismatchLines()).toHaveLength(1);
    expect(mismatchLines()[0]![1]).toMatchObject({ outcome: "flagged", mode: "reject", fields: ["attackersiege"] });
    expect(reports).toEqual(["Attack save on base 1234 flagged (reject): disagrees with the replay on attackersiege [save 9]"]);
  });

  test("reject: a siege stock beside a real mismatch is refused for the real one only", async () => {
    const caught = await recordBattleMismatches(
      ctx,
      user,
      base,
      { ...crafted, attackersiege: otherSiege.attackersiege },
      battle,
      stored,
      "reject"
    ).then(() => undefined, (err: unknown) => err as { data?: { fields?: string[] } });

    expect(caught?.data?.fields).toEqual(["damage", "attackloot"]);
    expect(mismatchLines()[0]![1]).toMatchObject({
      outcome: "rejected",
      fields: ["damage", "attackloot", "attackersiege"],
    });
  });

  test("a Report row that cannot be written never fails the save", async () => {
    reportFails = true;
    await recordBattleMismatches(ctx, user, base, crafted, battle, stored, "log");
    expect(mismatchLines()).toHaveLength(1);
    expect(error).toHaveBeenCalledTimes(1);
  });
});

/**
 * A save from an attack started on an old game page (owner's fix 1, Desk 8,
 * 23 Nov 2026): its battle is refused or overruled exactly as any other, and
 * the server's own lands, but the player is not flagged: no `Report` row, no
 * `attack-replay-mismatch` warning, one `attack-save-old-page` line instead.
 */
describe("flingsLeftOut", () => {
  const fling = (t: number, monsters: Record<string, number>) => ({ kind: "fling" as const, t, x: 0, y: 0, r: 100, monsters });

  test("names the monsters the page flung and the server had not housed", async () => {
    const sent = { v: 1, seed: 1, events: [fling(10, { C6: 30, C2: 4 }), fling(20, { C6: 5 })] };
    const fought = { v: 1 as const, seed: 1, events: [fling(10, { C6: 16, C2: 4 })] };
    const leftOut = flingsLeftOut(sent, fought);
    expect(leftOut).toEqual({ C6: 19 });
    expect(flingsLeftOut(sent, sent as never)).toEqual({});
    expect(flingsLeftOut("not a log", fought)).toEqual({});

    warn.mockClear();
    await recordBattleMismatches(ctx, user, base, crafted, battle, stored, "log", { leftOut });
    expect(warn.mock.calls[0]![1]).toMatchObject({ leftOut: { C6: 19 }, sentDamage: 100, replayedDamage: 12.5 });
  });
});

describe("an old page's save", () => {
  const oldPageLines = () =>
    info.mock.calls.filter((call) => (call[1] as { event?: string })?.event === "attack-save-old-page");

  test("reject: refused as before, but no Report row and no mismatch warning", async () => {
    const caught = await recordBattleMismatches(ctx, user, base, crafted, battle, stored, "reject", {
      oldPage: true,
      pageRules: undefined,
    }).then(
      () => undefined,
      (err: unknown) => err as { data?: { reason?: string } }
    );

    expect(caught?.data?.reason).toBe("replayMismatch");
    expect(reports).toEqual([]);
    expect(mismatchLines()).toEqual([]);
    expect(oldPageLines()).toHaveLength(1);
    expect(oldPageLines()[0]![1]).toMatchObject({
      outcome: "rejected",
      fields: ["damage", "attackloot"],
      pageRules: null,
      basesaveid: 9,
    });
  });

  test("the Descent's overrule still lands the server's battle, unflagged", async () => {
    const overruled = await recordBattleMismatches(ctx, user, base, crafted, battle, stored, "reject", {
      refuse: false,
      oldPage: true,
      pageRules: "0ba3fde8701104af",
    });

    expect(overruled).toBe(true);
    expect(reports).toEqual([]);
    expect(oldPageLines()[0]![1]).toMatchObject({ outcome: "rejected", pageRules: "0ba3fde8701104af" });
  });

  test("log mode: logged as an old page, no Report row", async () => {
    expect(await recordBattleMismatches(ctx, user, base, crafted, battle, stored, "log", { oldPage: true })).toBe(false);
    expect(reports).toEqual([]);
    expect(oldPageLines()[0]![1]).toMatchObject({ outcome: "logged", mode: "log" });
  });

  test("an honest save from an old page says nothing at all", async () => {
    await recordBattleMismatches(ctx, user, base, honest, battle, stored, "reject", { oldPage: true });
    expect(oldPageLines()).toEqual([]);
    expect(reports).toEqual([]);
  });

  test("a current page's save is flagged as before", async () => {
    await recordBattleMismatches(ctx, user, base, crafted, battle, stored, "log", { oldPage: false, pageRules: "x" });
    expect(reports).toHaveLength(1);
    expect(oldPageLines()).toEqual([]);
  });
});

describe("the save's replay deadline (owner, 2 Nov 2026)", () => {
  test("a save the player waits on keeps the short deadline", () => {
    expect(saveReplayDeadline({})).toBe(SAVE_REPLAY_DEADLINE_MS);
    expect(saveReplayDeadline({ left: false })).toBe(SAVE_REPLAY_DEADLINE_MS);
  });

  test("a save sent as the player left gets the finaliser's, since nothing sends it again", () => {
    expect(saveReplayDeadline({ left: true })).toBe(FINALISE_REPLAY_DEADLINE_MS);
    expect(FINALISE_REPLAY_DEADLINE_MS).toBeGreaterThan(SAVE_REPLAY_DEADLINE_MS);
  });
});
