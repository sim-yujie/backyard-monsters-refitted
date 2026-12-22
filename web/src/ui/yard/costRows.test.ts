// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { costRows } from "./costRows";

const none = { r1: 0, r2: 0, r3: 0, r4: 0 };

describe("costRows", () => {
  it("reads 'N of H' when affordable and 'N — you hold H' when short, with no shortfall figure", () => {
    const rows = costRows({ ...none, r1: 4_000, r2: 500 }, { ...none, r1: 3_104, r2: 9_000 }, { ...none, r1: 896 });
    const values = rows.filter((row) => row.tagName === "DD");

    expect(values.map((row) => row.textContent)).toEqual(["4,000 — you hold 3,104", "500 of 9,000"]);
    expect(values[0]!.classList.contains("planner-cost__row--short")).toBe(true);
    expect(values[1]!.classList.contains("planner-cost__row--short")).toBe(false);
  });
});
