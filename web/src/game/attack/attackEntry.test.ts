import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { GetAreaResponse, MapCell, PlayerCell, WildMonsterCell } from "@/api/types";
import {
  attackRefusal,
  cellDistance,
  cellReach,
  hasAnythingToSend,
  mainYardRoster,
  outpostsToLoad,
  ownCellsIn,
  rosterInRange,
  targetKind,
  WIPED_OUT,
  yardsInReach,
} from "./attackEntry";

/** A real area response around the first seeded player's home cell. */
const area = JSON.parse(
  readFileSync(
    fileURLToPath(new URL("../../../test/fixtures/getarea-710-347.json", import.meta.url)),
    "utf8",
  ),
) as GetAreaResponse;

const NOW = 1_790_000_000;

const playerCell = (overrides: Partial<PlayerCell> = {}): PlayerCell => ({
  uid: 7,
  b: 2,
  i: 150,
  bid: "22222710347",
  aid: null,
  n: "someone",
  l: 20,
  v: 100,
  f: 0,
  c: 0,
  dm: 0,
  d: 0,
  lo: 0,
  p: 0,
  mine: 0,
  pic_square: null,
  pi: 0,
  fr: 0,
  ...overrides,
});

const ownCell = (col: number, row: number, overrides: Partial<PlayerCell> = {}) => ({
  col,
  row,
  cell: playerCell({ mine: 1, uid: 1, f: 4, m: { housed: { C1: 10, C4: 2 } }, ...overrides }),
});

const camp: WildMonsterCell = { uid: 0, b: 1, i: 140, bid: "21970243208", n: "Abunakki", l: 30, dm: 0, d: 0 };

const champion = (hp: number, status = 0) => ({ t: 5, hp, l: 5, ft: 0, fd: 0, fb: 0, pl: 2, status });

describe("cellReach", () => {
  it("follows the shared ladders: a yard by its flinger, an outpost by its own", () => {
    expect([0, 1, 2, 3, 4, 5].map((f) => cellReach(playerCell({ f })))).toEqual([
      0, 4, 6, 8, 10, 10,
    ]);
    expect([0, 1, 2, 3, 4, 5].map((f) => cellReach(playerCell({ b: 3, f })))).toEqual([
      0, 1, 2, 3, 4, 4,
    ]);
  });
});

describe("yardsInReach", () => {
  it("names the yards that give an attack its army, whether on screen or not", () => {
    const home = ownCell(10, 10);
    const near = ownCell(12, 10, { b: 3, bid: "2" });
    const far = ownCell(40, 40, { b: 3, bid: "3" });
    const noFlinger = ownCell(12, 11, { b: 3, bid: "4", f: 0 });
    expect(yardsInReach([home, near, far, noFlinger], { col: 13, row: 10 })).toEqual([home, near]);
  });
});

describe("cellDistance", () => {
  it("counts hex steps, not the larger axis difference (#190)", () => {
    expect(cellDistance({ col: 10, row: 10 }, { col: 13, row: 13 })).toBe(5);
    expect(cellDistance({ col: 10, row: 10 }, { col: 13, row: 8 })).toBe(3);
  });

  it("wraps around the toroidal world", () => {
    expect(cellDistance({ col: 1, row: 1 }, { col: 798, row: 799 })).toBe(4);
    expect(cellDistance({ col: 0, row: 400 }, { col: 799, row: 400 })).toBe(1);
  });
});

describe("mainYardRoster (Map Room 1, #132)", () => {
  it("takes the main yard's housing as the one source, keyed by its base id", () => {
    const m = { housed: { C1: 16, C3: 6, C5: 0 }, space: 40, hid: [7] };
    const roster = mainYardRoster(
      {
        baseid: "5001",
        monsters: m,
        champion: [champion(100)],
        academy: { C1: { level: 2 } },
        catapult: 1,
        resources: { r1: 5, r2: 6, r3: 7, r4: 8 },
        credits: 9,
      },
      2,
    );
    expect(roster.monsters).toEqual({ C1: 16, C3: 6 });
    expect(roster.sources).toEqual([{ baseid: "5001", m }]);
    expect(roster.flingerLevel).toBe(2);
    expect(roster.levels).toEqual({ C1: 2 });
    expect(roster.champions).toEqual([champion(100)]);
    expect(roster.catapultLevel).toBe(1);
    expect(roster.resources).toEqual({ r1: 5, r2: 6, r3: 7, r4: 8 });
    expect(roster.credits).toBe(9);
  });

  it("has no source and nothing to send when the load carries no housing", () => {
    const roster = mainYardRoster({ baseid: "5001", monsters: null }, 1);
    expect(roster.sources).toEqual([]);
    expect(roster.monsters).toEqual({});
  });
});

