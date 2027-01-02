import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GATHER_MS, Sight, type SightListener } from "./Sight";
import type { AreaCellGrid, SightAnswer, SightResponse } from "@/api/types";
import { setHexShape } from "@/game/HexGrid";
import { SightServer, type SightWorld } from "@/testing/sightServer";
import { ZONE_COLUMNS, ZONE_ROWS, type ZoneRef } from "./zones";

/**
 * The client's fog of war sight (issue #331): whether a cell or a zone is
 * inside it, kept right on nothing but what changed, and when the server is
 * asked.
 */

const HOME = { x: 101, y: 101, reach: 6 };
const MATE = { x: 300, y: 300, reach: 4 };
const MATES_NEW = { x: 340, y: 300, reach: 2 };
const world = (over: Partial<SightWorld> = {}): SightWorld => ({
  own: [HOME],
  mates: [MATE],
  attackers: [{ x: 500, y: 500 }],
  ...over,
});

const zoneAt = (zx: number, zy: number): ZoneRef => {
  const x = ((zx % ZONE_COLUMNS) + ZONE_COLUMNS) % ZONE_COLUMNS;
  const y = ((zy % ZONE_ROWS) + ZONE_ROWS) % ZONE_ROWS;
  return { id: x * 10000 + y, originX: x * 10, originY: y * 10 };
};

const setup = (from: SightWorld = world()) => {
  const server = new SightServer(from);
  const fetcher = vi.fn(async (have: string): Promise<SightAnswer> => server.answer(have));
  const onChange = vi.fn<SightListener>();
  return { server, fetcher, onChange, sight: new Sight({ fetcher, onChange }) };
};

const loaded = async (from?: SightWorld) => {
  const all = setup(from);
  await all.sight.refresh();
  all.fetcher.mockClear();
  all.onChange.mockClear();
  return all;
};

afterEach(() => {
  setHexShape("flat");
  vi.useRealTimers();
});

