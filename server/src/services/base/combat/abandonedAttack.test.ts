import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { replayAttack, type FlingEvent, type FlingLog } from "../../../game-rules/combat/index.js";
import { MAX_CHECKPOINT_TICK } from "../attackCheckpoint.js";
import {
  academyLevels,
  buildingDataWithout,
  combatKindOf,
  replayAbandonedAttack,
  siegeAfter,
  spendFlung,
  UNTARGETED_CLASSES,
  type AbandonedInput,
} from "./abandonedAttack.js";

/**
 * The server's result for an attack left without a save (issue #138): the
 * shared engine run over the checkpointed log up to the tick the attacker was
 * last seen at, and nothing after it.
 */

const SANDBOX = fileURLToPath(new URL("../../../../../web/test/fixtures/baseload-sandbox-yard.json", import.meta.url));
const sandbox = JSON.parse(readFileSync(SANDBOX, "utf8"));

/** Every test here runs the combat engine, which is slow under a loaded machine. */
const REPLAY_TIMEOUT_MS = 60_000;

const LOG: FlingLog = {
  v: 1,
  seed: 1834027731,
  events: [
    { kind: "fling", t: 480, x: -615, y: 115, r: 300, monsters: { C1: 300 }, champion: { t: 5, l: 5 } },
    { kind: "bomb", t: 800, x: 180, y: -480, id: "pb1" },
  ],
};

const input = (tick: number, overrides: Partial<AbandonedInput> = {}): AbandonedInput => ({
  defender: {
    type: "main",
    buildingdata: sandbox.buildingdata,
    buildinghealthdata: sandbox.buildinghealthdata,
    resources: sandbox.resources,
  },
  attacker: {
    academy: { C1: { level: 3 } },
    champion: [
      { t: 5, l: 5, hp: 62000, status: 0 },
      { t: 3, l: 6, hp: 40000, status: 0 },
    ] as never,
    siege: { jars: { quantity: 2 } },
  },
  log: LOG,
  tick,
  declareWar: false,
  ...overrides,
});

/** An `academy` blob out of a fixture's levels. */
const academyOf = (levels: Record<string, number>) =>
  Object.fromEntries(Object.entries(levels).map(([id, level]) => [id, { level }]));

describe("replayAbandonedAttack on an outpost (issue #179)", () => {
  const FIXTURE = fileURLToPath(
    new URL("../../../../../web/test/fixtures/combat/outpost-core.json", import.meta.url)
  );
  const one = JSON.parse(readFileSync(FIXTURE, "utf8"));
  const outpost = (height: number | undefined) =>
    replayAbandonedAttack(
      input(8000, {
        defender: {
          type: "outpost",
          buildingdata: one.yard,
          buildinghealthdata: one.health,
          resources: one.resources,
          height,
        },
        attacker: { academy: academyOf(one.levels), champion: [], siege: null },
        log: one.log,
        playerLevel: one.playerLevel,
      })
    );

  test("fights the battle the shared replay fights, on the cell's height", () => {
    const replayed = replayAttack({
      buildingdata: one.yard,
      buildinghealthdata: one.health,
      resources: one.resources,
      kind: "outpost",
      height: one.height,
      log: one.log,
      levels: one.levels,
      playerLevel: one.playerLevel,
      // To the same tick the server's replay stops at: after the last fling,
      // as the battle still runs there since beta 10's sturdier Fangs.
      tailTicks: 8000 - one.log.events[one.log.events.length - 1].t,
    });
    const left = outpost(one.height);
    expect(left.buildinghealthdata).toEqual({ ...replayed.health });
    expect(left.attackloot.r1).toBe(Math.floor(replayed.attackloot.r1));
    expect(left.defenderDelta.r1).toBe(-Math.floor(replayed.defenderLoss.r1));
    expect(left.destroyed).toBe(replayed.destroyed);
  }, REPLAY_TIMEOUT_MS);

  test("reads the height it is handed: flat ground is a different battle", () => {
    expect(outpost(0).attackloot).not.toEqual(outpost(one.height).attackloot);
  }, REPLAY_TIMEOUT_MS);
});

