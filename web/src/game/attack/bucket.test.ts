import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { BaseLoadResponse } from "@/api/types";
import { bucketCost, championByType, championStat, dropRadius, flingerPayload } from "@/game/combat/rules";
import { AttackSession } from "./AttackSession";
import type { AttackRoster, AttackTarget } from "./attackTarget";
import { AUTO_LOAD_KEY, Bucket, bucketFor, LAST_ARMY_KEY_PREFIX } from "./bucket";

/**
 * The bucket (`docs/design/attack-flow.md` §F2, §6 WP3): a row never exceeds
 * what is housed or what the payload has room for, Fill walks roster order,
 * a drop leaves the numbers but re-clamps them, and the last army survives a
 * round trip through a store that may be missing or blocked.
 */

/** A real own-yard load of the sandbox account, for its housed roster. */
const sandbox = JSON.parse(
  readFileSync(
    fileURLToPath(new URL("../../../test/fixtures/baseload-sandbox-yard.json", import.meta.url)),
    "utf8",
  ),
) as BaseLoadResponse;

/**
 * A roster from its parts. Asserted rather than typed so the fixture survives
 * the roster gaining fields the bucket does not read (sources, siege).
 */
const rosterOf = (over: Partial<AttackRoster>): AttackRoster =>
  ({
    monsters: { C1: 30 },
    levels: {},
    champions: [],
    flingerLevel: 4,
    catapultLevel: 0,
    sources: [],
    siege: null,
    ...over,
  }) as AttackRoster;

/** The sandbox yard's roster as the map would gather it: 25 Teratorn, 2 Zafreeti, two champions. */
const sandboxRoster = (): AttackRoster => {
  const housed = (sandbox.monsters?.housed ?? {}) as Record<string, number>;
  const levels: Record<string, number> = {};
  for (const [id, entry] of Object.entries(sandbox.academy ?? {})) {
    if (typeof entry?.level === "number") levels[id] = entry.level;
  }
  return rosterOf({
    monsters: housed,
    levels,
    champions: sandbox.champion ?? [],
    flingerLevel: 4,
    catapultLevel: 1,
  });
};

/** A lone level 1 Cannon Tower at the origin, enough of a yard to load. */
const towerYard = (): BaseLoadResponse =>
  ({
    error: 0,
    id: 1,
    baseid: "3502",
    basesaveid: 1,
    worldsize: [800, 800],
    currenttime: 1_700_000_000,
    buildingdata: { "1": { id: 1, t: 20, l: 1, X: 0, Y: 0 } },
    buildinghealthdata: {},
    resources: { r1: 1000, r2: 0, r3: 0, r4: 0 },
    attackid: 77,
  }) as unknown as BaseLoadResponse;

const champion = (t: number, l: number, hp = 1000, status = 0) => ({
  t,
  l,
  hp,
  ft: 0,
  fd: 0,
  fb: 0,
  pl: 0,
  status,
});

const sessionWith = (roster: Partial<AttackRoster>): AttackSession => {
  const target: AttackTarget = {
    baseid: "3502",
    kind: "wild",
    cell: { col: 241, row: 208 },
    name: "Kozu",
    roster: rosterOf(roster),
  };
  const session = new AttackSession({ target, seed: 1 });
  session.load(towerYard());
  session.start();
  return session;
};

/** {@link sessionWith}, its attack load carrying `flingroom` (patch 10.1). */
const sessionWithRoom = (roster: Partial<AttackRoster>, flingroom: unknown): AttackSession => {
  const target: AttackTarget = {
    baseid: "3502",
    kind: "wild",
    cell: { col: 241, row: 208 },
    name: "Kozu",
    roster: rosterOf(roster),
  };
  const session = new AttackSession({ target, seed: 1 });
  session.load({ ...towerYard(), flingroom });
  session.start();
  return session;
};

/** A `Storage` over a Map, enough for get/set/remove. */
const fakeStorage = (): Storage & { readonly map: Map<string, string> } => {
  const map = new Map<string, string>();
  return {
    map,
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key) => map.get(key) ?? null,
    key: (index) => [...map.keys()][index] ?? null,
    removeItem: (key) => {
      map.delete(key);
    },
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
};

