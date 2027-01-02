import { describe, expect, test } from "bun:test";

import { closeExpiredAttacks, advanceLiveAttack, beginLiveAttack } from "./liveAttack.js";
import { play } from "./play.js";
import type { LiveFlingEvent } from "./practiceTypes.js";
import { DAY, EMPTY_ATTACK_GRACE_SECONDS, EMPTY_ATTACK_SECONDS, EMPTY_ATTACK_WAIT_SECONDS } from "./rules.js";
import { capture } from "./play.js";
import { combatantBusy, HOME, newWorld, takeAlerts, viewWorld, wild, yardUnderAttack, type Site } from "./world.js";

const START = 1_900_000_000;
const NOW = START + DAY;
const CLOSES = EMPTY_ATTACK_SECONDS + EMPTY_ATTACK_GRACE_SECONDS;

/** Three players. Seat 1 owns an outpost next to seat 0, seat 2 owns a yard in range of nothing special. */
const makeWorld = () => {
  const w = newWorld(START, ["Amber Lynx", "Bronze Newt", "Copper Wren"].map(alias => ({ alias, bot: false })));
  w.now = w.elapsedAt = NOW;
  for (const seat of w.seats) {
    seat.economy.lastAt = seat.economy.incomeAt = NOW;
    seat.economy.housed = { C12: 10, C1: 5 };
  }
  const post: Site = {
    ...wild(HOME + 2, 1), kind: "outpost", owner: 1, stock: undefined,
    buildings: { 1: { id: 1, t: 112, l: 1, x: -65, y: -65, X: -65, Y: -65 }, 2: { id: 2, t: 20, l: 1, x: 200, y: 0, X: 200, Y: 0 } },
  };
  w.sites[post.id] = post;
  return { w, post, attacker: w.seats[0]!, defender: w.seats[1]! };
};
const fling = (extra: Partial<Extract<LiveFlingEvent, { kind: "fling" }>> = {}): LiveFlingEvent =>
  ({ kind: "fling", t: 5, x: -400, y: 300, r: 0, monsters: { C1: 1 }, ...extra });
const progress = (w: ReturnType<typeof makeWorld>["w"], events: LiveFlingEvent[], finish = false, tick = 10) => {
  const { id, cell } = w.seats[0]!.combat!.view;
  return advanceLiveAttack(w, 0, { kind: "attack-progress", attackId: id, cell, tick, events, ...(finish && { finish }) });
};

describe("an attack without monsters on the ground", () => {
  test("leaves the defender and other attackers free", async () => {
    const { w, post } = makeWorld();
    beginLiveAttack(w, 0, post);
    expect(yardUnderAttack(w, post.id)).toBeUndefined();
    expect(combatantBusy(w, 1)).toBe(false);
    expect(viewWorld(w, post, "", 1).yard?.battleEndsAt).toBeUndefined();
    await play(w, { kind: "hatch", id: "C1", count: 1 }, NOW, 1);
    await play(w, { kind: "move", cell: post.id, id: 2, x: 250, y: 0 }, NOW, 1);
    // An open attack is no shelter for its attacker either.
    expect(combatantBusy(w, 0)).toBe(false);
    await expect(play(w, { kind: "hatch", id: "C1", count: 1 }, NOW, 0)).rejects.toThrow("Finish the battle");
  });

  test("does not count orders that never put a monster down", async () => {
    const { w, post } = makeWorld();
    beginLiveAttack(w, 0, post);
    const onBuilding = fling({ t: 6, x: 205, y: 5 });
    const bomb: LiveFlingEvent = { kind: "bomb", id: "tw0", t: 7, x: 210, y: 10 };
    await expect(progress(w, [fling({ monsters: { C1: 0 } })])).rejects.toThrow("Choose a monster");
    await progress(w, [onBuilding, bomb]);
    expect(w.seats[0]!.combat?.view.landBy).toBe(NOW + EMPTY_ATTACK_SECONDS);
    expect(combatantBusy(w, 1)).toBe(false);
  });

  test("closes after 30 seconds, then makes the attacker wait for that player only", async () => {
    const { w, post, attacker } = makeWorld();
    beginLiveAttack(w, 0, post);
    w.now += CLOSES - 1;
    await closeExpiredAttacks(w);
    expect(attacker.combat).toBeDefined();
    w.now += 1;
    await closeExpiredAttacks(w);
    expect(attacker.combat).toBeUndefined();
    expect(attacker.usage?.attacks).toBe(1);
    expect(attacker.completedCombat?.result.message).toContain("no monsters landed");
    expect(w.seats[1]!.log ?? []).toEqual([]);

    expect(() => beginLiveAttack(w, 0, post)).toThrow("Try again in 5 min");
    expect(() => beginLiveAttack(w, 0, w.sites[w.seats[1]!.home]!)).toThrow("Try again");
    expect(viewWorld(w, post, "", 0).yard?.waitUntil).toBe(w.now + EMPTY_ATTACK_WAIT_SECONDS);
    // Camps have no owner, so nothing else is held up.
    beginLiveAttack(w, 0, w.sites[HOME + 1]!);
    delete attacker.combat;
    w.now += EMPTY_ATTACK_WAIT_SECONDS;
    beginLiveAttack(w, 0, post);
    expect(attacker.combat).toBeDefined();
  });

  test("ending it early costs the same wait, so it can't be reopened over and over", async () => {
    const { w, post } = makeWorld();
    beginLiveAttack(w, 0, post);
    await progress(w, [], true);
    expect(() => beginLiveAttack(w, 0, post)).toThrow("landed no monsters");
  });
});

