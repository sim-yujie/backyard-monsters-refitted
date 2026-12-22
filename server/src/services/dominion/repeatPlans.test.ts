import { describe, expect, test } from "bun:test";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { maxTrainingLevel } from "../../game-data/monsterCatalogue.js";
import { freeRoom, setHoused } from "./armies.js";
import { practiceDropPoints } from "./layout.js";
import { play } from "./play.js";
import type { LiveFlingEvent, PracticeAction } from "./practiceTypes.js";
import { DAY, HOUR } from "./rules.js";
import { buildings, campProfile, distance, newWorld, SIZE, siteAt, wild, type Site, type World } from "./world.js";

const START = 1_800_000_000;
const FEE = 1_000_000;
const ARMY = 7;

const reasonOf = async (work: Promise<unknown>): Promise<Record<string, unknown>> => {
  try { await work; } catch (error) {
    if (error instanceof ClientSafeError) return error.data as Record<string, unknown>;
    throw error;
  }
  throw new Error("Expected a refusal");
};

/** A player beside two Legionnaire camps of level 25, with an outpost out of their reach. */
function makeWorld() {
  const w = newWorld(START, [{ alias: "Iron Mantis", bot: false }, { alias: "Amber Lynx", bot: false }]);
  const seat = w.seats[0]!;
  const trainer = w.sites[seat.home + 1]!;
  // The same kind of camp as the trainer's, with the same layout.
  const other: Site = { ...wild(seat.home + SIZE, 1), level: 25 };
  w.sites[other.id] = other;
  const post = addPost(w, seat.home + 16);
  seat.economy.housed = { C12: ARMY };
  seat.economy.resources = { r1: 1e7, r2: 1e7, r3: 1e7, r4: 1e7 };
  return { w, seat, home: w.sites[seat.home]!, trainer, other, post };
}

/** An outpost with full Housing and the best Flinger. */
function addPost(w: World, cell: number): Site {
  const post: Site = {
    ...wild(cell, 1), kind: "outpost", owner: 0, shield: 0,
    buildings: {
      1: { id: 1, t: 112, l: 1, x: 0, y: 0 },
      2: { id: 2, t: 15, l: 6, x: 200, y: 0 },
      3: { id: 3, t: 15, l: 6, x: 200, y: 200 },
      4: { id: 4, t: 15, l: 6, x: 200, y: -200 },
      5: { id: 5, t: 5, l: 4, x: -200, y: 0 },
    },
  };
  w.sites[cell] = post;
  return post;
}

const drop = (site: Site) => practiceDropPoints(
  buildings(site), { monsters: { C12: ARMY } }, { C12: maxTrainingLevel("C12") }, undefined, "wild",
)[0]!;

/** Play a camp by hand and leave after a second. */
async function byHand(w: World, cell: number, count = ARMY, tick = 80) {
  const site = siteAt(w, cell)!;
  const point = drop(site);
  const { attack } = await play(w, { kind: "begin-attack", cell }, w.now);
  const events: LiveFlingEvent[] = [{ kind: "fling", t: 5, r: 0, ...point, monsters: { C12: count } }];
  return play(w, { kind: "attack-progress", cell, attackId: attack!.id, tick, events, finish: true }, w.now);
}

const planOf = async (w: World, cell: number, slot = 0) =>
  (await play(w, { kind: "repeat-plan", cell }, w.now, slot)).repeatPlan!;
const repeat = async (w: World, cell: number, shown: Partial<Extract<PracticeAction, { kind: "repeat" }>> = {}) =>
  play(w, { kind: "repeat", cell, ...shown }, w.now);