/** A store that throws on every touch, as a blocked private window does. */
const blockedStorage = (): Storage =>
  ({
    length: 0,
    clear: () => {
      throw new Error("blocked");
    },
    getItem: () => {
      throw new Error("blocked");
    },
    key: () => null,
    removeItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("blocked");
    },
  }) as Storage;

const CAPACITY = flingerPayload();

describe("Bucket rows", () => {
  it("starts empty and prices nothing", () => {
    const bucket = new Bucket(sessionWith({}), { storage: null });
    expect(bucket.isEmpty()).toBe(true);
    expect(bucket.cost()).toBe(0);
    expect(bucket.capacity()).toBe(CAPACITY);
    expect(bucket.composition()).toEqual({ monsters: {} });
    expect(bucket.radius()).toBe(dropRadius(0));
  });

  it("lists the roster ids in the order the map gathered them", () => {
    const bucket = new Bucket(sessionWith({ monsters: { C4: 5, C1: 30, C2: 0 } }), {
      storage: null,
    });
    expect(bucket.ids()).toEqual(["C4", "C1"]);
  });

  it("clamps a row to what is housed, floors it at zero, and ignores an unknown id", () => {
    const bucket = new Bucket(sessionWith({ monsters: { C1: 30 } }), { storage: null });
    bucket.setCount("C1", 50);
    expect(bucket.count("C1")).toBe(30);
    bucket.setCount("C1", -4);
    expect(bucket.count("C1")).toBe(0);
    bucket.setCount("C1", 7.9);
    expect(bucket.count("C1")).toBe(7);
    bucket.setCount("XX", 3);
    expect(bucket.composition()).toEqual({ monsters: { C1: 7 } });
  });

  it("clamps a row to what the flinger's payload has room for", () => {
    // A Rezghul costs 250 bucket units; 2,250 carries nine.
    const bucket = new Bucket(sessionWith({ monsters: { C19: 20 } }), { storage: null });
    const unit = bucketCost({ C19: 1 }, {});
    expect(bucket.max("C19")).toBe(Math.floor(CAPACITY / unit));
    bucket.setCount("C19", 20);
    expect(bucket.count("C19")).toBe(Math.floor(CAPACITY / unit));
    expect(bucket.cost()).toBeLessThanOrEqual(CAPACITY);
  });

  it("carries the room the attack load served: the attacker's Flinger level (patch 10.1)", () => {
    // A level 2 Flinger holds 1,000: four Rezghuls (250 each), and the meter reads "of 1,000".
    const level2 = new Bucket(sessionWithRoom({ monsters: { C19: 20 }, flingerLevel: 2 }, 1000), { storage: null });
    expect(level2.capacity()).toBe(1000);
    level2.setCount("C19", 20);
    expect(level2.count("C19")).toBe(4);
    expect(level2.cost()).toBe(1000);
    const level4 = new Bucket(sessionWithRoom({ monsters: { C19: 20 }, flingerLevel: 4 }, 2250), { storage: null });
    expect(level4.capacity()).toBe(2250);
    // Level 1's 500 and a first build's 0.
    expect(new Bucket(sessionWithRoom({}, 500), { storage: null }).capacity()).toBe(500);
    expect(new Bucket(sessionWithRoom({}, 0), { storage: null }).capacity()).toBe(0);
  });

  it("fills 2,250 when the load sets no room: an older server, the Baiter's and Watch's level 0 stubs", () => {
    for (const flingroom of [undefined, null, "1000", -5, 1.5, {}]) {
      expect(new Bucket(sessionWithRoom({ flingerLevel: 0 }, flingroom), { storage: null }).capacity()).toBe(CAPACITY);
    }
    expect(new Bucket(sessionWith({ flingerLevel: 0 }), { storage: null }).capacity()).toBe(CAPACITY);
  });

  it("carries what the server set for the attack instead, a tribe's Housing Bunker load (Inferno WP 2.10)", () => {
    // A level 4 Housing Bunker holds 780 (R11); a Rezghul costs 250, so three go.
    const bucket = new Bucket(sessionWith({ monsters: { C19: 20 }, flingCapacity: 780 }), { storage: null });
    expect(bucket.capacity()).toBe(780);
    bucket.setCount("C19", 20);
    expect(bucket.count("C19")).toBe(Math.floor(780 / bucketCost({ C19: 1 }, {})));
    expect(bucket.cost()).toBeLessThanOrEqual(780);
  });

  it("counts the other rows against a row's ceiling", () => {
    const bucket = new Bucket(sessionWith({ monsters: { C1: 30, C19: 20 } }), { storage: null });
    bucket.setCount("C1", 30);
    const pokeys = bucketCost({ C1: 30 }, {});
    const unit = bucketCost({ C19: 1 }, {});
    expect(bucket.max("C19")).toBe(Math.floor((CAPACITY - pokeys) / unit));
    bucket.setCount("C19", 20);
    expect(bucket.cost()).toBeLessThanOrEqual(CAPACITY);
    // The full row's own ceiling still counts the other one, not itself twice.
    expect(bucket.max("C1")).toBe(30);
  });

  it("prices a row at its academy level", () => {
    const bucket = new Bucket(sessionWith({ monsters: { C14: 25 }, levels: { C14: 6 } }), {
      storage: null,
    });
    expect(bucket.level("C14")).toBe(6);
    expect(bucket.unitCost("C14")).toBe(bucketCost({ C14: 1 }, { C14: 6 }));
    bucket.setCount("C14", 25);
    expect(bucket.cost()).toBe(bucketCost({ C14: 25 }, { C14: 6 }));
    expect(bucket.radius()).toBe(dropRadius(bucket.cost()));
  });

  it("fills a row to its ceiling and clears everything", () => {
    const bucket = new Bucket(sessionWith({ monsters: { C1: 30, C4: 5 }, champions: [champion(3, 2)] }), {
      storage: null,
    });
    bucket.fill("C4");
    expect(bucket.count("C4")).toBe(5);
    bucket.pickChampion(3);
    expect(bucket.isEmpty()).toBe(false);
    bucket.clear();
    expect(bucket.isEmpty()).toBe(true);
    expect(bucket.champion()).toBeNull();
    expect(bucket.count("C4")).toBe(0);
  });
});

