import { describe, expect, it } from "vitest";
import type { AttackSummary } from "@/game/attack/attackSave";
import { HELPER_MAX_DAMAGE, callerName, finalBlowWords, heldCounter, heldSummary, heldWords, isWastelandHelp } from "./helperCap";
import { FROSTMAW_LINES, yardWeakenedLines } from "@/game/raid/frostmawLines";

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

describe("the caller's name in the helper's words (owner, 13 Dec 2026)", () => {
  const name = "FrostyHelperName2026";

  it("names the caller, or says \"your friend\" when the name is missing", () => {
    expect(finalBlowWords(name)).toBe(`Weaken it: ${name} lands the final blow.`);
    expect(heldWords(89, name)).toBe(`Weakened to 89%: ${name} lands the final blow.`);
    expect(heldSummary({ damagePercent: 100, endReason: "destroyed" } as AttackSummary, true, name).outcome).toBe(
      `Weakened to 89%: ${name} lands the final blow.`,
    );
    for (const missing of [undefined, null, "", "   "]) {
      expect(callerName(missing)).toBe("your friend");
      expect(finalBlowWords(missing)).toBe("Weaken it: your friend lands the final blow.");
      expect(yardWeakenedLines(missing)).toEqual(FROSTMAW_LINES.yardWeakened);
    }
    expect(yardWeakenedLines(` ${name} `)).toEqual(["Weakened, not beaten.", `${name} still has to face me.`]);
  });
});

describe("the live counter of a helper's battle (owner, 13 Dec 2026: counter = cap)", () => {
  it("stops at 89% for a helper; the caller's own battle shows the fight's figure", () => {
    expect(heldCounter(99.4, true)).toBe(89);
    expect(heldCounter(42.5, true)).toBe(42.5);
    expect(heldCounter(99.4, false)).toBe(99.4);
  });

  it("is a help only on a friend's map", () => {
    expect(isWastelandHelp({ wasteland: { owner: 7 } })).toBe(true);
    expect(isWastelandHelp({ wasteland: { owner: null } })).toBe(false);
    expect(isWastelandHelp({})).toBe(false);
    expect(isWastelandHelp(null)).toBe(false);
  });
});
