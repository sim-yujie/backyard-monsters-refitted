import { describe, expect, test } from "bun:test";

import { normaliseJsonBody } from "../../middleware/jsonBody.js";
import { BAN_WAVE, parseWave } from "./banWave.js";

/** The Ban wave request: the ticked players and how many the confirm step showed (patch 11.7). */
describe("reading a ban wave", () => {
  test("takes the ticked players as an array, or as the JSON text a JSON body's array arrives as", () => {
    expect(parseWave({ userids: [7, 9], count: 2 })).toEqual({ ok: true, userids: [7, 9] });
    expect(parseWave({ userids: "[7,9]", count: 2 })).toEqual({ ok: true, userids: [7, 9] });
    expect(parseWave({ userids: [7, 7, 9], count: 2 })).toEqual({ ok: true, userids: [7, 9] });
    // Exactly what the dashboard's JSON body becomes at the server's edge.
    expect(parseWave(normaliseJsonBody({ userids: [7, 9], count: 2 }))).toEqual({ ok: true, userids: [7, 9] });
  });

  test("refuses an empty wave, junk, a count other than the confirm step's, and too many", () => {
    expect(parseWave({ userids: [], count: 0 }).ok).toBe(false);
    expect(parseWave({}).ok).toBe(false);
    expect(parseWave(null).ok).toBe(false);
    expect(parseWave({ userids: "not json", count: 1 }).ok).toBe(false);
    expect(parseWave({ userids: [7, "x"], count: 2 }).ok).toBe(false);
    expect(parseWave({ userids: [7, -1], count: 2 }).ok).toBe(false);
    expect(parseWave({ userids: [7, 9], count: 3 })).toEqual({ ok: false, message: "The wave changed since you confirmed it. Look again." });
    const many = Array.from({ length: BAN_WAVE.maxPerWave + 1 }, (_, i) => i + 1);
    expect(parseWave({ userids: many, count: many.length }).ok).toBe(false);
  });
});