describe("Bucket fill order", () => {
  it("walks the rows in roster order until the payload is spent", () => {
    // Rezghul first: nine of them fill the flinger and no Pokey fits after.
    const first = new Bucket(sessionWith({ monsters: { C19: 20, C1: 300 } }), { storage: null });
    first.fillAll();
    const unit = bucketCost({ C19: 1 }, {});
    expect(first.composition().monsters).toEqual({ C19: Math.floor(CAPACITY / unit) });

    // Pokey first: three hundred Pokeys leave no room for a Rezghul.
    const second = new Bucket(sessionWith({ monsters: { C1: 300, C19: 20 } }), { storage: null });
    second.fillAll();
    expect(second.composition().monsters).toEqual({ C1: 300 });
  });

  it("tops up rather than resets, and two presses land on the same numbers", () => {
    const bucket = new Bucket(sessionWith({ monsters: { C1: 30, C19: 20 } }), { storage: null });
    bucket.setCount("C19", 2);
    bucket.fillAll();
    const once = bucket.composition().monsters;
    expect(once["C1"]).toBe(30);
    expect(once["C19"]).toBeGreaterThanOrEqual(2);
    expect(bucket.cost()).toBeLessThanOrEqual(CAPACITY);
    bucket.fillAll();
    expect(bucket.composition().monsters).toEqual(once);
  });

  it("fills the sandbox roster whole, because it fits", () => {
    const roster = sandboxRoster();
    const bucket = new Bucket(sessionWith(roster), { storage: null });
    bucket.fillAll();
    expect(bucket.composition().monsters).toEqual({ C14: 25, C15: 2 });
    expect(bucket.cost()).toBe(bucketCost({ C14: 25, C15: 2 }, roster.levels));
    expect(bucket.cost()).toBeLessThanOrEqual(CAPACITY);
  });
});

