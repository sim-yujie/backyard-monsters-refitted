import { describe, expect, it } from "vitest";
import { isTrapResult, trapLetter } from "./trapLetters";

const nothing = { r1: 0, r2: 0, r3: 0, r4: 0 };

describe("the traps' closing letters", () => {
  it("are for the horse's and the present's fights alone", () => {
    expect(["wild", "gift", "Kozu", "Frost", "Inferno", "wave"].filter((tribe) => isTrapResult({ tribe }))).toEqual(["wild", "gift"]);
  });

  it("differ for a yard that held and one that did not", () => {
    for (const tribe of ["wild", "gift"]) {
      const held = trapLetter({ tribe, defended: true, stolen: nothing }, "Bob");
      const lost = trapLetter({ tribe, defended: false, stolen: nothing }, "Bob");
      expect(held.lines).not.toBe(lost.lines);
      expect(held.verdict).not.toBe(lost.verdict);
      expect(held.dear).toBe("Dear Bob,");
    }
  });

  it("thanks for loot only when some was taken", () => {
    const lines = (r4: number) => trapLetter({ tribe: "wild", defended: false, stolen: { ...nothing, r4 } }, "Bob").lines;
    expect(lines(0)).not.toContain("loot");
    expect(lines(5)).toContain("loot");
  });

  it("names the present's sender, and never a tribe for the horse", () => {
    expect(trapLetter({ tribe: "gift", defended: true, stolen: nothing, from: "Moloch" }, "").signed).toContain("the Moloch tribe");
    const horse = trapLetter({ tribe: "wild", defended: true, stolen: nothing, from: "Kozu" }, "");
    expect(horse.dear).toBe("Dear Monster Tamer,");
    expect(Object.values(horse).join(" ")).not.toMatch(/tribe|Kozu/);
  });
});
