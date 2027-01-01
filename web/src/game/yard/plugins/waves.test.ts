// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { YardMounts } from "../yardPlugins";
import type { WaveStatus } from "@/api/waves";

const mocks = vi.hoisted(() => ({
  status: vi.fn(),
  answer: null as null | ((answer: unknown) => void),
  feed: vi.fn(),
  intro: vi.fn(),
  busy: vi.fn(() => false),
}));
vi.mock("@/api/waves", () => ({ waveApi: { status: mocks.status } }));
vi.mock("@/game/presence/presencePing", () => ({ presence: { onAnswer: (fn: (answer: unknown) => void) => {
  mocks.answer = fn;
  return () => { mocks.answer = null; };
} } }));
vi.mock("@/game/waves/waveFeed", () => ({ setWaveFeed: mocks.feed, onWaveStatus: () => () => {} }));
vi.mock("@/ui/waves/WaveScreens", () => ({ waveIntroPopup: () => ({ mount: () => { mocks.intro(); return { close() {} }; } }) }));
vi.mock("./announcements", () => ({ screenBusy: mocks.busy }));
const { holdsWave, wavesYardPlugin } = await import("./waves");
const { raidWatch } = await import("@/game/raid/raidWatch");
let hidden = false;
let stop: ReturnType<typeof wavesYardPlugin>;
const wave = { run: "wmi1-1", endsAt: 200, beaten: 1, lost: 0 } as WaveStatus;
const mount = (save: object) => {
  stop = wavesYardPlugin({ store: { kind: "main", now: () => Date.now() / 1000, save }, overlay: {} } as YardMounts);
};
const visible = (value: boolean) => {
  hidden = !value;
  document.dispatchEvent(new Event("visibilitychange"));
};
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(100_000);
  hidden = false;
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  mocks.status.mockReset().mockResolvedValue({ wave: null });
  mocks.feed.mockClear();
  mocks.intro.mockClear();
  mocks.busy.mockReset().mockReturnValue(false);
  const stored = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
  });
});
afterEach(() => { if (typeof stop === "function") stop(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const raid = { id: "r_1", phase: "warning", tribe: "Inferno", attackAt: 400, warned: 0 } as unknown as NonNullable<Parameters<typeof holdsWave>[0]>;
it("Moloch's raid waiting on the Inferno yard leaves Start free; a raid on this yard, or a fight, holds it", () => {
  expect(holdsWave(null)).toBe(false);
  expect(holdsWave({ ...raid, inferno: true })).toBe(false);
  expect(holdsWave({ ...raid, inferno: true, phase: "fighting" })).toBe(true);
  expect(holdsWave({ ...raid, tribe: "Kozu" })).toBe(true);
  mount({ wave });
  raidWatch.set({ ...raid, inferno: true });
  expect(mocks.feed).toHaveBeenLastCalledWith(wave, false, false);
  raidWatch.set({ ...raid, id: "r_2", tribe: "Kozu" });
  expect(mocks.feed).toHaveBeenLastCalledWith(wave, false, true);
  raidWatch.set(null);
});
it("uses the yard load and never polls an idle event", async () => {
  mount({ wave: null });
  await vi.advanceTimersByTimeAsync(600_000);
  expect(mocks.status).not.toHaveBeenCalled();
});
it("asks once with an older server", async () => {
  mount({});
  await Promise.resolve();
  expect(mocks.status).toHaveBeenCalledTimes(1);
});
it("uses a loaded status, and asks at its end", async () => {
  mount({ wave });
  expect(mocks.feed).toHaveBeenLastCalledWith(wave, false, false);
  await vi.advanceTimersByTimeAsync(99_999);
  expect(mocks.status).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(mocks.status).toHaveBeenCalledTimes(1);
});
it("a marker change asks once, including repeated presence answers", async () => {
  mount({ wave: null });
  mocks.answer?.({ waveRun: "wmi1-1:200" });
  mocks.answer?.({ waveRun: "wmi1-1:200" });
  await Promise.resolve();
  expect(mocks.status).toHaveBeenCalledTimes(1);
});
it("defers changed markers and elapsed ends while hidden", async () => {
  mount({ wave });
  visible(false);
  mocks.answer?.({ waveRun: null });
  await vi.advanceTimersByTimeAsync(300_000);
  expect(mocks.status).not.toHaveBeenCalled();
  visible(true);
  await Promise.resolve();
  expect(mocks.status).toHaveBeenCalledTimes(1);
});
it("does not ask on return when nothing changed", () => {
  mount({ wave });
  visible(false);
  visible(true);
  expect(mocks.status).not.toHaveBeenCalled();
});
it("defers the old server's first ask while hidden", async () => {
  hidden = true;
  mount({});
  expect(mocks.status).not.toHaveBeenCalled();
  visible(true);
  await Promise.resolve();
  expect(mocks.status).toHaveBeenCalledTimes(1);
});

it("asks once on return after an end passed without a marker change", async () => {
  mount({ wave });
  visible(false);
  await vi.advanceTimersByTimeAsync(300_000);
  expect(mocks.status).not.toHaveBeenCalled();
  visible(true);
  await Promise.resolve();
  expect(mocks.status).toHaveBeenCalledTimes(1);
});
it("retries a failed end request after a delay", async () => {
  mocks.status.mockRejectedValue(new Error("offline"));
  mount({ wave });
  await vi.advanceTimersByTimeAsync(100_000);
  expect(mocks.status).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(119_999);
  expect(mocks.status).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(mocks.status).toHaveBeenCalledTimes(2);
});

it("does not overflow browser timers for a 30-day run", async () => {
  const duration = 30 * 86_400_000;
  mount({ wave: { ...wave, endsAt: (Date.now() + duration) / 1000 } });
  await vi.advanceTimersByTimeAsync(2_147_483_647);
  expect(mocks.status).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(duration - 2_147_483_647);
  expect(mocks.status).toHaveBeenCalledTimes(1);
});

it("does not poll during a run before its end", async () => {
  const active = { ...wave, endsAt: 1_000 };
  mount({ wave: active });
  mocks.answer?.({ waveRun: `${active.run}:${active.endsAt}` });
  await vi.advanceTimersByTimeAsync(600_000);
  expect(mocks.status).not.toHaveBeenCalled();
});

it("shows a new run's arrival pop-up on a free screen", () => {
  mount({ wave: { ...wave, beaten: 0 } });
  expect(mocks.intro).toHaveBeenCalledTimes(1);
});
it("holds the arrival pop-up while Bob's guided start or another pop-up has the screen (bug reports 89, 90)", async () => {
  mocks.busy.mockReturnValue(true);
  mount({ wave: { ...wave, beaten: 0 } });
  await vi.advanceTimersByTimeAsync(30_000);
  expect(mocks.intro).not.toHaveBeenCalled();
  mocks.busy.mockReturnValue(false);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(mocks.intro).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(mocks.intro).toHaveBeenCalledTimes(1);
});
it("stops waiting once the yard closes", async () => {
  mocks.busy.mockReturnValue(true);
  mount({ wave: { ...wave, beaten: 0 } });
  stop?.();
  mocks.busy.mockReturnValue(false);
  await vi.advanceTimersByTimeAsync(5_000);
  expect(mocks.intro).not.toHaveBeenCalled();
});