describe("replayAbandonedAttack", () => {
  const early = replayAbandonedAttack(input(1600));
  const later = replayAbandonedAttack(input(4000));

  test("runs to the tick the attacker was last seen at", () => {
    expect(early.tick).toBe(1600);
    expect(later.tick).toBe(4000);
  }, REPLAY_TIMEOUT_MS);

  test("gives what the shared replay gives, cut at the same tick", () => {
    const replayed = replayAttack({
      buildingdata: sandbox.buildingdata,
      buildinghealthdata: sandbox.buildinghealthdata,
      resources: sandbox.resources,
      kind: "main",
      log: LOG,
      levels: { C1: 3 },
      tailTicks: 4000 - 800,
    });
    expect(replayed.ticks).toBe(4000);
    expect(later.buildinghealthdata).toEqual({ ...replayed.health });
    expect(later.firedTraps).toEqual([...replayed.firedTraps]);
    expect(later.attackloot.r1).toBe(Math.floor(replayed.attackloot.r1));
    expect(later.defenderDelta.r2).toBe(-Math.floor(replayed.defenderLoss.r2));
  }, REPLAY_TIMEOUT_MS);

  test("runs at the attacker's level, so a low-level attacker's bonus is kept (#167)", () => {
    const plain = replayAbandonedAttack(input(24000));
    const lowLevel = replayAbandonedAttack(input(24000, { playerLevel: 1 }));
    expect(lowLevel.defenderDelta).toEqual(plain.defenderDelta);
    const total = (loot: typeof plain.attackloot) => loot.r1 + loot.r2 + loot.r3 + loot.r4;
    expect(total(plain.attackloot)).toBeGreaterThan(0);
    expect(total(lowLevel.attackloot)).toBeGreaterThan(total(plain.attackloot));
    expect(replayAbandonedAttack(input(24000, { playerLevel: 20 })).attackloot).toEqual(plain.attackloot);
  }, REPLAY_TIMEOUT_MS);

  test("ends the battle there: nothing the creeps would have done afterwards counts", () => {
    expect(later.damage).toBeGreaterThan(early.damage);
    expect(Object.keys(later.buildinghealthdata).length).toBeGreaterThanOrEqual(
      Object.keys(early.buildinghealthdata).length
    );
  }, REPLAY_TIMEOUT_MS);

  test("never runs short of the log's own last event", () => {
    expect(replayAbandonedAttack(input(100)).tick).toBe(800);
  }, REPLAY_TIMEOUT_MS);

  test("reports the attacker's side: flung monsters, champions, siege", () => {
    expect(later.flung).toEqual({ C1: 300 });
    const [krallen, other] = later.attackerchampion!;
    expect(krallen!.t).toBe(5);
    expect(krallen!.hp).toBeLessThanOrEqual(62000);
    expect(other).toEqual({ t: 3, l: 6, hp: 40000, status: 0 } as never);
    expect(later.attackersiege).toEqual({ jars: { quantity: 2 } });
  }, REPLAY_TIMEOUT_MS);

  test("a main yard has no `destroyed`; the report names the moment it ended", () => {
    expect(later.destroyed).toBeUndefined();
    expect(later.attackreport).toContain("0:06 Flung 300 Pokey, the champion (G5)");
    expect(later.attackreport).toContain("0:50 Left the attack");
    expect(later.defenderDelta.r1).toBeLessThanOrEqual(0);
  }, REPLAY_TIMEOUT_MS);
});

