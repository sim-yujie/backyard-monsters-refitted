import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import type { BaseLoadResponse, ChampionSaveEntry } from "@/api/types";
import { TICKS_PER_SECOND } from "@/game/combat/rules";
import { AttackSession } from "./AttackSession";
import {
  eventYardOutcome,
  attackLootOf,
  attackReportOf,
  buildAttackSave,
  defenderChampionsAfter,
  buildingDataAfter,
  clockOf,
  describeOutcome,
  attackerSiegeAfter,
  forKeepalive,
  monsterUpdateOf,
  reportLine,
  summariseAttack,
  targetLabel,
} from "./attackSave";
import type { AttackTarget } from "./attackTarget";

/**
 * The save payload, key by key against `docs/design/attack-flow.md` §5.2's
 * table (WP6's unit-test focus), built from a real session: two flings
 * against the sandbox yard, a few seconds of battle, then a retreat.
 */

const SANDBOX = fileURLToPath(new URL("../../../test/fixtures/baseload-sandbox-yard.json", import.meta.url));

/** The 575-building sandbox yard, served as a wild camp under attack. */
const sandboxLoad = (): BaseLoadResponse => {
  const raw = JSON.parse(readFileSync(SANDBOX, "utf8")) as BaseLoadResponse;
  return { ...raw, baseid: "22913802241208", basesaveid: 9001, attackid: 4242, type: "tribe" };
};

/** A lone level 1 Cannon Tower at the origin, for the quick cases. */
const towerLoad = (): BaseLoadResponse =>
  ({
    error: 0,
    id: 1,
    baseid: "3502",
    basesaveid: 1,
    worldsize: [800, 800],
    currenttime: 1_700_000_000,
    buildingdata: {
      "1": { id: 1, t: 20, l: 1, X: 0, Y: 0 },
      "7": { id: 7, t: 24, l: 1, X: 300, Y: 300 },
    },
    buildinghealthdata: {},
    resources: { r1: 1000, r2: 0, r3: 0, r4: 0 },
    monsters: { housed: { C1: 4 }, space: 100 },
    champion: [{ t: 1, hp: 500, l: 1, ft: 0, fd: 0, fb: 0, pl: 0, status: 0 }],
    attackid: 77,
  }) as unknown as BaseLoadResponse;

const OWN_CHAMPION: ChampionSaveEntry = { t: 5, hp: 62_000, l: 5, ft: 0, fd: 0, fb: 0, pl: 2, status: 0 };

const targetOf = (overrides: Partial<AttackTarget> = {}): AttackTarget => ({
  baseid: "22913802241208",
  kind: "wild",
  cell: { col: 241, row: 208 },
  name: "Kozu",
  roster: {
    monsters: { C1: 40, C4: 10 },
    levels: { C1: 3 },
    champions: [OWN_CHAMPION],
    flingerLevel: 4,
    catapultLevel: 0,
    resources: null,
    sources: SOURCES,
    siege: SIEGE,
  },
  ...overrides,
});

const play = (session: AttackSession, seconds: number): void => {
  const frames = Math.ceil(seconds * 60);
  for (let frame = 0; frame < frames; frame += 1) session.advance(1 / 60);
};

/** The scripted attack the tests read: two flings, a few seconds, a retreat. */
const scriptedSession = (load: BaseLoadResponse = sandboxLoad()): AttackSession => {
  const session = new AttackSession({ target: targetOf({ load }), seed: 7 });
  session.start();
  play(session, 1);
  session.appendFling({ x: -600, y: 120, monsters: { C1: 30, C4: 5 }, champion: { t: 5, l: 5 } });
  play(session, 2);
  session.appendFling({ x: 200, y: -400, monsters: { C1: 10 } });
  play(session, 3);
  session.retreat();
  return session;
};

