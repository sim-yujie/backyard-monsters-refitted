import { describe, expect, it } from "vitest";
import { OCTO_ID } from "@/game/combat/rules";
import type { AbilityBitSpec } from "../../abilityBits";
import { OCTO_B, SAP_GAP, pickKiller, playOcto, type Death, type Killer } from "./C2";
import { burstPieces, planBurst } from "./lastingKit";
import { fakeContext } from "./lastingKit.testing";

const RANKS = [1, 2, 3] as const;
const count = (moment: string, rank: number, low: boolean, classic = false) =>
  planBurst(OCTO_B, { moment, rank, classic, low, seed: 3, from: { x: -60, y: 10 } });
const pieces = (moment: string, rank: number, low: boolean) => {
  const specs = count(moment, rank, low);
  return specs.flat.length + specs.up.length;
};

describe("Octo-ooze's ooze grows with its Lab level", () => {
  it("more pieces at each level, at most 10 a moment, at most 4 on low", () => {
    for (const moment of ["death", "lash", "drain"]) {
      for (const rank of RANKS) {
        expect(pieces(moment, rank, false)).toBeLessThanOrEqual(10);
        expect(pieces(moment, rank, true)).toBeLessThanOrEqual(4);
      }
    }
    const total = (rank: number) => pieces("death", rank, false) + pieces("lash", rank, false) + pieces("drain", rank, false);
    expect(total(1)).toBeLessThan(total(2));
    expect(total(2)).toBeLessThan(total(3));
    // Level 1: the splat and the chevrons; the whip joins at 2.
    expect(pieces("lash", 1, false)).toBe(0);
    expect(pieces("lash", 2, false)).toBeGreaterThan(0);
  });

  it("the splat on the ground grows clearly, level to level", () => {
    const crown = (rank: number) =>
      Math.max(...count("death", rank, false).flat.filter((spec) => spec.cell === "crown").map((spec) => spec.size1 ?? 0));
    expect(crown(2) / crown(1)).toBeGreaterThan(1.05);
    expect(crown(3) / crown(2)).toBeGreaterThan(1.05);
  });
});

describe("the whip lashes onto the killer", () => {
  it("ends on the killer, never shorter than 48 px or longer than 92 (its ink a touch past), and drips down whichever way it points", () => {
    const whip = (from: { x: number; y: number }) =>
      planBurst(OCTO_B, { moment: "lash", rank: 3, classic: false, low: false, seed: 1, from }).up.filter((spec) => spec.add === false);
    for (const from of [{ x: -300, y: 0 }, { x: 20, y: 5 }, { x: 60, y: -30 }]) {
      for (const spec of whip(from)) {
        const far = Math.hypot(from.x, from.y);
        const length = Math.min(92, Math.max(48, far));
        expect(spec.size1! / length).toBeLessThanOrEqual(1.2 + 1e-9);
        expect(spec.size0! / length).toBeGreaterThanOrEqual(1 - 1e-9);
        // Its middle half the drawn length back toward the death.
        expect(Math.hypot(spec.at.x, spec.at.y)).toBeCloseTo(Math.min(far, length) / 2, 5);
        expect(spec.cell).toBe(from.x > 0 ? "whipL" : "whip");
      }
    }
  });
});

describe("the killer is the one the ooze weakened", () => {
  const death: Death = { at: { x: 0, y: 0 }, rank: 2, tick: 100, friendly: false };
  const tower = (id: number, x: number): Killer => ({ kind: "tower", id, at: { x, y: 0 }, friendly: true });
  const creep = (id: number, x: number, friendly: boolean): Killer => ({ kind: "creep", id, at: { x, y: 0 }, friendly });

  it("a newly weakened one of the other side first, the nearest", () => {
    expect(pickKiller(death, [tower(7, 250), creep(3, 30, true)], [])?.id).toBe(3);
    expect(pickKiller(death, [creep(4, 10, false), tower(7, 250)], [])?.id).toBe(7);
  });

  it("else one already weakened close by (a second kill refreshes it), never a far one", () => {
    expect(pickKiller(death, [], [creep(5, 50, true)])?.id).toBe(5);
    expect(pickKiller(death, [], [creep(5, 200, true)])).toBeNull();
    expect(pickKiller(death, [], [tower(9, 300)])?.id).toBe(9);
    expect(pickKiller(death, [], [])).toBeNull();
  });
});