describe("rosterInRange", () => {
  it("sums the housed monsters of every own cell that reaches the target", () => {
    const roster = rosterInRange(
      { col: 100, row: 100 },
      [ownCell(95, 100), ownCell(104, 96, { m: { housed: { C1: 5 } } })],
      null,
    );
    expect(roster.monsters).toEqual({ C1: 15, C4: 2 });
    expect(roster.flingerLevel).toBe(4);
  });

  it("marks a shielded outpost's source with its shield's end and place, a main yard never (desk card pvp-war1)", () => {
    const roster = rosterInRange(
      { col: 100, row: 100 },
      [ownCell(99, 100, { p: 1, pe: 5000, bid: "m" }), ownCell(101, 100, { b: 3, p: 1, pe: 7000, bid: "o1" }), ownCell(100, 101, { b: 3, bid: "o2" })],
      null,
    );
    const byId = Object.fromEntries(roster.sources.map((source) => [source.baseid, source.shield]));
    expect(byId).toEqual({ m: undefined, o1: { ends: 7000, col: 101, row: 100 }, o2: undefined });
  });

  it("ignores an own cell whose flinger falls short", () => {
    // Main yard at level 1 reaches 4; this one is 7 away.
    const roster = rosterInRange({ col: 100, row: 100 }, [ownCell(107, 100, { f: 1 })], null);
    expect(roster.monsters).toEqual({});
    expect(roster.flingerLevel).toBe(0);
  });

  it("ignores a zero-level flinger even next door", () => {
    const roster = rosterInRange({ col: 100, row: 100 }, [ownCell(101, 100, { f: 0 })], null);
    expect(roster.flingerLevel).toBe(0);
  });

  it("takes champions, levels and the catapult from the own-yard load", () => {
    const roster = rosterInRange({ col: 100, row: 100 }, [ownCell(100, 101)], {
      champion: [champion(100)],
      academy: { C1: { level: 6 }, C4: { level: 3 } },
      catapult: 2,
    });
    expect(roster.champions).toEqual([champion(100)]);
    expect(roster.levels).toEqual({ C1: 6, C4: 3 });
    expect(roster.catapultLevel).toBe(2);
  });

  it("takes the Monster Lab ranks from the own-yard load (#352), and none when none are researched", () => {
    const ranked = rosterInRange({ col: 100, row: 100 }, [ownCell(100, 101)], {
      champion: [],
      academy: { C1: { level: 6 }, C4: { level: 3, powerup: 2 } },
      catapult: 0,
    });
    expect(ranked.ranks).toEqual({ C4: 2 });
    const plain = rosterInRange({ col: 100, row: 100 }, [ownCell(100, 101)], {
      champion: [],
      academy: { C1: { level: 6 } },
      catapult: 0,
    });
    expect(plain).not.toHaveProperty("ranks");
  });

  it("before the load answers, Inferno monsters show their Inferno level and rank (inferno-ranks1)", () => {
    // The fallback roster the attack fights with until `attackeracademy` and
    // `attackerranks` arrive: the own-yard load's `infernoacademy`, not level 1.
    const roster = rosterInRange({ col: 100, row: 100 }, [ownCell(100, 101)], {
      champion: [],
      type: "main",
      academy: { C4: { level: 3, powerup: 2 } },
      infernoacademy: { IC1: { level: 4, powerup: 3 }, IC2: { level: 2 } },
      catapult: 0,
    });
    expect(roster.levels).toEqual({ C4: 3, IC1: 4, IC2: 2 });
    expect(roster.ranks).toEqual({ C4: 2, IC1: 3 });
    // No Inferno yard: nothing laid over, the main Academy and Lab as they are.
    const plain = rosterInRange({ col: 100, row: 100 }, [ownCell(100, 101)], {
      champion: [],
      type: "main",
      academy: { C4: { level: 3, powerup: 2 } },
      catapult: 0,
    });
    expect(plain.levels).toEqual({ C4: 3 });
    expect(plain.ranks).toEqual({ C4: 2 });
  });

  describe("the catapult level (#70)", () => {
    const catapult = (row: Record<string, number>) => ({
      "595": { X: 0, Y: 0, t: 51, id: 595, ...row },
      "12": { X: 100, Y: 100, t: 1, id: 12, l: 6 },
    });

    it("reads the Catapult building's level when the save's copy is stale", () => {
      // The sandbox fixture: `save.catapult` says 1 while the building is level 4.
      const roster = rosterInRange({ col: 100, row: 100 }, [ownCell(100, 101)], {
        catapult: 1,
        buildingdata: catapult({ l: 4 }),
      });
      expect(roster.catapultLevel).toBe(4);
    });

    it("keeps the save's figure when it is the higher one", () => {
      const roster = rosterInRange({ col: 100, row: 100 }, [ownCell(100, 101)], {
        catapult: 3,
        buildingdata: catapult({ l: 2 }),
      });
      expect(roster.catapultLevel).toBe(3);
    });

    it("reads a Catapult without an explicit level as level 1", () => {
      const roster = rosterInRange({ col: 100, row: 100 }, [ownCell(100, 101)], {
        catapult: 0,
        buildingdata: catapult({}),
      });
      expect(roster.catapultLevel).toBe(1);
    });

    it("counts a Catapult still under construction as none", () => {
      const roster = rosterInRange({ col: 100, row: 100 }, [ownCell(100, 101)], {
        buildingdata: catapult({ cB: 600 }),
      });
      expect(roster.catapultLevel).toBe(0);
    });

    it("is 0 with no Catapult building and no save figure", () => {
      const roster = rosterInRange({ col: 100, row: 100 }, [ownCell(100, 101)], {
        buildingdata: { "12": { X: 100, Y: 100, t: 1, id: 12, l: 6 } },
      });
      expect(roster.catapultLevel).toBe(0);
    });
  });

  it("drops non-positive and non-numeric counts", () => {
    const roster = rosterInRange(
      { col: 100, row: 100 },
      [ownCell(100, 101, { m: { housed: { C1: 0, C2: -1, C3: "x", C4: 1 } } })],
      null,
    );
    expect(roster.monsters).toEqual({ C4: 1 });
  });

  it("keeps each contributing cell's whole housing blob as a source, ordered by base id", () => {
    const outpostHousing = { housed: { C1: 5 }, hid: [7], space: 900, hcc: [], h: [], hstage: [0] };
    const mainHousing = { housed: { C1: 10, C4: 2 }, hid: [1, 2], space: 2160 };
    const roster = rosterInRange(
      { col: 100, row: 100 },
      [
        ownCell(102, 98, { b: 3, bid: "9002", m: outpostHousing }),
        ownCell(95, 100, { bid: "3502", m: mainHousing }),
      ],
      null,
    );
    expect(roster.sources).toEqual([
      { baseid: "3502", m: mainHousing },
      { baseid: "9002", m: outpostHousing },
    ]);
    // Verbatim, not reduced to `housed`: the save writes `m` back whole.
    expect(roster.sources?.[1]?.m).toBe(outpostHousing);
  });

  it("leaves out of range cells and cells without housing out of the sources", () => {
    const roster = rosterInRange(
      { col: 100, row: 100 },
      [
        ownCell(107, 100, { f: 1, bid: "far" }),
        { col: 101, row: 100, cell: playerCell({ mine: 1, uid: 1, f: 4, bid: "bare" }) },
        ownCell(100, 101, { bid: "near" }),
      ],
      null,
    );
    expect((roster.sources ?? []).map((source) => source.baseid)).toEqual(["near"]);
  });

  it("carries the attacker's own resource pool from the own-yard load, and null when absent", () => {
    const resources = { r1: 100, r2: 200, r3: 300, r4: 400, r1max: 1000 };
    const cells = [ownCell(100, 101)];
    expect(rosterInRange({ col: 100, row: 100 }, cells, { resources }).resources).toBe(resources);
    expect(rosterInRange({ col: 100, row: 100 }, cells, {}).resources).toBeNull();
    expect(rosterInRange({ col: 100, row: 100 }, cells, null).resources).toBeNull();
  });

  it("carries the attacker's shiny for the HUD, and leaves it out when unknown (#92)", () => {
    const cells = [ownCell(100, 101)];
    expect(rosterInRange({ col: 100, row: 100 }, cells, { credits: 42 }).credits).toBe(42);
    expect("credits" in rosterInRange({ col: 100, row: 100 }, cells, {})).toBe(false);
    expect("credits" in rosterInRange({ col: 100, row: 100 }, cells, null)).toBe(false);
  });

  it("carries the siege inventory from the own-yard load, and null when there is none", () => {
    const siege = { decoy: { quantity: 2 }, jars: { quantity: 1 } };
    const cells = [ownCell(100, 101)];
    expect(rosterInRange({ col: 100, row: 100 }, cells, { siege }).siege).toBe(siege);
    expect(rosterInRange({ col: 100, row: 100 }, cells, { siege: null }).siege).toBeNull();
    expect(rosterInRange({ col: 100, row: 100 }, cells, {}).siege).toBeNull();
    expect(rosterInRange({ col: 100, row: 100 }, cells, null).siege).toBeNull();
  });
});

