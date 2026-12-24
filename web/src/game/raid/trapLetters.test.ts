import { describe, expect, it } from "vitest";
import { isTrapResult, trapLetter } from "./trapLetters";

describe("the traps' closing letters", () => {
  it("are for the horse's and the present's fights alone", () => {
    expect(["wild", "gift", "Kozu", "Frost", "Inferno", "wave"].filter((tribe) => isTrapResult({ tribe }))).toEqual(["wild", "gift"]);
  });

  it("differ for a yard that held and one that did not", () => {
    for (const tribe of ["wild", "gift"]) {
      const held = trapLetter({ tribe, defended: true }, "Bob");
      const lost = trapLetter({ tribe, defended: false }, "Bob");
      expect(held.lines).not.toBe(lost.lines);
      expect(held.verdict).not.toBe(lost.verdict);
      expect(held.dear).toBe("Dear Bob,");
    }
  });

  it("names the present's sender, and never a tribe for the horse", () => {
    expect(trapLetter({ tribe: "gift", defended: true, from: "Moloch" }, "").signed).toContain("the Moloch tribe");
    const horse = trapLetter({ tribe: "wild", defended: true, from: "Kozu" }, "");
    expect(horse.dear).toBe("Dear Monster Tamer,");
    expect(Object.values(horse).join(" ")).not.toMatch(/tribe|Kozu/);
  });
});
