// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BaseLoadResponse } from "@/api/types";
import type { AttackMounts } from "@/game/attack/attackPlugins";
import { AttackSession } from "@/game/attack/AttackSession";
import type { AttackTarget } from "@/game/attack/attackTarget";
import { buildEngineYard, createBattle, type RaidEvent } from "@/game/combat/rules";
import { TROJAN_HORSE_TYPE } from "@/game/trojan/trojanHorse";
import { createRaidPlugin } from "./raidPlugin";
import { resetRaidSession, type RaidRun } from "./raidSession";

/**
 * The Trojan Horse's fight is played back behind its own banner first. The
 * server fought it with no banner, so the clock must wait for it: otherwise
 * the first monsters all land together, late, and the page shows a different
 * fight from the one the server settled.
 */

const SEED = 22601;
const FRAME = 1000 / 60;

const load = (): BaseLoadResponse =>
  ({
    error: 0,
    id: 1,
    baseid: "1000241208",
    basesaveid: 1,
    worldsize: [800, 800],
    currenttime: 1_700_000_000,
    buildingdata: {
      "1": { id: 1, t: 20, l: 1, X: 0, Y: 0 },
      "2": { id: 2, t: 20, l: 1, X: 200, Y: 200 },
      "3": { id: 3, t: 14, l: 1, X: -200, Y: 100 },
      "5": { id: 5, t: TROJAN_HORSE_TYPE, l: 1, X: 400, Y: 0 },
    },
    buildinghealthdata: {},
    resources: { r1: 100_000, r2: 100_000, r3: 0, r4: 0 },
  }) as unknown as BaseLoadResponse;

/** The horse's first kinds at the ticks the server lands them on (`trojanArmy.ts`: frame 1, then every 20th at 24 a second). */
const WAVES: RaidEvent[] = [1, 20, 40, 60, 80, 100, 120, 140, 160, 180, 200, 220, 240].map((frame) => ({
  kind: "raid",
  t: Math.round((frame / 24) * 80),
  x: 380,
  y: 60,
  r: 0,
  monsters: { [`C${Math.ceil(frame / 100)}`]: 1 },
}));
const LAST = WAVES.at(-1)!.t;

const serverBattle = () => {
  const yard = load();
  return createBattle(
    buildEngineYard({
      buildingdata: yard.buildingdata ?? {},
      buildinghealthdata: null,
      resources: yard.resources ?? null,
      kind: "main",
      height: 0,
    }),
    { seed: SEED, raid: true, raidSpawnsUntil: LAST },
  );
};

afterEach(() => {
  vi.useRealTimers();
  resetRaidSession();
});

describe("the Trojan Horse's banner and the battle clock", () => {
  it("lands every monster on the tick the server landed it, and ends as the server's fight did", () => {
    const server = serverBattle();
    for (const wave of WAVES) {
      server.runTo(wave.t);
      server.apply(wave);
    }
    server.runTo(6_000);

    vi.useFakeTimers();
    const session = new AttackSession({
      target: {
        baseid: "1000241208",
        kind: "main",
        name: "wild raid",
        load: load(),
        roster: { monsters: {}, levels: {}, champions: [], flingerLevel: 0, catapultLevel: 0, sources: [], siege: null, resources: null },
      } as AttackTarget,
      seed: SEED,
      raid: true,
      raidSpawnsUntil: LAST,
    });
    const run = {
      raid: { id: "r1", phase: "fighting", tribe: "wild", monsters: {}, attackAt: 1_000, warned: 1 },
      fight: { seed: SEED, events: WAVES, tick: 6_000, seconds: 75, yard: load(), defence: null },
      save: {},
      trojan: true,
    } as unknown as RaidRun;
    const teardown = createRaidPlugin({ api: { finish: vi.fn(() => new Promise(() => {})) as never }, serverNow: () => 1_000, clearRaid: () => {}, wait: async () => {} })({
      session,
      hudSlot: document.createElement("span"),
      renderer: { setAnimFrame: vi.fn(), yardToWorld: vi.fn() },
      notices: { show: vi.fn(), clear: vi.fn() },
      goToYard: vi.fn(),
      raid: run,
    } as unknown as AttackMounts);
    // As the attack scene does: the clock starts with the plugin mounted, a frame at a time.
    session.start();
    const landedAt: number[] = [];
    for (let frame = 0; frame < 60 * 120 && session.state().phase !== "ended"; frame += 1) {
      vi.advanceTimersByTime(FRAME);
      session.advance(FRAME / 1000);
      while (landedAt.length < session.state().creepsFlung) landedAt.push(session.state().tick);
    }

    // Within a frame or two (a frame at 1x is 1.3 ticks).
    landedAt.forEach((tick, index) => expect(Math.abs(tick - WAVES[index]!.t), `monster ${index + 1}`).toBeLessThanOrEqual(3));
    expect(landedAt).toHaveLength(WAVES.length);
    const page = session.battle()!.state();
    expect(page.creepsKilled).toBe(server.state().creepsKilled);
    expect(page.health).toEqual(server.state().health);
    if (typeof teardown === "function") teardown();
  });
});
