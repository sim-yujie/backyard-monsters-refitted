import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { Context } from "koa";

/**
 * The battle-rules stamp (owner's fix 1, Desk 8, 23 Nov 2026): an attack
 * start from a page whose rules are not the server's is refused before
 * anything is spent, a start with matching or compatible rules goes on, and a
 * save is called an old page's from the session's rules, never the save's.
 */

const info = mock((..._args: unknown[]) => {});
mock.module("../../../utils/logger.js", () => ({
  logger: { info, warn: mock(() => {}), error: mock(() => {}), debug: mock(() => {}) },
}));

const { knowsBrukkargPowers, requirePageRules, pageMayAttack, stampPlays, stampOf, startedOnOldPage, stampForLog, RULES_FIELD } = await import(
  "./rulesStamp.js"
);
const { RULES_VERSION } = await import("../../defences/rulesVersion.js");
const { COMPATIBLE_RULES_VERSIONS, fomorPickedAlone } = await import("../../../game-rules/combat/rulesCompat.js");
const { newAttackSession, parseAttackSession, serialiseAttackSession } = await import("../attackSession.js");

const ctx = { ip: "127.0.0.1" } as unknown as Context;
const user = { userid: 2503, username: "yardtester" };
const OLD = "0ba3fde8701104af";
const KEPT = "3cb9cc66416d5eda";

const refusalOf = (stamp: unknown): { reason?: string; status?: number; message?: string } | null => {
  try {
    requirePageRules(ctx, user, stamp, "base/load:attack");
    return null;
  } catch (err) {
    const e = err as { data?: { reason?: string }; status?: number; message?: string };
    return { reason: e.data?.reason, status: e.status, message: e.message };
  }
};

beforeEach(() => info.mockClear());

describe("an attack start", () => {
  test("goes on with this server's rules", () => {
    expect(refusalOf(RULES_VERSION)).toBeNull();
    expect(info).not.toHaveBeenCalled();
  });

  test("is refused with New version on older rules, logged as an old page", () => {
    expect(refusalOf(OLD)).toEqual({ reason: "newVersion", status: 409, message: "New version — reload the page." });
    expect(info.mock.calls[0]![1]).toMatchObject({
      event: "attack-start-old-page",
      route: "base/load:attack",
      sent: OLD,
      ours: RULES_VERSION,
      username: "yardtester",
    });
  });

  test("is refused without a stamp: a page from before the fix sends none", () => {
    for (const stamp of [undefined, null, "", 0, {}, ["x"]]) {
      expect(refusalOf(stamp)?.reason).toBe("newVersion");
    }
    expect(info.mock.calls[0]![1]).toMatchObject({ sent: null });
  });

  test("goes on with rules listed as compatible, and only those", () => {
    expect(stampPlays(KEPT, RULES_VERSION, [KEPT])).toBe(true);
    expect(stampPlays(OLD, RULES_VERSION, [KEPT])).toBe(false);
    expect(stampPlays(RULES_VERSION, RULES_VERSION, [])).toBe(true);
    expect(stampPlays(undefined, RULES_VERSION, [KEPT])).toBe(false);
  });

  test("reads the stamp from the request body's `rules`", () => {
    expect(RULES_FIELD).toBe("rules");
    expect(stampOf({ rules: OLD, baseid: "1" })).toBe(OLD);
    expect(stampOf({ baseid: "1" })).toBeUndefined();
    expect(stampOf(undefined)).toBeUndefined();
    expect(stampForLog("a".repeat(100))).toHaveLength(32);
  });
});