describe("monsters or a champion landing", () => {
  for (const [name, event] of [
    ["one monster", fling()], ["a champion alone", fling({ monsters: {}, champion: { t: 1 } })],
  ] as const) {
    test(`${name} locks the outpost for the battle`, async () => {
      const { w, post, attacker } = makeWorld();
      w.sites[attacker.home]!.shield = NOW + 500;
      beginLiveAttack(w, 0, post);
      expect(w.sites[attacker.home]!.shield).toBe(NOW + 500);
      await progress(w, [event]);
      expect(attacker.combat!.view.landBy).toBeUndefined();
      expect(attacker.combat!.view.endsAt).toBeGreaterThan(NOW + CLOSES);
      expect(w.sites[attacker.home]!.shield).toBe(0);
      // Only the outpost: its owner may do anything elsewhere.
      expect(yardUnderAttack(w, post.id)).toBeDefined();
      expect(combatantBusy(w, 1)).toBe(false);
      await play(w, { kind: "hatch", id: "C1", count: 1 }, NOW, 1);
      await expect(play(w, { kind: "move", cell: post.id, id: 2, x: 250, y: 0 }, NOW, 1)).rejects.toThrow("under attack");
      w.now += CLOSES;
      await closeExpiredAttacks(w);
      expect(attacker.combat).toBeDefined();
    });
  }

  test("is refused, with the attack given back, when the defence changed first", async () => {
    const { w, post, attacker } = makeWorld();
    beginLiveAttack(w, 0, post);
    await play(w, { kind: "move", cell: post.id, id: 2, x: 250, y: 0 }, NOW, 1);
    const result = await progress(w, [fling()]);
    expect(result.message).toContain("The yard changed");
    expect(attacker.combat).toBeUndefined();
    expect(attacker.usage?.attacks).toBe(0);
    expect(attacker.economy.housed.C1).toBe(5);
    expect(post.lastHit).toBe(0);
    beginLiveAttack(w, 0, post);
    await progress(w, [fling()]);
    expect(yardUnderAttack(w, post.id)).toBeDefined();
  });

  test("goes to whoever lands first", async () => {
    const { w, post } = makeWorld();
    beginLiveAttack(w, 0, post);
    w.seats[2]!.combat = structuredClone(w.seats[0]!.combat!);
    delete w.seats[2]!.combat.view.landBy;
    expect((await progress(w, [fling()])).message).toContain("Another battle started here first");
  });

  test("tells the defender which yard, how much damage and what was taken, by alias", async () => {
    const { w, post, defender } = makeWorld();
    beginLiveAttack(w, 0, post);
    await progress(w, [fling()], true, 200);
    expect(defender.log?.[0]).toMatchObject({
      at: NOW, kind: "attacked", by: "Amber Lynx", yard: { kind: "outpost", cell: post.id }, loot: expect.any(Object),
    });
    expect(takeAlerts(w)).toMatchObject([{ slot: 1, kind: "attacked", by: "Amber Lynx" }]);
    Object.assign(post, { damage: 100, grant: 0, lastHit: NOW });
    capture(w, 0, post);
    expect(defender.log?.[0]).toMatchObject({ kind: "lost", by: "Amber Lynx" });
    expect(takeAlerts(w)).toMatchObject([{ slot: 1, kind: "lost" }]);
  });
});
