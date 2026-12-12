import { describe, expect, it } from "vitest";
import { wastelandLandedWords } from "./wastelandAttack";

const base = { baseid: "301", owner: null, damage: 95, cleared: true, throneCleared: false, helperShiny: 0 };

describe("the landing's words", () => {
  it("names the clear's prize (owner, 11 Dec 2026: Glimmers on the fringe, Shiny inside)", () => {
    expect(wastelandLandedWords({ ...base, prize: { glimmers: 10, shiny: 0 } })).toBe("Yard cleared! +10 Glimmers.");
    expect(wastelandLandedWords({ ...base, prize: { glimmers: 0, shiny: 3 } })).toBe("Yard cleared! +3 Shiny.");
    expect(wastelandLandedWords({ ...base, throneCleared: true, prize: { glimmers: 0, shiny: 10 } })).toBe("The Ice Throne has fallen! +10 Shiny.");
  });

  it("says nothing more without a prize, and keeps the helper's line", () => {
    expect(wastelandLandedWords(base)).toBe("Yard cleared!");
    expect(wastelandLandedWords({ ...base, owner: 7, helperShiny: 5 })).toBe("Yard cleared! +5 Shiny for helping.");
    expect(wastelandLandedWords({ ...base, cleared: false, damage: 40 })).toBe("Yard 40% destroyed. The damage stays.");
  });

  it("pays a helper who dealt 20% without clearing (owner, 12 Dec 2026)", () => {
    expect(wastelandLandedWords({ ...base, owner: 7, cleared: false, damage: 45, helperShiny: 5 })).toBe("Yard 45% destroyed. +5 Shiny for helping.");
  });
});