describe("Sight", () => {
  it("sees nothing and answers no zone fogged before the first fetch lands", () => {
    const { sight } = setup();
    expect(sight.loaded).toBe(false);
    expect(sight.isCellVisible(101, 101)).toBe(false);
    // Fetching normally until sight loads matters more than fog accuracy for
    // the opening frame: a zone is never reported fogged before then.
    expect(sight.isZoneFullyFogged(zoneAt(10, 10))).toBe(false);
  });

  it("sees own circles, mates' ground and attackers' bases, and nothing else", async () => {
    const { sight } = await loaded();
    expect(sight.isCellVisible(101, 102)).toBe(true);
    expect(sight.isCellVisible(302, 300)).toBe(true);
    expect(sight.isCellVisible(500, 500)).toBe(true);
    expect(sight.isCellVisible(501, 500)).toBe(false);
    expect(sight.isCellVisible(400, 400)).toBe(false);
    expect(sight.isZoneFullyFogged(zoneAt(10, 10))).toBe(false);
    expect(sight.isZoneFullyFogged(zoneAt(40, 40))).toBe(true);
  });

  it("gives the minimap its own circles, the attackers' bases and the alliance's cells", async () => {
    const { sight, server } = await loaded();
    expect(sight.sources).toEqual([{ ...HOME, kind: "own" }]);
    expect(sight.revealed).toEqual([{ x: 500, y: 500 }]);
    const cells = sight.allyCells!;
    expect(cells[300 * 800 + 300]).toBe(1);
    expect(cells[500 * 800 + 500]).toBe(0);

    // The same arrays until something in them changes (the minimap draws again only then).
    const { sources } = sight;
    server.set(world({ mates: [MATE, MATES_NEW] }));
    await sight.refresh();
    expect(sight.sources).toBe(sources);
    expect(sight.allyCells).not.toBe(cells);

    server.set(world({ mates: null }));
    await sight.refresh();
    expect(sight.allyCells).toBeNull();
  });

  it("says what it holds, and tells the map only when something moved", async () => {
    const { server, fetcher, onChange, sight } = setup();
    await sight.refresh();
    expect(fetcher).toHaveBeenLastCalledWith("");
    expect(onChange).toHaveBeenCalledTimes(1);

    await sight.refresh();
    expect(fetcher).toHaveBeenLastCalledWith(server.sv);
    expect(onChange).toHaveBeenCalledTimes(1);

    server.set(world({ mates: [MATE, MATES_NEW] }));
    await sight.refresh();
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(sight.isCellVisible(340, 300)).toBe(true);
  });

  it("keeps the sight it holds when a fetch fails, and never rejects (the map calls it with void)", async () => {
    const { fetcher, onChange, sight, server } = await loaded();
    const { sv } = sight;
    fetcher.mockRejectedValueOnce(new Error("offline"));
    await expect(sight.refresh()).resolves.toBeUndefined();
    const next = server.set(world({ own: [HOME, { x: 120, y: 120, reach: 2 }] }));
    fetcher.mockRejectedValueOnce(new Error("timeout"));
    await expect(sight.syncVersion(next)).resolves.toBeUndefined();
    expect(sight.sv).toBe(sv);
    expect(sight.isCellVisible(101, 101)).toBe(true);
    expect(onChange).not.toHaveBeenCalled();

    await sight.syncVersion(next);
    expect(sight.sv).toBe(next);
  });

  it("stays unloaded when the very first fetch fails, so zones are still fetched", async () => {
    const sight = new Sight({ fetcher: async () => Promise.reject(new Error("offline")) });
    await sight.refresh();
    expect(sight.loaded).toBe(false);
    expect(sight.isZoneFullyFogged(zoneAt(70, 70))).toBe(false);
  });

  it("asks for the whole again when a change does not add up, and takes nothing of it", async () => {
    const { server, fetcher, sight } = await loaded();
    server.set(world({ mates: [MATE, MATES_NEW] }));
    fetcher.mockImplementationOnce(async (have) => ({ ...server.answer(have), ally: { d: "AQE=" } }));
    await sight.refresh();
    expect(fetcher.mock.calls.map(([have]) => have === "")).toEqual([false, true]);
    expect(sight.sv).toBe(server.sv);
    expect(sight.isCellVisible(340, 300)).toBe(true);
    expect(sight.isCellVisible(0, 1)).toBe(false);
  });

  it("takes the lists of a server from before changes were sent, and the change after it", async () => {
    const { server, fetcher, sight } = setup();
    const lists: SightResponse = {
      error: 0,
      sv: "1a2b3c4d",
      sources: [{ ...HOME, kind: "own" }, { ...MATE, kind: "ally" }],
      revealed: [{ x: 500, y: 500 }],
    };
    fetcher.mockResolvedValueOnce(lists);
    await sight.refresh();
    for (const [x, y] of [[101, 102], [302, 300], [500, 500], [400, 400]] as const) {
      expect(sight.isCellVisible(x, y)).toBe(server.visible(x, y));
    }
    await sight.refresh();
    expect(fetcher).toHaveBeenLastCalledWith("1a2b3c4d");
    expect(sight.sv).toBe(server.sv);
    expect(sight.isCellVisible(302, 300)).toBe(true);
  });
});

