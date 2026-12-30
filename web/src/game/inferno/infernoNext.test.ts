import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fortifyStepsOf, maxLevel, quantityOf, rowOf, upgradeSteps } from "@/game/yard/buildingCosts";
import { runesIn } from "@/game/yard/brimstoneRunes";
import { isListedIn, listedMonstersOf } from "@/game/monsters/realm";
import { infernoBuildBlurbs } from "@/ui/yard/buildBlurbs";
import { capacityNow } from "./compoundRoom";
import { infernoNextOn, setInfernoNext, setInfernoNextFrom } from "./infernoNext";

/**
 * The Inferno's next part behind the server's `INFERNO_NEXT` (beta 12 ships
 * it off; owner, 18 Dec 2026, desk inferno-hide1). The test setup opens it for
 * every other test; here it is CLOSED unless a test opens it.
 */

const HALL = 14;
const BLOCK = 17;
const COMPOUND = 128;
const SHARPSHOOTER = 21;

beforeEach(() => setInfernoNext(false));
afterEach(() => setInfernoNext(true));

describe("the switch on the page", () => {
  it("follows each load's flags.infernoNext; a load without it changes nothing", () => {
    setInfernoNextFrom({ flags: { infernoNext: 1 } });
    expect(infernoNextOn()).toBe(true);
    setInfernoNextFrom({ flags: { mr2painted: 0 } });
    expect(infernoNextOn()).toBe(true);
    setInfernoNextFrom({});
    expect(infernoNextOn()).toBe(true);
    setInfernoNextFrom({ flags: { infernoNext: 0 } });
    expect(infernoNextOn()).toBe(false);
  });
});

describe("closed: the Inferno as beta 11 left it", () => {
  it("the Under Hall tops out at 6 and the Block at 3; open, at 10 and 5", () => {
    expect(maxLevel(HALL, "inferno")).toBe(6);
    expect(maxLevel(BLOCK, "inferno")).toBe(3);
    expect(upgradeSteps(HALL, 6, 7, "inferno")).toEqual([]);
    // The surface keeps its own.
    expect(maxLevel(HALL, "main")).toBe(10);
    setInfernoNext(true);
    expect(maxLevel(HALL, "inferno")).toBe(10);
    expect(maxLevel(BLOCK, "inferno")).toBe(5);
  });

  it("a second Compound from Under Hall 4 without the switch, five Pods at 6; no count of a hidden hall", () => {
    expect([1, 2, 3, 4, 5, 6].map((hall) => quantityOf(COMPOUND, hall, "inferno"))).toEqual([1, 1, 1, 2, 2, 2]);
    expect(rowOf(COMPOUND, "inferno")?.[5]).toHaveLength(7);
    setInfernoNext(true);
    expect(quantityOf(COMPOUND, 7, "inferno")).toBe(3);
    setInfernoNext(false);
    expect(quantityOf(6, 6, "inferno")).toBe(5);
  });

  it("no Brimstone runes: no ladder, and fort is not a rune", () => {
    expect(fortifyStepsOf(SHARPSHOOTER, "inferno")).toEqual([]);
    expect(fortifyStepsOf(HALL, "inferno")).toEqual([]);
    expect(runesIn("inferno")).toBe(false);
    setInfernoNext(true);
    expect(fortifyStepsOf(SHARPSHOOTER, "inferno")).toHaveLength(4);
    expect(runesIn("inferno")).toBe(true);
  });

  it("a level 6 Compound holds 1,820; open, 1,500; other levels and the surface unchanged", () => {
    expect(capacityNow(COMPOUND, 6, "inferno")).toBe(1820);
    expect(capacityNow(COMPOUND, 5, "inferno")).toBe(1140);
    setInfernoNext(true);
    expect(capacityNow(COMPOUND, 6, "inferno")).toBe(1500);
  });

  it("no Gobbard (a pit monster) in the Inferno's lists; open, he is listed", () => {
    expect(listedMonstersOf("inferno").map((one) => one.id)).not.toContain("IC9");
    expect(listedMonstersOf("inferno").map((one) => one.id)).toContain("IC1");
    expect(isListedIn("IC9", "inferno")).toBe(false);
    expect(isListedIn("IC1", "inferno")).toBe(true);
    setInfernoNext(true);
    expect(listedMonstersOf("inferno").map((one) => one.id)).toContain("IC9");
    expect(isListedIn("IC9", "inferno")).toBe(true);
  });

  it("the build menu's Block and Compound words name no Under Hall 7-10", () => {
    expect(infernoBuildBlurbs()[BLOCK]).not.toMatch(/Under Hall/);
    expect(infernoBuildBlurbs()[COMPOUND]).toMatch(/second at Under Hall 4/);
    expect(infernoBuildBlurbs()[COMPOUND]).not.toMatch(/Under Hall ([7-9]|10)|third/);
    setInfernoNext(true);
    expect(infernoBuildBlurbs()[COMPOUND]).toMatch(/second at Under Hall 4 and a third at 7/);
  });
});
