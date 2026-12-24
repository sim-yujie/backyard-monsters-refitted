// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RaidResult } from "@/api/raid";
import type { WaveAnswer, WaveResult, WaveStatus } from "@/api/waves";
import { ANSWER_FAILED, BRUKKARG_BEATEN, BRUKKARG_GOODBYE, BRUKKARG_LOST, BRUKKARG_LOST_HARDER, harderUntil } from "@/game/waves/brukkargLines";
import { onWaveStatus, resetWaveFeed } from "@/game/waves/waveFeed";
import { raidRanks } from "@/game/raid/raidSession";
import type { RaidEvent } from "@/game/combat/rules";
import { showWaveResult } from "./WaveScreens";
import { waveCardBody } from "./waveEventCard";

/** Brukkarg's talk after a wave (owner, 24 Dec 2026): his popup first, then the wave's result. */

const result = (wave: Partial<WaveResult> = {}): RaidResult => ({
  id: "r_1", tribe: "wave", at: 1, defended: false, health: 0.42, stolen: { r1: 0, r2: 0, r3: 0, r4: 0 }, shiny: 0, damaged: [3], housedLost: 0,
  wave: { event: "brukwar", run: "brukwar-1", wave: 5, waves: 25, firstBonusWave: 26, totemType: null, beaten: true, surrendered: false, next: 6, glimmers: 5, talk: "beaten", ...wave },
});

const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
};
const text = (): string => document.body.textContent ?? "";
const talk = (): HTMLElement | null => document.body.querySelector(".inferno-popup--brukkarg");
const button = (words: string): HTMLButtonElement =>
  [...document.body.querySelectorAll<HTMLButtonElement>("button")].find((one) => one.textContent?.trim() === words)!;

const show = (landed: RaidResult, onNext = vi.fn()) => {
  const answer = vi.fn(async (_run: string, _wave: number, said: WaveAnswer) => ({
    error: 0 as const, taken: true, wave: { run: "brukwar-1", harder: said === "trash" } as WaveStatus,
  }));
  const notice = vi.fn();
  void showWaveResult(document.body, landed, { onNext }, { answer, notice });
  return { answer, notice, onNext };
};

afterEach(() => {
  document.body.replaceChildren();
  resetWaveFeed();
});

