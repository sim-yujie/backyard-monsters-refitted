import { afterEach, describe, expect, it, vi } from "vitest";
import { SPIKE_NAMES, SPIKE_OPTIONS, onSpikeOption, resetSpikeOption, setSpikeOption, spikeOption, spikeOptionFrom } from "./spikeChoice";

describe("the dev pick of Krampus's ice shards look", () => {
  afterEach(() => {
    resetSpikeOption();
    try {
      window.localStorage.removeItem("bymr.dev.krampusSpikes");
    } catch {
      // no store
    }
  });

  it("offers Today and the four trials, each with a short name", () => {
    expect(SPIKE_OPTIONS).toEqual(["today", "a", "b", "c", "d"]);
    for (const option of SPIKE_OPTIONS) expect(SPIKE_NAMES[option].length).toBeLessThanOrEqual(8);
  });

  it("reads ?krampusspikes= from an address, any case, ignoring anything else", () => {
    expect(spikeOptionFrom("?krampusspikes=c")).toBe("c");
    expect(spikeOptionFrom("?arena=1&krampusspikes=TODAY")).toBe("today");
    expect(spikeOptionFrom("?krampusspikes=e")).toBeNull();
    expect(spikeOptionFrom("")).toBeNull();
  });

  it("is Today by default, and a pick takes effect at once and tells its listeners", () => {
    expect(spikeOption()).toBe("today");
    const heard = vi.fn();
    const stop = onSpikeOption(heard);
    setSpikeOption("b");
    expect(spikeOption()).toBe("b");
    expect(heard).toHaveBeenCalledWith("b");
    stop();
    setSpikeOption("d");
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
