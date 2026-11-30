import { describe, expect, test } from "bun:test";
import {
  MAX_CHECKPOINT_TICK,
  checkpointExpired,
  checkpointExtends,
  checkpointSession,
  newCheckpoint,
  parseCheckpoint,
  parseStoredCheckpoint,
  serialiseCheckpoint,
  type CheckpointInput,
} from "./attackCheckpoint.js";
import { attackWindowSeconds } from "./attackWindow.js";

const ATTACK_SESSION_WINDOW = attackWindowSeconds(false);

/**
 * What a checkpoint is and when one may replace another (issue #138). Pure, so
 * the rules that stop a checkpoint being used to take a drop back are testable
 * without Redis or a request.
 */

const fling = (t: number, monsters: Record<string, number> = { C1: 10 }) => ({
  kind: "fling",
  t,
  x: -600,
  y: 100,
  r: 100,
  monsters,
});

const body = (overrides: Record<string, unknown> = {}) => ({
  tick: 900,
  flinglog: { v: 1, seed: 77, events: [fling(400)] },
  sources: ["1000239208"],
  ...overrides,
});

const accepted = (value: ReturnType<typeof parseCheckpoint>): CheckpointInput => {
  if ("refused" in value) throw new Error(`refused: ${value.refused}`);
  return value;
};

const session = { attackerid: 2503, attackid: 4242, startedat: 1_000_000 };

describe("parseCheckpoint", () => {
  test("reads a checkpoint", () => {
    expect(accepted(parseCheckpoint(body()))).toEqual({
      tick: 900,
      flinglog: { v: 1, seed: 77, events: [fling(400)] as never },
      sources: ["1000239208"],
    });
  });

  test("reads bombs, siege weapons, retreats and a champion", () => {
    const events = [
      { ...fling(400), champion: { t: 5, l: 5 } },
      { kind: "bomb", t: 500, x: 1, y: 2, id: "pb1" },
      { kind: "siege", t: 600, x: 1, y: 2, weapon: "jars" },
      { kind: "championRetreat", t: 650, c: 5 },
      { kind: "retreat", t: 700 },
    ];
    expect(accepted(parseCheckpoint(body({ flinglog: { v: 1, seed: 77, events } }))).flinglog.events).toHaveLength(5);
  });

  test("reads a champion's power level, and refuses one that is not whole (#202)", () => {
    const withPl = (pl: unknown) => ({
      flinglog: { v: 1, seed: 77, events: [{ ...fling(400), champion: { t: 1, l: 4, pl } }] },
    });
    expect(accepted(parseCheckpoint(body(withPl(3)))).flinglog.events[0]).toMatchObject({
      champion: { t: 1, l: 4, pl: 3 },
    });
    expect("refused" in parseCheckpoint(body(withPl(1.5)))).toBe(true);
    expect("refused" in parseCheckpoint(body(withPl("3")))).toBe(true);
  });

  test("reads a champion's Mode, and refuses one that is not a Mode (#220)", () => {
    const withMode = (s: unknown) => ({
      flinglog: { v: 1, seed: 77, events: [{ ...fling(400), champion: { t: 1, l: 4, s } }] },
    });
    for (const s of ["offensive", "hybrid", "defensive"]) {
      expect(accepted(parseCheckpoint(body(withMode(s)))).flinglog.events[0]).toMatchObject({
        champion: { t: 1, l: 4, s },
      });
    }
    // A log written before Modes carries none.
    expect(accepted(parseCheckpoint(body(withMode(undefined)))).flinglog.events[0]).toMatchObject({
      champion: { t: 1, l: 4 },
    });
    expect("refused" in parseCheckpoint(body(withMode("berserk")))).toBe(true);
    expect("refused" in parseCheckpoint(body(withMode(1)))).toBe(true);
    expect("refused" in parseCheckpoint(body(withMode(null)))).toBe(true);
  });

  test("an attack with nothing dropped has nothing to checkpoint (#79)", () => {
    expect(parseCheckpoint(body({ flinglog: { v: 1, seed: 77, events: [] } }))).toEqual({ refused: "empty" });
  });

  test("a clock behind the log's last event is raised to it", () => {
    expect(accepted(parseCheckpoint(body({ tick: 10 }))).tick).toBe(400);
  });

  test.each([
    ["a fractional tick", { tick: 1.5 }],
    ["a tick past the longest attack", { tick: MAX_CHECKPOINT_TICK + 1 }],
    ["no log", { flinglog: undefined }],
    ["a log of another version", { flinglog: { v: 2, seed: 77, events: [fling(1)] } }],
    ["a log with no seed", { flinglog: { v: 1, events: [fling(1)] } }],
    ["an unknown event", { flinglog: { v: 1, seed: 77, events: [{ kind: "nuke", t: 1 }] } }],
    ["a negative count", { flinglog: { v: 1, seed: 77, events: [fling(1, { C1: -5 })] } }],
    ["a bomb with no id", { flinglog: { v: 1, seed: 77, events: [{ kind: "bomb", t: 1, x: 0, y: 0 }] } }],
    ["a champion called back by no type (#222)", { flinglog: { v: 1, seed: 77, events: [{ kind: "championRetreat", t: 1 }] } }],
    ["a champion called back by a fractional type", { flinglog: { v: 1, seed: 77, events: [{ kind: "championRetreat", t: 1, c: 1.5 }] } }],
    // Only the server builds a raid's log (#226); a client's log never carries a raid wave.
    ["a raid wave", { flinglog: { v: 1, seed: 77, events: [{ kind: "raid", t: 1, x: 900, y: 0, r: 50, monsters: { C1: 5 } }] } }],
    ["no sources", { sources: undefined }],
    ["a source that is not a base id", { sources: ["drop table"] }],
  ])("refuses %s", (_, overrides) => {
    expect(parseCheckpoint(body(overrides))).toEqual({ refused: "malformed" });
  });
});