describe("a beta 10, patch 10.1 or patch 10.2 page after Korath's Breath of Fire pace and the wall rule came together", () => {
  const BETA10 = "340b93ee964833b5";
  const PATCH_10_1 = "b084806ece6e0414";
  const PATCH_10_2 = "15009a6a1f6fa5ab";
  // The next release's before the footprint-cells fix (owner, 9 Dec 2026).
  const BEFORE_FOOTPRINT_CELLS = "856092291f2922f3";
  // The next release's with the footprint-cells fix, before the Frostmaw event was merged in.
  const BEFORE_FROSTMAW = "dfe1f6888b18c567";
  // The same after the pathing flood's speed-up (no route moved), still before the Frostmaw merge.
  const BEFORE_FROSTMAW_FAST_FLOOD = "cdae5a3832b6b6e9";
  // The Frostmaw merge's, before the Wasteland's frost bunkers (12 Dec 2026).
  const BEFORE_FROST_BUNKERS = "6c06b68b18898d29";
  // Patch 11.3's as it went live (the frost bunkers), before Fomor's real Aerial
  // Defense first (patch 11.4) and beta 12's Brimstone runes.
  const PATCH_11_3 = "3786c1502abf5f77";
  // Patch 11.4's as it went live, before it was merged back into beta 12.
  const PATCH_11_4 = "e44cabcd987c9e9c";
  // Beta 12's (Brimstone runes) before main's 11.4 was merged back (and before Gobbard, IC9).
  const BEFORE_11_4_MERGE = "3337ce6a175ddb8c";
  // Gobbard's (IC9, the Cinder Pit), before his range was cut to 240 (owner, 13 Dec 2026).
  const GOBBARD_280 = "e402ea236443c957";
  // Gobbard's with the 240 range, before main's 11.4 came in.
  const GOBBARD_240 = "860507092423084b";
  // Beta 12's after main's 11.4 was merged back, before the Cinder Pit and Gobbard.
  const BEFORE_PIT_MERGE = "70195a43d1495a5f";
  // Beta 12's with the Pit and 11.4 together, before the owner raised the version for
  // Inferno monsters at their Inferno Academy level (14 Dec 2026, "Hide safe replay").
  const BEFORE_HATCH_LEVELS = "0f5a118e38298d87";

  test.each([BETA10, PATCH_10_1, PATCH_10_2, BEFORE_FOOTPRINT_CELLS, BEFORE_FROSTMAW, BEFORE_FROSTMAW_FAST_FLOOD, BEFORE_FROST_BUNKERS, PATCH_11_3, PATCH_11_4, BEFORE_11_4_MERGE, GOBBARD_280, GOBBARD_240, BEFORE_PIT_MERGE, BEFORE_HATCH_LEVELS])("%s is refused at its next attack start with New version, never as an edited game", (old) => {
    expect(RULES_VERSION).not.toBe(old);
    expect(refusalOf(old)).toEqual({ reason: "newVersion", status: 409, message: "New version — reload the page." });
    expect(info.mock.calls[0]![1]).toMatchObject({ event: "attack-start-old-page", sent: old });
  });

  test.each([BETA10, PATCH_10_1, PATCH_10_2, BEFORE_FOOTPRINT_CELLS, BEFORE_FROSTMAW, BEFORE_FROSTMAW_FAST_FLOOD, BEFORE_FROST_BUNKERS, PATCH_11_3, PATCH_11_4, BEFORE_11_4_MERGE, GOBBARD_280, GOBBARD_240, BEFORE_PIT_MERGE, BEFORE_HATCH_LEVELS])("%s battles no longer play: its sessions are an old page's", (old) => {
    expect(stampPlays(old)).toBe(false);
    expect(startedOnOldPage(old)).toBe(true);
    expect(pageMayAttack(old)).toBe(false);
    expect(pageMayAttack(RULES_VERSION)).toBe(true);
  });

  test("a version both compatible and to reload from is refused only at the start", () => {
    expect(pageMayAttack(KEPT, RULES_VERSION, [KEPT], [KEPT])).toBe(false);
    expect(pageMayAttack(KEPT, RULES_VERSION, [KEPT], [])).toBe(true);
    expect(pageMayAttack(RULES_VERSION, RULES_VERSION, [], [RULES_VERSION])).toBe(true);
    expect(stampPlays(KEPT, RULES_VERSION, [KEPT])).toBe(true);
  });

  test("the Goo Jam (beta 13): 12.6's battles still play and its page reloads before an attack since patch 13.3", () => {
    const BETA_12_6 = "9a8915907a969c6d";
    expect(RULES_VERSION).not.toBe(BETA_12_6);
    expect(stampPlays(BETA_12_6)).toBe(true);
    expect(startedOnOldPage(BETA_12_6)).toBe(false);
    expect(pageMayAttack(BETA_12_6)).toBe(false);
  });

  test("Brukkarg War's powers (beta 13): the older pages reload before any attack since patch 13.3", () => {
    const ctx = { ip: "127.0.0.1" } as never;
    const user = { userid: 1, username: "raider" };
    for (const old of ["6911a2cd02932ea0", "9a8915907a969c6d"]) {
      expect(stampPlays(old)).toBe(true);
      expect(startedOnOldPage(old)).toBe(false);
      expect(pageMayAttack(old)).toBe(false);
      for (const other of ["906", "1234", undefined]) expect(() => requirePageRules(ctx, user, old, "base/load", other)).toThrow();
      expect(() => requirePageRules(ctx, user, old, "base/load", "903")).toThrow();
    }
    // The page before the bonus yards would fight them without his powers.
    for (const bonus of ["916", "917", "918"]) {
      expect(() => requirePageRules(ctx, user, "74a85d5971b25e41", "base/load", bonus)).toThrow();
      expect(() => requirePageRules(ctx, user, RULES_VERSION, "base/load", bonus)).not.toThrow();
    }
    expect(() => requirePageRules(ctx, user, RULES_VERSION, "base/load", "903")).not.toThrow();
  });

  test("beta 14's Compounds move no battle: a page on 13.3 to 13.12 still attacks, Brukkarg War's yards too", () => {
    const LIVE = "a5846452f7f1bcf1";
    expect(RULES_VERSION).not.toBe(LIVE);
    expect(pageMayAttack(LIVE)).toBe(true);
    expect(knowsBrukkargPowers(LIVE)).toBe(true);
  });

  test("a Defensive Fomor stays with his group (patch 13.3): beta 13's battles still play, its page reloads before an attack", () => {
    const BETA_13 = "263b5454c9a18c59";
    expect(RULES_VERSION).not.toBe(BETA_13);
    expect(stampPlays(BETA_13)).toBe(true);
    expect(startedOnOldPage(BETA_13)).toBe(false);
    expect(pageMayAttack(BETA_13)).toBe(false);
    // An attack one started on Brukkarg War's yards keeps his powers.
    expect(knowsBrukkargPowers(BETA_13)).toBe(true);
    // Every compatible version from before he stayed with his group reloads.
    for (const old of COMPATIBLE_RULES_VERSIONS) expect(pageMayAttack(old)).toBe(!fomorPickedAlone(old));
  });

  test("bug #103 (a hurt defender keeps its health at home): 12.4's battles still play, its page reloads before an attack", () => {
    const PATCH_12_4 = "360e219400be7aa3";
    expect(RULES_VERSION).not.toBe(PATCH_12_4);
    expect(stampPlays(PATCH_12_4)).toBe(true);
    expect(startedOnOldPage(PATCH_12_4)).toBe(false);
    expect(pageMayAttack(PATCH_12_4)).toBe(false);
  });

  test("patch 12.4 (Krampus's crystals + the raid timer): 12.3's battles still play, its page reloads before an attack", () => {
    const PATCH_12_3 = "9f05c4c5b956e6fd";
    expect(RULES_VERSION).not.toBe(PATCH_12_3);
    expect(stampPlays(PATCH_12_3)).toBe(true);
    expect(startedOnOldPage(PATCH_12_3)).toBe(false);
    expect(pageMayAttack(PATCH_12_3)).toBe(false);
    // Never live: Krampus's crystals alone, the raid timer alone.
    for (const never of ["8d67dcd4da17c6e6", "3700061713e4ef94"]) {
      expect(RULES_VERSION).not.toBe(never);
      expect(stampPlays(never)).toBe(false);
    }
  });
});