const SOURCES = [
  { baseid: "3502", m: { housed: { C1: 25, C4: 10 }, space: 2160, hid: [1, 2] } },
  { baseid: "3503", m: { housed: { C1: 15, C2: 3 }, space: 500 } },
];

const SIEGE = { jars: { quantity: 2, a: 1 }, decoy: { quantity: 1 } };

describe("the save sent as the page goes (#138)", () => {
  it("keeps only the traps still standing in buildingdata, and every other key as it was", () => {
    const session = new AttackSession({ target: targetOf({ load: towerLoad() }), seed: 7 });
    session.start();
    session.appendFling({ x: -600, y: 120, monsters: { C1: 1 } });
    play(session, 1);
    session.leave();
    const payload = buildAttackSave(session);
    const slim = forKeepalive(payload);
    expect(slim.buildingdata).toEqual({ "7": { id: 7, t: 24, l: 1, X: 300, Y: 300 } });
    expect({ ...slim, buildingdata: undefined }).toEqual({ ...payload, buildingdata: undefined });
    expect(payload.attackreport).toContain("0:01 Left the attack");
    // The server's report says it too, and the keepalive copy carries the word (#23, C6).
    expect(payload.left).toBe(true);
    expect(slim.left).toBe(true);
  });

  it("does not say the player left an attack they retreated from", () => {
    const session = new AttackSession({ target: targetOf({ load: towerLoad() }), seed: 7 });
    session.start();
    session.appendFling({ x: -600, y: 120, monsters: { C1: 1 } });
    play(session, 1);
    session.retreat();
    expect(buildAttackSave(session).left).toBeUndefined();
  });
});

describe("a Map Room 1 tribe's save (#132, #161)", () => {
  it("names the tribe, carries no basesaveid, and spends the flung monsters from the main yard", () => {
    const tribeLoad = { ...towerLoad(), baseid: "11" } as Record<string, unknown>;
    delete tribeLoad["basesaveid"];
    const main = { baseid: "5001", m: { housed: { C1: 4, C3: 2 }, space: 40 } };
    const { cell: _cell, ...rest } = targetOf();
    const target: AttackTarget = {
      ...rest,
      baseid: "11",
      mapversion: 1,
      roster: { ...rest.roster, monsters: { C1: 4, C3: 2 }, sources: [main] },
      load: tribeLoad as unknown as BaseLoadResponse,
    };
    const session = new AttackSession({ target, seed: 7 });
    session.start();
    session.appendFling({ x: -600, y: 120, monsters: { C1: 3 } });
    play(session, 1);
    session.retreat();

    const payload = buildAttackSave(session);
    expect(payload.baseid).toBe("11");
    expect(payload.basesaveid).toBeUndefined();
    expect(payload.attackid).toBe(77);
    expect(payload.over).toBe(true);
    expect(payload.destroyed).toBe(0);
    expect(payload.monsterupdate).toEqual([
      { baseid: "5001", m: { housed: { C1: 1, C3: 2 }, space: 40 } },
    ]);
    expect(payload.flinglog).toEqual(session.flingLog());
  });
});

