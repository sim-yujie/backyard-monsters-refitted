import { describe, expect, it } from "vitest";
import { BLINK_HOPS, BOLT_ID } from "@/game/combat/rules";
import { burstLength } from "../burst";
import { fakeCreep, fakeScreen } from "../burstTesting";
import { BLINK_BODY_LIFT, BOLT_B, playBolt, sparkHop, streakHop } from "./C3";

const RANKS = [1, 2, 3] as const;
const blink = (hop: number, tick: number, creepId = 5) => ({ kind: "blink" as const, tick, creepId, hop, ix: 100 + hop * 10, iy: 100 });

/** One whole blink: what each hop threw. */
const film = (rank: number, options: { classic?: boolean; low?: boolean } = {}) => {
  const screen = fakeScreen(BOLT_B.sheet, options);
  screen.creeps.set(5, fakeCreep(5, BOLT_ID, rank, { x: 0, y: 100 }));
  const player = playBolt(BOLT_B, screen.context);
  const drawn: boolean[] = [];
  for (let hop = 1; hop <= BLINK_HOPS; hop += 1) drawn.push(player.event!(blink(hop, 10 + hop)));
  return { screen, drawn };
};

describe("Bolt's blink", () => {
  it("is drawn at every hop in place of today's blue ring", () => {
    const { drawn, screen } = film(1);
    expect(drawn.every(Boolean)).toBe(true);
    expect(screen.drawn.map((entry) => entry.hits)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("each hop throws at most ten pieces (four on low), and the whole blink grows with each Lab level", () => {
    for (const classic of [false, true]) {
      const totals = RANKS.map((rank) => {
        const { screen } = film(rank, { classic });
        for (const entry of screen.drawn) expect(entry.pieces).toBeLessThanOrEqual(10);
        return screen.upright.length;
      });
      expect(totals[0]).toBeLessThan(totals[1]!);
      expect(totals[1]).toBeLessThan(totals[2]!);
      for (const rank of RANKS) {
        const low = film(rank, { classic, low: true }).screen;
        for (const entry of low.drawn) expect(entry.pieces).toBeLessThanOrEqual(4);
        expect(low.upright.length).toBeLessThan(film(rank, { classic }).screen.upright.length);
      }
    }
  });

  it("streaks every second hop and lands with the flash; sparks only between", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].filter((hop) => streakHop(hop, false))).toEqual([2, 4, 6, 8, 10]);
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].filter((hop) => streakHop(hop, true))).toEqual([4, 8, 10]);
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].filter(sparkHop)).toEqual([3, 5, 7, 9]);
    const { screen } = film(3);
    const knots = screen.upright.filter(({ spec }) => spec.cell === "knot");
    expect(knots.length).toBeGreaterThan(0);
    for (const { spec, tick } of knots) {
      expect(tick).toBe(10 + BLINK_HOPS);
      expect(spec.at).toEqual({ x: 100 + BLINK_HOPS * 10 - 100, y: (100 + BLINK_HOPS * 10 + 100) / 2 - BLINK_BODY_LIFT });
    }
  });

  it("Classic adds no light; the trail is gone within about a third of a second", () => {
    expect(film(3, { classic: true }).screen.upright.some(({ spec }) => spec.add)).toBe(false);
    expect(burstLength(BOLT_B)).toBeLessThanOrEqual(340);
  });

  it("a crowd of blinks streaks less often", () => {
    const screen = fakeScreen(BOLT_B.sheet);
    const player = playBolt(BOLT_B, screen.context);
    for (let id = 1; id <= 5; id += 1) screen.creeps.set(id, fakeCreep(id, BOLT_ID, 1, { x: id * 4, y: 100 }));
    for (let hop = 1; hop <= BLINK_HOPS; hop += 1) for (let id = 1; id <= 5; id += 1) player.event!(blink(hop, 10 + hop, id));
    const first = screen.drawn.filter((_, index) => index % 5 === 0).reduce((sum, entry) => sum + entry.pieces, 0);
    const last = screen.drawn.filter((_, index) => index % 5 === 4).reduce((sum, entry) => sum + entry.pieces, 0);
    expect(last).toBeLessThan(first);
  });
});
