import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { BANDITO_RADIUS, FINK_RADIUS, banditoSpeedPercent } from "@/game/combat/rules";
import {
  FLASH_UNIT_GAP_MS,
  FLASH_WINDOW_MAX,
  FLASH_WINDOW_MS,
  FlashGate,
  crowdDamping,
  LAB_FLASH_PEAK,
  LAB_FLASH_TICKS,
  finkPieces,
  labFlash,
  labFxTakeFrom,
  planFink,
  planWhirl,
  whirlExtent,
  whirlPieces,
  withinReach,
} from "./labFx";
import { LAB_FX_TAKE_SETS, LAB_FX_TAKES } from "./labFxTakes";

const TAKES = LAB_FX_TAKES.map((id) => LAB_FX_TAKE_SETS[id]);
const RANKS = [1, 2, 3] as const;

describe("the ?labfx= test switch", () => {
  it("picks a take by letter, and is off for anything else", () => {
    expect(labFxTakeFrom("?labfx=a")).toBe("a");
    expect(labFxTakeFrom("?skin=auto&labfx=B")).toBe("b");
    expect(labFxTakeFrom("?labfx=c")).toBe("c");
    expect(labFxTakeFrom("?labfx=d")).toBeNull();
    expect(labFxTakeFrom("?labfx=")).toBeNull();
    expect(labFxTakeFrom("")).toBeNull();
  });
});

describe("each take's painted sheet", () => {
  it("names every cell its pieces use, and both looks' sheets are on disk", () => {
    const assets = resolve(__dirname, "../../../../../server/public/assets/fx/labfx");
    for (const take of TAKES) {
      const used = new Set([...take.fink.pieces, ...take.bandito.pieces].map((piece) => piece.cell));
      for (const cell of used) expect(take.cells).toContain(cell);
      expect(existsSync(resolve(assets, `${take.id}.modern.webp`))).toBe(true);
      expect(existsSync(resolve(assets, `${take.id}.classic.webp`))).toBe(true);
    }
  });
});

describe("Fink's strikes follow the real hits", () => {
  const from = { x: 500, y: 400 };
  const targetsOf = (count: number) =>
    Array.from({ length: count }, (_, index) => ({ x: from.x + 20 + index * 8, y: from.y - 10 + index * 6 }));

  it("one strike, the same pieces, on each target really hit: 1, 2, 3 at Lab levels 1, 2, 3", () => {
    for (const take of TAKES) {
      for (const rank of RANKS) {
        for (const low of [false, true]) {
          const per = finkPieces(take, rank, low).length;
          expect(per).toBeGreaterThan(0);
          for (let hits = 0; hits <= rank; hits += 1) {
            const specs = planFink(take, { from, targets: targetsOf(hits), rank, reach: FINK_RADIUS, classic: false, low, seed: 3 });
            expect(specs.length).toBe(hits * per);
          }
        }
      }
    }
  });

  it("fewer pieces on low effects, more at higher levels", () => {
    for (const take of TAKES) {
      expect(finkPieces(take, 3, true).length).toBeLessThan(finkPieces(take, 3, false).length);
      expect(finkPieces(take, 1, false).length).toBeLessThanOrEqual(finkPieces(take, 3, false).length);
    }
  });

  it("never lands a strike further out than his 60 px reach", () => {
    const far = withinReach(from, { x: from.x + 300, y: from.y + 400 }, FINK_RADIUS);
    expect(Math.hypot(far.x - from.x, far.y - from.y)).toBeCloseTo(FINK_RADIUS, 6);
    const near = { x: from.x + 10, y: from.y + 10 };
    expect(withinReach(from, near, FINK_RADIUS)).toBe(near);
    for (const take of TAKES) {
      const specs = planFink(take, {
        from,
        targets: [{ x: from.x + 200, y: from.y }],
        rank: 3,
        reach: FINK_RADIUS,
        classic: false,
        low: false,
        seed: 1,
      });
      for (const spec of specs) {
        for (const at of [spec.at, spec.to?.() ?? spec.at]) {
          expect(Math.hypot(at.x - from.x, at.y - from.y)).toBeLessThanOrEqual(FINK_RADIUS + 1e-6);
        }
      }
    }
  });
});

