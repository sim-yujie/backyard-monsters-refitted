// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ModerationNotice } from "@/api/moderation";
import { setQuietLogin } from "@/game/quietLogin";
import type { YardMounts } from "../yardPlugins";
const mocks = vi.hoisted(() => ({ fetch: vi.fn(), seen: vi.fn(), open: vi.fn(), busy: false,
  push: undefined as undefined | ((event: { kind: string }) => void),
}));
vi.mock("@/api/moderation", () => ({ fetchModerationNotice: mocks.fetch, seeModerationNotice: mocks.seen }));
vi.mock("@/game/chat/chatSession", () => ({ worldChat: { onTeam: (fn: typeof mocks.push) => {
  mocks.push = fn;
  return () => { mocks.push = undefined; };
} } }));
vi.mock("@/ui/moderation/TeamNoticeDialog", () => ({ openTeamNotice: mocks.open }));
vi.mock("./announcements", () => ({ screenBusy: () => mocks.busy }));
const { teamNoticePlugin } = await import("./teamNotice");
const notice: ModerationNotice = { id: 7, kind: "warn", text: "A notice", until: null, at: "2026-11-01T00:00:00Z" };
let stop: ReturnType<typeof teamNoticePlugin>;
const mount = (loaded?: ModerationNotice | null) => {
  stop = teamNoticePlugin({ store: { save: { moderationNotice: loaded } }, overlay: { modal: document.body } } as unknown as YardMounts);
};
beforeEach(() => {
  vi.useFakeTimers();
  mocks.fetch.mockReset().mockResolvedValue(null);
  mocks.seen.mockReset().mockResolvedValue({ error: 0 });
  mocks.open.mockReset();
  mocks.busy = false;
  setQuietLogin(false);
});
afterEach(() => { if (typeof stop === "function") stop(); setQuietLogin(false); vi.useRealTimers(); });
it("does not fetch when the load says no notice is waiting, but still responds to push", async () => {
  mount(null);
  await vi.advanceTimersByTimeAsync(0);
  expect(mocks.fetch).not.toHaveBeenCalled();
  mocks.fetch.mockResolvedValue(notice);
  mocks.push?.({ kind: "notice" });
  await vi.advanceTimersByTimeAsync(0);
  expect(mocks.fetch).toHaveBeenCalledTimes(1);
  expect(mocks.open).toHaveBeenCalledWith(expect.objectContaining({ notice }));
});
it("shows the loaded notice without a socket or GET, then asks for the next after closing", async () => {
  mount(notice);
  await vi.advanceTimersByTimeAsync(0);
  expect(mocks.fetch).not.toHaveBeenCalled();
  const opened = mocks.open.mock.calls[0]![0] as { onClose(): void };
  opened.onClose();
  await vi.advanceTimersByTimeAsync(0);
  expect(mocks.seen).toHaveBeenCalledWith(7);
  expect(mocks.fetch).toHaveBeenCalledTimes(1);
});
it("falls back to fetching with an old server", async () => {
  mount();
  await vi.advanceTimersByTimeAsync(0);
  expect(mocks.fetch).toHaveBeenCalledTimes(1);
});
it("waits for the screen, and teardown stops a waiting notice", async () => {
  mocks.busy = true;
  mount(notice);
  await vi.advanceTimersByTimeAsync(2000);
  expect(mocks.open).not.toHaveBeenCalled();
  if (typeof stop === "function") stop();
  mocks.busy = false;
  await vi.advanceTimersByTimeAsync(2000);
  expect(mocks.open).not.toHaveBeenCalled();
});
it("keeps quiet login quiet for both loaded notices and pushes", async () => {
  setQuietLogin(true);
  mount(notice);
  mocks.push?.({ kind: "notice" });
  await vi.advanceTimersByTimeAsync(5000);
  expect(mocks.fetch).not.toHaveBeenCalled();
  expect(mocks.open).not.toHaveBeenCalled();
  expect(mocks.seen).not.toHaveBeenCalled();
});
