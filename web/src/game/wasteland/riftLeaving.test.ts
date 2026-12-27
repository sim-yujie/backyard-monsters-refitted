import { beforeEach, describe, expect, it } from "vitest";
import type { FrostChainLoadState } from "@/api/types";
import { LEAVING, LEAVING_CALM, leavingLook, noteKrampusClaimed, noteRiftGone, resetRiftLeaving, riftGone, riftLeaves } from "./riftLeaving";

/** When the everyday portal goes under the snow, and what shows as it does. */

const chain = (extra: object = {}) => ({ step: 5, rift: true, everyday: true, ...extra }) as unknown as FrostChainLoadState;

describe("when the portal goes", () => {
  beforeEach(resetRiftLeaving);

  it("when the load says so, or on the visit Krampus is claimed, on that yard only", () => {
    expect(riftLeaves(chain(), "7")).toBe(false);
    expect(riftLeaves(chain({ leaving: true }), "7")).toBe(true);
    noteKrampusClaimed("7");
    expect(riftLeaves(chain(), "7")).toBe(true);
    expect(riftLeaves(chain(), "8")).toBe(false);
  });

  it("once: the same load's yard opened again has no portal", () => {
    noteRiftGone(7);
    expect(riftGone(chain({ leaving: true }), "7")).toBe(true);
    expect(riftLeaves(chain({ leaving: true }), "7")).toBe(false);
  });

  it("never the event's portal, though Krampus is claimed in it", () => {
    noteKrampusClaimed("7");
    noteRiftGone("7");
    const event = { step: 5, rift: true } as unknown as FrostChainLoadState;
    expect(riftLeaves(event, "7")).toBe(false);
    expect(riftGone(event, "7")).toBe(false);
  });
});

describe("what shows", () => {
  it.each([LEAVING, LEAVING_CALM])("the portal goes only while the snow hides it", (times) => {
    for (let t = 0; t <= times.end + 1; t += 0.05) {
      const look = leavingLook(t, times);
      if (!look.portal && t < times.clearing) expect(look.gather).toBe(1);
      if (look.portal) expect(look.blow).toBe(0);
    }
    expect(leavingLook(times.covered, times)).toMatchObject({ portal: false, solid: 0, gather: 1, blow: 0 });
    expect(leavingLook(times.end, times)).toMatchObject({ portal: false, blow: 1, over: true });
  });
});
