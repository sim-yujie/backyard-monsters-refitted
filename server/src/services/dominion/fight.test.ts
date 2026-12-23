import { describe, expect, test } from "bun:test";
import { defenderForcesOf, LandFeature } from "../../game-rules/combat/index.js";
import { maxTrainingLevel } from "../../game-data/monsterCatalogue.js";
import { OUTPOST_PROTECTION_SECONDS, TAKEOVER_GRANT_SECONDS } from "../maproom/v2/takeoverGrant.js";
import { tribeLayoutFor } from "../maproom/v2/tribeLayouts.js";
import { DOMINION_BATTLE_TICK_LIMIT, liveFlingLog, replayDominionLive } from "./battle.js";
import { createEconomy } from "./economy.js";
import { takeArmyCounts } from "./armyCounts.js";
import { fight } from "./fight.js";
import { practiceDropPoints } from "./layout.js";
import { advanceLiveAttack, beginLiveAttack, closeExpiredAttacks } from "./liveAttack.js";
import { DAY, HOUR } from "./rules.js";
import { buildings, groundAt, HOME, inspectYard, PracticeRefusal, viewWorld, wild, type Site, type World } from "./world.js";
import type { LiveFlingEvent, PracticeAction } from "./practiceTypes.js";

const START = 1_800_000_000;
const STOCK = { r1: 10_000_000, r2: 10_000_000, r3: 10_000_000, r4: 10_000_000 };
const army = [{ id: "C12", count: 12, x: -400, y: -350 }];

function makeWorld(): { w: World; camp: Site; rival: Site; post: Site } {
  const now = START + DAY;
  const makeHome = (id: number, owner: number): Site => ({
    ...wild(id, 1), kind: "main", owner, stock: undefined,
    buildings: {
      1: { id: 1, t: 14, l: 4, x: 0, y: 0 },
      2: { id: 2, t: 6, l: 10, x: 150, y: 0 },
      3: { id: 3, t: 51, l: 4, x: 250, y: 0 },
    },
  });
  const home = makeHome(HOME, 0);
  const rival = makeHome(HOME + 2, 1);
  const camp: Site = {
    // Hit an hour ago, so it holds what is left rather than its full amounts.
    ...wild(HOME + 1, 0), stock: { ...STOCK }, lastHit: now - HOUR,
    buildings: { 1: { id: 1, t: 14, l: 4, x: 0, y: 0 }, 2: { id: 2, t: 6, l: 2, x: 150, y: 0 } },
  };
  const post: Site = {
    ...wild(HOME + 3, 1), kind: "outpost", owner: 1,
    buildings: { 1: { id: 1, t: 112, l: 1, x: 0, y: 0 } },
  };
  const seats: World["seats"] = [home, rival].map((site, slot) => {
    const economy = createEconomy(now);
    economy.housed = { C12: 16 };
    economy.resources = { ...STOCK };
    return { home: site.id, alias: slot ? "Amber Beetle" : "Silver Mite", economy, samples: [] };
  });
  return {
    w: {
      startsAt: START, now, elapsedAt: now, revision: 0, turn: 0, raidAt: 0, nextBotAt: 0,
      seats, log: [], basePoints: 0,
      sites: Object.fromEntries([home, camp, rival, post].map((s) => [s.id, s])),
    },
    camp, rival, post,
  };
}

