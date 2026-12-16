import { describe, expect, it } from "vitest";
import type { BaseLoadResponse } from "@/api/types";
import type { WastelandAttackStart } from "@/api/wastelandAttack";
import { AttackSession } from "@/game/attack/AttackSession";
import { Bucket } from "@/game/attack/bucket";
import { wastelandTarget } from "./wastelandAttack";

/**
 * A Wasteland attack fills the Flinger the server holds it to (jhin, 16 Dec
 * 2026). The attack start serves the room as `flingercapacity` (the main
 * yard's Flinger level: 1,750 at level 3), and the server refuses any fling
 * over it (`attack-fling-over-room`). The page dropped that field and filled
 * the default 2,250, so a level 3 Flinger let 12 Sabres (C12, 12 x 160 = 1,920, one army that fits his numbers)
 * into one fling and the whole attack was refused.
 */

/** jhin's own yard, cut down: his level 3 Flinger, 20 housed C12 at academy level 5 and Korath. */
const ownYard = (): BaseLoadResponse =>
  ({
    error: 0,
    baseid: "1",
    basesaveid: 1,
    buildingdata: { "8": { X: 210, Y: 375, l: 3, t: 5, id: 8 } },
    buildinghealthdata: {},
    monsters: { housed: { C12: 20 } },
    academy: { C12: { level: 5 } },
    champion: [{ t: 4, l: 4, hp: 1000, ft: 0, fd: 7, fb: 0, pl: 1, status: 0 }],
  }) as unknown as BaseLoadResponse;

/** The Wasteland attack start for yard 301, as the server answers it. */
const startOf = (flingercapacity?: number): WastelandAttackStart =>
  ({
    error: 0,
    kind: "wasteland",
    attackid: 77,
    base: {
      baseid: "301",
      worldsize: [800, 800],
      buildingdata: { "1": { id: 1, t: 20, l: 1, X: 0, Y: 0 } },
      buildinghealthdata: {},
      resources: { r1: 1000, r2: 0, r3: 0, r4: 0 },
    },
    defenderforces: {},
    attackeracademy: { C12: 5 },
    ...(flingercapacity !== undefined && { flingercapacity }),
    currenttime: 1_700_000_000,
    owner: null,
    throne: false,
  }) as unknown as WastelandAttackStart;

const bucketFor = (start: WastelandAttackStart): Bucket => {
  const target = wastelandTarget(ownYard(), start, "301");
  const session = new AttackSession({ target, seed: 1 });
  session.start();
  return new Bucket(session, { storage: null });
};

describe("a Wasteland attack's Flinger room", () => {
  it("is the room the attack start served, the main yard's Flinger (level 3: 1,750)", () => {
    const bucket = bucketFor(startOf(1750));
    expect(bucket.capacity()).toBe(1750);
    // Fill tops C12 (160 each) up to 10, 1,600: never 12 (1,920).
    bucket.fill("C12");
    expect(bucket.count("C12")).toBe(10);
    expect(bucket.cost()).toBeLessThanOrEqual(1750);
    // Korath (200) goes in first and the C12 row is trimmed to fit: 9, 1,640 in all.
    bucket.pickChampion(4);
    expect(bucket.count("C12")).toBe(9);
    expect(bucket.cost()).toBe(1640);
  });

  it("a hand-set row past the room is clamped to it", () => {
    const bucket = bucketFor(startOf(1750));
    bucket.setCount("C12", 12);
    expect(bucket.count("C12")).toBe(10);
  });

  it("is 2,250 when the start serves none, as the server then holds it", () => {
    expect(bucketFor(startOf()).capacity()).toBe(2250);
  });
});