describe("buildAttackSave", () => {
  it("carries every §5.2 key, shaped from the session, the battle and the log", () => {
    const session = scriptedSession();
    const load = session.attackLoad()!;
    const payload = buildAttackSave(session, { nameOf: (id) => (id === "C1" ? "Pokey" : id) });

    expect(payload.baseid).toBe("22913802241208");
    expect(payload.basesaveid).toBe(9001);
    expect(payload.attackid).toBe(4242);
    expect(payload.over).toBe(true);
    // The battle clock the server replays the log to (#23, C3).
    expect(payload.tick).toBe(session.battle()!.state().tick);
    expect(payload.tick).toBeGreaterThan(0);

    // The enemy yard goes back as loaded; only a fired trap would be absent.
    expect(Object.keys(payload.buildingdata!)).toHaveLength(Object.keys(load.buildingdata!).length);
    expect(payload.buildinghealthdata).toEqual(session.battle()!.state().health);
    for (const health of Object.values(payload.buildinghealthdata!)) {
      expect(Number.isInteger(health)).toBe(true);
    }

    expect(payload.damage).toBe(Math.round(session.state().damagePercent * 100) / 100);
    expect(payload.damage).toBeGreaterThanOrEqual(0);
    expect(payload.destroyed).toBe(0);

    // The defender's housing and champions, unchanged, and our champion's hp.
    expect(payload.monsters).toEqual(load.monsters);
    expect(payload.champion).toEqual(load.champion);
    expect(payload.attackerchampion).toHaveLength(1);
    expect(payload.attackerchampion![0]!.t).toBe(5);
    expect(payload.attackerchampion![0]!.hp).toBe(Math.floor(session.championsHpAfter()[5]!));
    expect(payload.attackerchampion![0]!.hp).toBeGreaterThan(0);

    // 40 Pokeys and 5 Finks spent, first cell first.
    expect(payload.monsterupdate).toEqual([
      { baseid: "3502", m: { housed: { C1: 0, C4: 5 }, space: 2160, hid: [1, 2] } },
      { baseid: "3503", m: { housed: { C1: 0, C2: 3 }, space: 500 } },
    ]);

    // Loot as whole units; the defender's delta negative, or zero.
    const battleState = session.battle()!.state();
    for (const key of ["r1", "r2", "r3", "r4"] as const) {
      expect(payload.attackloot![key]).toBe(Math.floor(battleState.loot[key]));
      expect(payload.resources![key]).toBe(-Math.floor(battleState.defenderLoss[key]));
      expect(payload.resources![key]).toBeLessThanOrEqual(0);
    }

    expect(payload.flinglog).toEqual(session.flingLog());
    expect(typeof payload.attackreport).toBe("string");
    // No siege weapon was used, so the inventory goes back as loaded.
    expect(payload.attackersiege).toEqual(SIEGE);
  });

  it("sends the log's three events as three report lines plus the result", () => {
    const session = scriptedSession();
    const payload = buildAttackSave(session, { nameOf: (id) => ({ C1: "Pokey", C4: "Fink" })[id] ?? id });
    const lines = payload.attackreport!.split("\n");
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe("0:01 Flung 30 Pokey, 5 Fink, the champion (G5) at (-600, 120)");
    expect(lines[1]).toBe("0:03 Flung 10 Pokey at (200, -400)");
    expect(lines[2]).toBe("0:06 Retreated");
    expect(lines[3]).toMatch(/^Result: \d+% damage, \d+ buildings destroyed, looted \d+ twigs/);
  });

  it("round-trips the fling log through JSON as the §3.10 shape", () => {
    const session = scriptedSession();
    const payload = buildAttackSave(session);
    const wire = JSON.parse(JSON.stringify(payload.flinglog)) as { v: number; seed: number; events: unknown[] };
    expect(wire).toEqual(session.flingLog());
    expect(wire.v).toBe(1);
    expect(wire.seed).toBe(7);
    expect(wire.events).toHaveLength(3);
    expect(wire.events[0]).toMatchObject({
      kind: "fling",
      t: TICKS_PER_SECOND,
      x: -600,
      y: 120,
      monsters: { C1: 30, C4: 5 },
      champion: { t: 5, l: 5 },
    });
    expect(wire.events[2]).toEqual({ kind: "retreat", t: 6 * TICKS_PER_SECOND });
  });

  it("leaves bomb spend out of attackloot and sends the bomb in the log for the server to charge", () => {
    const session = new AttackSession({ target: targetOf({ load: towerLoad() }), seed: 1 });
    session.start();
    play(session, 0.5);
    session.appendBomb({ x: 0, y: 0, id: "tw0" });
    play(session, 1);
    session.retreat();
    const payload = buildAttackSave(session);
    // Flash netted the 10,000-twig cost into attackloot; the server now charges
    // it from the log (#90), so netting it here too would charge it twice.
    const battleState = session.battle()!.state();
    for (const key of ["r1", "r2", "r3", "r4"] as const) {
      expect(payload.attackloot![key]).toBe(Math.floor(battleState.loot[key]));
      expect(payload.attackloot![key]).toBeGreaterThanOrEqual(0);
    }
    const log = payload.flinglog as { events: { kind: string; id?: string }[] };
    expect(log.events.filter((event) => event.kind === "bomb")).toEqual([
      expect.objectContaining({ kind: "bomb", id: "tw0" }),
    ]);
  });

  it("still builds a closing save when nothing was flung", () => {
    const session = new AttackSession({ target: targetOf({ load: towerLoad() }), seed: 1 });
    session.start();
    play(session, 0.5);
    session.retreat();
    const payload = buildAttackSave(session);
    expect(payload.over).toBe(true);
    expect(payload.attackid).toBe(77);
    expect(payload.damage).toBe(0);
    expect(payload.destroyed).toBe(0);
    expect(payload.buildinghealthdata).toEqual({});
    expect(payload.attackloot).toEqual({ r1: 0, r2: 0, r3: 0, r4: 0 });
    expect(payload.resources).toEqual({ r1: -0, r2: -0, r3: -0, r4: -0 });
    expect(payload.monsterupdate).toEqual([
      { baseid: "3502", m: SOURCES[0]!.m },
      { baseid: "3503", m: SOURCES[1]!.m },
    ]);
    expect(payload.attackerchampion).toEqual([OWN_CHAMPION]);
    expect(payload.attackreport).toBe(
      "0:00 Retreated\nResult: 0% damage, 0 buildings destroyed, looted 0 twigs, 0 pebbles, 0 putty, 0 goo.",
    );
  });

  it("omits destroyed for a main yard, and the champion, siege and source keys when there are none", () => {
    const session = new AttackSession({
      target: targetOf({
        kind: "main",
        load: { ...towerLoad(), champion: null, monsters: null },
        roster: { monsters: { C1: 3 }, levels: {}, champions: [], flingerLevel: 4, catapultLevel: 0, sources: [], siege: null, resources: null },
      }),
      seed: 1,
    });
    session.start();
    session.retreat();
    const payload = buildAttackSave(session);
    expect(payload.destroyed).toBeUndefined();
    expect(payload.champion).toBeUndefined();
    expect(payload.attackerchampion).toBeUndefined();
    expect(payload.attackersiege).toBeUndefined();
    expect(payload.monsters).toBeUndefined();
    expect(payload.monsterupdate).toEqual([]);
  });

  it("spends one siege weapon per siege event in attackersiege", () => {
    const session = new AttackSession({ target: targetOf({ load: towerLoad() }), seed: 1 });
    session.start();
    session.appendSiege({ x: 0, y: 0, weapon: "jars" });
    session.appendSiege({ x: 0, y: 0, weapon: "vacuum" });
    session.retreat();
    expect(buildAttackSave(session).attackersiege).toEqual({ jars: { quantity: 1, a: 1 }, decoy: { quantity: 1 } });
    expect(attackerSiegeAfter(null, [])).toBeUndefined();
    expect(
      attackerSiegeAfter({ jars: { quantity: 0 } }, [{ kind: "siege", t: 0, x: 0, y: 0, weapon: "jars" }]),
    ).toEqual({ jars: { quantity: 0 } });
  });

  it("keeps the champion's health when it walked home or was retreated, and zeroes it on a death", () => {
    // Sixty Pokeys and the champion flatten the lone tower, which ends the
    // attack on the spot (#71); the champion is still on the field with the
    // health it had, and that, not 0, is what the save carries.
    const walkedHome = new AttackSession({
      target: targetOf({
        load: towerLoad(),
        roster: { monsters: { C1: 60 }, levels: {}, champions: [OWN_CHAMPION], flingerLevel: 4, catapultLevel: 0, sources: [], siege: null, resources: null },
      }),
      seed: 1,
    });
    walkedHome.start();
    walkedHome.appendFling({ x: -100, y: -100, monsters: { C1: 60 }, champion: { t: 5, l: 5 } });
    play(walkedHome, 120);
    expect(walkedHome.state().phase).toBe("ended");
    expect(walkedHome.state().endReason).toBe("destroyed");
    expect(walkedHome.state().creepsAlive).toBeGreaterThan(0);
    const kept = buildAttackSave(walkedHome).attackerchampion![0]!.hp;
    expect(kept).toBeGreaterThan(0);
    expect(kept).toBeLessThanOrEqual(OWN_CHAMPION.hp);

    // A retreat mid-battle likewise keeps what the champion had.
    const retreated = scriptedSession();
    expect(retreated.championsHpAfter()[5]).toBeGreaterThan(0);

    // The champion alone against a ring of Sniper Towers dies, and the save says so.
    const ring: Record<string, unknown> = {};
    for (let i = 0; i < 24; i += 1) {
      const angle = (i / 24) * Math.PI * 2;
      ring[String(i + 1)] = { id: i + 1, t: 21, l: 5, X: Math.round(Math.cos(angle) * 400), Y: Math.round(Math.sin(angle) * 400) };
    }
    const died = new AttackSession({
      target: targetOf({
        load: { ...towerLoad(), buildingdata: ring } as BaseLoadResponse,
        roster: { monsters: {}, levels: {}, champions: [OWN_CHAMPION], flingerLevel: 4, catapultLevel: 0, sources: [], siege: null, resources: null },
      }),
      seed: 1,
    });
    died.start();
    died.appendFling({ x: 0, y: 0, monsters: {}, champion: { t: 5, l: 5 } });
    play(died, 100);
    expect(died.state().creepsKilled).toBe(1);
    expect(died.state().endReason).toBe("exhausted");
    expect(died.championsHpAfter()).toEqual({ 5: 0 });
    expect(buildAttackSave(died).attackerchampion![0]!.hp).toBe(0);
    expect(buildAttackSave(died).attackerchampion![1]).toBeUndefined();
  });

  it("refuses a session that was never loaded", () => {
    const session = new AttackSession({ target: targetOf(), seed: 1 });
    expect(() => buildAttackSave(session)).toThrow(/never loaded/);
  });
});