describe("checkpointExtends", () => {
  const stored = newCheckpoint(session, 9, accepted(parseCheckpoint(body())), 1_000_010);

  test("the first checkpoint of an attack is always taken", () => {
    expect(checkpointExtends(null, stored)).toBeNull();
  });

  test("a later clock and a longer log extend it", () => {
    const next = accepted(
      parseCheckpoint(body({ tick: 2000, flinglog: { v: 1, seed: 77, events: [fling(400), fling(1500)] } }))
    );
    expect(checkpointExtends(stored, next)).toBeNull();
  });

  test("a shorter log would take a drop back out of the record", () => {
    const next = accepted(parseCheckpoint(body({ tick: 2000, flinglog: { v: 1, seed: 77, events: [fling(1500)] } })));
    expect(checkpointExtends(stored, next)).toBe("rewound");
  });

  test("a changed event is refused", () => {
    const next = accepted(
      parseCheckpoint(body({ flinglog: { v: 1, seed: 77, events: [fling(400, { C1: 1 })] } }))
    );
    expect(checkpointExtends(stored, next)).toBe("rewound");
  });

  test("a clock that goes back is refused", () => {
    expect(checkpointExtends(stored, { ...stored, tick: 500 })).toBe("rewound");
  });

  test("another seed is another battle", () => {
    const next = accepted(parseCheckpoint(body({ flinglog: { v: 1, seed: 78, events: [fling(400)] } })));
    expect(checkpointExtends(stored, next)).toBe("reseeded");
  });
});

describe("stored checkpoints", () => {
  const checkpoint = newCheckpoint(session, 9, accepted(parseCheckpoint(body())), 1_000_010);

  test("round-trip", () => {
    expect(parseStoredCheckpoint(serialiseCheckpoint(checkpoint))).toEqual(checkpoint);
  });

  test("anything unreadable is no checkpoint", () => {
    expect(parseStoredCheckpoint(null)).toBeNull();
    expect(parseStoredCheckpoint("not json")).toBeNull();
    expect(parseStoredCheckpoint(JSON.stringify({ ...checkpoint, attackid: "x" }))).toBeNull();
  });

  test("keeps a copy of what the attack load recorded, for a finaliser that outlives the session (#163)", () => {
    const recorded = {
      ...session,
      entryHoused: { "1000239208": { C1: 200 } },
      defenderResources: { r1: 5, r2: 6, r3: 7, r4: 8.5 },
      attackerlevel: 12,
      // What the replay must fight with (#201).
      attackerAcademy: { C1: 3, C5: 1 },
      declareWar: true,
    };
    const kept = newCheckpoint(recorded, 9, accepted(parseCheckpoint(body())), 1_000_010);
    const read = parseStoredCheckpoint(serialiseCheckpoint(kept))!;

    expect(read).toEqual(kept);
    expect(checkpointSession(read)).toEqual(recorded);
  });

  test("a checkpoint of a session without that record rebuilds just the binding", () => {
    expect(checkpointSession(checkpoint)).toEqual(session);
  });

  test("expires with the attack session's window, not before", () => {
    expect(checkpointExpired(checkpoint, session.startedat + ATTACK_SESSION_WINDOW - 1)).toBe(false);
    expect(checkpointExpired(checkpoint, session.startedat + ATTACK_SESSION_WINDOW)).toBe(true);
  });

  test("a Declare War attack's checkpoint keeps the longer window", () => {
    const war = newCheckpoint({ ...session, declareWar: true }, 9, accepted(parseCheckpoint(body())), 1_000_010);
    expect(checkpointExpired(war, session.startedat + 9 * 60 + 50)).toBe(false);
    expect(checkpointExpired(war, session.startedat + attackWindowSeconds(true))).toBe(true);
    expect(checkpointExpired(checkpoint, session.startedat + 9 * 60 + 50)).toBe(true);
  });
});

describe("a Repeat attack's checkpoint (bug #77)", () => {
  const checkpoint = newCheckpoint(session, 9, accepted(parseCheckpoint(body())), 1_000_010);

  test("keeps the server's word that it fights on", () => {
    expect(parseStoredCheckpoint(serialiseCheckpoint({ ...checkpoint, fightOn: true }))?.fightOn).toBe(true);
  });

  test("a client's checkpoint, or one from before patch 9.4, has none", () => {
    expect(checkpoint.fightOn).toBeUndefined();
    expect(parseStoredCheckpoint(serialiseCheckpoint(checkpoint))).not.toHaveProperty("fightOn");
    expect(parseStoredCheckpoint(JSON.stringify({ ...checkpoint, fightOn: "yes" }))).not.toHaveProperty("fightOn");
  });
});

describe("the attacker's Monster Lab ranks (issue #352)", () => {
  const ranked = { attackerid: 2, attackid: 9, startedat: 1_000_000, attackerRanks: { C13: 3 } };

  test("a checkpoint copies them from the session, and gives them back", () => {
    const checkpoint = newCheckpoint(ranked, 9, accepted(parseCheckpoint(body())), 1_000_010);
    expect(checkpoint.attackerRanks).toEqual({ C13: 3 });
    expect(checkpointSession(checkpoint).attackerRanks).toEqual({ C13: 3 });
    expect(parseStoredCheckpoint(serialiseCheckpoint(checkpoint))?.attackerRanks).toEqual({ C13: 3 });
  });
});
