import { afterEach, describe, expect, it } from "vitest";
import type { RaidResult } from "@/api/raid";
import { isMolochRaid } from "@/game/inferno/molochRaid";
import { consumeRaidResult, raidSpawnsUntil, resetRaidSession, setRaidResult, type RaidRun } from "./raidSession";

/** What a raid landed, handed from the raid scene to the yard once. */

const landed = (tribe: string): RaidResult => ({
  id: "r1",
  tribe,
  at: 1,
  defended: false,
  health: 0.5,
  stolen: { r1: 0, r2: 0, r3: 0, r4: 0 },
  shiny: 0,
  damaged: [],
  housedLost: 0,
});

afterEach(() => resetRaidSession());

describe("consumeRaidResult", () => {
  it("hands a result over once", () => {
    setRaidResult(landed("legionnaire"));
    expect(consumeRaidResult()?.tribe).toBe("legionnaire");
    expect(consumeRaidResult()).toBeNull();
  });

  it("leaves a result the taker does not want for its own taker", () => {
    setRaidResult(landed("moloch"));
    expect(consumeRaidResult((result) => !isMolochRaid(result))).toBeNull();
    expect(consumeRaidResult(isMolochRaid)?.tribe).toBe("moloch");
    expect(consumeRaidResult()).toBeNull();
  });
});

describe("raidSpawnsUntil", () => {
  const run = (ticks: number[]): RaidRun =>
    ({
      fight: {
        events: ticks.map((t) => ({ kind: "raid", t, x: 0, y: 0, r: 0, monsters: { C1: 1 } })),
      },
    }) as unknown as RaidRun;

  it("is the last wave's tick, as the server held the Trojan Horse's fight open to it", () => {
    expect(raidSpawnsUntil(run([0, 27, 3_666.6, 1_200]))).toBe(3_666);
  });

  it("is 0 for a raid whose waves all land at once", () => {
    expect(raidSpawnsUntil(run([0, 0]))).toBe(0);
    expect(raidSpawnsUntil(run([]))).toBe(0);
  });
});

describe("Moloch's raids on the Inferno yard (beta 11)", () => {
  it("each yard takes only its own result, and only its own counts as ahead of the yard", async () => {
    const { adoptLoadedRaidResult, raidResultAheadOfYard } = await import("./raidSession");
    adoptLoadedRaidResult({ ...landed("Inferno"), id: "r_inf", inferno: true });
    const mainYard = (result: RaidResult) => !result.inferno;
    const infernoYard = (result: RaidResult) => result.inferno === true;
    expect(raidResultAheadOfYard({ lastraid: "r_old" }, mainYard)).toBe(false);
    expect(raidResultAheadOfYard({ lastraid: "r_old" }, infernoYard)).toBe(true);
    expect(raidResultAheadOfYard({ lastraid: "r_inf" }, infernoYard)).toBe(false);
    expect(consumeRaidResult(mainYard)).toBeNull();
    expect(consumeRaidResult(infernoYard)?.id).toBe("r_inf");
  });

  it("an Inferno raid's fight is played on the Inferno's tables", async () => {
    const { raidTarget } = await import("./raidSession");
    const { combatKind } = await import("@/game/attack/AttackSession");
    const { fromInfernoYard } = await import("@/game/attack/attackTarget");
    const run = (inferno: boolean) =>
      ({
        raid: { id: "r1", phase: "fighting", tribe: inferno ? "Inferno" : "Kozu", monsters: {}, attackAt: 1, warned: 0, ...(inferno ? { inferno: true } : {}) },
        fight: { seed: 1, events: [], tick: 1, seconds: 1, yard: { buildingdata: {}, buildinghealthdata: {}, resources: {} }, defence: null },
        save: { baseid: "4163" },
      }) as unknown as RaidRun;
    expect(raidTarget(run(true)).infernoRaid).toBe(true);
    expect(combatKind(raidTarget(run(true)))).toBe("inferno");
    expect(fromInfernoYard(raidTarget(run(true)))).toBe(true);
    expect(raidTarget(run(false)).infernoRaid).toBeUndefined();
    expect(combatKind(raidTarget(run(false)))).toBe("main");
  });
});