describe("Bandito's whirl fills his true reach and no more", () => {
  it("every piece, flung ones too, ends inside the 60 px circle on the ground (60 x 30 on screen)", () => {
    for (const take of TAKES) {
      for (const rank of RANKS) {
        for (const low of [false, true]) {
          for (const classic of [false, true]) {
            for (const seed of [0, 7, 99, 1234]) {
              const specs = planWhirl(take, { rank, radius: BANDITO_RADIUS, swingTicks: 40, classic, low, seed });
              expect(whirlExtent(take, specs, BANDITO_RADIUS)).toBeLessThanOrEqual(1 + 1e-9);
            }
          }
        }
      }
    }
  });

  it("more pieces with each level (3, 4, 5 at full for A and C), about half on low", () => {
    for (const take of TAKES) {
      const count = (rank: number, low: boolean) =>
        whirlPieces(take, rank, low).reduce((sum, { copies }) => sum + copies, 0);
      if (take.id !== "b") expect([count(1, false), count(2, false), count(3, false)]).toEqual([3, 4, 5]);
      expect(count(1, false)).toBeLessThan(count(2, false));
      expect(count(2, false)).toBeLessThan(count(3, false));
      for (const rank of RANKS) expect(count(rank, true)).toBeLessThanOrEqual(Math.ceil(count(rank, false) / 2) + 1);
      expect(count(3, true)).toBeLessThan(count(3, false));
    }
  });

  it("is over before his next swing, so a level 3 Bandito (2x swing) whirls twice as fast and never stacks", () => {
    // A level 6 Bandito swings every so many ticks; the Lab divides it by 1, 1.5, 2.
    const base = 40;
    for (const take of TAKES) {
      const ends = RANKS.map((rank) => {
        const swing = Math.trunc(base / (banditoSpeedPercent(rank) / 100));
        const { flat, fling } = planWhirl(take, { rank, radius: BANDITO_RADIUS, swingTicks: swing, classic: false, low: false, seed: 5 });
        const end = Math.max(...[...flat, ...fling].map((spec) => (spec.delay ?? 0) + (spec.life ?? 0)));
        expect(end).toBeLessThanOrEqual(swing + 1);
        return end;
      });
      expect(ends[2]).toBeLessThan(ends[0]!);
    }
  });
});

describe("a crowd of whirls gives way", () => {
  it("fainter with each neighbour, fewer pieces from three, one copy each from six; never outside the reach", () => {
    expect(crowdDamping(0)).toEqual({ peak: 1, low: false, single: false });
    expect(crowdDamping(3).low).toBe(true);
    expect(crowdDamping(2).low).toBe(false);
    expect(crowdDamping(30).peak).toBeGreaterThanOrEqual(0.65);
    for (const take of TAKES) {
      const alone = planWhirl(take, { rank: 3, radius: BANDITO_RADIUS, swingTicks: 40, classic: false, low: false, seed: 2 });
      const packed = planWhirl(take, { rank: 3, radius: BANDITO_RADIUS, swingTicks: 40, classic: false, low: false, seed: 2, crowd: 6 });
      const count = (specs: typeof alone) => specs.flat.length + specs.fling.length;
      expect(count(packed)).toBeLessThan(count(alone));
      expect(Math.max(...packed.flat.map((spec) => spec.peak ?? 1))).toBeLessThan(Math.max(...alone.flat.map((spec) => spec.peak ?? 1)));
      expect(whirlExtent(take, packed, BANDITO_RADIUS)).toBeLessThanOrEqual(1 + 1e-9);
    }
  });
});