describe("hasAnythingToSend", () => {
  const base = {
    monsters: {},
    levels: {},
    champions: [],
    flingerLevel: 4,
    catapultLevel: 0,
    resources: null,
    sources: [],
    siege: null,
  };

  it("is true with a monster", () => {
    expect(hasAnythingToSend({ ...base, monsters: { C1: 1 } })).toBe(true);
  });

  it("is true with a healthy champion and false with a dead or frozen one", () => {
    expect(hasAnythingToSend({ ...base, champions: [champion(1)] })).toBe(true);
    expect(hasAnythingToSend({ ...base, champions: [champion(0)] })).toBe(false);
    expect(hasAnythingToSend({ ...base, champions: [champion(10, 1)] })).toBe(false);
  });
});

describe("attackRefusal", () => {
  const armed = {
    monsters: { C1: 5 },
    levels: {},
    champions: [],
    flingerLevel: 4,
    catapultLevel: 0,
    resources: null,
    sources: [],
    siege: null,
  };
  const unarmed = { ...armed, monsters: {} };
  const outOfRange = { ...armed, flingerLevel: 0 };

  it("allows a wild monster camp in range with monsters to send", () => {
    expect(attackRefusal(camp, armed, NOW)).toBeNull();
  });

  it("still allows a camp from 90% to 99% damage, and refuses one at 100% (owner, 1 Dec 2026)", () => {
    expect(attackRefusal({ ...camp, dm: 90, d: 1 }, armed, NOW)).toBeNull();
    expect(attackRefusal({ ...camp, dm: 99, d: 1 }, armed, NOW)).toBeNull();
    expect(attackRefusal({ ...camp, dm: 100, d: 1 }, armed, NOW)).toBe(WIPED_OUT);
  });

  it("allows another player's unprotected yard", () => {
    expect(attackRefusal(playerCell(), armed, NOW)).toBeNull();
  });

  it("refuses while the zone is loading", () => {
    expect(attackRefusal(undefined, armed, NOW)).toMatch(/load/);
  });

  it("refuses water", () => {
    const water: MapCell = { i: 40 };
    expect(attackRefusal(water, armed, NOW)).toMatch(/Water/);
  });

  it("refuses the player's own cell", () => {
    expect(attackRefusal(playerCell({ mine: 1 }), armed, NOW)).toMatch(/your own/);
  });

  it("refuses a protected yard", () => {
    expect(attackRefusal(playerCell({ p: 1 }), armed, NOW)).toMatch(/protection/);
  });

  it("calls an outpost an outpost (#187)", () => {
    expect(attackRefusal(playerCell({ mine: 1, b: 3 }), armed, NOW)).toBe("This is your own outpost.");
    expect(attackRefusal(playerCell({ mine: 1 }), armed, NOW)).toBe("This is your own yard.");
    expect(attackRefusal(playerCell({ b: 3, p: 1 }), armed, NOW)).toBe(
      "This outpost is under damage protection.",
    );
  });

  it("refuses an active truce and ignores an expired one", () => {
    expect(attackRefusal(playerCell({ t: NOW + 60 }), armed, NOW)).toMatch(/truce/);
    expect(attackRefusal(playerCell({ t: NOW - 60 }), armed, NOW)).toBeNull();
  });

  it("refuses when no flinger reaches the cell", () => {
    expect(attackRefusal(camp, outOfRange, NOW)).toMatch(/reach/);
  });

  it("refuses when there is nothing to send", () => {
    expect(attackRefusal(camp, unarmed, NOW)).toMatch(/no monsters/);
  });
});