describe("a save's attack, started on an old page", () => {
  test("is one whose session holds no rules (minted before the fix) or older ones", () => {
    expect(startedOnOldPage(undefined)).toBe(true);
    expect(startedOnOldPage(OLD)).toBe(true);
    expect(startedOnOldPage(RULES_VERSION)).toBe(false);
    expect(startedOnOldPage(KEPT, RULES_VERSION, [KEPT])).toBe(false);
  });

  test("every session minted now holds this server's rules, and keeps them through Redis", () => {
    const session = newAttackSession(2503, 42);
    expect(session.rules).toBe(RULES_VERSION);
    const stored = serialiseAttackSession(session);
    expect(stored.startsWith("{")).toBe(true);
    expect(parseAttackSession(stored)?.rules).toBe(RULES_VERSION);
    expect(startedOnOldPage(parseAttackSession(stored)?.rules)).toBe(false);
  });

  test("a session stored before the fix reads back with no rules: an old page's", () => {
    expect(parseAttackSession("2503:42:1700000000")?.rules).toBeUndefined();
    expect(parseAttackSession(JSON.stringify({ attackerid: 2503, attackid: 42, startedat: 1 }))?.rules).toBeUndefined();
    expect(parseAttackSession(JSON.stringify({ attackerid: 2503, attackid: 42, startedat: 1, rules: "nope" }))?.rules).toBeUndefined();
  });
});

const { requirePageStats, statsStampOf, STATS_FIELD } = await import("./rulesStamp.js");
const { ATTACK_STATS_VERSION } = await import("../../../game-data/stats/attackStatsVersion.js");

describe("the attack-stats stamp (beta 10)", () => {
  const statsRefusal = (stamp: unknown): string | null => {
    try {
      requirePageStats(ctx, user, stamp, "base/load:attack");
      return null;
    } catch (err) {
      return (err as { data?: { reason?: string } }).data?.reason ?? String(err);
    }
  };

  test("goes on with this server's table", () => {
    expect(statsRefusal(ATTACK_STATS_VERSION)).toBeNull();
  });

  test("goes on without one: a page from before the stamp is left to validateAttack", () => {
    for (const stamp of [undefined, null, ""]) expect(statsRefusal(stamp)).toBeNull();
    expect(info).not.toHaveBeenCalled();
  });

  test("refuses another release's table with New version, logged as an old page", () => {
    expect(statsRefusal("6164e7d8578cac11")).toBe("newVersion");
    expect(info.mock.calls[0]![1]).toMatchObject({
      event: "attack-start-old-page",
      reason: "stats-stamp",
      sent: "6164e7d8578cac11",
      ours: ATTACK_STATS_VERSION,
    });
    expect(statsRefusal(42)).toBe("newVersion");
  });

  test("travels as `stats`", () => {
    expect(STATS_FIELD).toBe("stats");
    expect(statsStampOf({ stats: "abc" })).toBe("abc");
    expect(statsStampOf(null)).toBeUndefined();
  });
});