describe("Bucket champion", () => {
  it("gives each champion the Mode its save remembers, else Hybrid, until one is picked (#220)", () => {
    const bucket = new Bucket(
      sessionWith({
        champions: [{ ...champion(5, 5), s: "defensive" }, { ...champion(3, 6), s: 7 }, champion(1, 2)],
      }),
      { storage: null },
    );
    expect([5, 3, 1].map((t) => bucket.stance(t))).toEqual(["defensive", "hybrid", "hybrid"]);
    let heard = 0;
    bucket.subscribe(() => (heard += 1));
    bucket.setStance(3, "offensive");
    bucket.setStance(3, "offensive");
    expect(heard).toBe(1);
    bucket.pickChampion(3);
    expect(bucket.champion()).toEqual({ t: 3, l: 6, s: "offensive" });
  });

  it("picks one by type with its level, replaces it, and un-picks with null", () => {
    const bucket = new Bucket(
      sessionWith({ champions: [champion(5, 5), champion(3, 6)] }),
      { storage: null },
    );
    expect(bucket.champions().map((entry) => [entry.t, entry.available])).toEqual([
      [5, true],
      [3, true],
    ]);
    bucket.pickChampion(5);
    expect(bucket.champion()).toEqual({ t: 5, l: 5, s: "hybrid" });
    // Fomor goes on top of Krallen: both ride, the ordinary one first.
    bucket.pickChampion(3);
    expect(bucket.champion()).toEqual({ t: 3, l: 6, s: "hybrid" });
    bucket.unpickChampion(5);
    bucket.setCount("C1", 4);
    expect(bucket.composition()).toEqual({ monsters: { C1: 4 }, champion: { t: 3, l: 6, s: "hybrid" } });
    bucket.pickChampion(null);
    expect(bucket.champion()).toBeNull();
    expect(bucket.composition()).toEqual({ monsters: { C1: 4 } });
  });

  it("sends Krallen and one ordinary champion in the same composition", () => {
    const bucket = new Bucket(
      sessionWith({ monsters: { C1: 10 }, champions: [champion(5, 5), champion(3, 6)] }),
      { storage: null },
    );
    bucket.setCount("C1", 4);
    bucket.pickChampion(5);
    bucket.pickChampion(3);
    expect(bucket.composition()).toEqual({
      monsters: { C1: 4 },
      champion: { t: 3, l: 6, s: "hybrid" },
      second: { t: 5, l: 5, s: "hybrid" },
    });
    bucket.unpickChampion(3);
    expect(bucket.composition().champion?.t).toBe(5);
    expect(bucket.composition().second).toBeUndefined();
  });

  it("flings both champions as two events at one tick and spot", () => {
    const session = sessionWith({ monsters: { C1: 10 }, champions: [champion(5, 5), champion(3, 6)] });
    const bucket = new Bucket(session, { storage: null });
    bucket.setCount("C1", 4);
    bucket.pickChampion(5);
    bucket.pickChampion(3);
    const { second, ...drop } = bucket.composition();
    session.appendFling({ ...drop, x: 100, y: 100 });
    if (second) session.appendFling({ x: 100, y: 100, monsters: {}, champion: second });
    bucket.afterDrop();
    const flings = session.flingLog().events.filter((event) => event.kind === "fling");
    expect(flings.map((event) => event.champion?.t)).toEqual([3, 5]);
    expect(flings[0]?.t).toBe(flings[1]?.t);
    expect(bucket.champions().map((entry) => entry.blocked)).toEqual(["flung", "flung"]);
    expect(bucket.champion()).toBeNull();
  });

  it("widens the drop ring by the champion's bucket, as Flash sizes the zone (#143)", () => {
    const bucket = new Bucket(
      sessionWith({ monsters: { C1: 300 }, champions: [champion(1, 1)] }),
      { storage: null },
    );
    // 200 Pokeys are 1,400 bucket units: a zone of 350, radius 175.
    bucket.setCount("C1", 200);
    expect(bucket.radius()).toBe(175);
    // Gorgo's 240 on top (`ATTACK.as:645-653`): a zone of 410, radius 205. It
    // takes its room in the payload too (`ATTACK.BucketAdd`), and 1,640 still fits.
    bucket.pickChampion(1);
    expect(bucket.radius()).toBe(205);
    expect(bucket.cost()).toBe(1640);
    expect(bucket.count("C1")).toBe(200);
  });

  it("lets Krallen go after Fomor has been dropped (#74), and names what blocks the rest", () => {
    const session = sessionWith({ monsters: { C1: 10 }, champions: [champion(3, 2), champion(5, 1)] });
    const bucket = new Bucket(session, { storage: null });
    bucket.pickChampion(3);
    session.appendFling({ x: 100, y: 100, ...bucket.composition() });
    bucket.afterDrop();

    expect(bucket.champions().map((entry) => [entry.t, entry.available, entry.blocked])).toEqual([
      [3, false, "flung"],
      [5, true, null],
    ]);
    bucket.pickChampion(5);
    expect(bucket.champion()).toEqual({ t: 5, l: 1, s: "hybrid" });
    expect(bucket.isEmpty()).toBe(false);
  });

  it("marks a second ordinary champion as blocked by the one-champion rule", () => {
    const bucket = new Bucket(sessionWith({ champions: [champion(3, 2), champion(1, 1)] }), {
      storage: null,
    });
    expect(bucket.champions().map((entry) => entry.blocked)).toEqual([null, "oneChampion"]);
    bucket.pickChampion(1);
    expect(bucket.champion()).toBeNull();
  });

  it("refuses a hurt, frozen or unknown champion", () => {
    const bucket = new Bucket(
      sessionWith({ champions: [champion(1, 1, 0), champion(2, 1, 100, 1)] }),
      { storage: null },
    );
    expect(bucket.champions().map((entry) => entry.available)).toEqual([false, false]);
    bucket.pickChampion(1);
    expect(bucket.champion()).toBeNull();
    bucket.pickChampion(2);
    expect(bucket.champion()).toBeNull();
    bucket.pickChampion(9);
    expect(bucket.champion()).toBeNull();
  });
});

