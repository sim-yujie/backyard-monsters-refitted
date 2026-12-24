// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { raidTribeTitle } from "@/game/raid/frostRaid";
import { YARD_SIZES, yardBounds, yardToWorld } from "@/game/yard/YardGrid";
import { CHRISTMAS_GIFT_TYPE, giftYardMargin, holdsChristmasGift } from "./christmasGift";
import { followGiant } from "./followGiant";

/** The Christmas present's yard pieces (beta 13). The spot is the server's `CHRISTMAS_GIFT_SPOT`. */
const SPOT = { x: 1_020, y: -70 };

describe("the present on the yard", () => {
  it("stands outside the plot and inside what the camera reaches, at every size", () => {
    YARD_SIZES.forEach(([width], level) => {
      expect(SPOT.x).toBeGreaterThan(width / 2 + 100);
      const bounds = yardBounds(level, { margin: giftYardMargin(level) });
      const right = yardToWorld(bounds, SPOT.x + 140, SPOT.y);
      expect(right.x).toBeLessThan(bounds.width);
    });
  });

  it("is found on a load, and its fight has a name of its own", () => {
    expect(holdsChristmasGift({ "3": { t: CHRISTMAS_GIFT_TYPE } })).toBe(true);
    expect(holdsChristmasGift({ "3": { t: 27 } })).toBe(false);
    expect(holdsChristmasGift(null)).toBe(false);
    expect(raidTribeTitle({ tribe: "gift" } as never)).toBe("Giant Pokey");
  });
});

describe("followGiant", () => {
  const rig = () => {
    let next: (() => void) | null = null;
    let at: { x: number; y: number } | null = null;
    const canvas = new EventTarget();
    const centreOn = vi.fn();
    followGiant(
      { at: () => at, centreOn, canvas, frame: (run) => ((next = run), 1), cancel: () => (next = null) },
      { x: 0, y: 0 },
    );
    return { canvas, centreOn, put: (to: typeof at) => (at = to), step: () => next?.(), going: () => next !== null };
  };

  it("eases towards the giant once it is out, and rests when it dies", () => {
    const t = rig();
    t.step();
    expect(t.centreOn).not.toHaveBeenCalled();
    t.put({ x: 100, y: 0 });
    t.step();
    const [first] = t.centreOn.mock.lastCall!;
    expect(first.x).toBeGreaterThan(0);
    expect(first.x).toBeLessThan(100);
    t.put(null);
    t.step();
    expect(t.going()).toBe(false);
  });

  it("gives the view back at the player's first touch", () => {
    const t = rig();
    t.put({ x: 100, y: 0 });
    t.canvas.dispatchEvent(new Event("pointerdown"));
    t.step();
    expect(t.centreOn).not.toHaveBeenCalled();
  });
});
