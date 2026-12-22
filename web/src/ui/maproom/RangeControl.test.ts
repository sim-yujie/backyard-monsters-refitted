// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import type { RangeSource } from "@/game/maproom/attackRange";
import { RangeControl } from "./RangeControl";

/** The attack range legend is told its flingers every second; its rows cost only when they are seen (bug #120). */
const outposts = (count: number): RangeSource[] =>
  Array.from({ length: count }, (_, i) => ({ col: i, row: 7, kind: "outpost", flinger: 4, reach: 4 }));

const rows = (control: RangeControl) => [...control.legend.querySelectorAll(".mr2-range-legend__source")];

describe("RangeControl", () => {
  it("makes no rows while closed, and lists the latest flingers when it opens", () => {
    const control = new RangeControl({ onToggle: vi.fn() });
    control.setSources(outposts(3));
    control.setSources(outposts(600));
    expect(rows(control)).toHaveLength(0);
    control.setOn(true);
    expect(rows(control)).toHaveLength(600);
    expect(rows(control)[5]!.textContent).toContain("Outpost 5, 7 · Flinger level 4");
  });

  it("keeps its rows while the same flingers are told again, and makes them anew on a change", () => {
    const control = new RangeControl({ onToggle: vi.fn() });
    control.setOn(true);
    control.setSources(outposts(3));
    const [first] = rows(control);
    control.setSources(outposts(3));
    expect(rows(control)[0]).toBe(first);
    control.setSources(outposts(3).map((one) => ({ ...one, flinger: 2, reach: 2 })));
    expect(rows(control)[0]).not.toBe(first);
    expect(rows(control)[0]!.textContent).toContain("Flinger level 2");
  });

  it("says so when no yard has a flinger", () => {
    const control = new RangeControl({ onToggle: vi.fn() });
    control.setOn(true);
    control.setSources([]);
    expect(control.legend.textContent).toContain("None of your yards has a Flinger");
  });
});
