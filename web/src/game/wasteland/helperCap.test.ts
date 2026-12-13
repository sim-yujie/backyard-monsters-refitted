import { describe, expect, it } from "vitest";
import type { AttackSummary } from "@/game/attack/attackSave";
import { HELPER_MAX_DAMAGE, heldSummary } from "./helperCap";

const summary = (damagePercent: number, endReason: AttackSummary["endReason"] = "destroyed"): AttackSummary =>
  ({
    targetName: "Frostmaw",
    kind: "wild",
    endReason,
    outcome: "Victory! Frostmaw's camp is destroyed.",
    tone: "win",
    damagePercent,
  }) as AttackSummary;

describe("a helper's end panel, held at 89% (owner, 13 Dec 2026)", () => {
  it("past the cap: weakened to 89% for the friend to finish, never destroyed", () => {
    const held = heldSummary(summary(100), true);
    expect(held).toMatchObject({ title: "Yard weakened", outcome: "Weakened to 89%: your friend lands the final blow.", tone: "neutral" });
    expect(held.damagePercent).toBe(HELPER_MAX_DAMAGE);
    expect(held.endReason).toBeNull();
    // A retreat is still a retreat.
    expect(heldSummary(summary(93, "retreat"), true).endReason).toBe("retreat");
  });

  it("under the cap, or on the player's own map: as it is", () => {
    const under = summary(89.9);
    expect(heldSummary(under, true)).toBe(under);
    const own = summary(100);
    expect(heldSummary(own, false)).toBe(own);
  });
});
