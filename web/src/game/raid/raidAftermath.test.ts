import { describe, expect, it, vi } from "vitest";
import type { RaidPreference, RaidResult } from "@/api/raid";
import { FROSTMAW_LINES } from "./frostmawLines";
import { runRaidAftermath, type RaidAftermathView } from "./raidAftermath";

/** After a raid has landed (issue #226 WP4): the result, then the frequency question. */

const result = (defended: boolean): RaidResult => ({
  id: "r1",
  tribe: "Abunakki",
  at: 1_000,
  defended,
  health: defended ? 0.93 : 0.4,
  stolen: { r1: defended ? 0 : 500, r2: 0, r3: 0, r4: 0 },
  shiny: defended ? 10 : 0,
  damaged: defended ? [] : [3, 4],
  housedLost: 0,
});

const view = (answer: RaidPreference | null) => {
  const order: string[] = [];
  const notices: string[] = [];
  const shown: RaidAftermathView = {
    result: vi.fn(async () => {
      order.push("result");
    }),
    wave: vi.fn(async () => {
      order.push("wave");
    }),
    frequency: vi.fn(async () => {
      order.push("frequency");
      return answer;
    }),
    notice: (message) => notices.push(message),
  };
  return { shown, order, notices };
};

describe("runRaidAftermath", () => {
  it("shows the result, then asks how often, then saves the answer", async () => {
    const { shown, order } = view("more");
    const api = { frequency: vi.fn(async () => ({ error: 0, preference: 1 as const, nextAttack: 0 })) };
    await runRaidAftermath({ api, view: shown }, result(true));
    expect(order).toEqual(["result", "frequency"]);
    expect(shown.frequency).toHaveBeenCalledWith("Abunakki", true, false);
    expect(api.frequency).toHaveBeenCalledWith("more");
  });

  it("The Cinder Pit raid (beta 12): its result alone, no frequency question", async () => {
    const { shown, order } = view("more");
    const api = { frequency: vi.fn() };
    await runRaidAftermath({ api, view: shown }, { ...result(true), tribe: "Inferno", inferno: true, pit: { won: true } });
    expect(order).toEqual(["result"]);
    expect(api.frequency).not.toHaveBeenCalled();
  });

  it("tells the frequency popup the defence was poor", async () => {
    const { shown } = view("same");
    const api = { frequency: vi.fn(async () => ({ error: 0, preference: 0 as const, nextAttack: 0 })) };
    await runRaidAftermath({ api, view: shown }, result(false));
    expect(shown.frequency).toHaveBeenCalledWith("Abunakki", false, false);
  });

  it("keeps the last choice when the popup is closed without one", async () => {
    const { shown } = view(null);
    const api = { frequency: vi.fn() };
    await runRaidAftermath({ api, view: shown }, result(true));
    expect(api.frequency).not.toHaveBeenCalled();
  });

  it("says so when the choice could not be saved", async () => {
    const { shown, notices } = view("less");
    const api = {
      frequency: vi.fn(async () => {
        throw new Error("offline");
      }),
    };
    await runRaidAftermath({ api, view: shown }, result(true));
    expect(notices).toEqual([expect.stringContaining("could not be saved")]);
  });

  it("a wave event's wave shows its own result and never asks how often (beta 10)", async () => {
    const { shown, order } = view("more");
    const api = { frequency: vi.fn() };
    const wave = { event: "wmi1", run: "wmi1-1", wave: 3, waves: 32, firstBonusWave: 31, beaten: true, surrendered: false, next: 4, glimmers: 5 };
    await runRaidAftermath({ api, view: shown }, { ...result(true), tribe: "wave", wave });
    expect(order).toEqual(["wave"]);
    expect(api.frequency).not.toHaveBeenCalled();
  });

  it("a wave's late answer without its wave part shows nothing", async () => {
    const { shown, order } = view("more");
    await runRaidAftermath({ api: { frequency: vi.fn() }, view: shown }, { ...result(true), tribe: "wave" });
    expect(order).toEqual([]);
  });
});

/** Frostmaw's frost raid (beta 10): the reveal before the result once, the thaw after the last pop-up. */
describe("runRaidAftermath: a frost raid", () => {
  const frost = (reveal: boolean): RaidResult => ({ ...result(false), tribe: "Frost", ...(reveal ? { reveal: true as const } : {}) });

  const frostView = (answer: RaidPreference | null) => {
    const base = view(answer);
    const shown: RaidAftermathView = {
      ...base.shown,
      reveal: vi.fn(async () => {
        base.order.push("reveal");
      }),
      thaw: vi.fn(() => {
        base.order.push("thaw");
      }),
    };
    return { ...base, shown };
  };

  it("the first one: the reveal, the result, the three choices, then the yard thaws (won or lost)", async () => {
    for (const lost of [frost(true), { ...frost(true), defended: true, shiny: 10 }]) {
      const { shown, order } = frostView("same");
      await runRaidAftermath({ api: { frequency: vi.fn(async () => ({ error: 0, preference: 0 as const, nextAttack: 1 })) }, view: shown }, lost);
      expect(order).toEqual(["reveal", "result", "frequency", "thaw"]);
    }
  });

  it("a later one: no reveal; the yard still thaws, even when the choices are closed unanswered", async () => {
    const { shown, order } = frostView(null);
    await runRaidAftermath({ api: { frequency: vi.fn() }, view: shown }, frost(false));
    expect(order).toEqual(["result", "frequency", "thaw"]);
  });

  it("the Christmas chain's steps 3 and 4 ask how often with Frostmaw still hidden; step 5 and later frost raids name him", async () => {
    const asked = async (over: Partial<RaidResult>): Promise<unknown[]> => {
      const { shown } = frostView(null);
      await runRaidAftermath({ api: { frequency: vi.fn() }, view: shown }, { ...frost(false), ...over });
      return vi.mocked(shown.frequency).mock.calls[0]!;
    };
    // With Frostmaw's line for the step as the raiders' leaving words (owner, 12 Dec 2026).
    expect(await asked({ chainStep: 3 })).toEqual(["Frost", false, true, FROSTMAW_LINES.step3.join(" ")]);
    expect(await asked({ chainStep: 4 })).toEqual(["Frost", false, true, FROSTMAW_LINES.step4.join(" ")]);
    expect(await asked({ chainStep: 5, reveal: true })).toEqual(["Frost", false, false, FROSTMAW_LINES.step5.join(" ")]);
    expect(await asked({})).toEqual(["Frost", false, false]);
  });

  it("any other raid neither reveals nor thaws", async () => {
    const { shown, order } = frostView("same");
    await runRaidAftermath({ api: { frequency: vi.fn(async () => ({ error: 0, preference: 0 as const, nextAttack: 1 })) }, view: shown }, { ...result(true), reveal: true });
    expect(order).toEqual(["result", "frequency"]);
  });
});
