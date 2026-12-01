import { describe, expect, it } from "vitest";
import { FINK_RADIUS } from "@/game/combat/rules";
import { withinReach } from "../kit";
import { FINK_B, finkPieces, planFink } from "./C4";
import { FINK_A, FINK_C } from "./pilotTakes";

const KITS = [FINK_A, FINK_B, FINK_C];
const RANKS = [1, 2, 3] as const;

describe("Fink's strikes follow the real hits", () => {
  const from = { x: 500, y: 400 };
  const targetsOf = (count: number) =>
    Array.from({ length: count }, (_, index) => ({ x: from.x + 20 + index * 8, y: from.y - 10 + index * 6 }));

  it("one strike, the same pieces, on each target really hit: 1, 2, 3 at Lab levels 1, 2, 3", () => {
    for (const kit of KITS) {
      for (const rank of RANKS) {
        for (const low of [false, true]) {
          const per = finkPieces(kit, rank, low).length;
          expect(per).toBeGreaterThan(0);
          for (let hits = 0; hits <= rank; hits += 1) {
            const specs = planFink(kit, { from, targets: targetsOf(hits), rank, reach: FINK_RADIUS, classic: false, low, seed: 3 });
            expect(specs.length).toBe(hits * per);
          }
        }
      }
    }
  });

  it("fewer pieces on low effects, more at higher levels", () => {
    for (const kit of KITS) {
      expect(finkPieces(kit, 3, true).length).toBeLessThan(finkPieces(kit, 3, false).length);
      expect(finkPieces(kit, 1, false).length).toBeLessThanOrEqual(finkPieces(kit, 3, false).length);
    }
  });

  it("never lands a strike further out than his 60 px reach", () => {
    const far = withinReach(from, { x: from.x + 300, y: from.y + 400 }, FINK_RADIUS);
    expect(Math.hypot(far.x - from.x, far.y - from.y)).toBeCloseTo(FINK_RADIUS, 6);
    const near = { x: from.x + 10, y: from.y + 10 };
    expect(withinReach(from, near, FINK_RADIUS)).toBe(near);
    for (const kit of KITS) {
      const specs = planFink(kit, {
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

describe("Fink, take B tuned: paint that never adds up to white", () => {
  const from = { x: 500, y: 400 };
  const targets = [{ x: 530, y: 390 }, { x: 520, y: 420 }, { x: 470, y: 410 }];

  it("Classic lays every piece on as paint: no added light, at any level", () => {
    for (const rank of RANKS) {
      for (const low of [false, true]) {
        const fink = planFink(FINK_B, { from, targets, rank, reach: FINK_RADIUS, classic: true, low, seed: 4 });
        expect(fink.length).toBeGreaterThan(0);
        expect(fink.filter((spec) => spec.add)).toEqual([]);
      }
    }
  });

  it("every pale stroke has its dark ink under it, drawn first and moving with it", () => {
    for (const pieces of [FINK_B.pieces] as const) {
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
    expect(FINK_B.pieces.some((piece) => piece.cell === "glint")).toBe(false);
  });
});

describe("Fink's whip on a close target", () => {
  it("is never drawn shorter than its floor, so it still reads as a lash", () => {
    const from = { x: 500, y: 400 };
    const specs = planFink(FINK_B, { from, targets: [{ x: 508, y: 404 }], rank: 1, reach: FINK_RADIUS, classic: false, low: false, seed: 2 });
    const whips = specs.filter((spec) => spec.cell === "whip");
    expect(whips.length).toBeGreaterThan(0);
    for (const spec of whips) expect(Math.min(spec.size0 ?? 0, spec.size1 ?? 0)).toBeGreaterThanOrEqual(56);
    // Far targets still stretch it to their distance.
    const far = planFink(FINK_B, { from, targets: [{ x: 555, y: 400 }], rank: 1, reach: FINK_RADIUS, classic: false, low: false, seed: 2 });
    expect(Math.max(...far.filter((spec) => spec.cell === "whip").map((spec) => spec.size1 ?? 0))).toBeGreaterThan(56);
  });
});
