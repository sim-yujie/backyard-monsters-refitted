import { describe, expect, it } from "vitest";
import { BRAIN_ID, type CreepSnapshot } from "@/game/combat/rules";
import { burstCount } from "../burst";
import { fakeCreep, fakeScreen, type FakeScreen } from "../burstTesting";
import { ticks } from "../kit";
import { BRAIN_B, HUSH_EVERY_MS, HUSH_MAX, playBrain } from "./C9";

const RANKS = [1, 2, 3] as const;
const only = (moment: string) => ({ ...BRAIN_B, pieces: BRAIN_B.pieces.filter((piece) => piece.moment === moment) });

const brain = (screen: FakeScreen, id: number, rank: number, at: { x: number; y: number }, invisible: boolean, state: "walking" | "attacking" = "walking") =>
  screen.creeps.set(id, fakeCreep(id, BRAIN_ID, rank, at, { snapshot: { invisible, state } as unknown as CreepSnapshot }));

describe("Brain's cloak", () => {
  it("each change throws at most ten pieces (four on low) and grows with each Lab level", () => {
    for (const moment of ["cloak", "uncloak"]) {
      for (const classic of [false, true]) {
        const counts = RANKS.map((rank) => burstCount(only(moment), rank, false, classic));
        expect(counts[0]).toBeLessThan(counts[1]!);
        if (moment === "uncloak") expect(counts[1]).toBeLessThan(counts[2]!);
        for (const rank of RANKS) {
          expect(burstCount(only(moment), rank, false, classic)).toBeLessThanOrEqual(10);
          expect(burstCount(only(moment), rank, true, classic)).toBeLessThanOrEqual(4);
        }
      }
    }
  });

  it("draws at the changes only: cloaking, then nothing while it walks hidden, then uncloaking", () => {
    const screen = fakeScreen(BRAIN_B.sheet);
    const player = playBrain(BRAIN_B, screen.context);
    brain(screen, 1, 2, { x: 0, y: 0 }, false);
    player.update!(1);
    expect(screen.drawn).toHaveLength(0);
    brain(screen, 1, 2, { x: 5, y: 0 }, true);
    player.update!(2);
    expect(screen.drawn).toHaveLength(1);
    for (let tick = 3; tick < 300; tick += 1) {
      brain(screen, 1, 2, { x: 5 + tick, y: 0 }, true);
      player.update!(tick);
    }
    expect(screen.drawn).toHaveLength(1);
    brain(screen, 1, 2, { x: 400, y: 0 }, false);
    player.update!(300);
    expect(screen.drawn).toHaveLength(2);
    // The upright pieces ride along with it.
    expect(screen.upright.every(({ spec }) => spec.follow !== undefined)).toBe(true);
  });

  it("a quiet ring on the ground every 2 s while it fights cloaked, from level 2 only", () => {
    const every = ticks(HUSH_EVERY_MS);
    for (const rank of RANKS) {
      const screen = fakeScreen(BRAIN_B.sheet);
      const player = playBrain(BRAIN_B, screen.context);
      for (let tick = 1; tick <= every * 3 + 1; tick += 1) {
        brain(screen, 1, rank, { x: 0, y: 0 }, true, "attacking");
        player.update!(tick);
      }
      const rings = screen.flat.filter(({ spec }) => spec.cell === "hush" && spec.ground);
      expect(rings.length > 0).toBe(rank >= 2);
      if (rank >= 2) expect(new Set(rings.map(({ tick }) => tick)).size).toBe(3);
    }
  });

  it("never more than five quiet rings on screen, however many Brains fight cloaked", () => {
    const screen = fakeScreen(BRAIN_B.sheet);
    const player = playBrain(BRAIN_B, screen.context);
    for (let id = 1; id <= 30; id += 1) brain(screen, id, 3, { x: id * 3, y: 0 }, true, "attacking");
    player.update!(1);
    for (let id = 1; id <= 30; id += 1) brain(screen, id, 3, { x: id * 3, y: 0 }, true, "attacking");
    player.update!(1 + ticks(HUSH_EVERY_MS));
    const rings = screen.flat.filter(({ tick }) => tick === 1 + ticks(HUSH_EVERY_MS));
    expect(new Set(rings.map(({ spec }) => spec.at.x)).size).toBeLessThanOrEqual(HUSH_MAX);
  });

  it("an unranked Brain, or one that dies cloaked, draws nothing more", () => {
    const screen = fakeScreen(BRAIN_B.sheet);
    const player = playBrain(BRAIN_B, screen.context);
    brain(screen, 1, 0, { x: 0, y: 0 }, false);
    player.update!(1);
    brain(screen, 1, 0, { x: 0, y: 0 }, true);
    player.update!(2);
    expect(screen.drawn).toEqual([]);
    brain(screen, 2, 1, { x: 0, y: 0 }, true);
    player.update!(3);
    screen.creeps.delete(2);
    player.update!(4);
    expect(screen.drawn).toHaveLength(1);
  });

  it("Classic adds no light", () => {
    const screen = fakeScreen(BRAIN_B.sheet, { classic: true });
    const player = playBrain(BRAIN_B, screen.context);
    brain(screen, 1, 3, { x: 0, y: 0 }, true);
    player.update!(1);
    brain(screen, 1, 3, { x: 0, y: 0 }, false);
    player.update!(2);
    expect(screen.upright.length).toBeGreaterThan(0);
    expect(screen.upright.some(({ spec }) => spec.add)).toBe(false);
  });
});
