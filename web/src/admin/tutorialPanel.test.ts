// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { TutorialStuck } from "./api";
import { renderTutorial } from "./sections";

/** Where new players stop in the tutorial, on the owner's dashboard (owner, 14 Dec 2026). */

const RULES = { windowHours: 48, idleHours: 2, minPlayers: 5, share: 0.2 };

const STUCK: TutorialStuck = {
  rules: RULES,
  started: 60,
  startedByDevice: { pc: 40, phone: 18, unknown: 2 },
  steps: [
    { step: "collect", stuck: 2, byDevice: { pc: 2 } },
    { step: "attack", stuck: 12, byDevice: { phone: 11, pc: 1 } },
  ],
  alarms: [
    { step: "attack", device: "all", stuck: 12, started: 60, share: 0.2 },
    { step: "attack", device: "phone", stuck: 11, started: 18, share: 11 / 18 },
  ],
};

describe("renderTutorial", () => {
  it("shows the starters, the stuck players by step and device, and marks the alarmed step", () => {
    const text = renderTutorial(STUCK).textContent ?? "";
    expect(text).toContain("Where new players stop in the tutorial");
    expect(text).toContain("Shown the tutorial60");
    expect(text).toContain("Stuck14");
    expect(text).toContain("23% of them");
    expect(text).toContain("Alarms1attack");
    expect(text).toContain("collect2 (3%) · PC 2");
    expect(text).toContain("ALARM attack12 (20%) · PC 1 · Phone 11");
    expect(text).toContain("PC 40, Phone 18, Unknown 2");
    expect(text).toContain("5+ players and 20%+");
  });

  it("says so when nobody is stuck, and when the server does not count it", () => {
    const calm = { ...STUCK, steps: [], alarms: [] };
    expect(renderTutorial(calm).textContent).toContain("Nobody is stuck.");
    expect(renderTutorial(calm).textContent).toContain("Alarms0None");
    expect(renderTutorial(undefined).textContent).toContain("This server does not count it yet.");
  });
});
