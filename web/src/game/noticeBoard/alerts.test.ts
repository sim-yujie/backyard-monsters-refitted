import { describe, expect, it, vi } from "vitest";
import type { GameNotification, NotificationsApi } from "@/api/notifications";
import { BoardAlerts } from "./alerts";

/** The alerts the Notice Board's Today tab shows (the old bell's list, owner 15 Dec 2026). */

const row = (id: number, read = false, kind: GameNotification["kind"] = "jobs"): GameNotification => ({
  id,
  kind,
  baseid: null,
  at: 1_000,
  read,
  jobs: [],
});

const apiOf = (list: GameNotification[]) => {
  const api = {
    list: vi.fn(async () => ({ notifications: list, unread: list.filter((one) => !one.read).length })),
    unread: vi.fn(async () => 5),
    read: vi.fn(async () => 1),
    readAll: vi.fn(async () => 0),
  } satisfies NotificationsApi;
  return api;
};

const make = (list: GameNotification[]) => {
  const api = apiOf(list);
  const friends = { nudge: vi.fn() };
  const changed = vi.fn();
  const alerts = new BoardAlerts({ changed, api, friends });
  return { alerts, api, friends, changed };
};

describe("BoardAlerts", () => {
  it("takes the yard answers' count; a rise nudges the friends list", () => {
    const { alerts, friends, changed } = make([]);
    alerts.setSaveCount(2);
    expect(alerts.unread).toBe(2);
    expect(friends.nudge).not.toHaveBeenCalled();
    alerts.setSaveCount(3);
    expect(friends.nudge).toHaveBeenCalledTimes(1);
    changed.mockClear();
    alerts.setSaveCount(3);
    expect(changed).not.toHaveBeenCalled();
    alerts.destroy();
  });

  it("reads the list and its count; marks one read at once, then takes the server's count", async () => {
    const { alerts, api } = make([row(2), row(1, true)]);
    expect(alerts.list).toBeNull();
    await alerts.load();
    expect(alerts.list?.map((one) => one.id)).toEqual([2, 1]);
    expect(alerts.unread).toBe(1);
    const marking = alerts.markRead(2);
    expect(alerts.list?.[0]?.read).toBe(true);
    expect(alerts.unread).toBe(0);
    await marking;
    expect(api.read).toHaveBeenCalledWith(2);
    // The server's own count wins.
    expect(alerts.unread).toBe(1);
    alerts.destroy();
  });

  it("marks a merged row's alerts read together, one after the other, then takes the last count", async () => {
    const { alerts, api } = make([row(4), row(3), row(2), row(1)]);
    await alerts.load();
    let pending = 3;
    api.read.mockImplementation(async () => --pending);
    const marking = alerts.markRead([4, 3, 2]);
    expect(alerts.list?.map((one) => one.read)).toEqual([true, true, true, false]);
    expect(alerts.unread).toBe(1);
    await marking;
    expect(api.read.mock.calls).toEqual([[4], [3], [2]]);
    expect(alerts.unread).toBe(0);
    alerts.destroy();
  });

  it("Mark all read clears every dot and the count", async () => {
    const { alerts, api } = make([row(3), row(2)]);
    await alerts.load();
    await alerts.markRead("all");
    expect(api.readAll).toHaveBeenCalled();
    expect(alerts.list?.every((one) => one.read)).toBe(true);
    expect(alerts.unread).toBe(0);
    alerts.destroy();
  });

  it("a failed first read says so; a job finished reads a list already read again (hatches do not)", async () => {
    const { alerts, api } = make([row(1)]);
    api.list.mockRejectedValueOnce(new Error("offline"));
    await alerts.load();
    expect(alerts.failed).toBe(true);
    await alerts.load();
    expect(alerts.failed).toBe(false);
    alerts.jobsFinished([{ kind: "hatch" } as never]);
    expect(api.list).toHaveBeenCalledTimes(2);
    alerts.jobsFinished([{ kind: "upgrade" } as never]);
    expect(api.list).toHaveBeenCalledTimes(3);
    alerts.destroy();
  });
});