describe("the attacker's cells", () => {
  test("flung monsters leave the first cell first, then the next", () => {
    const { updates, unpaid } = spendFlung(
      [
        { baseid: "1", m: { housed: { C1: 5, C2: 3 }, space: 40 } },
        { baseid: "2", m: { housed: { C1: 10 } } },
      ],
      { C1: 8, C2: 1 }
    );
    expect(updates).toEqual([
      { baseid: "1", m: { housed: { C1: 0, C2: 2 }, space: 40 } },
      { baseid: "2", m: { housed: { C1: 7 } } },
    ]);
    expect(unpaid).toEqual({});
  }, REPLAY_TIMEOUT_MS);

  test("anything the cells no longer hold is reported, not invented", () => {
    const { updates, unpaid } = spendFlung([{ baseid: "1", m: { housed: { C1: 2 } } }], { C1: 5, C3: 1 });
    expect(updates[0]!.m.housed).toEqual({ C1: 0 });
    expect(unpaid).toEqual({ C1: 3, C3: 1 });
  }, REPLAY_TIMEOUT_MS);
});

describe("helpers", () => {
  test("a wild monster camp is `wild`, as the client calls it", () => {
    expect(combatKindOf("tribe")).toBe("wild");
    expect(combatKindOf("outpost")).toBe("outpost");
    expect(combatKindOf("main")).toBe("main");
  }, REPLAY_TIMEOUT_MS);

  test("academy levels are read as the client reads them", () => {
    expect(academyLevels({ C1: { level: 4 }, C2: { level: "x" }, C3: null })).toEqual({ C1: 4 });
  }, REPLAY_TIMEOUT_MS);

  test("a siege weapon used spends one", () => {
    expect(siegeAfter({ jars: { quantity: 1 }, vacuum: { quantity: 3 } }, [
      { kind: "siege", t: 1, x: 0, y: 0, weapon: "jars" },
      { kind: "siege", t: 2, x: 0, y: 0, weapon: "jars" },
    ])).toEqual({ jars: { quantity: 0 }, vacuum: { quantity: 3 } });
    expect(siegeAfter(null, [])).toBeUndefined();
  }, REPLAY_TIMEOUT_MS);

  test("buildingdata loses only the traps that fired", () => {
    expect(buildingDataWithout({ "1": { t: 24 }, "2": { t: 1 } }, [1])).toEqual({ "2": { t: 1 } });
  }, REPLAY_TIMEOUT_MS);
});

describe("replayAbandonedAttack at the attacker's Lab ranks (issue #352)", () => {
  const WORMZERS: FlingLog = {
    v: 1,
    seed: 5,
    events: [{ kind: "fling", t: 480, x: -615, y: 115, r: 100, monsters: { C13: 6 } }],
  };
  const at = (powerup: number) =>
    replayAbandonedAttack(
      input(6000, {
        log: WORMZERS,
        attacker: { academy: { C13: { level: 1, powerup } }, champion: [], siege: null },
      })
    );

  test("a ranked Wormzer fights a different battle than a plain one", () => {
    expect(at(3).buildinghealthdata).not.toEqual(at(0).buildinghealthdata);
  }, REPLAY_TIMEOUT_MS);

  test("rank 0 is the same battle as no `powerup` at all", () => {
    const plain = replayAbandonedAttack(
      input(6000, { log: WORMZERS, attacker: { academy: { C13: { level: 1 } }, champion: [], siege: null } })
    );
    expect(at(0).buildinghealthdata).toEqual(plain.buildinghealthdata);
  }, REPLAY_TIMEOUT_MS);
});

