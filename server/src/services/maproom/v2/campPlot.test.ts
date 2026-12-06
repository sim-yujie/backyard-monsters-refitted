import { describe, expect, test } from "bun:test";
import { INFERNO_PLOT_EXPANSION, TRIBE_PLOT_EXPANSION, withEditorPlot, withoutYardage } from "./campPlot.js";

describe("the tribe yard editor's plot (owner, 6 Dec 2026)", () => {
  test("is every More Yardage step: 6 on the surface, 5 in the Inferno", () => {
    expect(TRIBE_PLOT_EXPANSION).toBe(6);
    expect(INFERNO_PLOT_EXPANSION).toBe(5);
  });

  test("is carried as ENL, other store data kept, any Inferno yardage dropped so the two never add up", () => {
    expect(withEditorPlot({}, 6)).toEqual({ ENL: { q: 6 } });
    expect(withEditorPlot(undefined, 5)).toEqual({ ENL: { q: 5 } });
    expect(withEditorPlot({ ENL: { q: 2 }, ENLI: { q: 3 }, BIP: { q: 1 } }, 5)).toEqual({ ENL: { q: 5 }, BIP: { q: 1 } });
  });

  test("a takeover drops it: the outpost starts on its own plot", () => {
    expect(withoutYardage<Record<string, unknown>>({ ENL: { q: 6 }, BIP: { q: 1 } })).toEqual({ BIP: { q: 1 } });
    const none = { BIP: { q: 1 } };
    expect(withoutYardage(none)).toBe(none);
    expect(withoutYardage(null)).toBeNull();
  });
});