describe("Bucket after a drop", () => {
  it("empties every row, the champion and the cost, as Flash does (owner, 13 Nov 2026)", () => {
    const session = sessionWith({ monsters: { C1: 10, C4: 5 }, champions: [champion(3, 2)] });
    const bucket = new Bucket(session, { storage: null });
    bucket.setCount("C1", 6);
    bucket.setCount("C4", 5);
    bucket.pickChampion(3);
    let heard = 0;
    bucket.subscribe(() => {
      heard += 1;
    });

    session.appendFling({ x: 100, y: 100, ...bucket.composition() });
    bucket.afterDrop();

    expect(heard).toBeGreaterThan(0);
    expect(bucket.requestedCount("C1")).toBe(0);
    expect(bucket.requestedCount("C4")).toBe(0);
    expect(bucket.isEmpty()).toBe(true);
    expect(bucket.composition()).toEqual({ monsters: {} });
    expect(bucket.cost()).toBe(0);
    expect(bucket.reserved()).toBe(0);
    // What is left can be picked again; a row that ran out cannot.
    expect(bucket.max("C1")).toBe(4);
    expect(bucket.max("C4")).toBe(0);
    bucket.setCount("C1", 9);
    expect(bucket.composition()).toEqual({ monsters: { C1: 4 } });
  });

  it("empties after every drop, not just the first", () => {
    const session = sessionWith({ monsters: { C1: 10 } });
    const bucket = new Bucket(session, { storage: null });
    for (const sent of [3, 2]) {
      bucket.setCount("C1", sent);
      session.appendFling({ x: 100, y: 100, ...bucket.composition() });
      bucket.afterDrop();
      expect(bucket.isEmpty()).toBe(true);
    }
    expect(bucket.remaining("C1")).toBe(5);
  });

  it("loads the batch just sent back, clamped to what is left", () => {
    const storage = fakeStorage();
    const session = sessionWith({ monsters: { C1: 10, C4: 5 }, champions: [champion(3, 2), champion(5, 1)] });
    const bucket = new Bucket(session, { storage, playerKey: "2503" });
    bucket.setCount("C1", 6);
    bucket.setCount("C4", 2);
    bucket.pickChampion(3);
    session.appendFling({ x: 100, y: 100, ...bucket.composition() });
    bucket.afterDrop();
    expect(bucket.isEmpty()).toBe(true);

    expect(bucket.loadLast()).toBe(true);
    // 6 Bolt asked, 4 left; both Pokeys still there; the champion is on the field.
    expect(bucket.composition()).toEqual({ monsters: { C1: 4, C4: 2 } });
    expect(bucket.champion()).toBeNull();
  });

  it("clears the champion, which is on the field now", () => {
    const session = sessionWith({ monsters: { C1: 10 }, champions: [champion(3, 2)] });
    const bucket = new Bucket(session, { storage: null });
    bucket.setCount("C1", 2);
    bucket.pickChampion(3);
    session.appendFling({ x: 100, y: 100, ...bucket.composition() });
    bucket.afterDrop();
    expect(bucket.champion()).toBeNull();
    expect(bucket.champions()[0]?.available).toBe(false);
    bucket.pickChampion(3);
    expect(bucket.champion()).toBeNull();
    expect(bucket.composition()).toEqual({ monsters: {} });
  });

  it("stops taking drops once the attack ends", () => {
    const session = sessionWith({});
    const bucket = new Bucket(session, { storage: null });
    const seen: boolean[] = [];
    bucket.subscribe((b) => seen.push(b.live()));
    expect(bucket.live()).toBe(true);
    session.retreat();
    expect(bucket.live()).toBe(false);
    expect(seen).toEqual([false]);
  });
});