describe("take B, tuned: paint that never adds up to white", () => {
  const B = LAB_FX_TAKE_SETS.b;
  const from = { x: 500, y: 400 };
  const targets = [{ x: 530, y: 390 }, { x: 520, y: 420 }, { x: 470, y: 410 }];

  it("Classic lays every piece on as paint: no added light, Fink's or Bandito's, at any level", () => {
    for (const rank of RANKS) {
      for (const low of [false, true]) {
        const fink = planFink(B, { from, targets, rank, reach: FINK_RADIUS, classic: true, low, seed: 4 });
        const whirl = planWhirl(B, { rank, radius: BANDITO_RADIUS, swingTicks: 40, classic: true, low, seed: 4 });
        expect(fink.length).toBeGreaterThan(0);
        expect([...fink, ...whirl.flat, ...whirl.fling].filter((spec) => spec.add)).toEqual([]);
      }
    }
  });

  it("Classic is as strong as Modern: its paint is never toned down", () => {
    const peaks = (classic: boolean) =>
      planWhirl(B, { rank: 3, radius: BANDITO_RADIUS, swingTicks: 40, classic, low: false, seed: 4 })
        .flat.filter((spec) => !spec.add)
        .map((spec) => spec.peak);
    expect(peaks(true)).toEqual(peaks(false));
  });

  it("a whirl's added light thins with two others round it and is gone from three; its ground vortex from four", () => {
    const whirl = (crowd: number) =>
      planWhirl(B, { rank: 3, radius: BANDITO_RADIUS, swingTicks: 40, classic: false, low: false, seed: 4, crowd });
    const glow = (crowd: number) => Math.max(0, ...whirl(crowd).flat.filter((spec) => spec.add).map((spec) => spec.peak ?? 1));
    expect(glow(0)).toBeGreaterThan(0.4);
    expect(glow(1)).toBeGreaterThan(0.4);
    expect(glow(2)).toBeGreaterThan(0);
    expect(glow(2)).toBeLessThanOrEqual(0.2);
    for (const crowd of [3, 4, 6, 30]) {
      const specs = whirl(crowd);
      expect([...specs.flat, ...specs.fling].filter((spec) => spec.add)).toEqual([]);
      expect(specs.flat.length).toBeGreaterThan(0);
    }
    expect(whirl(3).flat.some((spec) => spec.ground)).toBe(true);
    expect(whirl(4).flat.some((spec) => spec.ground)).toBe(false);
  });

  it("the ground vortex grows clearly with each level", () => {
    const vortex = (rank: number) =>
      Math.max(...planWhirl(B, { rank, radius: BANDITO_RADIUS, swingTicks: 40, classic: false, low: false, seed: 4 })
        .flat.filter((spec) => spec.cell === "vortex").map((spec) => spec.size1 ?? 0));
    expect(vortex(2) / vortex(1)).toBeGreaterThan(1.1);
    expect(vortex(3) / vortex(2)).toBeGreaterThan(1.1);
  });

  it("every pale stroke has its dark ink under it, drawn first and moving with it", () => {
    for (const pieces of [B.fink.pieces, B.bandito.pieces] as const) {
      pieces.forEach((piece, index) => {
        if (piece.tint !== "core") return;
        const ink = pieces.slice(0, index).find((one) => one.cell === piece.cell && one.tint === "ink");
        expect(ink, piece.cell).toBeDefined();
        expect([ink!.delay, ink!.life, ink!.from, ink!.low]).toEqual([piece.delay, piece.life, piece.from, piece.low]);
        expect(ink!.size[1]).toBeGreaterThanOrEqual(piece.size[1]);
      });
    }
  });

  it("no strobing glint: B throws no glint at all", () => {
    expect([...B.fink.pieces, ...B.bandito.pieces].some((piece) => piece.cell === "glint")).toBe(false);
  });
});

describe("the hit flash's caps", () => {
  it("one unit flashes at most three times a second", () => {
    let now = 0;
    const gate = new FlashGate(() => now);
    let flashes = 0;
    for (; now < 1000; now += 1000 / 60) if (gate.allow("c1")) flashes += 1;
    expect(flashes).toBeLessThanOrEqual(3);
    expect(FLASH_UNIT_GAP_MS).toBeGreaterThanOrEqual(1000 / 3);
  });

  it("a clump of forty hit at once flashes only a few, never as one", () => {
    let now = 5000;
    const gate = new FlashGate(() => now);
    const first = Array.from({ length: 40 }, (_, id) => gate.allow(`c${id}`)).filter(Boolean).length;
    expect(first).toBe(FLASH_WINDOW_MAX);
    // In any window, however the hits fall, no more than the window's share start.
    const starts: number[] = [];
    for (now = 6000; now < 9000; now += 7) {
      for (let id = 0; id < 40; id += 1) if (gate.allow(`c${id}`)) starts.push(now);
    }
    for (const start of starts) {
      expect(starts.filter((at) => at >= start && at < start + FLASH_WINDOW_MS).length).toBeLessThanOrEqual(FLASH_WINDOW_MAX);
    }
    // Every unit in the clump is still held to three a second.
    expect(starts.length).toBeLessThanOrEqual(3 * 3 * 40);
  });

  it("holds at 2x speed: the caps are on the wall clock, not the battle's ticks", () => {
    let now = 0;
    const gate = new FlashGate(() => now);
    let flashes = 0;
    // Two battle ticks a frame at 2x: the same wall time, the same cap.
    for (let frame = 0; frame < 60; frame += 1, now += 1000 / 60) {
      for (let tick = 0; tick < 2; tick += 1) if (gate.allow("c9")) flashes += 1;
    }
    expect(flashes).toBeLessThanOrEqual(3);
  });

  it("is soft and short", () => {
    expect(labFlash(0)).toBe(LAB_FLASH_PEAK);
    expect(LAB_FLASH_PEAK).toBeLessThanOrEqual(0.5);
    expect(labFlash(LAB_FLASH_TICKS)).toBe(0);
    expect(labFlash(-1)).toBe(0);
  });
});
