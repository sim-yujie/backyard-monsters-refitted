import { describe, expect, it } from "vitest";

import type { WatchFeedEvent } from "@/api/watchSocket";
import { actionsByHour, eventKey, feedFigures, feedRows, gapWords, inputWords, isMapTimeline, timelineRows } from "./watchModel";

/**
 * Player watch's numbers: labels in the order devices first show up, gaps
 * between actions only, actions per hour, the middle gap, and the mouse share.
 */

const T0 = Date.parse("2031-03-10T10:00:00Z");
const line = (at: number, over: Partial<WatchFeedEvent> = {}): WatchFeedEvent => ({
  at,
  kind: "action",
  route: "POST /api/:apiVersion/bm/yard/build",
  detail: "yard build",
  device: "pc",
  dev: "dev-a",
  net: "net-a",
  input: "m1",
  ...over,
});

describe("player watch's numbers", () => {
  it("labels devices and networks in the order they show up, and gaps between actions only", () => {
    const rows = feedRows([
      line(T0 + 10_000, { dev: "dev-b", device: "phone", input: "t" }),
      line(T0),
      line(T0 + 4_000, { kind: "attacked", route: "", detail: "Raider", dev: "", net: "", device: "", input: "" }),
      line(T0 + 3_000, { input: "m0" }),
    ]);
    expect(rows.map((r) => [r.event.at - T0, r.gapS, r.device, r.network])).toEqual([
      [0, null, "D1", "N1"],
      [3_000, 3, "D1", "N1"],
      [4_000, null, "", ""],
      [10_000, 7, "D2", "N1"],
    ]);
  });

  it("counts actions, the last hour, per hour, the middle gap and the mouse share", () => {
    const rows = feedRows([line(T0), line(T0 + 2_000, { input: "m0" }), line(T0 + 12_000, { input: "m0" }), line(T0 + 13_000, { input: "t" })]);
    const figures = feedFigures(rows, T0, T0 + 2 * 3_600_000);
    expect(figures).toMatchObject({ actions: 4, lastHour: 0, perHour: 2, medianGapS: 2, clicks: 3, still: 2, devices: 1, attacks: 0 });
    // Ten minutes watched: the actions so far, not six times them.
    expect(feedFigures(rows, T0, T0 + 600_000).perHour).toBe(4);
    expect(feedFigures(rows, T0, T0 + 60_000).lastHour).toBe(4);
  });

  it("puts actions in their clock hours, oldest first", () => {
    const rows = feedRows([line(T0 + 60_000), line(T0 + 120_000), line(T0 - 3_600_000)]);
    const hours = actionsByHour(rows, T0 + 30 * 60_000, 3);
    expect(hours.map((h) => h.actions)).toEqual([0, 1, 2]);
    expect(hours[2]!.start).toBe(T0);
  });

  it("says gaps and presses in words, and keys a line the same live and stored", () => {
    expect(gapWords(4)).toBe("4 s");
    expect(gapWords(72)).toBe("1 min 12 s");
    expect(gapWords(120)).toBe("2 min");
    expect(gapWords(7_500)).toBe("2 h 5 min");
    expect(inputWords("m1")).toEqual({ text: "Moved", tone: "good" });
    expect(inputWords("m0")).toEqual({ text: "Not moved", tone: "bad" });
    expect(inputWords("t").text).toBe("Touch");
    expect(inputWords("").text).toBe("–");
    expect(eventKey(line(T0))).toBe(eventKey({ ...line(T0) }));
  });

  it("puts map moves on the timeline with their own gaps, apart from the actions' (beta 12)", () => {
    const map = (at: number, detail: string): WatchFeedEvent =>
      line(at, { kind: "map", route: "POST /worldmapv2/getarea", detail, input: "" });
    const rows = feedRows([
      map(T0, "opened the world map"),
      map(T0 + 2_000, "map area read at 120,40"),
      line(T0 + 9_000, { route: "POST /api/:apiVersion/bm/base/load", detail: "attack start on a tribe: cell 120,45, tribe camp Kozu L22" }),
      map(T0 + 15_000, "takeover price asked: can take it: cell 120,45, tribe camp Kozu L22"),
      line(T0 + 20_000, { route: "POST /worldmapv2/takeoverCell", detail: "takeover taken: cell 120,45, tribe camp Kozu L22" }),
    ]);
    expect(rows.map((r) => [r.event.kind, r.gapS])).toEqual([
      ["map", null],
      ["map", 2],
      ["action", null],
      ["map", 6],
      ["action", 11],
    ]);
    const figures = feedFigures(rows, T0, T0 + 60_000);
    expect([figures.actions, figures.mapMoves, figures.attacks]).toEqual([2, 3, 0]);
    expect(rows.filter((r) => isMapTimeline(r.event)).length).toBe(5);
    expect(isMapTimeline(line(T0))).toBe(false);
    // The timeline alone: every gap from the timeline line before.
    const withBuild = feedRows([...rows.map((r) => r.event), line(T0 + 12_000)]);
    expect(timelineRows(withBuild).map((r) => [r.event.kind, r.gapS])).toEqual([
      ["map", null],
      ["map", 2],
      ["action", 7],
      ["map", 6],
      ["action", 5],
    ]);
  });
});