describe("Bucket listeners", () => {
  it("hears each change once and not a no-op", () => {
    const bucket = new Bucket(sessionWith({}), { storage: null });
    let calls = 0;
    const stop = bucket.subscribe(() => {
      calls += 1;
    });
    bucket.setCount("C1", 3);
    bucket.setCount("C1", 3);
    bucket.fill("C1");
    bucket.fillAll();
    bucket.clear();
    bucket.clear();
    expect(calls).toBe(3);
    stop();
    bucket.setCount("C1", 1);
    expect(calls).toBe(3);
  });

  it("hands out one bucket per session", () => {
    const session = sessionWith({});
    expect(bucketFor(session)).toBe(bucketFor(session));
    expect(bucketFor(session)).not.toBe(bucketFor(sessionWith({})));
  });
});

describe("Bucket last army", () => {
  it("round-trips the rows and the champion through a per-player store", () => {
    const storage = fakeStorage();
    const first = new Bucket(
      sessionWith({ monsters: { C1: 30, C4: 5 }, champions: [champion(3, 2)] }),
      { storage, playerKey: "2503" },
    );
    first.setCount("C1", 12);
    first.setCount("C4", 2);
    first.pickChampion(3);
    first.saveLast();
    expect(storage.map.has(`${LAST_ARMY_KEY_PREFIX}2503`)).toBe(true);

    const second = new Bucket(
      sessionWith({ monsters: { C1: 30, C4: 5 }, champions: [champion(3, 2)] }),
      { storage, playerKey: "2503" },
    );
    expect(second.loadLast()).toBe(true);
    expect(second.composition()).toEqual({ monsters: { C1: 12, C4: 2 }, champion: { t: 3, l: 2, s: "hybrid" } });

    // Another player on the same browser starts from nothing.
    const other = new Bucket(sessionWith({ monsters: { C1: 30 } }), { storage, playerKey: "1" });
    expect(other.loadLast()).toBe(false);
    expect(other.isEmpty()).toBe(true);
  });

  it("clamps a recalled army to today's roster and drops a champion it cannot send", () => {
    const storage = fakeStorage();
    storage.setItem(
      `${LAST_ARMY_KEY_PREFIX}2503`,
      JSON.stringify({ v: 1, monsters: { C1: 25, C9: 4 }, champion: 3 }),
    );
    const bucket = new Bucket(sessionWith({ monsters: { C1: 10 }, champions: [champion(5, 1)] }), {
      storage,
      playerKey: "2503",
    });
    expect(bucket.loadLast()).toBe(true);
    expect(bucket.composition()).toEqual({ monsters: { C1: 10 } });
    expect(bucket.champion()).toBeNull();
  });

  it("treats a blocked, missing or malformed store as nothing saved", () => {
    const blocked = new Bucket(sessionWith({}), { storage: blockedStorage(), playerKey: "x" });
    blocked.setCount("C1", 3);
    expect(() => blocked.saveLast()).not.toThrow();
    expect(blocked.loadLast()).toBe(false);

    const none = new Bucket(sessionWith({}), { storage: null, playerKey: "x" });
    expect(none.loadLast()).toBe(false);

    const storage = fakeStorage();
    storage.setItem(`${LAST_ARMY_KEY_PREFIX}x`, "{not json");
    const garbled = new Bucket(sessionWith({}), { storage, playerKey: "x" });
    expect(garbled.loadLast()).toBe(false);
    storage.setItem(`${LAST_ARMY_KEY_PREFIX}x`, JSON.stringify({ v: 2, rows: [] }));
    expect(garbled.loadLast()).toBe(false);
  });

  it("saves what was sent when a drop lands", () => {
    const storage = fakeStorage();
    const session = sessionWith({ monsters: { C1: 10 } });
    const bucket = new Bucket(session, { storage, playerKey: "2503" });
    bucket.setCount("C1", 4);
    session.appendFling({ x: 100, y: 100, ...bucket.composition() });
    bucket.afterDrop();
    expect(JSON.parse(storage.map.get(`${LAST_ARMY_KEY_PREFIX}2503`) ?? "{}")).toEqual({
      v: 1,
      monsters: { C1: 4 },
      champion: null,
      champions: [],
    });
  });
});