describe("the pieces", () => {
  it("drops fired traps from buildingdata and nothing else", () => {
    const data = towerLoad().buildingdata!;
    expect(Object.keys(buildingDataAfter(data, [7]))).toEqual(["1"]);
    expect(Object.keys(buildingDataAfter(data, []))).toEqual(["1", "7"]);
    expect(buildingDataAfter(null, [7])).toEqual({});
  });

  it("spends flung monsters across source cells in order and keeps the rest of the blob", () => {
    const update = monsterUpdateOf(SOURCES, { C1: 30 });
    expect(update).toEqual([
      { baseid: "3502", m: { housed: { C1: 0, C4: 10 }, space: 2160, hid: [1, 2] } },
      { baseid: "3503", m: { housed: { C1: 10, C2: 3 }, space: 500 } },
    ]);
    // The inputs are not touched.
    expect(SOURCES[0]!.m.housed).toEqual({ C1: 25, C4: 10 });
  });

  it("lists a source cell with no housed map untouched", () => {
    expect(monsterUpdateOf([{ baseid: "9", m: { space: 1 } }], { C1: 5 })).toEqual([
      { baseid: "9", m: { space: 1, housed: {} } },
    ]);
  });

  it("spells one line per event kind", () => {
    const names = (id: string) => (id === "C1" ? "Pokey" : id);
    expect(reportLine({ kind: "bomb", t: 2400, x: 180.4, y: -480, id: "pb1" }, names)).toBe(
      "0:30 Fired a pebble bomb (tier 2) at (180, -480)",
    );
    expect(reportLine({ kind: "siege", t: 3100, x: 180, y: -480, weapon: "jars" }, names)).toBe(
      "0:38 Deployed Candy Jars at (180, -480)",
    );
    expect(reportLine({ kind: "fling", t: 0, x: 0, y: 0, r: 100, monsters: { C1: 1, C2: 0 } }, names)).toBe(
      "0:00 Flung 1 Pokey at (0, 0)",
    );
    expect(clockOf(80 * 61)).toBe("1:01");
  });

  it("builds a report from an empty log as the result line alone", () => {
    const session = new AttackSession({ target: targetOf({ load: towerLoad() }), seed: 1 });
    expect(attackReportOf({ v: 1, seed: 1, events: [] }, session.state())).toMatch(/^Result: 0% damage/);
  });

  it("calls a camp won at the takeover threshold and a main yard by its damage", () => {
    // Won with buildings still standing: defeated, not destroyed (#152).
    expect(describeOutcome("wild", "Kozu", 90)).toEqual({ outcome: "Victory! Kozu's camp is defeated.", tone: "win", winAt: 90 });
    expect(describeOutcome("outpost", "Ann", 99.9).outcome).toBe("Victory! Ann's outpost is defeated.");
    expect(describeOutcome("wild", "Kozu", 100)).toEqual({ outcome: "Victory! Kozu's camp is destroyed.", tone: "win", winAt: 90 });
    expect(describeOutcome("outpost", "Ann", 89.9).tone).toBe("lose");
    // The damage and the 90% mark are the end window's bar (owner, desk 18 Dec 2026), not words.
    expect(describeOutcome("outpost", "Ann", 89.9)).toEqual({ outcome: "Ann's outpost still stands.", tone: "lose", winAt: 90 });
    expect(describeOutcome("main", "Bob", 50).tone).toBe("win");
    expect(describeOutcome("main", "Bob", 12.5)).toEqual({ outcome: "Damage dealt to Bob's yard.", tone: "neutral" });
    // "Wild monsters' camp", never "Wild monsters's" (owner, desk 18 Dec 2026).
    expect(describeOutcome("wild", "Wild monsters", 1).outcome).toBe("Wild monsters' camp still stands.");
  });

  it("names the guided start's practice camp as itself, not \"Practice camp's camp\" (#227)", () => {
    expect(describeOutcome("wild", "Practice camp", 100, true)).toEqual({
      outcome: "Victory! The practice camp is destroyed.",
      tone: "win",
      winAt: 90,
    });
    expect(describeOutcome("wild", "Practice camp", 40, true)).toEqual({
      outcome: "The practice camp still stands.",
      tone: "lose",
      winAt: 90,
    });
    // Every other wild camp keeps its wording.
    expect(describeOutcome("wild", "Legionnaire Tribe", 100).outcome).toBe("Victory! Legionnaire Tribe's camp is destroyed.");
  });

  it("labels the target for the battle strip, the practice camp as itself (#227)", () => {
    const practice = { baseid: "1", kind: "wild" as const, name: "Practice camp", mapversion: 1 };
    expect(targetLabel(practice)).toBe("The practice camp");
    expect(targetLabel(practice, false)).toBe("the practice camp");
    // Every other target keeps its wording, Map Room 2's base 1 included.
    expect(targetLabel({ baseid: "3", kind: "wild", name: "Legionnaire Tribe", mapversion: 1 })).toBe(
      "Legionnaire Tribe's camp",
    );
    expect(targetLabel({ ...practice, mapversion: 2 })).toBe("Practice camp's camp");
    expect(targetLabel({ baseid: "9", kind: "outpost", name: "Ann" })).toBe("Ann's outpost");
    expect(targetLabel({ baseid: "8", kind: "main", name: "Bob" })).toBe("Bob's yard");
    // A Moloch tribe is named for its band: no "Moloch's Minions's camp".
    expect(targetLabel({ baseid: "214", kind: "wild", name: "Moloch's Minions", infernoTribe: true })).toBe(
      "Moloch's Minions",
    );
    // Another player's Inferno yard says so (WP 3.5).
    expect(targetLabel({ baseid: "4139", kind: "main", name: "Bob", infernoPlayer: true })).toBe("Bob's Inferno yard");
  });

  it("summarises the ended session for the panel", () => {
    const session = scriptedSession();
    const summary = summariseAttack(session);
    const state = session.state();
    expect(summary).toMatchObject({
      targetName: "Kozu",
      kind: "wild",
      endReason: "retreat",
      tone: "lose",
      damagePercent: state.damagePercent,
      buildingsDestroyed: state.buildingsDestroyed,
      // 575 buildings, 93 of them traps (#72) and 400 walls, which neither
      // count leaves in.
      buildingsTotal: 82,
      inferno: false,
      monstersSent: 45,
      elapsedSeconds: 6,
    });
    expect(summary.monstersSent).toBe(state.creepsFlung);
    expect(summary.monstersLost).toBeLessThanOrEqual(summary.monstersSent + summary.monstersBorn);
    expect(summary.loot).toEqual(state.loot);
    expect(summary.champions).toHaveLength(1);
    expect(summary.champions[0]).toMatchObject({ t: 5, l: 5 });
  });

  it("counts a champion on its own, never as a monster lost (a champion-only attack read 2 of 0)", () => {
    const session = new AttackSession({ target: targetOf({ load: towerLoad() }), seed: 7 });
    session.start();
    session.appendFling({ x: -600, y: 120, monsters: {}, champion: { t: 5, l: 5 } });
    play(session, 2);
    session.retreat();
    const summary = summariseAttack(session);
    expect(summary).toMatchObject({ monstersSent: 0, monstersBorn: 0, monstersLost: 0 });
    expect(summary.champions).toEqual([{ t: 5, l: 5, hp: expect.any(Number) }]);
  });

  it("omits destroyed for a Moloch tribe, an Inferno yard the server derives none for (Inferno WP 2.9)", () => {
    const session = new AttackSession({ target: targetOf({ load: towerLoad(), infernoTribe: true }), seed: 7 });
    session.start();
    session.appendFling({ x: -600, y: 120, monsters: { C1: 1 } });
    play(session, 1);
    session.retreat();
    expect(buildAttackSave(session).destroyed).toBeUndefined();
  });

  it("keeps a Descent fight's whole take, as Inferno loot (Inferno WP 1.13)", () => {
    // A main yard with no room left would cap a surface attack's loot to nothing.
    const full = { ...targetOf().roster, resources: { r1: 100, r2: 100, r3: 100, r4: 100 }, storageCap: 100 };
    const taken = { r1: 3_823, r2: 120, r3: 0, r4: 0 };
    const run = (descentYard?: number) => {
      const target = targetOf({ load: towerLoad(), roster: full, ...(descentYard ? { descentYard } : {}) });
      const session = new AttackSession({ target, seed: 7 });
      session.start();
      session.appendFling({ x: -600, y: 120, monsters: { C1: 1 } });
      play(session, 1);
      session.retreat();
      // The fight's take, as a yard with loot in it would have given it.
      const state = session.state();
      vi.spyOn(session, "state").mockReturnValue({ ...state, loot: taken });
      return summariseAttack(session);
    };
    const descent = run(1);
    expect(descent.inferno).toBe(true);
    expect(descent.loot).toEqual(taken);
    const surface = run();
    expect(surface.inferno).toBe(false);
    expect(surface.loot).toEqual({ r1: 0, r2: 0, r3: 0, r4: 0 });
    expect(surface.lootTaken).toEqual(taken);
  });

  it("counts the server's loot extras in the summary, never in the save", () => {
    const session = new AttackSession({ target: targetOf({ load: { ...towerLoad(), lootextras: { alliance: 10, plunder: 30 } } }), seed: 7 });
    session.start();
    session.appendFling({ x: -600, y: 120, monsters: { C1: 1 } });
    play(session, 1);
    session.retreat();
    const state = session.state();
    vi.spyOn(session, "state").mockReturnValue({ ...state, loot: { r1: 5_000, r2: 0, r3: 0, r4: 0 } });
    expect(summariseAttack(session)).toMatchObject({ lootTaken: { r1: 7_150, r2: 0, r3: 0, r4: 0 }, plundered: true });
    expect(buildAttackSave(session).attackloot).toEqual(attackLootOf(session.battle()!.state()));
  });
});

