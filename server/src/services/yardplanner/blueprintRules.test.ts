import { describe, expect, test } from "bun:test";

import { makeWordFilter } from "../chat/badWords.js";
import type { BuildingDataMap } from "../../types/BuildingData.js";
import {
  BLUEPRINT_NAME_MAX,
  CODE_ALPHABET,
  checkBlueprintName,
  checkBlueprintNodes,
  makeCode,
  parseCode,
  showCode,
  trapsTicked,
} from "./blueprintRules.js";

const filter = makeWordFilter({});

/** A yard with these building types, one entry each. */
const yardOf = (...types: number[]): BuildingDataMap =>
  Object.fromEntries(types.map((t, i) => [String(i + 1), { t, X: 0, Y: 0, l: 1 }])) as unknown as BuildingDataMap;

describe("blueprint codes", () => {
  test("a new code is five letters from the unmistakable alphabet", () => {
    for (let i = 0; i < 200; i++) {
      const code = makeCode();
      expect(code).toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{5}$/);
    }
    expect(CODE_ALPHABET).not.toMatch(/[01OIL]/);
    expect(makeCode(() => 0)).toBe("22222");
    expect(showCode("7KQ2X")).toBe("BP-7KQ2X");
  });

  test("a typed or pasted code reads the same whatever its case, spaces or prefix", () => {
    for (const typed of ["BP-7KQ2X", "bp-7kq2x", " BP 7KQ2X ", "7kq2x", "bp7kq2x", "BP-7KQ-2X"]) {
      expect(parseCode(typed)).toBe("7KQ2X");
    }
  });

  test("anything else is not a code", () => {
    for (const typed of ["", "BP-", "BP-7KQ2", "BP-7KQ2XX", "BP-0KQ2X", "BP-IKQ2X", "hello", 12345, null, "x".repeat(50)]) {
      expect(parseCode(typed)).toBeNull();
    }
  });
});

describe("blueprint names", () => {
  test("trimmed and squeezed; empty, too long and bad words are refused", () => {
    expect(checkBlueprintName("  Ring   of walls ", filter)).toEqual({ ok: true, name: "Ring of walls" });
    expect(checkBlueprintName("   ", filter)).toEqual({ ok: false, reason: "nameNeeded" });
    expect(checkBlueprintName(undefined, filter)).toEqual({ ok: false, reason: "nameNeeded" });
    const twenty = "Ring of walls 123456";
    expect(twenty).toHaveLength(BLUEPRINT_NAME_MAX);
    expect(checkBlueprintName(twenty, filter)).toEqual({ ok: true, name: twenty });
    expect(checkBlueprintName(`${twenty}7`, filter)).toEqual({ ok: false, reason: "tooLong" });
    expect(checkBlueprintName("fuck base", filter)).toEqual({ ok: false, reason: "badWords" });
  });
});

describe("blueprint nodes", () => {
  const TH = 14;
  const WALL = 17;
  const BOOBY = 24;
  const HEAVY = 117;

  test("keeps only type and position, traps only when ticked", () => {
    const owned = yardOf(TH, WALL, BOOBY, HEAVY);
    const sent = [
      { id: 1, t: TH, x: -60, y: -60, l: 9, fort: 2 },
      { id: 2, t: WALL, x: 200, y: 200, l: 5 },
      { id: 3, t: BOOBY, x: 300, y: 300 },
      { id: 4, t: HEAVY, x: 340, y: 300 },
    ];
    expect(checkBlueprintNodes(sent, owned, "main", false)).toEqual({
      ok: true,
      nodes: [
        { t: TH, x: -60, y: -60 },
        { t: WALL, x: 200, y: 200 },
      ],
    });
    const withTraps = checkBlueprintNodes(JSON.stringify(sent), owned, "main", true);
    expect(withTraps.ok && withTraps.nodes.map((node) => node.t)).toEqual([TH, WALL, BOOBY, HEAVY]);
    expect(withTraps.ok && withTraps.nodes.every((node) => Object.keys(node).join() === "t,x,y")).toBe(true);
  });

  test("a type more often than the sharer's yard has it is refused", () => {
    const sent = [
      { t: WALL, x: 0, y: 0 },
      { t: WALL, x: 20, y: 0 },
    ];
    expect(checkBlueprintNodes(sent, yardOf(WALL), "main", false)).toEqual({ ok: false, reason: "badLayout" });
    expect(checkBlueprintNodes(sent, yardOf(WALL, WALL), "main", false).ok).toBe(true);
  });

  test("outside the decoration area, broken nodes and broken JSON are refused", () => {
    const owned = yardOf(WALL);
    expect(checkBlueprintNodes([{ t: WALL, x: 1700, y: 0 }], owned, "main", false)).toEqual({ ok: false, reason: "badLayout" });
    expect(checkBlueprintNodes([{ t: WALL, x: 1.5, y: 0 }], owned, "main", false)).toEqual({ ok: false, reason: "badLayout" });
    expect(checkBlueprintNodes([null], owned, "main", false)).toEqual({ ok: false, reason: "badLayout" });
    expect(checkBlueprintNodes("[{", owned, "main", false)).toEqual({ ok: false, reason: "badLayout" });
    expect(checkBlueprintNodes({}, owned, "main", false)).toEqual({ ok: false, reason: "badLayout" });
  });

  test("nothing left to share (an empty plot, or traps only without the tick) is its own refusal", () => {
    expect(checkBlueprintNodes([], yardOf(WALL), "main", false)).toEqual({ ok: false, reason: "empty" });
    expect(checkBlueprintNodes([{ t: BOOBY, x: 0, y: 0 }], yardOf(BOOBY), "main", false)).toEqual({ ok: false, reason: "empty" });
  });

  test("the trap tick reads JSON and form answers", () => {
    for (const yes of [true, "true", "1", 1]) expect(trapsTicked(yes)).toBe(true);
    for (const no of [false, "false", "0", 0, undefined, null, "yes"]) expect(trapsTicked(no)).toBe(false);
  });
});
