import { describe, expect, test } from "bun:test";

import type { PublicAchievementView } from "../achievements/view.js";
import { parseShowcase, shownShowcase } from "./showcase.js";

const entry = (id: number, name: string, status: "earned" | "locked"): PublicAchievementView => ({ id, name, description: `About ${name}`, status });

describe("the achievement showcase", () => {
  test("shows the pins that are earned, in the order pinned, with what they paid", () => {
    const list = [entry(1, "Moving Up", "earned"), entry(2, "Town Planner", "locked"), entry(22, "Top of the Heap", "earned"), { ...entry(23, "Neighbourly", "earned"), hidden: true as const }];
    expect(shownShowcase([22, 2, 23], list)).toEqual([
      { id: 22, name: "Top of the Heap", shiny: 25, description: "About Top of the Heap" },
      // A hidden one keeps how it is earned to itself.
      { id: 23, name: "Neighbourly", shiny: 15 },
    ]);
    expect(shownShowcase(null, list)).toEqual([]);
    // The list could not be read: nothing shows rather than an unchecked pin.
    expect(shownShowcase([1], [])).toEqual([]);
  });

  test("takes up to three different achievement numbers", () => {
    expect(parseShowcase([])).toEqual({ ok: true, ids: [] });
    expect(parseShowcase([22, 4, 9])).toEqual({ ok: true, ids: [22, 4, 9] });
    // As the server's JSON body step hands it on.
    expect(parseShowcase("[22,4]")).toEqual({ ok: true, ids: [22, 4] });
    const reason = (raw: unknown) => {
      const parsed = parseShowcase(raw);
      return parsed.ok ? null : parsed.reason;
    };
    for (const raw of [undefined, null, "22", "[22", { 0: 22 }, ["22"], [1.5], [null]]) expect(reason(raw)).toBe("badRequest");
    expect(reason([1, 2, 3, 4])).toBe("tooMany");
    expect(reason([1, 1])).toBe("repeated");
    expect(reason([1, 9999])).toBe("unknown");
    expect(reason([0])).toBe("unknown");
  });
});