describe("Bucket champion in the payload", () => {
  /**
   * The server's cut for an Inferno attack (`descentFightableLog`), copied:
   * the champion takes its own `bucket` first, then monsters in id order
   * while they fit. Whatever it drops, the server fights without.
   */
  const serverCut = (
    composition: ReturnType<Bucket["composition"]>,
    capacity: number,
  ): Record<string, number> => {
    let room = capacity;
    if (composition.champion) {
      const id = championByType(composition.champion.t);
      room -= id ? championStat(id, "bucket", composition.champion.l) : 0;
    }
    const kept: Record<string, number> = {};
    for (const id of Object.keys(composition.monsters).sort()) {
      const each = bucketCost({ [id]: 1 }, {});
      const fits = Math.min(composition.monsters[id] ?? 0, Math.floor(Math.max(0, room) / each));
      if (fits <= 0) continue;
      kept[id] = fits;
      room -= fits * each;
    }
    return kept;
  };

  // Bluetenit's champion (10 Nov 2026): type 2 at level 2, flung with a full bucket.
  const DESCENT_CAPACITY = 850;
  const champBucket = championStat(championByType(2)!, "bucket", 2);

  it("leaves room for the champion's own bucket, so the server keeps every monster", () => {
    const bucket = new Bucket(
      sessionWith({ monsters: { C1: 400 }, champions: [champion(2, 2)], flingCapacity: DESCENT_CAPACITY }),
      { storage: null },
    );
    bucket.pickChampion(2);
    bucket.fillAll();
    const unit = bucketCost({ C1: 1 }, {});
    expect(champBucket).toBeGreaterThan(0);
    expect(bucket.count("C1")).toBe(Math.floor((DESCENT_CAPACITY - champBucket) / unit));
    expect(bucket.cost()).toBeLessThanOrEqual(DESCENT_CAPACITY);
    const composition = bucket.composition();
    expect(serverCut(composition, DESCENT_CAPACITY)).toEqual(composition.monsters);
  });

  it("trims the last rows when a champion is picked into a full bucket", () => {
    const bucket = new Bucket(
      sessionWith({ monsters: { C1: 50, C4: 200 }, champions: [champion(2, 2)], flingCapacity: DESCENT_CAPACITY }),
      { storage: null },
    );
    bucket.fillAll();
    expect(bucket.cost()).toBeGreaterThan(DESCENT_CAPACITY - champBucket);
    const before = bucket.composition().monsters;
    // Before the fix this composition went out whole and the server cut it.
    expect(serverCut({ ...bucket.composition(), champion: { t: 2, l: 2, s: "hybrid" } }, DESCENT_CAPACITY)).not.toEqual(
      before,
    );
    bucket.pickChampion(2);
    const composition = bucket.composition();
    expect(composition.champion?.t).toBe(2);
    expect(bucket.cost()).toBeLessThanOrEqual(DESCENT_CAPACITY);
    expect(serverCut(composition, DESCENT_CAPACITY)).toEqual(composition.monsters);
    // The first row in roster order keeps what it had; the last gives way.
    expect(composition.monsters.C1).toBe(before.C1);
  });

  it("restores a last army with its champion inside the payload", () => {
    const storage = fakeStorage();
    const roster = { monsters: { C1: 400 }, champions: [champion(2, 2)], flingCapacity: DESCENT_CAPACITY };
    const again = new Bucket(sessionWith(roster), { storage, playerKey: "p" });
    // An army saved before the champion took room: rows at the full payload.
    storage.setItem(
      LAST_ARMY_KEY_PREFIX + "p",
      JSON.stringify({ v: 1, monsters: { C1: 400 }, champion: 2, champions: [2] }),
    );
    expect(again.loadLast()).toBe(true);
    const composition = again.composition();
    expect(composition.champion?.t).toBe(2);
    expect(serverCut(composition, DESCENT_CAPACITY)).toEqual(composition.monsters);
  });

  it("does the same in every other attack, at the Map Room 2 payload (owner: match Flash)", () => {
    const bucket = new Bucket(sessionWith({ monsters: { C1: 400, C4: 200 }, champions: [champion(2, 2)] }), { storage: null });
    bucket.fillAll();
    const full = bucket.composition().monsters;
    bucket.pickChampion(2);
    expect(bucket.reserved()).toBe(champBucket);
    expect(bucket.cost()).toBeLessThanOrEqual(CAPACITY);
    const composition = bucket.composition();
    expect(serverCut(composition, CAPACITY)).toEqual(composition.monsters);
    expect(bucketCost(composition.monsters, {})).toBeLessThan(bucketCost(full, {}));
    // Un-picking gives the room back to Fill.
    bucket.pickChampion(null);
    expect(bucket.reserved()).toBe(0);
    bucket.fillAll();
    expect(bucket.cost()).toBe(bucketCost(full, {}));
  });

  it("puts no champion's room on a drop without one", () => {
    const bucket = new Bucket(sessionWith({ monsters: { C1: 400 }, champions: [champion(2, 2)] }), { storage: null });
    bucket.fillAll();
    expect(bucket.reserved()).toBe(0);
    expect(bucket.count("C1")).toBe(Math.floor(CAPACITY / bucketCost({ C1: 1 }, {})));
  });
});