describe("ownCellsIn and targetKind", () => {
  it("finds the one own cell in the seeded area response", () => {
    const own = ownCellsIn([{ data: area.data }]);
    expect(own.map((entry) => [entry.col, entry.row, entry.cell.bid])).toEqual([[710, 347, "1000"]]);
  });

  it("counts a yard on a zone edge once, though both zones carry it", () => {
    // The home cell at (706, 140) is in zone (700, 130) and in zone (700, 140):
    // each `getarea` covers `y..y+10` inclusive. Both copies used to count,
    // so 25 housed Teratorns showed as 50 and the save was refused.
    const home = ownCell(706, 140, { bid: "4106", m: { housed: { C14: 25, C15: 2 } } });
    const zone = (fetchedAt: number, cell = home) => ({
      data: { "706": { "140": cell.cell } },
      fetchedAt,
    });
    const own = ownCellsIn([zone(1), zone(2)]);
    expect(own.map((entry) => [entry.col, entry.row, entry.cell.bid])).toEqual([[706, 140, "4106"]]);

    const roster = rosterInRange({ col: 707, row: 139 }, own, null);
    expect(roster.monsters).toEqual({ C14: 25, C15: 2 });
    expect(roster.sources?.map((source) => source.baseid)).toEqual(["4106"]);
  });

  it("reads an edge cell from the zone fetched last", () => {
    const before = ownCell(706, 140, { bid: "4106", m: { housed: { C14: 25 } } });
    const after = ownCell(706, 140, { bid: "4106", m: { housed: { C14: 5 } } });
    const zone = (fetchedAt: number, cell: PlayerCell | MapCell) => ({
      data: { "706": { "140": cell } },
      fetchedAt,
    });
    expect(ownCellsIn([zone(2, after.cell), zone(1, before.cell)])[0]?.cell.m).toEqual({ housed: { C14: 5 } });
    expect(ownCellsIn([zone(1, before.cell), zone(2, after.cell)])[0]?.cell.m).toEqual({ housed: { C14: 5 } });
    // An outpost lost since the older zone came in is no longer counted.
    const lost = playerCell({ mine: 0, uid: 2, bid: "4106" });
    expect(ownCellsIn([zone(1, before.cell), zone(2, lost)])).toEqual([]);
  });

  it("names the load mode family a cell takes", () => {
    expect(targetKind(camp)).toBe("wild");
    expect(targetKind(playerCell())).toBe("main");
    expect(targetKind(playerCell({ b: 3 }))).toBe("outpost");
    expect(targetKind({ i: 10 })).toBeNull();
  });
});