describe("the defence in the save (#195, #310)", () => {
  const gorgo: ChampionSaveEntry = { t: 1, l: 2, hp: 5000, pl: 0, status: 0, fd: 0, ft: 0, fb: 0 };
  const drull: ChampionSaveEntry = { ...gorgo, t: 2, hp: 700 };

  it("sends the caged champion at the health the battle left it, and every other as loaded", () => {
    expect(defenderChampionsAfter([gorgo, drull], [{ t: 1, hp: 1234.9 }])).toEqual([
      { ...gorgo, hp: 1234 },
      drull,
    ]);
    expect(defenderChampionsAfter([gorgo, drull], [{ t: 1, hp: 0 }])[0]!.hp).toBe(0);
  });

  it("sends each of two caged champions at its own health", () => {
    const krallen: ChampionSaveEntry = { ...gorgo, t: 5, hp: 9000 };
    expect(
      defenderChampionsAfter([krallen, drull, gorgo], [
        { t: 5, hp: 0 },
        { t: 1, hp: 321 },
      ]),
    ).toEqual([{ ...krallen, hp: 0 }, drull, { ...gorgo, hp: 321 }]);
  });

  it("sends them all as loaded when none defended", () => {
    expect(defenderChampionsAfter([gorgo], [])).toEqual([gorgo]);
  });

  it("says in the report when the defending champion fell", () => {
    const session = new AttackSession({ target: targetOf({ load: towerLoad() }), seed: 7 });
    session.start();
    session.appendFling({ x: -600, y: 120, monsters: { C1: 1 } });
    play(session, 1);
    session.retreat();
    const state = session.state();
    expect(attackReportOf(session.flingLog(), state, undefined, 1)).toContain("The defending champion fell.");
    expect(attackReportOf(session.flingLog(), state, undefined, 2)).toContain(
      "Both defending champions fell.",
    );
    expect(attackReportOf(session.flingLog(), state)).not.toMatch(/champions? fell/);
  });
});

describe("a Brukkarg event yard's outcome line (beta 12)", () => {
  it("Brukkarg War's is won on 90% damage, with the mark on the bar", () => {
    expect(eventYardOutcome("brukwar", "Brukkarg", true)).toEqual({ outcome: "Victory! Brukkarg's yard is destroyed.", tone: "win", winAt: 90 });
    expect(eventYardOutcome("brukwar", "Brukkarg", false)).toEqual({
      outcome: "Brukkarg's yard still stands. Deal 90% damage to win.",
      tone: "lose",
      winAt: 90,
    });
  });

  it("Creature Carnage's stays won on its Town Hall, with no word of 90%", () => {
    expect(eventYardOutcome("carnage", "Brukkarg", true)).toEqual({ outcome: "Victory! Brukkarg's Town Hall is down.", tone: "win" });
    const standing = eventYardOutcome("carnage", "Brukkarg", false);
    expect(standing).toEqual({ outcome: "Brukkarg's Town Hall still stands. Bring it down to win.", tone: "lose" });
  });
});