describe("when the server is asked", () => {
  beforeEach(() => void vi.useFakeTimers());

  it("not at all for no version, or the one held", async () => {
    const { sight, fetcher, server } = await loaded();
    await sight.syncVersion(undefined);
    await sight.syncVersion(server.sv);
    sight.take({ sv: server.sv });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("at once for the player's own change", async () => {
    const { sight, fetcher, server } = await loaded();
    await sight.syncVersion(server.set(world({ own: [HOME, { x: 120, y: 120, reach: 2 }] })));
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(sight.isCellVisible(120, 121)).toBe(true);
  });

  it("once, when they have gathered, for mates' changes a zone noticed", async () => {
    const { sight, fetcher, server } = await loaded();
    await sight.syncVersion(server.set(world({ mates: [MATE, MATES_NEW] })));
    await vi.advanceTimersByTimeAsync(GATHER_MS - 1_000);
    await sight.syncVersion(server.set(world({ mates: [MATES_NEW] })));
    expect(fetcher).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(sight.sv).toBe(server.sv);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("not for a change the live map pushed, which ends the gathering", async () => {
    const { sight, fetcher, server, onChange } = await loaded();
    const from = sight.sv;
    await sight.syncVersion(server.set(world({ mates: [MATE, MATES_NEW] })));
    sight.take({ from, ...server.answer(from) });
    expect(sight.sv).toBe(server.sv);
    expect(sight.isCellVisible(340, 300)).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("for a push that starts from another sight, or carries nothing", async () => {
    const { sight, fetcher, server } = await loaded();
    server.set(world({ mates: [MATE, MATES_NEW] }));
    sight.take({ from: "a.b.c", sv: server.sv, ally: { d: "AQE=" } });
    await vi.advanceTimersByTimeAsync(0);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(sight.sv).toBe(server.sv);

    server.set(world());
    sight.take({ sv: server.sv });
    await vi.advanceTimersByTimeAsync(0);
    expect(sight.sv).toBe(server.sv);
  });

  it("again for a push heard while an older answer was on its way, and after one a push overtook", async () => {
    const { sight, fetcher, server } = setup();
    const older = server.answer("");
    let land = (_: SightAnswer): void => {};
    fetcher.mockImplementationOnce(() => new Promise((resolve) => (land = resolve)));
    void sight.refresh();
    sight.take({ sv: server.set(world({ mates: [MATE, MATES_NEW] })) });
    land(older);
    await vi.advanceTimersByTimeAsync(0);
    expect(sight.sv).toBe(server.sv);

    // An answer starting from a sight the push has since moved on from.
    const from = sight.sv;
    fetcher.mockImplementationOnce(() => new Promise((resolve) => (land = resolve)));
    void sight.refresh();
    server.set(world({ mates: [MATES_NEW] }));
    const overtaken = server.answer(from);
    server.set(world({ mates: [] }));
    sight.take({ from, ...server.answer(from) });
    land(overtaken);
    await vi.advanceTimersByTimeAsync(0);
    expect(sight.sv).toBe(server.sv);
    expect(sight.isCellVisible(340, 300)).toBe(false);
  });
});

describe("a sight kept between visits to the map", () => {
  const cellsOf = (server: SightServer, { originX, originY }: ZoneRef): AreaCellGrid => {
    const data: AreaCellGrid = {};
    for (let x = originX; x <= originX + 10; x++) {
      data[String(x)] = {};
      for (let y = originY; y <= originY + 10; y++) {
        data[String(x)]![String(y)] = server.visible(x, y) ? { i: 120 } : { fog: 1 };
      }
    }
    return data;
  };

  it("asks for nothing while the map is closed, and tells the next one what it missed", async () => {
    vi.useFakeTimers();
    const { sight, server, fetcher } = await loaded();
    const first = { ...zoneAt(30, 30), sv: sight.sv, data: cellsOf(server, zoneAt(30, 30)) };
    const far = { ...zoneAt(34, 30), sv: sight.sv, data: cellsOf(server, zoneAt(34, 30)) };
    await sight.syncVersion(server.set(world({ mates: [MATE, MATES_NEW] })));
    sight.setListener(null);
    await sight.syncVersion(server.sv);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetcher).not.toHaveBeenCalled();

    // An answer that was already on its way lands with nobody there.
    await sight.refresh();
    const back = vi.fn<SightListener>();
    sight.setListener(back);
    expect(back).toHaveBeenCalledTimes(1);
    const [keep, sv] = back.mock.calls[0]!;
    expect(sv).toBe(server.sv);
    expect(keep(first)).toBe(true); // a mate's old ground, as it was
    expect(keep(far)).toBe(false); // dark when it was fetched, lit now
    expect(keep({ ...zoneAt(34, 30), sv: "a.b.c" })).toBe(false);

    sight.setListener(null);
    const again = vi.fn<SightListener>();
    sight.setListener(again);
    expect(again).not.toHaveBeenCalled();
  });
});

/**
 * Put together from changes alone, the sight must answer every cell as the
 * shared rule does over the whole lists, and every zone as its cells say: a
 * zone wrongly called fogged is never fetched, so a player would never see what
 * is there. Random alliances round the world's corner, so circles cross both
 * edges; changes come as answers and as pushes, now and then several at once,
 * and now and then the server has forgotten the sight held.
 */
describe("Sight agrees with the shared rule, whatever way the changes came", () => {
  const generator = (seed: number) => {
    let a = seed >>> 0;
    const next = (): number => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const int = (lo: number, hi: number): number => lo + Math.floor(next() * (hi - lo + 1));
    return { next, int };
  };

  it.each(["flat", "pointy"] as const)("25 random alliances, 12 changes each (%s)", async (shape) => {
    setHexShape(shape);
    const { next, int } = generator(shape === "flat" ? 331 : 332);
    const near = (): number => (790 + int(0, 30)) % 800;
    const base = (most: number) => ({ x: near(), y: near(), reach: int(0, most) });
    const some = <T>(most: number, make: () => T): T[] => Array.from({ length: int(0, most) }, make);
    let lit = 0;
    let dark = 0;
    for (let round = 0; round < 25; round++) {
      const now: { own: ReturnType<typeof base>[]; mates: ReturnType<typeof base>[] | null; attackers: { x: number; y: number }[] } = {
        own: [base(11), ...some(3, () => base(5))],
        mates: some(6, () => base(5)),
        attackers: some(3, () => ({ x: near(), y: near() })),
      };
      const server = new SightServer(now, shape);
      const sight = new Sight({ fetcher: async (have) => server.answer(have) });
      await sight.refresh();
      for (let step = 0; step < 12; step++) {
        for (let changes = int(1, 3); changes > 0; changes--) {
          const roll = next();
          if (roll < 0.3) now.own = [base(11), ...some(3, () => base(5))];
          else if (roll < 0.4) now.attackers = some(3, () => ({ x: near(), y: near() }));
          else if (roll < 0.5) now.mates = now.mates ? null : some(6, () => base(5));
          else if (now.mates && roll < 0.8) now.mates = [...now.mates, base(5)];
          else if (now.mates) now.mates = now.mates.slice(1);
          server.set(now);
        }
        if (next() < 0.15) server.forget();
        const from = sight.sv;
        if (next() < 0.5) sight.take({ from, ...server.answer(from) });
        else await sight.refresh();
        expect(sight.sv).toBe(server.sv);
      }
      // Every cell round the corner, past the edges too, and the zones over them.
      for (let x = 775; x < 835; x++) {
        for (let y = 775; y < 835; y++) {
          const want = server.visible(x, y);
          if (sight.isCellVisible(x, y) !== want) throw new Error(`round ${round}: cell ${x},${y} should be ${want ? "lit" : "dark"}`);
          if (want) lit++;
          else dark++;
        }
      }
      for (let zx = 76; zx < 85; zx++) {
        for (let zy = 76; zy < 85; zy++) {
          const zone = zoneAt(zx, zy);
          expect(sight.isZoneFullyFogged(zone)).toBe(sight.isZoneFullyFoggedByScan(zone));
        }
      }
      expect(sight.isZoneFullyFogged(zoneAt(40, 40))).toBe(true);
    }
    expect(lit).toBeGreaterThan(5_000);
    expect(dark).toBeGreaterThan(5_000);
  }, 60_000);

  it("follows a change of hex shape with the player's own circles", async () => {
    const { sight } = await loaded({ own: [{ x: 21, y: 22, reach: 2 }], mates: null });
    // Reach 2 from (21, 22) touches zone 10..20 x 10..20 on pointy-top but not on flat-top.
    for (const shape of ["pointy", "flat", "pointy"] as const) {
      setHexShape(shape);
      expect(sight.isZoneFullyFogged(zoneAt(1, 1))).toBe(shape === "flat");
    }
  });

  it("answers a zone off the grid by its cells", async () => {
    const { sight } = await loaded({ own: [{ x: 105, y: 105, reach: 3 }] });
    expect(sight.isZoneFullyFogged({ id: 0, originX: 103, originY: 103 })).toBe(false);
    expect(sight.isZoneFullyFogged({ id: 0, originX: 403, originY: 103 })).toBe(true);
  });
});
