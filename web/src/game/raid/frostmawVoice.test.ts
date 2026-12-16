// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { RaidResult } from "@/api/raid";
import { FROSTMAW_LINES, HIDDEN_SPEAKER, FROSTMAW_SPEAKER, type FrostmawMoment } from "./frostmawLines";
import { frostmawSaying, landingMoment, raidTaunt, sceneMoment } from "./frostmawVoice";
import { runRaidAftermath, type RaidAftermathView } from "./raidAftermath";

/** Frostmaw's voice (owner, 12 Dec 2026): when he speaks, and that every line comes from the one file. */

const MOMENTS: readonly FrostmawMoment[] = [
  "step1",
  "step2",
  "step3",
  "step4",
  "step5",
  "yardWon",
  "yardLost",
  "yardWeakened",
  "keepCleared",
  "throneCleared",
  "mapCleared",
];

describe("Frostmaw's lines", () => {
  it("has one or two short lines for every moment", () => {
    for (const moment of MOMENTS) {
      const lines = FROSTMAW_LINES[moment];
      expect(lines.length, moment).toBeGreaterThanOrEqual(1);
      expect(lines.length, moment).toBeLessThanOrEqual(2);
      for (const line of lines) expect(line.length, `${moment}: ${line}`).toBeLessThanOrEqual(60);
    }
  });

  it("keeps him hidden until step 5: no name, no Krampus, no Wasteland", () => {
    for (const moment of ["step1", "step2", "step3", "step4"] as const) {
      const saying = frostmawSaying(moment);
      expect(saying.speaker).toBe(HIDDEN_SPEAKER);
      expect(saying.hidden).toBe(true);
      expect(saying.lines.join(" ")).not.toMatch(/frostmaw|krampus|wasteland|rift/i);
    }
    expect(frostmawSaying("step5")).toMatchObject({ speaker: FROSTMAW_SPEAKER, hidden: false });
    expect(frostmawSaying("yardWon")).toMatchObject({ speaker: FROSTMAW_SPEAKER, hidden: false });
  });

  it("never names the Wasteland in the chain's lines (it may be switched off)", () => {
    for (const moment of ["step1", "step2", "step3", "step4", "step5"] as const) {
      expect(FROSTMAW_LINES[moment].join(" ")).not.toMatch(/Wasteland|\brift\b|Throne/);
    }
  });
});

describe("when he speaks", () => {
  it("speaks at the end of the scenes of steps 1 and 2 only", () => {
    expect(sceneMoment(1)).toBe("step1");
    expect(sceneMoment(2)).toBe("step2");
    expect(sceneMoment(3)).toBeNull();
    expect(sceneMoment(null)).toBeNull();
  });

  it("gives the frozen raids of steps 3 to 5 his line, and leaves other raids the tribe's taunt", () => {
    expect(raidTaunt(3)).toBe(FROSTMAW_LINES.step3.join(" "));
    expect(raidTaunt(5)).toBe(FROSTMAW_LINES.step5.join(" "));
    expect(raidTaunt(undefined)).toBeNull();
    expect(raidTaunt(2)).toBeNull();
  });

  it("says the biggest clear of a Wasteland battle: map, Throne, Keep, then a yard; a loss when it stands", () => {
    expect(landingMoment({ cleared: false, throneCleared: false, ring: 3 })).toBe("yardLost");
    expect(landingMoment({ cleared: true, throneCleared: false, ring: 0 })).toBe("yardWon");
    expect(landingMoment({ cleared: true, throneCleared: false, ring: 2 })).toBe("yardWon");
    expect(landingMoment({ cleared: true, throneCleared: false, ring: 3 })).toBe("keepCleared");
    expect(landingMoment({ cleared: true, throneCleared: true, ring: 4 })).toBe("throneCleared");
    // The Throne line when the Throne's clear is also the map's last (patch 11.10): it used to be hidden.
    expect(landingMoment({ cleared: true, throneCleared: true, ring: 4, mapCleared: true })).toBe("throneCleared");
    expect(landingMoment({ cleared: true, throneCleared: false, ring: 0, mapCleared: true })).toBe("mapCleared");
    // An older server, with no ring: a yard.
    expect(landingMoment({ cleared: true, throneCleared: false })).toBe("yardWon");
  });

  it("a friend's help never earns a clear's line: weakened at 89%, else a loss (owner, 13 Dec 2026)", () => {
    expect(landingMoment({ owner: 7, capped: true, cleared: false, throneCleared: false, ring: 4 })).toBe("yardWeakened");
    expect(landingMoment({ owner: 7, cleared: false, throneCleared: false, ring: 0 })).toBe("yardLost");
    // Even an older server's word that a helper cleared it: no answers for a helper.
    expect(landingMoment({ owner: 7, cleared: true, throneCleared: true, ring: 4 })).toBe("yardLost");
    expect(landingMoment({ owner: null, cleared: true, throneCleared: false, ring: 0 })).toBe("yardWon");
  });
});

describe("the frozen raid's leaving words", () => {
  const frost = (chainStep?: number): RaidResult =>
    ({
      id: "r1",
      tribe: "Frost",
      frost: true,
      at: 1_000,
      defended: true,
      health: 0.9,
      stolen: { r1: 0, r2: 0, r3: 0, r4: 0 },
      shiny: 10,
      damaged: [],
      housedLost: 0,
      ...(chainStep !== undefined && { chainStep }),
    }) as RaidResult;

  const view = (): RaidAftermathView => ({
    result: vi.fn(async () => {}),
    wave: vi.fn(async () => {}),
    frequency: vi.fn(async () => null),
    notice: () => {},
    reveal: vi.fn(async () => {}),
    thaw: () => {},
  });

  it("are his step's line on the frequency popup during the chain", async () => {
    const shown = view();
    await runRaidAftermath({ api: { frequency: vi.fn() }, view: shown }, frost(4));
    expect(shown.frequency).toHaveBeenCalledWith("Frost", true, true, FROSTMAW_LINES.step4.join(" "));
  });

  it("stay the tribe's own after the chain", async () => {
    const shown = view();
    await runRaidAftermath({ api: { frequency: vi.fn() }, view: shown }, frost());
    expect(shown.frequency).toHaveBeenCalledWith("Frost", true, false);
  });
});
