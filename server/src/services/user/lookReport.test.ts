import { describe, expect, test } from "bun:test";

import type { User } from "../../database/models/user.model.js";
import { LOOK_SEEN_INTERVAL_MS, LookReportSchema, lookNeedsWrite } from "./lookReport.js";

/** `POST /player/look`: what the client may send, and when the row is written. */

const NOW = new Date("2026-11-10T12:00:00Z");

const userWith = (fields: Partial<User>): User => ({ userid: 1, ...fields }) as User;

describe("the look report's shape", () => {
  test("takes the four choices", () => {
    expect(LookReportSchema.parse({ style: "classic", music: "flash", quality: "low", font: "readable" })).toEqual({
      style: "classic",
      music: "flash",
      quality: "low",
      font: "readable",
    });
  });

  test("takes whether Map Room 2 is held back on the device (patch 10.3)", () => {
    expect(LookReportSchema.parse({ style: "modern", map: "plain" })).toEqual({ style: "modern", map: "plain" });
    expect(LookReportSchema.parse({ style: "modern", map: "ok" })).toEqual({ style: "modern", map: "ok" });
    expect(LookReportSchema.safeParse({ style: "modern", map: "stuck" }).success).toBe(false);
  });

  test("the Style alone is enough", () => {
    expect(LookReportSchema.parse({ style: "modern" })).toEqual({ style: "modern" });
  });

  test("a missing Style is fine (it keeps the account's)", () => {
    expect(LookReportSchema.parse({ music: "new" })).toEqual({ music: "new" });
  });

  test("refuses an unknown value or an unknown key", () => {
    expect(LookReportSchema.safeParse({ style: "retro" }).success).toBe(false);
    expect(LookReportSchema.safeParse({ style: "modern", quality: "ultra" }).success).toBe(false);
    expect(LookReportSchema.safeParse({ style: "modern", colour: "red" }).success).toBe(false);
  });
});

describe("when a report is written", () => {
  const stored = {
    look_style: "modern",
    look_music: "style",
    look_quality: "high",
    look_font: "game",
  } as const;

  test("the first report always is", () => {
    expect(lookNeedsWrite(userWith({}), { style: "modern" }, NOW)).toBe(true);
  });

  test("an unchanged look within the hour is not", () => {
    const user = userWith({ ...stored, look_seen_at: new Date(NOW.getTime() - 10 * 60 * 1000) });
    expect(lookNeedsWrite(user, { style: "modern", music: "style", quality: "high", font: "game" }, NOW)).toBe(false);
    // A choice left out keeps what the row has, so it is no change either.
    expect(lookNeedsWrite(user, { style: "modern" }, NOW)).toBe(false);
  });

  test("an unchanged look an hour later is, so the last-seen time stays current", () => {
    const user = userWith({ ...stored, look_seen_at: new Date(NOW.getTime() - LOOK_SEEN_INTERVAL_MS) });
    expect(lookNeedsWrite(user, { style: "modern" }, NOW)).toBe(true);
  });

  test("a device newly held back by the map is written at once", () => {
    const user = userWith({ ...stored, look_map: "ok", look_seen_at: new Date(NOW.getTime() - 60 * 1000) });
    expect(lookNeedsWrite(user, { style: "modern", map: "low" }, NOW)).toBe(true);
    expect(lookNeedsWrite(user, { style: "modern", map: "ok" }, NOW)).toBe(false);
  });

  test("a report without a Style does not count as a changed one (report 141)", () => {
    const now = new Date();
    const user = { ...stored, look_style: "classic", look_seen_at: now } as unknown as User;
    expect(lookNeedsWrite(user, { music: "style", quality: "high", font: "game" }, now)).toBe(false);
  });

  test("any changed choice is, at once", () => {
    const user = userWith({ ...stored, look_seen_at: new Date(NOW.getTime() - 60 * 1000) });
    expect(lookNeedsWrite(user, { style: "classic" }, NOW)).toBe(true);
    expect(lookNeedsWrite(user, { style: "modern", music: "flash" }, NOW)).toBe(true);
    expect(lookNeedsWrite(user, { style: "modern", quality: "low" }, NOW)).toBe(true);
    expect(lookNeedsWrite(user, { style: "modern", font: "clear" }, NOW)).toBe(true);
  });
});
