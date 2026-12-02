import { afterEach, describe, expect, it, vi } from "vitest";
import { SPIKE_NAMES, SPIKE_OPTIONS, onSpikeOption, resetSpikeOption, setSpikeOption, spikeOption, spikeOptionFrom } from "./spikeChoice";

describe("the dev pick of Krampus's ice shards look", () => {
  afterEach(() => resetSpikeOption());

  it("offers Today and the spikes, each with a short name", () => {
    expect(SPIKE_OPTIONS).toEqual(["today", "spikes"]);
    for (const option of SPIKE_OPTIONS) expect(SPIKE_NAMES[option].length).toBeLessThanOrEqual(8);
  });

  it("reads ?krampusspikes= from an address, any case, ignoring anything else", () => {
    expect(spikeOptionFrom("?krampusspikes=Spikes")).toBe("spikes");
    expect(spikeOptionFrom("?arena=1&krampusspikes=TODAY")).toBe("today");
    expect(spikeOptionFrom("?krampusspikes=a")).toBeNull();
    expect(spikeOptionFrom("")).toBeNull();
  });

  it("is Today by default, and a pick takes effect at once and tells its listeners", () => {
    expect(spikeOption()).toBe("today");
    const heard = vi.fn();
    const stop = onSpikeOption(heard);
    setSpikeOption("spikes");
    expect(spikeOption()).toBe("spikes");
    expect(heard).toHaveBeenCalledWith("spikes");
    stop();
    setSpikeOption("today");
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
