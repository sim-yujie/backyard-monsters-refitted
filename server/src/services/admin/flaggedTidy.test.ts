import { describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";

/**
 * The Flagged list tidied (owner, desk card flag-review1, 17 Dec 2026): siege
 * only entries and entries within 3 hours after a server start are tucked
 * away, retries on one yard minutes apart fold into one try, and the two
 * signals that used to reach only the server log (a hand-made yard save, loot
 * claimed over the limit) are entries the list reads.
 *
 * The last block runs the rules over the 344 live entries the lead's review
 * read on 17 Dec 2026 (`fixtures/flagReview20261217.json`, players renamed
 * player1..player143), with the release times the migration seeds.
 */

// `flagReports.ts` writes through `reportManager.ts`, which reaches the server's database.
mock.module("../base/reportManager.js", () => ({ logReport: mock(async () => {}) }));
mock.module("../../utils/logger.js", () => ({
  logger: { warn: mock(() => {}), error: mock(() => {}), info: mock(() => {}), debug: mock(() => {}) },
}));

const {
  AFTER_UPDATE_MS,
  RETRY_GAP_MS,
  SIEGE_ONLY_FIELDS,
  isAfterUpdate,
  readEntries,
  readEntry,
  tidyEntries,
  tidyOf,
} = await import("./flaggedPlayers.js");
const { cappedLootMessage, yardSaveMessage } = await import("../base/flagReports.js");

const SRC = new URL("../../", import.meta.url).pathname;
const T0 = Date.parse("2026-12-01T00:00:00.000Z");
const at = (minutes: number) => new Date(T0 + minutes * 60_000).toISOString();
const fight = (minutes: number, fields: string, tail = " [save 1200]", outcome = "rejected") => ({
  message: `Attack save on base 1200 ${outcome} (reject): disagrees with the replay on ${fields}${tail}`,
  timestamp: at(minutes),
});

describe("the two new signals as Flagged entries", () => {
  test("a hand-made yard save reads back as a refused yardSave on the player's own yard", () => {
    const message = yardSaveMessage("main", "1234", 9);
    expect(message).toBe("YARD SAVE REFUSED: a hand-made save of main base 1234 [save 9]");
    expect(readEntry({ message, timestamp: at(0) })).toMatchObject({
      kind: "yardSave",
      outcome: "refused",
      baseid: "1234",
      yardKey: "save:9",
    });
    expect(readEntry({ message: yardSaveMessage("outpost", "77"), timestamp: at(0) })).toMatchObject({
      kind: "yardSave",
      yardKey: "own:77",
    });
  });

  test("loot claimed over the limit names each resource asked over its credit", () => {
    const message = cappedLootMessage(
      "1234",
      { r1: 5000, r2: 10, r3: 0, r4: 20 },
      { r1: 3000, r2: 10, r3: 0, r4: 0 },
      "replay",
      9,
    );
    expect(message).toBe("ATTACK LOOT CAPPED: base 1234, claimed r1 5000 of 3000, r4 20 of 0 (replay) [save 9]");
    expect(readEntry({ message, timestamp: at(0) })).toMatchObject({
      kind: "loot",
      outcome: "refused",
      fields: ["r1", "r4"],
      baseid: "1234",
      yardKey: "save:9",
    });
  });

  test("a line logged for its basis alone (nothing asked over the credit) is no entry", () => {
    const same = { r1: 100, r2: 0, r3: 0, r4: 0 };
    expect(cappedLootMessage("1234", same, same, "no-roster", 9)).toBeNull();
  });

  test("a loot entry on a fight's yard minutes later folds into the fight's try (counted once)", () => {
    const loot = cappedLootMessage("1200", { r1: 9, r2: 0, r3: 0, r4: 0 }, { r1: 1, r2: 0, r3: 0, r4: 0 }, "replay", 1200)!;
    const { tries } = tidyEntries(readEntries([fight(0, "attackloot"), { message: loot, timestamp: at(1) }]), []);
    expect(tries).toHaveLength(1);
    expect(tries[0]!.entries.map((entry) => entry.kind)).toEqual(["loot", "fight"]);
  });

  test("a Flinger entry from the Wasteland reads as a fight on its yard (it used to read as 'other')", () => {
    expect(
      readEntry({
        message: "Attack save on base 301 rejected (reject): fling over Flinger room, 1920 of 1750 in fling 1 [wasteland]",
        timestamp: at(0),
      }),
    ).toMatchObject({ kind: "fight", fields: ["flingOverRoom"], yardKey: "wasteland:301" });
  });
});

describe("tidyEntries", () => {
  test("an entry that differs only on the siege is tucked away; the siege beside another field is not", () => {
    const { tries } = tidyEntries(
      readEntries([fight(0, "attackersiege", " [save 1]", "flagged"), fight(100, "attackersiege, attackloot", " [save 2]")]),
      [],
    );
    expect(tries.map((one) => one.quiet)).toEqual([null, "siege"]);
  });

  test("the siege-only rule follows the fights the server never refuses (saveBattle.ts LOG_ONLY_FIELDS)", () => {
    const text = readFileSync(`${SRC}services/base/combat/saveBattle.ts`, "utf8");
    const listed = /LOG_ONLY_FIELDS: ReadonlySet<string> = new Set\(\[([^\]]*)\]\)/.exec(text)![1]!;
    expect(listed.split(",").map((name) => name.trim().replaceAll('"', ""))).toEqual([...SIEGE_ONLY_FIELDS]);
  });

  test("within 3 hours after a server start is marked and tucked away; a tampered attack request never is", () => {
    const start = T0;
    expect(isAfterUpdate(at(0), [start])).toBe(true);
    expect(isAfterUpdate(at(179), [start])).toBe(true);
    expect(isAfterUpdate(at(180), [start])).toBe(false);
    expect(isAfterUpdate(at(-1), [start])).toBe(false);
    expect(isAfterUpdate(at(500), [start, T0 + 400 * 60_000])).toBe(true);
    expect(isAfterUpdate("", [start])).toBe(false);
    expect(AFTER_UPDATE_MS).toBe(3 * 60 * 60 * 1000);

    const { entries } = tidyEntries(
      readEntries([
        fight(10, "attackloot"),
        { message: yardSaveMessage("main", "5", 5), timestamp: at(20) },
        { message: "ATTACK VIOLATION: troops not owned", timestamp: at(30) },
        fight(300, "attackloot", " [save 7]"),
      ]),
      [start],
    );
    expect(entries.map((entry) => [entry.kind, entry.afterUpdate, entry.quiet])).toEqual([
      ["fight", false, null],
      ["attack", true, null],
      ["yardSave", true, "update"],
      ["fight", true, "update"],
    ]);
  });

  test("retries on one yard, each within 10 minutes of the one before, are one try; another yard is not", () => {
    // versatile on Descent yard 13, 25 Nov 2026: 08:31, 08:34, 08:38, 08:41, 08:49, then 09:06.
    const minutes = [0, 3, 7, 10, 18, 35];
    const raw = [
      ...minutes.map((m) => fight(m, "attackloot", " [descent]")),
      fight(1, "attackloot", " [save 99]"),
    ];
    const { entries, tries } = tidyEntries(readEntries(raw), []);
    expect(RETRY_GAP_MS).toBe(10 * 60 * 1000);
    expect(tries.map((one) => one.entries.length)).toEqual([1, 5, 1]);
    expect(tries[1]!.entries.map((entry) => entry.time)).toEqual([at(18), at(10), at(7), at(3), at(0)]);
    // Every entry comes back, newest try first, each with its try's number.
    expect(entries).toHaveLength(7);
    expect(entries.map((entry) => entry.try)).toEqual([0, 1, 1, 1, 1, 1, 2]);
  });

  test("a try is real when any entry in it is; its counts take each try once", () => {
    const start = T0;
    const { tries } = tidyEntries(
      readEntries([
        fight(175, "damage, attackloot"), // after the update
        fight(183, "damage, attackloot"), // a retry 8 minutes later, past the window: real
        fight(400, "attackersiege", " [save 3]", "flagged"),
      ]),
      [start],
    );
    expect(tries.map((one) => one.quiet)).toEqual(["siege", null]);
    const tidy = tidyOf(tries, 3);
    expect(tidy).toMatchObject({ real: 1, afterUpdate: 0, siegeOnly: 1, folded: 1, lastReal: at(183) });
    expect(tidy.realCounts.fight).toEqual({ refused: 1, flagged: 0 });
    expect(tidy.realFields).toEqual([
      { name: "attackloot", count: 1 },
      { name: "damage", count: 1 },
    ]);
  });
});