describe("repeat attack", () => {
  test("a plan played on one camp repeats on another of its kind, to the battle's end", async () => {
    const { w, seat, trainer, other } = makeWorld();
    const stopped = await byHand(w, trainer.id);
    expect(Object.keys(seat.plans!)).toEqual(["1:25"]);
    setHoused(w, w.sites[seat.home]!, { C12: ARMY });
    seat.economy.resources = { r1: 0, r2: 0, r3: FEE, r4: 0 };

    const plan = await planOf(w, other.id);
    expect(plan).toMatchObject({
      plan: { tribe: "Legionnaire", level: 25, monsters: { C12: ARMY }, recordedOn: { baseid: String(trainer.id) } },
      fee: FEE, missing: [], moves: [], movesKey: null, fresh: true, damage: 0, repeats: { left: 99, cap: 100, nextBackAt: START + DAY },
    });
    const view = await repeat(w, other.id, { recordedAt: plan.plan!.recordedAt, fee: plan.fee });
    const result = view.repeatResult!;
    expect(result).toMatchObject({ level: 25, flung: { C12: ARMY }, fee: FEE, moved: [], repeats: { left: 98 } });
    // The hand attack left after a second. The Repeat fights on.
    expect(result.damageAfter).toBeGreaterThan(stopped.yard!.damage);
    expect(view.lastBattle?.cell).toBe(other.id);
    expect(view.attacksLeft).toBe(98);
    expect(seat.economy.housed).toEqual({});
    expect(seat.economy.resources.r3).toBe(result.loot.r3);
    // A Repeat is not played by hand, so the plan stays the old one.
    expect(seat.plans!["1:25"]!.cell).toBe(trainer.id);
  }, 20_000);

  test("only an undamaged camp records a plan, and only for its owner", async () => {
    const { w, seat, trainer, other } = makeWorld();
    trainer.health = { 1: 10 };
    trainer.lastHit = w.now;
    await byHand(w, trainer.id, 1);
    expect(seat.plans).toBeUndefined();
    seat.economy.housed = { C12: ARMY };
    await byHand(w, other.id, 1);
    expect(seat.plans?.["1:25"]).toBeDefined();
    expect(w.seats[1]!.plans).toBeUndefined();
    const theirs = await play(w, { kind: "repeat-plan", cell: w.seats[1]!.home + 1 }, w.now, 1);
    expect(theirs.repeatPlan!.plan).toBeNull();
    expect(JSON.stringify(theirs)).not.toContain('"plans"');
  }, 20_000);

  test("a refused repeat spends nothing", async () => {
    const { w, seat, trainer, other, home } = makeWorld();
    await byHand(w, trainer.id);
    setHoused(w, home, { C12: ARMY });
    const at = seat.plans!["1:25"]!.at;
    const refusals: [string, (copy: World) => void, object?][] = [
      ["missing", (copy) => { copy.seats[0]!.economy.housed = { C12: ARMY - 1 }; }],
      ["missing", (copy) => { copy.seats[0]!.economy.resources.r3 = FEE - 1; }],
      ["planChanged", () => {}, { recordedAt: at - 1 }],
      ["planChanged", () => {}, { fee: 1 }],
      ["noPlan", (copy) => { delete copy.seats[0]!.plans; }],
      // The drop now lands on a building, which only the battle can tell.
      ["planOnBuilding", (copy) => {
        const plan = copy.seats[0]!.plans!["1:25"]!.plan as unknown as { events: LiveFlingEvent[] };
        const [hall] = Object.values(buildings(copy.sites[other.id]!)).filter(({ t }) => t === 14);
        Object.assign(plan.events[0]!, { x: Number(hall!.x) + 30, y: Number(hall!.y) + 30 });
      }],
    ];
    for (const [reason, change, shown] of refusals) {
      const copy = structuredClone(w);
      change(copy);
      const before = structuredClone(copy);
      expect((await reasonOf(repeat(copy, other.id, shown))).reason).toBe(reason);
      expect(copy).toEqual(before);
    }
    seat.usage = { day: 1, attacks: 100, championSwitches: 0 };
    await expect(repeat(w, other.id)).rejects.toThrow("all 100 attacks");
    seat.usage = undefined;
    other.damage = 90;
    await expect(repeat(w, other.id)).rejects.toThrow("take over");
    expect((await reasonOf(play(w, { kind: "repeat-plan", cell: w.seats[1]!.home }, w.now))).reason).toBe("notACamp");
  }, 30_000);

  test("an older save keeps its one repeat only if it was on a camp", async () => {
    const { w, seat, trainer } = makeWorld();
    const events: LiveFlingEvent[] = [{ kind: "fling", t: 5, r: 100, ...drop(trainer), monsters: { C12: 2 } }];
    seat.repeat = { cell: trainer.id, events, tick: 300 };
    w.seats[1]!.repeat = { cell: seat.home, events, tick: 300 };
    await play(w, { kind: "refresh" }, w.now);
    expect(seat.plans).toMatchObject({ "1:25": { cell: trainer.id, plan: { tick: 300, events } } });
    expect(w.seats.some((one) => "repeat" in one)).toBe(false);
    expect(w.seats[1]!.plans).toBeUndefined();
  });
});

