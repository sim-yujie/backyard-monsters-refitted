import { describe, expect, it } from "vitest";
import { BALTHAZAR_ID } from "@/game/combat/rules";
import { burstCount, burstExtent, burstLength, planBurst } from "../burst";
import { fakeCreep, fakeScreen } from "../burstTesting";
import { reachOf } from "../kit";
import { BALTHAZAR_B, playBalthazar } from "./IC5";

const RANKS = [1, 2, 3] as const;
const hit = (extra: Record<string, unknown>) => ({
  kind: "hit" as const,
  tick: 30,
  creepId: 1,
  buildingId: -1,
  creepTargetId: 9,
  ix: 0,
  iy: 0,
  targetIx: 0,
  targetIy: 0,
  ranged: false,
  flying: true,
  amount: 300,
  ...extra,
});

describe("Balthazar's hunt burst", () => {
  it("grows with each Lab level and keeps to ten pieces (four on low)", () => {
    for (const classic of [false, true]) {
      const counts = RANKS.map((rank) => burstCount(BALTHAZAR_B, rank, false, classic));
      expect(counts[0]).toBeLessThan(counts[1]!);
      expect(counts[1]).toBeLessThan(counts[2]!);
      for (const rank of RANKS) {
        expect(burstCount(BALTHAZAR_B, rank, false, classic)).toBeLessThanOrEqual(10);
        expect(burstCount(BALTHAZAR_B, rank, true, classic)).toBeLessThanOrEqual(4);
        expect(burstCount(BALTHAZAR_B, rank, true, classic)).toBeLessThan(burstCount(BALTHAZAR_B, rank, false, classic));
      }
    }
  });

  it("is a short burst on the struck monster", () => {
    expect(burstLength(BALTHAZAR_B)).toBeLessThanOrEqual(210);
    const at = { x: 50, y: 50 };
    for (const rank of RANKS) {
      const specs = planBurst(BALTHAZAR_B, { from: { x: 0, y: 40 }, hit: at, rank, classic: false, low: false, seed: 4, zoom: 2 });
      expect(burstExtent(specs, at, (cell) => reachOf(BALTHAZAR_B.sheet, cell))).toBeLessThanOrEqual(90);
      expect(planBurst(BALTHAZAR_B, { from: { x: 0, y: 40 }, hit: at, rank, classic: true, low: false, seed: 4 }).upright.some((spec) => spec.add)).toBe(false);
    }
  });
});

describe("Balthazar in a fight", () => {
  const screen = () => {
    const one = fakeScreen(BALTHAZAR_B.sheet);
    one.creeps.set(1, fakeCreep(1, BALTHAZAR_ID, 2, { x: 100, y: 100 }));
    one.creeps.set(9, fakeCreep(9, "C1", 0, { x: 130, y: 110 }, { friendly: true }));
    return one;
  };

  it("a blow on a monster: one burst on its body, at Balthazar's rank", () => {
    const one = screen();
    const player = playBalthazar(BALTHAZAR_B, one.context);
    expect(player.event!(hit({}))).toBe(false);
    expect(one.drawn).toEqual([expect.objectContaining({ move: BALTHAZAR_ID, rank: 2, creeps: 1 })]);
    expect(one.upright.find(({ spec }) => spec.cell === "cross")!.spec.at).toEqual({ x: 130, y: 102 });
  });

  it("a killing blow's burst stays where the monster fell: its pieces are laid on fixed points, never on the victim's view (labfx-join check)", () => {
    const one = screen();
    const player = playBalthazar(BALTHAZAR_B, one.context);
    player.event!(hit({}));
    const pieces = [...one.upright, ...one.flat].map(({ spec }) => spec);
    expect(pieces.length).toBeGreaterThan(0);
    for (const spec of pieces) expect(spec.follow).toBeUndefined();
    const where = pieces.map((spec) => spec.at);
    one.creeps.delete(9);
    expect(pieces.map((spec) => spec.at)).toEqual(where);
  });

  it("a blow on a monster already gone from the screen still bursts, where the engine says it stood", () => {
    const one = screen();
    const player = playBalthazar(BALTHAZAR_B, one.context);
    one.creeps.delete(9);
    player.event!(hit({ targetIx: 5, targetIy: 7 }));
    expect(one.upright.length).toBeGreaterThan(0);
  });

  it("one monster takes at most one burst every 160 ms, however many Balthazars bite it", () => {
    const one = screen();
    one.creeps.set(2, fakeCreep(2, BALTHAZAR_ID, 3, { x: 150, y: 100 }));
    const player = playBalthazar(BALTHAZAR_B, one.context);
    player.event!(hit({}));
    player.event!(hit({ creepId: 2 }));
    player.event!(hit({ tick: 31 }));
    player.event!(hit({ tick: 30 + 13 }));
    expect(one.drawn).toHaveLength(2);
  });

  it("silent on buildings, on other monsters' blows, on an unranked Balthazar and on a blow that took nothing", () => {
    const one = screen();
    one.creeps.set(2, fakeCreep(2, BALTHAZAR_ID, 0, { x: 90, y: 100 }));
    one.creeps.set(3, fakeCreep(3, "C10", 3, { x: 90, y: 100 }));
    const player = playBalthazar(BALTHAZAR_B, one.context);
    player.event!(hit({ creepTargetId: -1, buildingId: 4 }));
    player.event!(hit({ creepId: 2 }));
    player.event!(hit({ creepId: 3 }));
    player.event!(hit({ amount: 0 }));
    expect(one.drawn).toEqual([]);
  });
});
