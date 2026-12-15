import { describe, expect, test } from "bun:test";

import { trailOf } from "./noPressLog.js";

/**
 * The no-press log's trail is read from the query as the game sends it
 * (`web/src/api/pointerSignal.ts`); anything else cannot put junk in the log.
 */
describe("the no-press log's trail", () => {
  test("reads the game's numbers and words; what is missing is null", () => {
    expect(trailOf({ pa: "1500", ph: "-3", pk: "s", ka: "0", os: "outpost", ov: "-", oa: "77" })).toEqual({
      pressAgeMs: 1500,
      pressHeardMs: -3,
      pressKind: "s",
      keyAgeMs: 0,
      openSource: "outpost",
      openVia: "-",
      openAgeMs: 77,
    });
    expect(trailOf({})).toEqual({
      pressAgeMs: null,
      pressHeardMs: null,
      pressKind: null,
      keyAgeMs: null,
      openSource: null,
      openVia: null,
      openAgeMs: null,
    });
  });

  test("a malformed number is null and an unknown word is 'other', never the text sent", () => {
    const trail = trailOf({ pa: "12abc", ph: "1".repeat(40), pk: "<script>", os: "x".repeat(500), ov: ["k", "p"], oa: "3.5" });
    expect(trail).toMatchObject({ pressAgeMs: null, pressHeardMs: null, pressKind: "other", openSource: "other", openVia: "other", openAgeMs: null });
  });
});