describe("Brukkarg's talk", () => {
  it("speaks before the result; trash talk is sent, told to the yard, and marks the result harder", async () => {
    const heard = vi.fn();
    onWaveStatus(heard);
    const { answer } = show(result());
    expect(talk()?.textContent).toContain(BRUKKARG_BEATEN[5]!.line);
    expect(talk()?.textContent).toContain("waves 6 to 10 get harder. No\u00a0extra\u00a0prize.");
    expect(talk()?.querySelector(".frostmaw-answer--trash .inferno-popup__answer-icon")).not.toBeNull();
    expect(text()).not.toContain("Yard 1 is open!");
    button(BRUKKARG_BEATEN[5]!.trash).click();
    await flush();
    expect(answer).toHaveBeenCalledExactlyOnceWith("brukwar-1", 5, "trash");
    expect(heard).toHaveBeenCalledWith(expect.objectContaining({ harder: true }));
    expect(talk()).toBeNull();
    expect(text()).toContain("Yard 1 is open!");
    expect(document.body.querySelector(".wave-harder")?.textContent).toBe("Harder until wave 10");
  });

  it("polite is sent too and marks nothing; closing it sends nothing and still shows the result", async () => {
    const polite = show(result({ wave: 10, next: 11 }));
    button(BRUKKARG_BEATEN[10]!.polite).click();
    await flush();
    expect(polite.answer).toHaveBeenCalledWith("brukwar-1", 10, "polite");
    expect(text()).toContain("Yard 2 is open!");
    expect(document.body.querySelector(".wave-harder")).toBeNull();
    document.body.replaceChildren();
    const closed = show(result());
    talk()!.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click();
    await flush();
    expect(closed.answer).not.toHaveBeenCalled();
    expect(text()).toContain("Yard 1 is open!");
    expect(document.body.querySelector(".wave-harder")).toBeNull();
  });

  it("a harder wave lost: keep or ease, then Retry at once", async () => {
    const lost = result({ wave: 7, beaten: false, next: 7, talk: "lost" });
    const { answer, onNext } = show(lost);
    expect(talk()?.textContent).toContain(BRUKKARG_LOST_HARDER.line);
    expect(talk()?.textContent).toContain("harder until wave 10. No\u00a0extra\u00a0prize.");
    button(BRUKKARG_LOST_HARDER.trash).click();
    await flush();
    expect(answer).toHaveBeenCalledWith("brukwar-1", 7, "trash");
    expect(text()).toContain("Wave 7 lost");
    expect(text()).not.toContain(BRUKKARG_LOST);
    expect(document.body.querySelector(".wave-harder")).not.toBeNull();
    document.body.querySelector<HTMLButtonElement>(".wave-result__next")!.click();
    await flush();
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it("a normal wave lost, or surrendered: one line on the result, no choice", async () => {
    for (const surrendered of [false, true]) {
      show({ ...result(), wave: { ...result().wave!, wave: 7, beaten: false, surrendered, next: 7, talk: undefined } as unknown as WaveResult });
      await flush();
      expect(talk()).toBeNull();
      expect(document.body.querySelector(".wave-result__gloat")?.textContent).toBe(BRUKKARG_LOST);
      expect(document.body.querySelector(".wave-result__next")?.textContent).toContain("Retry");
      document.body.replaceChildren();
    }
  });

  it("after wave 25 a goodbye with one button, and nothing sent", async () => {
    const { answer } = show({ ...result(), wave: { ...result().wave!, wave: 25, next: null, talk: undefined } as unknown as WaveResult });
    expect(talk()?.textContent).toContain(BRUKKARG_GOODBYE.line);
    expect(talk()?.querySelectorAll(".inferno-popup__actions .btn")).toHaveLength(1);
    button(BRUKKARG_GOODBYE.reply).click();
    await flush();
    expect(answer).not.toHaveBeenCalled();
    expect(text()).toContain("Yard 5 is open!");
  });

  it("a failed trash talk says so and shows normal waves", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const notice = vi.fn();
    void showWaveResult(document.body, result(), { onNext: null }, { answer: vi.fn(async () => Promise.reject(new Error("offline"))), notice });
    button(BRUKKARG_BEATEN[5]!.trash).click();
    await flush();
    expect(notice).toHaveBeenCalledWith(ANSWER_FAILED);
    expect(text()).toContain("Yard 1 is open!");
    expect(document.body.querySelector(".wave-harder")).toBeNull();
  });

  it("other wave events have no Brukkarg", async () => {
    show(result({ event: "wmi1", totemType: 121, waves: 32, firstBonusWave: 31, beaten: false, next: 5 }));
    await flush();
    expect(talk()).toBeNull();
    expect(document.body.querySelector(".wave-result__gloat")).toBeNull();
  });
});

describe("the harder mark", () => {
  const status = { event: "brukwar", run: "brukwar-1", title: "", endsAt: 0, waves: 25, firstBonusWave: 26, beaten: 6, lost: 0, next: 7, preview: [], size: 1, prize: { glimmers: 5 }, totemType: null, totemLevel: 0, banner: { modern: "", classic: "" } } satisfies WaveStatus;

  it("stands beside Start on the Events card only while the waves are harder", () => {
    const card = (harder: boolean) => waveCardBody({ status: { ...status, harder }, busy: false, blocked: false }, vi.fn());
    expect(card(true).querySelector(".wave-harder")?.textContent).toBe("Harder");
    expect(card(false).querySelector(".wave-harder")).toBeNull();
    expect(card(true).querySelector(".wave-card__start")?.getAttribute("aria-label")).toContain("harder");
  });

  it("ends at his next talk", () => {
    expect([6, 10, 11, 15, 21, 25].map(harderUntil)).toEqual([10, 10, 15, 15, 25, 25].map((wave) => `Harder until wave ${wave}`));
  });
});

describe("raidRanks (the server's twin)", () => {
  const event = (monsters: Record<string, number>, rank?: number): RaidEvent => ({ kind: "raid", t: 0, x: 0, y: 0, r: 0, monsters, ...(rank ? { rank } : {}) });
  it("names Pokey only when a wave brings ranked ones", () => {
    expect(raidRanks([event({ C1: 5 }, 1), event({ C2: 5 }, 3)])).toEqual({ C1: 1 });
    expect(raidRanks([event({ C1: 5 }), event({ C2: 5 }, 3)])).toEqual({});
    expect(raidRanks([])).toEqual({});
  });
});
