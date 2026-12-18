// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { GameNotification } from "@/api/notifications";
import { setClassicLook } from "@/game/classicLook";
import { alertIds, alertParts, DIGEST_WINDOW_S, digestAlerts, digestLine, flashCrop, groupPics, modernCrop } from "./alertDigest";

/** The Alerts card's digest (owner, desk 18 Dec 2026: pick C). */

const NOW = 2_000_000_000;
const repair = (id: number, t: number) => ({ kind: "repair", id, t, at: NOW, detail: { max: 10_000, from: 1_200 } });
const jobsAlert = (id: number, at: number, jobs: unknown[], over: Partial<GameNotification> = {}): GameNotification => ({
  id,
  kind: "jobs",
  baseid: null,
  at,
  read: false,
  jobs: jobs as never,
  ...over,
});

describe("digestAlerts", () => {
  it("merges a run of the same kind on the same yard within an hour of the newest, newest first", () => {
    const list = [
      jobsAlert(5, NOW, [repair(1, 20)]),
      jobsAlert(4, NOW - 600, [repair(2, 21)], { read: true }),
      jobsAlert(3, NOW - DIGEST_WINDOW_S, [repair(3, 22)]),
      jobsAlert(2, NOW - DIGEST_WINDOW_S - 1, [repair(4, 22)]),
    ];
    const out = digestAlerts(list);
    expect(out.map((one) => one.ids)).toEqual([[5, 4, 3], [2]]);
    expect(out[0]).toMatchObject({ id: 5, at: NOW, read: false });
    expect(out[0]?.jobs.map((job) => job.id)).toEqual([1, 2, 3]);
    expect(alertIds(out[0]!)).toEqual([5, 4, 3]);
    expect(alertIds(list[0]!)).toEqual([5]);
  });

  it("is read only when every alert in it is", () => {
    const out = digestAlerts([jobsAlert(2, NOW, [repair(1, 20)], { read: true }), jobsAlert(1, NOW - 60, [repair(2, 20)], { read: true })]);
    expect(out).toHaveLength(1);
    expect(out[0]?.read).toBe(true);
  });

  it("never merges another yard, another kind, an attack, an achievement or a friend", () => {
    const attack = { kind: "yardAttacked", id: "9", t: null, at: NOW, detail: { text: "Someone attacked your yard." } };
    const achievement: GameNotification = { ...jobsAlert(0, NOW, []), kind: "achievement" };
    const list = [
      jobsAlert(7, NOW, [repair(1, 20)]),
      jobsAlert(6, NOW - 10, [repair(2, 20)], { baseid: "3511" }),
      jobsAlert(5, NOW - 20, [{ ...repair(3, 20), kind: "upgrade" }], { baseid: "3511" }),
      jobsAlert(4, NOW - 30, [attack]),
      jobsAlert(3, NOW - 40, [attack]),
      { ...achievement, id: 2, at: NOW - 50 },
      { ...achievement, id: 1, at: NOW - 60 },
    ];
    expect(digestAlerts(list).map((one) => one.ids.length)).toEqual([1, 1, 1, 1, 1, 1, 1]);
  });
});

describe("the pictures", () => {
  it("one per building type or monster, with its count and buildings, in the order first seen", () => {
    const hatch = { kind: "hatch", id: "C12", t: null, at: NOW, detail: { count: 5 } };
    const pics = groupPics([repair(1, 20), repair(2, 21), repair(3, 20), hatch] as never, "main");
    expect(pics.map((pic) => [pic.key, pic.count, pic.buildingIds])).toEqual([
      ["b:20", 2, [1, 3]],
      ["b:21", 1, [2]],
      ["m:C12", 5, []],
    ]);
  });

  it("a hatch says how many of which monster; one job says what it was", () => {
    const alert = jobsAlert(1, NOW, [
      { kind: "hatch", id: "C12", t: null, at: NOW, detail: { count: 5 } },
      { kind: "upgrade", id: 76, t: 6, at: NOW, detail: { from: 5, level: 6 } },
    ]);
    const parts = alertParts(alert, "main");
    expect(parts[0]?.headline).toMatch(/^5 .+ hatched$/);
    expect(parts[1]?.headline).toMatch(/^Upgrade finished: .+ 6$/);
  });

  it("a Modern building picture shows the square round the building; Monster Housing's leaves its fence out", () => {
    setClassicLook(false);
    try {
      expect(modernCrop(15)).not.toEqual(modernCrop(20));
      const line = digestLine(jobsAlert(1, NOW, [repair(1, 15)]), "main", null, () => undefined)!;
      const tile = line.querySelector<HTMLElement>(".nb-pic")!;
      expect(tile.classList.contains("nb-pic--crop")).toBe(true);
      const { x, size } = modernCrop(15);
      expect(tile.style.getPropertyValue("--crop-size")).toBe(`${((240 / size) * 100).toFixed(1)}%`);
      expect(tile.style.getPropertyValue("--crop-x")).toBe(`${((-x / size) * 100).toFixed(1)}%`);
      // Not on screen's yard: a picture, not a button.
      expect(tile.tagName).toBe("SPAN");
    } finally {
      setClassicLook(false);
    }
  });

  it("Classic draws Flash's build buttons, cropped to the building (not a pale grey square)", () => {
    setClassicLook(true);
    try {
      const line = digestLine(jobsAlert(1, NOW, [repair(1, 20), repair(2, 15)]), "main", () => undefined, () => undefined)!;
      const [cannon, housing] = [...line.querySelectorAll<HTMLElement>(".nb-pic")];
      expect(cannon!.tagName).toBe("BUTTON");
      expect(cannon!.querySelector("img")!.getAttribute("src")).toMatch(/buildingbuttons\/20\.jpg$/);
      for (const [tile, type] of [[cannon!, 20], [housing!, 15]] as const) {
        expect(tile.classList.contains("nb-pic--flash")).toBe(true);
        expect(tile.classList.contains("nb-pic--crop")).toBe(true);
        const { x, y, size, width } = flashCrop(type, "main");
        expect(width).toBe(120);
        // The square lies inside the 120 × 160 button, so its grey ground never shows a gap.
        expect(x + size).toBeLessThanOrEqual(120);
        expect(y + size).toBeLessThanOrEqual(160);
        // Tighter than the old cover crop (the whole 120 px width), so the building fills the tile.
        expect(size).toBeLessThan(120);
        expect(tile.style.getPropertyValue("--crop-size")).toBe(`${((120 / size) * 100).toFixed(1)}%`);
        expect(tile.style.getPropertyValue("--crop-y")).toBe(`${((-y / size) * 100).toFixed(1)}%`);
      }
      // Monster Housing's square is round the house, not its fence; the Inferno's Block (Brimstone) takes the plain square.
      expect(flashCrop(15, "main")).not.toEqual(flashCrop(20, "main"));
      expect(flashCrop(17, "inferno")).toEqual(flashCrop(20, "main"));
      expect(flashCrop(17, "main")).not.toEqual(flashCrop(20, "main"));
    } finally {
      setClassicLook(false);
    }
  });

  it("an achievement or a friend keeps its words", () => {
    expect(digestLine({ ...jobsAlert(1, NOW, []), kind: "achievement" }, "main", null, () => undefined)).toBeNull();
    expect(digestLine({ ...jobsAlert(1, NOW, []), kind: "friend" }, "main", null, () => undefined)).toBeNull();
  });
});
