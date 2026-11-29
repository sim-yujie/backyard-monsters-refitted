// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Announcement } from "@/api/announcements";
import { claimAnnouncementGift, dismissAnnouncement } from "@/api/announcements";
import { setQuietLogin } from "@/game/quietLogin";
import type { YardMounts } from "../yardPlugins";

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), open: vi.fn(), token: "session" }));
vi.mock("@/api/http", () => ({ get: mocks.get, post: mocks.post, getAuthToken: () => mocks.token }));
vi.mock("@/ui/announcements/AnnouncementDialog", () => ({ openAnnouncement: mocks.open }));
vi.mock("@/ui/announcements/announcementGift", () => ({ onGiftClaimed: () => () => {} }));
vi.mock("@/ui/Popup", () => ({ isPopupOver: () => false }));
const { announcementsPlugin } = await import("./announcements");
let stop: ReturnType<typeof announcementsPlugin>;
let sequence = 0;
let list: Announcement[];
const mount = (marker?: string) => {
  stop = announcementsPlugin({
    store: { save: { announcementMarker: marker } },
    scene: { plannerOpen: () => false },
    overlay: { modal: document.body },
    binding: { scene: {} },
  } as unknown as YardMounts);
};
const leave = () => { if (typeof stop === "function") stop(); stop = undefined; };
beforeEach(() => {
  vi.useFakeTimers();
  mocks.token = `session-${++sequence}`;
  list = [{ id: sequence, title: "News", body: "Hello", imageIds: [], shownFrom: "2026-11-01T00:00:00Z", endsAt: null, dismissed: false }];
  mocks.get.mockReset().mockImplementation(async () => ({ announcements: list }));
  mocks.post.mockReset().mockResolvedValue({ error: 0 });
  mocks.open.mockReset().mockImplementation(({ onClose }: { onClose: () => void }) => ({ close: onClose }));
  setQuietLogin(false);
});
afterEach(() => { leave(); setQuietLogin(false); vi.useRealTimers(); });

it("fetches once while the marker stays the same, but reruns the queue after an unfinished popup", async () => {
  mount("a");
  await vi.advanceTimersByTimeAsync(1500);
  expect(mocks.open).toHaveBeenCalledTimes(1);
  leave();
  expect(mocks.post).not.toHaveBeenCalled();
  mount("a");
  await vi.advanceTimersByTimeAsync(1500);
  expect(mocks.get).toHaveBeenCalledTimes(1);
  expect(mocks.open).toHaveBeenCalledTimes(2);
});
it("refetches when the marker changes, including an empty current list", async () => {
  mount("a");
  await vi.advanceTimersByTimeAsync(0);
  leave();
  list = [];
  mount("b");
  await vi.advanceTimersByTimeAsync(1500);
  expect(mocks.get).toHaveBeenCalledTimes(2);
  expect(mocks.open).not.toHaveBeenCalled();
});
it("fetches on each visit with an old server", async () => {
  mount();
  await vi.advanceTimersByTimeAsync(0);
  leave();
  mount();
  await vi.advanceTimersByTimeAsync(0);
  expect(mocks.get).toHaveBeenCalledTimes(2);
});
it.each([dismissAnnouncement, claimAnnouncementGift])("refreshes the cached list after our own write", async (write) => {
  mount("a");
  await vi.advanceTimersByTimeAsync(0);
  leave();
  await write(sequence);
  mount("a");
  await vi.advanceTimersByTimeAsync(0);
  expect(mocks.get).toHaveBeenCalledTimes(2);
});
it("retries a failed list on the next visit", async () => {
  mocks.get.mockRejectedValueOnce(new Error("offline"));
  mount("a");
  await vi.advanceTimersByTimeAsync(0);
  leave();
  mount("a");
  await vi.advanceTimersByTimeAsync(1500);
  expect(mocks.get).toHaveBeenCalledTimes(2);
  expect(mocks.open).toHaveBeenCalledTimes(1);
});
it("keeps quiet login quiet without marking anything dismissed", async () => {
  setQuietLogin(true);
  mount("a");
  await vi.advanceTimersByTimeAsync(5000);
  expect(mocks.get).not.toHaveBeenCalled();
  expect(mocks.post).not.toHaveBeenCalled();
  expect(mocks.open).not.toHaveBeenCalled();
});

it("refreshes after a failed write too, since a lost answer may have committed", async () => {
  mount("a");
  await vi.advanceTimersByTimeAsync(0);
  leave();
  mocks.post.mockRejectedValueOnce(new Error("offline"));
  await expect(claimAnnouncementGift(sequence)).rejects.toThrow("offline");
  mount("a");
  await vi.advanceTimersByTimeAsync(0);
  expect(mocks.get).toHaveBeenCalledTimes(2);
});
