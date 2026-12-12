import { describe, expect, test } from "bun:test";
import type { Save } from "../../database/models/save.model.js";
import { onboardingSummary } from "./summary.js";

/** What the client is told about `save.onboarding` (issue #227, `docs/design/tutorial.md` §8.1). */

const saveWith = (onboarding: unknown): Save => ({ onboarding }) as unknown as Save;

describe("onboardingSummary", () => {
  test("a legacy save: no step, no camp, nothing to claim yet", () => {
    expect(onboardingSummary(saveWith(null))).toEqual({
      guide: { state: "legacy" },
      camp: "none",
      goalsReady: 0,
      tips: {},
    });
  });

  test("a running guide: its step, and the building it paid for and has not finished", () => {
    const summary = onboardingSummary(
      saveWith({
        v: 1,
        guide: { state: "active", step: "finish-housing" },
        grants: {
          "fund:21": { id: 7, at: 100 },
          "finish:21": { id: 7, at: 110 },
          "fund:15": { id: 9, at: 200 },
          army: [{ added: 15, at: 50 }],
        },
        camp: { state: "none" },
        tips: { mail: 5 },
        counters: { mushrooms: 99 },
      })
    );

    expect(summary).toEqual({
      guide: { state: "active", step: "finish-housing", building: 9, canSkip: true },
      camp: "none",
      // Goal M1 (5 mushrooms): the 99 picked make it ready (Goals package, #227).
      goalsReady: 1,
      tips: { mail: 5 },
    });
  });

  test("Skip only for a guide started before it was taken away (owner, 11 Dec 2026)", () => {
    const of = (guide: object) => onboardingSummary(saveWith({ v: 1, guide })).guide.canSkip;
    expect(of({ state: "pending" })).toBe(false);
    expect(of({ state: "active", step: "collect", noSkip: true })).toBe(false);
    expect(of({ state: "active", step: "collect" })).toBe(true);
    expect(of({ state: "done" })).toBeUndefined();
  });

  test("never leaks the ledger or the counters, and drops the step once the guide is over", () => {
    const summary = onboardingSummary(
      saveWith({
        v: 1,
        guide: { state: "done", step: "protection", endedAt: 9 },
        grants: { "fund:5": { id: 3, at: 1 } },
        camp: { state: "removed" },
      })
    );

    expect(summary).toEqual({ guide: { state: "done" }, camp: "removed", goalsReady: 0, tips: {} });
  });
});