describe("moving monsters", () => {
  /** The saved army waits in an outpost out of reach. */
  async function scattered() {
    const made = makeWorld();
    const { w, home, trainer, other, post } = made;
    expect(distance(post.id, other.id)).toBeGreaterThan(8);
    expect(campProfile(trainer).level).toBe(campProfile(other).level);
    await byHand(w, trainer.id);
    setHoused(w, home, { C12: 2 });
    setHoused(w, post, { C12: ARMY });
    return made;
  }

  test("a repeat brings the army in first, and only as the player saw it", async () => {
    const { w, seat, home, other, post } = await scattered();
    const plan = await planOf(w, other.id);
    expect(plan.moves).toEqual([{ from: String(post.id), to: String(home.id), monsters: { C12: ARMY - 2 } }]);
    expect(plan.yards[String(home.id)]?.main).toBe(true);
    expect((await reasonOf(repeat(w, other.id))).reason).toBe("movesChanged");
    // The moves and the fee come back when the battle refuses.
    const copy = structuredClone(w);
    const saved = copy.seats[0]!.plans!["1:25"]!.plan as unknown as { events: LiveFlingEvent[] };
    const [hall] = Object.values(buildings(copy.sites[other.id]!)).filter(({ t }) => t === 14);
    Object.assign(saved.events[0]!, { x: Number(hall!.x) + 30, y: Number(hall!.y) + 30 });
    const before = structuredClone(copy);
    expect((await reasonOf(repeat(copy, other.id, { moves: plan.movesKey! }))).reason).toBe("planOnBuilding");
    expect(copy).toEqual(before);

    const { repeatResult } = await repeat(w, other.id, { moves: plan.movesKey! });
    expect(repeatResult!.moved).toEqual(plan.moves);
    expect(post.monsters?.housed).toEqual({ C12: 2 });
    expect(seat.economy.housed).toEqual({});
  }, 20_000);

  test("Move & attack opens the battle with the army in reach, or leaves it where it was", async () => {
    const { w, seat, other, post } = await scattered();
    const offer = (await play(w, { kind: "smart-move", cell: other.id }, w.now)).smartMove!;
    expect(offer).toMatchObject({ verdict: "moves", monsters: { C12: ARMY }, shielded: [], camp: { tribe: "Legionnaire", level: 25 } });
    const before = structuredClone(w);
    expect((await reasonOf(play(w, { kind: "begin-attack", cell: other.id, moves: "old" }, w.now))).reason).toBe("movesChanged");
    other.shield = w.now + HOUR;
    await expect(play(w, { kind: "begin-attack", cell: other.id, moves: offer.movesKey! }, w.now)).rejects.toThrow("protection");
    other.shield = 0;
    expect(w).toEqual(before);
    const { attack } = await play(w, { kind: "begin-attack", cell: other.id, moves: offer.movesKey! }, w.now);
    expect(attack!.housed).toEqual({ C12: ARMY });
    expect(seat.economy.housed).toEqual({ C12: ARMY });
    expect(post.monsters?.housed).toEqual({ C12: 2 });
    // Asking again, after a lost reply, opens the same battle.
    const again = await play(w, { kind: "begin-attack", cell: other.id, moves: offer.movesKey! }, w.now);
    expect(again.attack!.id).toBe(attack!.id);
  }, 20_000);

  test("protected outposts are used last, only with a yes, and never by a repeat", async () => {
    const { w, seat, home, other, post } = await scattered();
    // The home yard has no room, so the army has to gather in the protected outpost.
    const shielded = addPost(w, seat.home + 2);
    shielded.shield = w.now + 12 * HOUR;
    setHoused(w, home, { C12: 2, C1: Math.floor(freeRoom(w, home) / 10) });
    const plan = await planOf(w, other.id);
    expect(plan).toMatchObject({ moves: [], movesKey: null, shielded: [{ baseid: String(shielded.id), ends: shielded.shield }] });
    expect((await reasonOf(repeat(w, other.id))).reason).toBe("shielded");
    const { smartMove } = await play(w, { kind: "smart-move", cell: other.id }, w.now);
    expect(smartMove).toMatchObject({ verdict: "moves", shielded: [{ baseid: String(shielded.id) }] });
    const order = { kind: "begin-attack", cell: other.id, moves: smartMove!.movesKey! } as const;
    expect((await reasonOf(play(w, order, w.now))).reason).toBe("shielded");
    const { attack } = await play(w, { ...order, shields: "use" }, w.now);
    expect(attack!.housed.C12).toBe(ARMY);
    expect(post.monsters?.housed).toEqual({ C12: 2 });
    // Moving in costs no protection. Only flinging does.
    expect(shielded.shield).toBeGreaterThan(w.now);

    // With room at home, the same army leaves the protected outpost alone.
    const roomy = await scattered();
    addPost(roomy.w, roomy.seat.home + 2).shield = roomy.w.now + HOUR;
    expect(await planOf(roomy.w, roomy.other.id)).toMatchObject({ shielded: [], moves: [{ to: String(roomy.home.id) }] });
  }, 20_000);

  test("moves by hand are free, and one bad pair refuses them all", async () => {
    const { w, seat, home, post } = makeWorld();
    const second = addPost(w, seat.home + 18);
    const before = structuredClone(w);
    const send = (...pairs: { from: number; to: number; moved: Record<string, number> }[]) =>
      play(w, { kind: "move-monsters", pairs }, w.now);
    const good = { from: home.id, to: post.id, moved: { C12: 3 } };
    await expect(send(good, { ...good, to: second.id, moved: { C12: 5 } })).rejects.toThrow("does not have those monsters");
    await expect(send(good, { from: home.id, to: w.seats[1]!.home, moved: { C12: 1 } })).rejects.toThrow("own yards");
    await expect(send(good, { from: home.id, to: home.id, moved: { C12: 1 } })).rejects.toThrow();
    expect(w).toEqual(before);
    const view = await send(good, { from: home.id, to: second.id, moved: { C12: 4 } });
    expect(view.armies.map(({ housed }) => housed)).toEqual([{}, { C12: 3 }, { C12: 4 }]);
    expect(seat.economy.resources).toEqual(before.seats[0]!.economy.resources);

    // Another player lands on one outpost: only its monsters are stuck.
    const rival = w.seats[1]!;
    w.now = START + DAY;
    w.elapsedAt = w.now;
    rival.combat = { view: { cell: post.id, endsAt: w.now + 600 }, targetOwner: 0 } as typeof rival.combat;
    await expect(send({ from: post.id, to: home.id, moved: { C12: 1 } })).rejects.toThrow("under attack");
    expect((await send({ from: second.id, to: home.id, moved: { C12: 1 } })).armies[0]!.housed.C12).toBe(1);
  });
});