describe("live Dominion combat", () => {
  test("settles a saved battle at the height and land feature served on entry", async () => {
    const { w, post } = makeWorld();
    post.buildings = {
      1: { id: 1, t: 20, l: 1, x: 0, y: 0 },
      2: { id: 2, t: 14, l: 5, x: 200, y: 0 },
    };
    const attacker = w.seats[0]!;
    attacker.economy.housed = { C1: 3 };
    beginLiveAttack(w, 0, post);

    // Model a reserved battle loaded after the map heights changed.
    attacker.combat = JSON.parse(JSON.stringify(attacker.combat));
    const combat = attacker.combat!;
    const { view, attackerChampions } = combat;
    view.seed = 1;
    view.yard.height = 250;
    view.yard.lf = LandFeature.FOREST;
    view.defence = { ...view.defence, land: LandFeature.FOREST };
    const catapult = { catapultLevel: view.catapultLevel, resources: view.attackerResources };
    const events: LiveFlingEvent[] = [{ kind: "fling", t: 0, x: 400, y: 60, r: 0, monsters: { C1: 3 } }];
    const tick = DOMINION_BATTLE_TICK_LIMIT;
    const log = liveFlingLog(view.seed, events, tick, view.housed, attackerChampions, catapult);
    const defender = {
      kind: "outpost" as const,
      buildingdata: view.yard.buildingdata,
      buildinghealthdata: view.yard.buildinghealthdata,
      resources: view.resources,
      height: view.yard.height,
    };
    const expected = await replayDominionLive(defender, attackerChampions, catapult, log, tick, false, view.defence);
    const current = await replayDominionLive({ ...defender, height: groundAt(post.id).height },
      attackerChampions, catapult, log, tick, false, view.defence);
    expect(expected.buildinghealthdata).not.toEqual(current.buildinghealthdata);

    w.now = view.startedAt + DOMINION_BATTLE_TICK_LIMIT / 40;
    const result = await advanceLiveAttack(w, 0, {
      kind: "attack-progress", attackId: view.id, cell: post.id, tick, events, finish: true,
    });
    expect(post.health).toEqual(expected.buildinghealthdata);
    expect(result.lastBattle).toMatchObject({
      yard: { height: 250, lf: LandFeature.FOREST },
      replay: { defence: { land: LandFeature.FOREST } },
    });
  }, 10_000);

  test("native wild bunker levels reach the battle client and both kinds of replay", async () => {
    const expected = defenderForcesOf({
      buildingdata: tribeLayoutFor("abunaki", 35).save.buildingdata,
      academy: tribeLayoutFor("abunaki", 35).save.academy,
      champion: null,
    });
    expect(expected.bunkers["210"]).toEqual({ C5: 4, C8: 10 });
    expect(expected.defenderLevels.C8).toBe(4);
    expect(expected.defenderLevels.C12).toBe(1);

    const { w, camp, rival } = makeWorld();
    const abunaki: Site = { ...wild(camp.id, 3), level: 35 };
    w.sites[camp.id] = abunaki;
    const monsters = { C12: 12 };
    const levels = { C12: maxTrainingLevel("C12") };
    const [drop] = practiceDropPoints(buildings(abunaki), { monsters }, levels, undefined, "wild");
    expect(drop).toBeDefined();

    const autoWorld = structuredClone(w);
    const auto = await fight(autoWorld, 0, autoWorld.sites[abunaki.id]!, [{ id: "C12", count: 12, ...drop! }]);
    expect(auto.lastBattle?.replay).toMatchObject({ defence: expected, levels: { C12: levels.C12 } });

    beginLiveAttack(w, 0, abunaki);
    const attacker = w.seats[0]!;
    const view = attacker.combat!.view;
    expect(view.defence).toEqual(expected);
    attacker.combat = JSON.parse(JSON.stringify(attacker.combat));
    const live = await advanceLiveAttack(w, 0, {
      kind: "attack-progress", attackId: view.id, cell: abunaki.id, tick: 17, finish: true,
      events: [{ kind: "fling", monsters, r: 0, t: 0, ...drop! }],
    });
    expect(live.lastBattle?.replay).toMatchObject({ defence: expected, levels: { C12: levels.C12 } });
    expect(inspectYard(w, w.sites[abunaki.id]!, 0)).not.toHaveProperty("academy");

    beginLiveAttack(w, 0, rival);
    expect(attacker.combat!.view.defence.defenderLevels.C12).toBe(levels.C12);
  }, 10_000);

  test("freezes one seed and pending roster, keeps exact ticks, and lands a retreat once", async () => {
    const { w, camp } = makeWorld();
    const attacker = w.seats[0]!;
    beginLiveAttack(w, 0, camp);
    const initial = attacker.combat!.view;
    beginLiveAttack(w, 0, camp);
    expect(attacker.combat!.view.seed).toBe(initial.seed);
    expect(attacker.usage?.attacks).toBe(1);
    expect(attacker.economy.housed.C12).toBe(16);
    const events: LiveFlingEvent[] = [
      { kind: "fling", monsters: { C12: 12 }, r: 0, t: 17, x: -400, y: -350 },
      { kind: "bomb", id: "tw0", t: 55, x: 35, y: 35 },
    ];
    const draft = { kind: "attack-progress", tick: 55, cell: camp.id, attackId: initial.id, events } as const;
    await advanceLiveAttack(w, 0, draft);
    await expect(fight(w, 1, camp, army)).rejects.toThrow("already in a battle");
    // PostgreSQL jsonb sorting and undefined fields don't break append-only equality.
    attacker.combat = JSON.parse(JSON.stringify(attacker.combat));
    await expect(advanceLiveAttack(w, 0, { ...draft, events: [events[1]!] })).rejects.toThrow("clock");
    await expect(advanceLiveAttack(w, 0, {
      ...draft, events: [{ ...events[0]!, t: 18 }, events[1]!],
    })).rejects.toThrow("earlier order");
    await expect(advanceLiveAttack(w, 0, { ...draft, tick: 5000 })).rejects.toThrow("clock");

    w.now += 15;
    const final = { ...draft, tick: 1981, events: [...events, { kind: "retreat", t: 1981 }], finish: true } as const;
    const result = await advanceLiveAttack(w, 0, final);
    expect(result.lastBattle?.replay).toMatchObject({ seed: initial.seed, events: [
      { kind: "fling", t: 17, r: expect.any(Number) }, { kind: "bomb", t: 55 }, { kind: "retreat", t: 1981 },
    ] });
    expect(attacker.combat).toBeUndefined();
    expect(attacker.economy.housed.C12).toBe(4);
    expect(attacker.usage?.attacks).toBe(1);
    expect(await advanceLiveAttack(w, 0, final)).toEqual(result);
    expect(attacker.economy.housed.C12).toBe(4);
    expect(attacker.plans?.["1:25"]).toMatchObject({ cell: camp.id, at: w.now, plan: { events: [{ kind: "fling" }, { kind: "bomb" }, { kind: "retreat" }] } });
  }, 10_000);

  test("settles committed waves after their attacker disconnects", async () => {
    const { w, camp, rival } = makeWorld();
    const attacker = w.seats[0]!;
    beginLiveAttack(w, 0, camp);
    const { id } = attacker.combat!.view;
    const checkpoint: PracticeAction = {
      kind: "attack-progress", attackId: id, cell: camp.id, tick: 17,
      events: [{ kind: "fling", monsters: { C12: 12 }, r: 0, t: 17, x: -400, y: -350 }],
    };
    await advanceLiveAttack(w, 0, checkpoint);
    expect(() => beginLiveAttack(w, 0, rival)).toThrow("already in a battle");
    w.now = attacker.combat!.view.endsAt;
    await closeExpiredAttacks(w);
    expect(attacker.combat).toBeUndefined();
    expect(attacker.economy.housed.C12).toBe(4);
    expect(camp.damage).toBe(100);
    expect(attacker.usage?.attacks).toBe(1);
    expect((await advanceLiveAttack(w, 0, checkpoint)).lastBattle).toBeDefined();
  }, 10_000);
});

