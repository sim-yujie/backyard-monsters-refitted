import { describe, expect, it } from "vitest";
import { wastelandLandedWords } from "./wastelandAttack";

const base = { baseid: "301", owner: null, damage: 95, cleared: true, throneCleared: false, helperShiny: 0 };

describe("the landing's words", () => {
  it("names the clear's prize (owner, 11 Dec 2026: Glimmers on the fringe, Shiny inside)", () => {
    expect(wastelandLandedWords({ ...base, prize: { glimmers: 10, shiny: 0 } })).toBe("Yard cleared! +10 Glimmers.");
    expect(wastelandLandedWords({ ...base, prize: { glimmers: 0, shiny: 3 } })).toBe("Yard cleared! +3 Shiny.");
    expect(wastelandLandedWords({ ...base, throneCleared: true, prize: { glimmers: 0, shiny: 10 } })).toBe("The Ice Throne has fallen! +10 Shiny.");
    expect(wastelandLandedWords({ ...base, throneCleared: true, prize: { glimmers: 0, shiny: 10 }, decoration: 237 })).toBe(
      "The Ice Throne has fallen! +10 Shiny. +1 Krampus Skull Shrine (Build → Decorations).",
    );
  });

  it("says nothing more without a prize, and keeps the helper's line", () => {
    expect(wastelandLandedWords(base)).toBe("Yard cleared!");
    expect(wastelandLandedWords({ ...base, owner: 7, helperShiny: 5 })).toBe("Yard cleared! +5 Shiny for helping.");
    expect(wastelandLandedWords({ ...base, cleared: false, damage: 40 })).toBe("Yard 40% destroyed. The damage stays.");
  });

  it("pays a helper who dealt 20% without clearing (owner, 12 Dec 2026)", () => {
    expect(wastelandLandedWords({ ...base, owner: 7, cleared: false, damage: 45, helperShiny: 5 })).toBe("Yard 45% destroyed. +5 Shiny for helping.");
  });

  it("a helper held at 89%: weakened, the friend lands the final blow (owner, 13 Dec 2026)", () => {
    const held = { ...base, owner: 7, cleared: false, damage: 89, capped: true };
    expect(wastelandLandedWords({ ...held, helperShiny: 5 })).toBe("Weakened to 89%: your friend lands the final blow. +5 Shiny for helping.");
    expect(wastelandLandedWords({ ...held, helperShiny: 0 })).toBe("Weakened to 89%: your friend lands the final blow.");
  });

  it("names the caller when the start said who (owner, 13 Dec 2026)", () => {
    const held = { ...base, owner: 7, cleared: false, damage: 89, capped: true, helperShiny: 5 };
    expect(wastelandLandedWords(held, "pal")).toBe("Weakened to 89%: pal lands the final blow. +5 Shiny for helping.");
  });
});