describe("replayAbandonedAttack with siege weapons (Inferno WP 6.8)", () => {
  const vacuumAt = (t: number) => ({ kind: "siege" as const, t, x: 0, y: 0, weapon: "vacuum" });
  const looted = (siege: AbandonedInput["attacker"]["siege"], events: FlingLog["events"]) => {
    const outcome = replayAbandonedAttack(
      input(6000, {
        attacker: { academy: {}, champion: [], siege },
        log: { v: 1, seed: 7, events },
      })
    );
    const loot = outcome.attackloot as Record<string, number>;
    return { outcome, total: (loot.r1 ?? 0) + (loot.r2 ?? 0) + (loot.r3 ?? 0) + (loot.r4 ?? 0) };
  };

  test("fights a held weapon at its Lab level and spends it", () => {
    const held = looted({ vacuum: { level: 1, quantity: 1 } }, [vacuumAt(40)]);
    expect(held.total).toBeGreaterThan(0);
    expect(held.outcome.attackersiege).toEqual({ vacuum: { level: 1, quantity: 0 } });
  }, REPLAY_TIMEOUT_MS);

  test("a weapon not held, or used past its stock, does nothing", () => {
    expect(looted({ vacuum: { level: 1, quantity: 0 } }, [vacuumAt(40)]).total).toBe(0);
    expect(looted(null, [vacuumAt(40)]).total).toBe(0);
    // One held, two sent: the second (after the first's 30 s) is not fought.
    const once = looted({ vacuum: { level: 1, quantity: 1 } }, [vacuumAt(40)]).total;
    expect(looted({ vacuum: { level: 1, quantity: 1 } }, [vacuumAt(40), vacuumAt(3000)]).total).toBe(once);
  }, REPLAY_TIMEOUT_MS);
});