describe("Monster Dominion practice attack settlement", () => {
  test("charges accepted deployments, keeps the old yard for playback, and records the repeat plan", async () => {
    const { w, camp } = makeWorld();
    const p = w.seats[0]!;
    w.sites[p.home]!.shield = w.now + HOUR;
    camp.repairs = w.now + 600;
    camp.buildings![1]!.rE = 1;
    const blocked = { id: "C12", count: 4, x: 35, y: 35 };
    const reply = await fight(w, 0, camp, [blocked, ...army]);

    expect(camp.damage).toBe(100);
    expect(camp.health["1"]).toBe(0);
    expect(camp.buildings![1]!.rE).toBeUndefined();
    expect(camp.repairs).toBe(0);
    expect(camp.lastHit).toBe(w.now);
    expect(camp.stock!.r1).toBeLessThan(STOCK.r1);
    expect(p.economy.points).toBeGreaterThan(0);
    expect(p.economy.housed.C12).toBe(4);
    expect(p.usage?.attacks).toBe(1);
    expect(w.sites[p.home]!.shield).toBe(0);
    expect(p.plans?.["1:25"]).toMatchObject({ cell: camp.id, plan: { events: [{ kind: "fling", monsters: { C12: 12 } }] } });
    expect(reply.lastBattle).toMatchObject({
      cell: camp.id, yard: { damage: 0, buildinghealthdata: {}, buildingdata: { 1: { rE: 1 } } }, resources: STOCK,
      replay: { events: [expect.objectContaining({ monsters: { C12: 12 } })] },
    });
    expect(w.log[0]!.message).toBe(reply.message);
  }, 10_000);

  test("no budget, an unavailable target, insufficient housing, and a refused drop have no effect", async () => {
    const { w, camp, rival } = makeWorld();
    const p = w.seats[0]!;
    w.now = START;
    const beforePvp = structuredClone(w);
    await expect(fight(w, 0, rival, army)).rejects.toThrow("Player attacks open on Day 2.");
    expect(w).toEqual(beforePvp);

    w.now = START + DAY;
    p.usage = { day: 2, attacks: 100, championSwitches: 0 };
    await expect(fight(w, 0, camp, army)).rejects.toThrow("100 attacks");
    p.usage = undefined;
    camp.shield = w.now + HOUR;
    await expect(fight(w, 0, camp, army)).rejects.toThrow("damage protection");
    camp.shield = 0;
    const before = structuredClone(w);
    await expect(fight(w, 0, camp, [...army, ...army])).rejects.toThrow("more monsters");
    await expect(fight(w, 0, camp, [{ ...army[0]!, x: 30, y: 30 }])).rejects.toBeInstanceOf(PracticeRefusal);
    expect(w).toEqual(before);
  }, 10_000);

  test("an outpost falls to one claimant while the eight-hour shield waits behind the claim", async () => {
    const { w, post } = makeWorld();
    await fight(w, 0, post, army);
    expect(post.damage).toBeGreaterThanOrEqual(90);
    expect(post.grant).toBe(0);
    expect(post.lastHit).toBe(w.now);
    expect(post.shield).toBe(w.now + TAKEOVER_GRANT_SECONDS + OUTPOST_PROTECTION_SECONDS);
  }, 10_000);

  test("bots spend the same quota, loot mature yards and omit browser playback", async () => {
    const { w } = makeWorld();
    const home = w.sites[HOME]!;
    // The small fixture has no cage, so only the buildings defend this attack.
    const answer = await fight(w, 1, home, army);
    expect(answer.lastBattle).toBeUndefined();
    expect(home.damage).toBe(100);
    expect(home.shield).toBe(w.now + 36 * HOUR);
    expect(w.seats[0]!.economy.resources.r1).toBeLessThan(STOCK.r1);
    expect(w.seats[1]!.usage?.attacks).toBe(1);
    expect(w.log[0]!.message).toContain("Amber Beetle attacked your yard");
    expect(w.seats[0]!.defence?.yard.mine).toBe(true);
  }, 10_000);

  test("a shot-only attack pays for the accepted shot and is nothing to repeat", async () => {
    const { w, camp } = makeWorld();
    const p = w.seats[0]!;
    camp.stock = { r1: 0, r2: 0, r3: 0, r4: 0 };
    const shots = [{ id: "tw0", x: 50, y: 50, at: 4 }, { id: "pb0", x: 900, y: -900, at: 0 }];
    const reply = await fight(w, 0, camp, [], shots);
    expect(p.economy.resources).toEqual({ ...STOCK, r1: STOCK.r1 - 10_000 });
    expect(p.economy.housed.C12).toBe(16);
    expect(p.usage?.attacks).toBe(1);
    expect(p.plans).toBeUndefined();
    expect(reply.lastBattle?.replay).toMatchObject({ events: [{ kind: "bomb", id: "tw0", t: 320 }] });
    expect(reply.message).toContain("1 order was skipped.");
  }, 10_000);

  test("separate human seats receive their own view of the same anonymous replay", async () => {
    const { w } = makeWorld();
    w.shared = true;
    w.seats.forEach((seat) => { seat.bot = false; });
    const home = w.sites[HOME]!;
    const [owner, attacker] = w.seats;
    const reply = await fight(w, 1, home, [{ ...army[0]!, at: 5 }]);
    expect(reply.lastBattle?.yard.mine).toBe(false);
    expect(reply.lastBattle?.yard.name).toBe(owner!.alias);
    expect(attacker!.plans).toBeUndefined();
    expect(owner!.defence?.yard.mine).toBe(true);
    expect(owner!.defence?.replay).toEqual(reply.lastBattle?.replay);
    // The owner can watch it from any yard of their own; nobody else is sent it.
    const post = { ...home, id: HOME + 1, owner: 0, kind: "outpost" as const };
    w.sites[post.id] = post;
    expect(viewWorld(w, post, "", 0).lastBattle).toBe(owner!.defence!);
    expect(viewWorld(w, home, "", 0).lastBattle).toBe(owner!.defence!);
    expect(viewWorld(w, home, "", 1).lastBattle).toBeUndefined();
    expect(viewWorld(w, undefined, "", 0).lastBattle).toBeUndefined();
    expect(attacker!.log?.[0]?.message).toContain("You attacked Silver Mite");
    expect(owner!.log?.[0]?.message).toContain("Amber Beetle attacked your yard");
  }, 10_000);

  test("a player's army is counted, a bot's or a practice one is not", async () => {
    const { w, camp, rival } = makeWorld();
    await fight(w, 0, camp, army);
    expect(takeArmyCounts(w)).toEqual([]);

    const shared = makeWorld();
    shared.w.shared = true;
    shared.w.seats.forEach((seat, slot) => { seat.bot = slot === 1; });
    await fight(shared.w, 1, shared.w.sites[HOME]!, army);
    expect(takeArmyCounts(shared.w)).toEqual([]);

    const other = makeWorld();
    other.w.shared = true;
    other.w.seats.forEach((seat) => { seat.bot = false; });
    await fight(other.w, 0, other.camp, army);
    const [onCamp, ...more] = takeArmyCounts(other.w);
    expect(more).toEqual([]);
    expect(onCamp).toMatchObject({
      slot: 0, target: null, mode: "camp", baseType: "tribe", tribe: "legionnaire", campLevel: 25, repeat: false,
      damageBefore: 0, damageAfter: other.camp.damage, now: other.w.now, battle: { flung: { C12: 12 } },
    });
    expect(onCamp!.battle!.attackers!.find((row) => row.monsterId === "C12")).toMatchObject({ sent: 12, level: maxTrainingLevel("C12") });
    expect(takeArmyCounts(other.w)).toEqual([]);

    const versus = makeWorld();
    versus.w.shared = true;
    versus.w.seats.forEach((seat) => { seat.bot = false; });
    await fight(versus.w, 0, versus.w.sites[rival.id]!, army);
    expect(takeArmyCounts(versus.w)).toMatchObject([{ slot: 0, target: 1, mode: "player", baseType: "main", tribe: null, campLevel: null }]);
  }, 20_000);

  test("a scout never sees foreign traps or bunker contents, but the committed battle uses them", async () => {
    const { w, rival } = makeWorld();
    rival.buildings!["4"] = { id: 4, t: 24, l: 1, x: -170, y: -145 };
    rival.buildings!["5"] = { id: 5, t: 22, l: 1, x: -100, y: 150, m: { C3: 1 } };
    rival.buildings!["6"] = { id: 6, t: 1, l: 10, x: 250, y: -200, st: 10_000 };
    rival.health = { 9: 0 };

    const own = inspectYard(w, rival, 1);
    const scout = inspectYard(w, rival, 0);
    expect(own.buildingdata["4"]?.t).toBe(24);
    expect(own.buildingdata["5"]?.m).toEqual({ C3: 1 });
    expect(own.champion).toHaveLength(2);
    expect(scout.buildingdata["4"]).toBeUndefined();
    expect(scout.buildingdata["5"]?.m).toBeUndefined();
    expect(scout.buildingdata["5"]).toMatchObject({ x: -100, y: 150, X: -100, Y: 150 });
    expect(scout.buildingdata["6"]?.st).toBeUndefined();
    expect(scout.buildinghealthdata["9"]).toBeUndefined();
    expect(scout.champion).toEqual([]);

    const attack = await fight(w, 0, rival, army);
    expect(attack.lastBattle?.yard.buildingdata["4"]?.t).toBe(24);
    expect(attack.lastBattle?.replay).toMatchObject({ defence: { bunkers: { 5: { C3: 1 } } } });
  }, 10_000);
});