describe("auto-load last army (owner, 18 Nov 2026)", () => {
  const fling = (session: AttackSession, bucket: Bucket): void => {
    session.appendFling({ x: 100, y: 100, ...bucket.composition() });
    bucket.afterDrop();
  };

  it("is off by default and starts every attack empty, ticked or not", () => {
    const storage = fakeStorage();
    const bucket = new Bucket(sessionWith({ monsters: { C1: 30 } }), { storage, playerKey: "7" });
    expect(bucket.autoLoad()).toBe(false);
    bucket.setCount("C1", 5);
    bucket.saveLast();
    expect(bucket.setAutoLoad(true)).toBe(true);
    expect(storage.map.get(AUTO_LOAD_KEY)).toBe("1");
    const next = new Bucket(sessionWith({ monsters: { C1: 30 } }), { storage, playerKey: "7" });
    expect(next.autoLoad()).toBe(true);
    expect(next.isEmpty()).toBe(true);
  });

  it("shares one last army across modes: a main-yard batch refills a Descent fling to its smaller capacity", () => {
    const storage = fakeStorage();
    const main = sessionWith({ monsters: { C1: 400 } });
    const surface = new Bucket(main, { storage, playerKey: "7" });
    surface.fillAll();
    const sent = surface.count("C1");
    fling(main, surface);

    const descent = sessionWith({ monsters: { C1: 400 }, flingCapacity: 120 });
    const below = new Bucket(descent, { storage, playerKey: "7" });
    expect(below.isEmpty()).toBe(true);
    below.setAutoLoad(true);
    expect(below.cost()).toBeLessThanOrEqual(below.capacity());
    expect(below.count("C1")).toBeLessThan(sent);
    const short = below.count("C1");
    fling(descent, below);
    expect(below.count("C1")).toBe(short);
    // The cut-short batch went out unchanged: the surface's army is still the saved one.
    const saved = JSON.parse(storage.map.get(`${LAST_ARMY_KEY_PREFIX}7`) ?? "{}") as { monsters?: Record<string, number> };
    expect(saved.monsters).toEqual({ C1: sent });
  });

  it("never auto-loads with no store (a Baiter test)", () => {
    const bucket = new Bucket(sessionWith({ monsters: { C1: 30 } }), { storage: null });
    expect(bucket.setAutoLoad(true)).toBe(false);
    expect(bucket.autoLoad()).toBe(false);
  });
});
