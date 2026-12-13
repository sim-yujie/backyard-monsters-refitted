import { describe, expect, test } from "bun:test";
import { hashOf, refusedDropFlags, refusedDropsKey, refusedDropsOf } from "./refusedDrops.js";

describe("refused drops in the Suspicious play report (patch 11.4)", () => {
  test("one field per attack: an attack replayed twice counts once", () => {
    expect(refusedDropsKey("2026-12-13")).toBe("refused-drops:day:2026-12-13");
    const counts = refusedDropsOf(hashOf(["7:100", "3", "7:101", "1", "9:200", "2", "junk", "5", "8:300", "0"]));
    expect(counts).toEqual({ "7": { drops: 4, attacks: 2 }, "9": { drops: 2, attacks: 1 } });
  });

  test("most drops first, in plain words", () => {
    expect(refusedDropFlags({ "9": { drops: 1, attacks: 1 }, "7": { drops: 4, attacks: 2 } })).toEqual([
      { userid: 7, check: "refusedDrops", why: "4 drops on buildings refused in 2 attacks" },
      { userid: 9, check: "refusedDrops", why: "1 drop on buildings refused in 1 attack" },
    ]);
  });
});
