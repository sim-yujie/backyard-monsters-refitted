import { describe, expect, it } from "vitest";
import { tierArtFor } from "@/game/yard/buildingArtTiers";
import { ICICLE_FLIGHT_TICKS, fireCell, icicleAt } from "./frostmawFx";

describe("the Frostmaw turrets' firing film", () => {
  const mortar = tierArtFor(163, 1)?.fire;
  const lance = tierArtFor(162, 1)?.fire;

  it("starts on the release pose at the turret's heading", () => {
    // The Mortar's release is pose 1: cell 1 * 32 + heading.
    expect(mortar && fireCell(mortar, 0, 5, 80)).toBe(37);
    expect(lance && fireCell(lance, 0, 31, 80)).toBe(63);
  });

  it("runs the poses after it, then gives the turret back", () => {
    // Mortar: release 0.583 s, crank 0.25 s, vortex 0.417 s, spikes 0.25 s (80 ticks a second).
    expect(mortar && fireCell(mortar, 46, 0, 80)).toBe(32);
    expect(mortar && fireCell(mortar, 47, 0, 80)).toBe(64);
    expect(mortar && fireCell(mortar, 121, 0, 80)).toBe(null);
    expect(mortar && fireCell(mortar, -1, 0, 80)).toBe(null);
  });
});

describe("the icicle", () => {
  it("flies from the muzzle to its end and is gone", () => {
    const icicle = { from: { x: 0, y: 0 }, to: { x: 80, y: 40 }, tick: 10 };
    expect(icicleAt(icicle, 0)).toEqual({ x: 0, y: 0 });
    expect(icicleAt(icicle, ICICLE_FLIGHT_TICKS / 2)).toEqual({ x: 40, y: 20 });
    expect(icicleAt(icicle, ICICLE_FLIGHT_TICKS + 1)).toBe(null);
  });
});
