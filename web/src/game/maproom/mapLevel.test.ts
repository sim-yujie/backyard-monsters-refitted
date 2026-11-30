import { describe, expect, it } from "vitest";
import { mapLowReason, parallelCompileOf, smallMapDevice, type MapLevelFacts } from "./mapLevel";

/** Map Room 2's own Low (patch 9.3, owner's option 2; the 9.2 rescue). */
describe("where Map Room 2 opens at Low", () => {
  /** The live tablets whose map got stuck: Edge on Android, 4 GB, one compile at a time, Medium by default. */
  const tablet: MapLevelFacts = { own: "medium", chosen: false, classic: false, memoryGb: 4, parallelCompile: false, heldLow: false };

  it("a small device that compiles one program at a time and never chose a Quality starts the map at Low", () => {
    expect(mapLowReason(tablet)).toBe("small-device");
    expect(mapLowReason({ ...tablet, memoryGb: 2 })).toBe("small-device");
    expect(mapLowReason({ ...tablet, own: "high" })).toBe("small-device");
  });

  it("not once the player picked a Quality: their choice holds", () => {
    expect(mapLowReason({ ...tablet, chosen: true })).toBeNull();
  });

  it("not with more memory, nor where shaders compile in the background", () => {
    expect(mapLowReason({ ...tablet, memoryGb: 8 })).toBeNull();
    expect(mapLowReason({ ...tablet, parallelCompile: true })).toBeNull();
  });

  it("not where the browser does not say its memory (Firefox, Safari: the owner plays Firefox)", () => {
    expect(smallMapDevice({ chosen: false, memoryGb: null, parallelCompile: false })).toBe(false);
    expect(mapLowReason({ ...tablet, memoryGb: null })).toBeNull();
  });

  it("the 9.2 rescue holds Low whatever the device, even after a choice", () => {
    const desktop: MapLevelFacts = { own: "high", chosen: true, classic: false, memoryGb: 8, parallelCompile: true, heldLow: true };
    expect(mapLowReason(desktop)).toBe("rescue");
  });

  it("never in Classic, and not where the map is at Low anyway", () => {
    expect(mapLowReason({ ...tablet, classic: true })).toBeNull();
    expect(mapLowReason({ ...tablet, own: "low" })).toBeNull();
    expect(mapLowReason({ ...tablet, own: "low", heldLow: true })).toBeNull();
  });

  it("reads background compile from the context; none without one", () => {
    const gl = (has: boolean) => ({ getExtension: (name: string) => (has && name === "KHR_parallel_shader_compile" ? {} : null) }) as unknown as WebGL2RenderingContext;
    expect(parallelCompileOf(gl(true))).toBe(true);
    expect(parallelCompileOf(gl(false))).toBe(false);
    expect(parallelCompileOf(null)).toBe(false);
  });
});
