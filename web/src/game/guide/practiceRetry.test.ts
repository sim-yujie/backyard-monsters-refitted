import { describe, expect, it, vi } from "vitest";
import type { GuideApi } from "@/api/guide";
import { practiceRetry } from "./practiceRetry";

/** Bob's free retry from the practice attack's end panel (tutorial-fix, 14 Dec 2026). */

const refused = () => Promise.reject(new Error("wrongStep"));
const apiOf = (calls: { army: (() => Promise<unknown>)[]; advance?: () => Promise<unknown> }) => {
  const army = vi.fn(() => (calls.army.shift() ?? refused)());
  const advance = vi.fn(() => (calls.advance ?? refused)());
  return { api: { army, advance, finish: vi.fn(), skip: vi.fn() } as unknown as GuideApi, army, advance };
};

describe("practiceRetry", () => {
  it("gives the retry at once when the landing has put the guide at attack-result", async () => {
    const { api, advance } = apiOf({ army: [async () => ({})] });
    expect(await practiceRetry(api)).toBe("retry");
    expect(advance).not.toHaveBeenCalled();
  });

  it("with the landing not in yet, lets the camp decide first, then gives the retry", async () => {
    const { api, army, advance } = apiOf({
      army: [refused, async () => ({})],
      advance: async () => ({ onboarding: { guide: { step: "attack-result" } } }),
    });
    expect(await practiceRetry(api)).toBe("retry");
    expect(advance).toHaveBeenCalledWith("attack");
    expect(army).toHaveBeenCalledTimes(2);
  });

  it("a camp beaten after all: won, no retry", async () => {
    const { api, army } = apiOf({ army: [refused], advance: async () => ({ onboarding: { guide: { step: "home-goals" } } }) });
    expect(await practiceRetry(api)).toBe("won");
    expect(army).toHaveBeenCalledTimes(1);
  });

  it("refused everywhere: failed, so the caller goes home and Bob re-reads the step", async () => {
    const { api } = apiOf({ army: [refused, refused] });
    expect(await practiceRetry(api)).toBe("failed");
  });
});