describe("the 344 live entries of 17 Dec 2026", () => {
  const fixture: Record<string, unknown[]> = JSON.parse(
    readFileSync(`${SRC}services/admin/fixtures/flagReview20261217.json`, "utf8"),
  );
  const migration = readFileSync(`${SRC}database/migrations/20270106_CreateServerStart.ts`, "utf8");
  const starts = [...migration.matchAll(/\('(\d{4}-\d\d-\d\dT[\d:]+Z)', 'v2\.0\.0-beta\.[\d.]+'\)/g)]
    .map((match) => Date.parse(match[1]!))
    .sort((one, other) => one - other);

  const players = Object.values(fixture).map((rows) => {
    const entries = readEntries(rows);
    const { tries } = tidyEntries(entries, starts);
    return { entries, tries, tidy: tidyOf(tries, entries.length) };
  });
  const sum = (pick: (p: (typeof players)[number]) => number) => players.reduce((total, p) => total + pick(p), 0);

  test("the migration seeds every release up to 11.10", () => {
    expect(starts).toHaveLength(83);
    expect(new Date(starts.at(-1)!).toISOString()).toBe("2026-12-17T09:48:01.000Z");
  });

  test("before: 143 players, 344 entries; after: 74 players with 132 real tries show by default", () => {
    expect(players).toHaveLength(143);
    expect(sum((p) => p.entries.length)).toBe(344);
    expect(players.filter((p) => p.tidy.real > 0)).toHaveLength(74);
    expect(sum((p) => p.tidy.real)).toBe(132);
    // Tucked away: 129 tries within 3 h after a release, 16 siege only; 67 retries folded.
    expect(sum((p) => p.tidy.afterUpdate)).toBe(129);
    expect(sum((p) => p.tidy.siegeOnly)).toBe(16);
    expect(sum((p) => p.tidy.folded)).toBe(67);
    // Nothing lost: every entry is in exactly one try.
    expect(sum((p) => p.tries.reduce((n, one) => n + one.entries.length, 0))).toBe(344);
  });

  test("since 27 Nov: the lead's 12 real refusals stand out, beside the 6 Flinger-bug entries of 16 Dec", () => {
    const recent = players.flatMap((p) => p.tries.filter((one) => one.quiet === null && one.time >= "2026-11-27"));
    const flinger = recent.filter((one) => one.entries.every((entry) => entry.fields.includes("flingOverRoom")));
    expect(recent).toHaveLength(18);
    expect(flinger).toHaveLength(6);
    // Every siege-only entry since 27 Nov (15 of them) is tucked away.
    const siege = players.flatMap((p) => p.tries.filter((one) => one.quiet === "siege" && one.time >= "2026-11-27"));
    expect(siege).toHaveLength(15);
  });

  test("the post-update burst of 18 Nov 13:10-16:10 UTC (release 7.9) is tucked away", () => {
    const burst = players.flatMap((p) =>
      p.tries.filter((one) => one.time >= "2026-11-18T13:18" && one.time < "2026-11-18T16:10"),
    );
    expect(burst.length).toBeGreaterThan(20);
    expect(burst.every((one) => one.quiet === "update")).toBe(true);
  });
});