describe("a far outpost in the roster (#187)", () => {
  const home = { col: 100, row: 100 };
  const far = { col: 300, row: 300 };
  const target = { col: 300, row: 302 };
  const zone = (cells: { col: number; row: number; cell: PlayerCell }[]) => ({
    data: Object.fromEntries(cells.map(({ col, row, cell }) => [String(col), { [String(row)]: cell }])),
  });

  it("names the outposts whose zones are not loaded yet", () => {
    const loaded = new Set(["100,100"]);
    expect(
      outpostsToLoad([{ cell: far }, { cell: home }], (col, row) => loaded.has(`${col},${row}`)),
    ).toEqual([far]);
  });

  it("counts the outpost once its zone has loaded", () => {
    const main = ownCell(home.col, home.row);
    const outpost = ownCell(far.col, far.row, { b: 3, f: 2, bid: "op", m: { housed: { C2: 4 } } });
    const before = rosterInRange(target, ownCellsIn([zone([main])]), null);
    expect(before.flingerLevel).toBe(0);
    const after = rosterInRange(target, ownCellsIn([zone([main]), zone([outpost])]), null);
    expect(after.monsters).toEqual({ C2: 4 });
    expect(after.sources?.map((source) => source.baseid)).toEqual(["op"]);
  });
});