describe("in a fight", () => {
  it("a ranked Octo-ooze's death splats, then lashes its newly weakened killer; a rank-0 one draws nothing", () => {
    const fake = fakeContext();
    const player = playOcto(OCTO_B, fake.context);
    fake.creeps.set(1, { monsterId: OCTO_ID, rank: 2, at: { x: 100, y: 100 }, snapshot: null });
    fake.creeps.set(2, { monsterId: "C1", rank: 0, friendly: true, at: { x: 130, y: 100 }, snapshot: null });
    fake.creeps.set(3, { monsterId: OCTO_ID, rank: 0, at: { x: 300, y: 100 }, snapshot: null });
    player.update!(10);
    fake.creeps.delete(1);
    fake.creeps.get(2)!.snapshot = { weakened: true };
    player.event!({ kind: "death", tick: 11, creepId: 1, monsterId: OCTO_ID, champion: false, friendly: false, flying: false, ix: 100, iy: 100 });
    const afterDeath = fake.emitted.length;
    expect(afterDeath).toBeGreaterThan(0);
    expect(fake.flat.some((spec: AbilityBitSpec) => spec.cell === "crown")).toBe(true);
    player.update!(11);
    expect(fake.emitted.slice(afterDeath).some((spec) => spec.cell === "whip" || spec.cell === "whipL")).toBe(true);
    expect(fake.emitted.slice(afterDeath).some((spec) => spec.cell === "drain")).toBe(true);
    const before = fake.emitted.length;
    player.event!({ kind: "death", tick: 12, creepId: 3, monsterId: OCTO_ID, champion: false, friendly: false, flying: false, ix: 300, iy: 100 });
    expect(fake.emitted.length).toBe(before);
    expect(fake.drawn.map((one) => [one.rank, one.strikes])).toEqual([[2, 0], [2, 1]]);
  });

  it("a weakened blow shows one quiet chevron, at most every 1.2 s", () => {
    const fake = fakeContext();
    const player = playOcto(OCTO_B, fake.context);
    fake.creeps.set(2, { monsterId: "C1", rank: 0, at: { x: 130, y: 100 }, snapshot: { weakened: true } });
    player.update!(10);
    const hit = (tick: number) =>
      player.event!({ kind: "hit", tick, creepId: 2, buildingId: 5, creepTargetId: -1, ix: 0, iy: 0, targetIx: 0, targetIy: 0, ranged: false, flying: false, amount: 9, reduced: 1 });
    const cues = (from: number, to: number) => {
      const start = fake.emitted.length;
      for (let tick = from; tick < to; tick += 8) hit(tick);
      return fake.emitted.slice(start).filter((spec) => spec.cell === "drain").length;
    };
    // Two pieces (ink, core) per cue: at most one cue in any SAP_GAP.
    expect(cues(20, 20 + SAP_GAP)).toBeLessThanOrEqual(2);
    expect(cues(20 + SAP_GAP, 20 + 4 * SAP_GAP)).toBeLessThanOrEqual(2 * 3 + 2);
  });
});

describe("Octo-ooze, take B tuned", () => {
  it("Classic adds no light and is as strong as Modern", () => {
    for (const moment of ["death", "lash", "drain", "sap"]) {
      const classic = count(moment, 3, false, true);
      expect([...classic.flat, ...classic.up].filter((spec) => spec.add)).toEqual([]);
      const paint = (specs: typeof classic) => [...specs.flat, ...specs.up].filter((spec) => !spec.add).map((spec) => spec.peak);
      expect(paint(classic)).toEqual(paint(count(moment, 3, false, false)));
    }
  });

  it("every moment's low set keeps ink under each pale stroke", () => {
    for (const moment of ["death", "drain", "sap"]) {
      const low = burstPieces(OCTO_B, moment, 3, true);
      expect(low.length).toBeGreaterThan(0);
      for (const piece of low) if (piece.tint === "core") expect(low.some((one) => one.cell === piece.cell && one.tint === "ink")).toBe(true);
    }
  });
});