describe("a Repeat attack fights on past its plan's end (bug #77, owner's pick A)", () => {
  /** Two Cannon Towers and a Town Hall, the camp `AttackSession.playback.test.ts` watches. */
  const CAMP = {
    "1": { id: 1, t: 20, l: 1, X: 0, Y: 0 },
    "2": { id: 2, t: 20, l: 1, X: 200, Y: 200 },
    "3": { id: 3, t: 14, l: 1, X: -200, Y: 100 },
  };
  /** The playback test's two drops: enough to flatten the camp, given the time. */
  const DROPS: FlingEvent[] = [
    { kind: "fling", t: 80, x: -400, y: 100, r: 100, monsters: { C1: 20 } },
    { kind: "fling", t: 900, x: 400, y: 300, r: 100, monsters: { C1: 15 } },
  ];
  /** Where the web's Watch ends the same battle (`AttackSession.playback.test.ts`): pinned there too. */
  const CAMP_FALLS_AT = 2_269;
  /** The 300 s countdown and Flash's 120 s grace after it, in ticks. */
  const COUNTDOWN = 300 * 80;
  const HARD_RETREAT = (300 + 120) * 80;

  const repeat = (
    events: FlingEvent[],
    tick: number,
    fightOn: boolean,
    { buildingdata = CAMP as AbandonedInput["defender"]["buildingdata"], level = 3 } = {}
  ) =>
    replayAbandonedAttack({
      defender: { type: "tribe", kind: "wild", buildingdata, buildinghealthdata: {}, resources: { r1: 100_000, r2: 100_000, r3: 0, r4: 0 } },
      attacker: { academy: { C1: { level } }, champion: [], siege: null },
      log: { v: 1, seed: 4242, events },
      tick,
      declareWar: false,
      left: false,
      ...(fightOn && { fightOn: true }),
    });

  test("a plan that ended at 12.5 s with the camp standing fights on until the camp falls", () => {
    // The hand-played attack's end, which the repeat used to stop at.
    const stopped = repeat(DROPS, 1_000, false);
    expect(stopped.tick).toBe(1_000);
    expect(stopped.damage).toBeLessThan(100);

    const fought = repeat(DROPS, HARD_RETREAT, true);
    expect(fought.damage).toBe(100);
    expect(fought.tick).toBe(CAMP_FALLS_AT);
    // The first tick it fell, not later: one tick before, it still stood.
    expect(repeat(DROPS, CAMP_FALLS_AT - 1, false).damage).toBeLessThan(100);
    expect(repeat(DROPS, CAMP_FALLS_AT, false)).toEqual({ ...fought, attackreport: expect.any(String) });
  }, REPLAY_TIMEOUT_MS);

  test("a camp that falls before the plan's last drop ends there: the drop is never made", () => {
    const late: FlingEvent[] = [...DROPS, { kind: "fling", t: CAMP_FALLS_AT + 31, x: 400, y: 300, r: 100, monsters: { C1: 5 } }];
    const fought = repeat(late, HARD_RETREAT, true);
    expect(fought.tick).toBe(CAMP_FALLS_AT);
    expect(fought.buildinghealthdata).toEqual(repeat(DROPS, HARD_RETREAT, true).buildinghealthdata);
    // Spent all the same, as every drop of the plan is (`flung` is the log's).
    expect(fought.flung).toEqual({ C1: 40 });
  }, REPLAY_TIMEOUT_MS);

  test("the checkpoint tick only caps it: past the engine's own end a later cap changes nothing", () => {
    expect(repeat(DROPS, 1_000, true).tick).toBe(1_000);
    expect(repeat(DROPS, HARD_RETREAT, true)).toEqual(repeat(DROPS, HARD_RETREAT * 2, true));
  }, REPLAY_TIMEOUT_MS);

  test("a recorded Retreat still ends it at its own tick", () => {
    const retreat: FlingEvent[] = [...DROPS, { kind: "retreat", t: 1_200 }];
    const fought = repeat(retreat, HARD_RETREAT, true);
    expect(fought.tick).toBe(1_200);
    expect(fought.damage).toBeLessThan(100);
    expect(fought.buildinghealthdata).toEqual(repeat(retreat, 1_200, false).buildinghealthdata);
  }, REPLAY_TIMEOUT_MS);

  test("an army that is all dead ends it then, long before the countdown", () => {
    const one: FlingEvent[] = [{ kind: "fling", t: 80, x: -400, y: 100, r: 100, monsters: { C1: 1 } }];
    const fought = repeat(one, HARD_RETREAT, true);
    expect(fought.tick).toBeGreaterThan(1_000);
    expect(fought.tick).toBeLessThan(COUNTDOWN);
    expect(fought.damage).toBeLessThan(100);
    // Nothing more happens after it: the battle run on to the countdown is the same.
    expect(repeat(one, COUNTDOWN, false).buildinghealthdata).toEqual(fought.buildinghealthdata);
  }, REPLAY_TIMEOUT_MS);

  test("an army still fighting when the 300 s run out ends as a hand-played attack does, at the engine's retreat", () => {
    // One level 1 Pokey against a level 10 Town Hall: alive, and never done.
    const hall = { "3": { id: 3, t: 14, l: 10, X: -200, Y: 100 } } as AbandonedInput["defender"]["buildingdata"];
    const one: FlingEvent[] = [
      { kind: "fling", t: 80, x: -400, y: 100, r: 100, monsters: { C1: 1 } },
      // A drop after the countdown lands nothing, by hand or repeated (`DROPZONE.as:53`).
      { kind: "fling", t: COUNTDOWN + 80, x: -400, y: 100, r: 100, monsters: { C1: 5 } },
    ];
    const fought = repeat(one, MAX_CHECKPOINT_TICK, true, { buildingdata: hall, level: 1 });
    expect(fought.tick).toBeGreaterThan(COUNTDOWN);
    expect(fought.tick).toBeLessThanOrEqual(HARD_RETREAT);
    expect(fought.damage).toBeLessThan(100);
    expect(fought).toEqual(repeat(one, MAX_CHECKPOINT_TICK, false, { buildingdata: hall, level: 1 }));
  }, REPLAY_TIMEOUT_MS);

  test("the classes nobody attacks are the web's, so both end the attack on the same yard", () => {
    const web = readFileSync(
      fileURLToPath(new URL("../../../../../web/src/game/combat/rules/sessionEnd.ts", import.meta.url)),
      "utf8"
    );
    const block = /const UNTARGETED_CLASSES[^=]*=\s*new Set<BuildingClass>\(\[([^\]]*)\]\)/.exec(web)?.[1] ?? "";
    const classes = [...block.matchAll(/"([a-z]+)"/g)].map((match) => match[1]);
    expect(classes.length).toBeGreaterThan(0);
    expect(new Set(classes)).toEqual(new Set(UNTARGETED_CLASSES));
  });
});
