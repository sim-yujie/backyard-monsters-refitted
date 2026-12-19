import { afterEach, describe, expect, test } from "bun:test";
import type { EntityManager } from "@mikro-orm/postgresql";

import {
  NO_FUND,
  SETTING_KEY,
  applyServerFundChange,
  fundMonth,
  loadServerFund,
  parseServerFundChange,
  readServerFund,
  resetServerFundCache,
  saveServerFund,
  serverFundView,
} from "./serverFund.js";

/**
 * The server fund (owner, 15 Dec 2026): two numbers the owner types, the
 * donations kept with the Philippine month they were typed for, so the card
 * shows $0 from the 1st (Manila time) until the owner types again.
 */

/** A stand-in database holding one `game_setting` table, as a restart keeps it. */
const fakeDb = () => {
  const rows = new Map<string, { value: unknown; updated_at: Date; updated_by: number }>();
  let reads = 0;
  const em = {
    execute: async (sql: string, params: unknown[] = []) => {
      if (/^\s*INSERT/i.test(sql)) {
        const [key, value, by] = params as [string, string, number];
        rows.set(key, { value: JSON.parse(value), updated_at: new Date(), updated_by: by });
        return [];
      }
      reads++;
      const row = rows.get(params[0] as string);
      return row ? [row] : [];
    },
  } as unknown as EntityManager;
  return { em, rows, reads: () => reads };
};

afterEach(() => resetServerFundCache());

describe("fundMonth: the month turns at midnight on the 1st, Philippine time", () => {
  test("15:59 UTC on 30 Nov is still November in Manila; 16:00 UTC is 1 Dec", () => {
    expect(fundMonth(Date.parse("2026-11-30T15:59:59Z"))).toBe("2026-11");
    expect(fundMonth(Date.parse("2026-11-30T16:00:00Z"))).toBe("2026-12");
  });

  test("the year turns with it", () => {
    expect(fundMonth(Date.parse("2026-12-31T15:59:59Z"))).toBe("2026-12");
    expect(fundMonth(Date.parse("2026-12-31T16:00:00Z"))).toBe("2027-01");
  });
});

describe("serverFundView: what the game shows", () => {
  const DEC = Date.parse("2026-12-15T04:00:00Z");

  test("no goal set: no card", () => {
    expect(serverFundView(NO_FUND, DEC)).toBeNull();
    expect(serverFundView({ goal: 0, donated: 18, month: "2026-12" }, DEC)).toBeNull();
  });

  test("this month's donations against the goal", () => {
    expect(serverFundView({ goal: 30, donated: 18, month: "2026-12" }, DEC)).toEqual({ goal: 30, donated: 18, month: "2026-12" });
  });

  test("on the 1st (Manila) the donations read $0 until the owner types again; the goal carries over", () => {
    const stored = applyServerFundChange({ goal: 30, donated: 42 }, Date.parse("2026-12-31T15:00:00Z"));
    expect(stored.month).toBe("2026-12");
    expect(serverFundView(stored, Date.parse("2026-12-31T15:59:00Z"))).toEqual({ goal: 30, donated: 42, month: "2026-12" });
    expect(serverFundView(stored, Date.parse("2026-12-31T16:00:00Z"))).toEqual({ goal: 30, donated: 0, month: "2027-01" });
  });
});

describe("parseServerFundChange: what the dashboard sends", () => {
  test("numbers or typed strings, rounded to cents", () => {
    expect(parseServerFundChange({ goal: "30", donated: 18.256 })).toEqual({ ok: true, value: { goal: 30, donated: 18.26 } });
    expect(parseServerFundChange({ goal: 0, donated: 0 })).toEqual({ ok: true, value: { goal: 0, donated: 0 } });
  });

  test("refuses missing, negative, huge or non-numbers", () => {
    expect(parseServerFundChange({ donated: 5 }).ok).toBe(false);
    expect(parseServerFundChange({ goal: 30 }).ok).toBe(false);
    expect(parseServerFundChange({ goal: -1, donated: 5 }).ok).toBe(false);
    expect(parseServerFundChange({ goal: 30, donated: "lots" }).ok).toBe(false);
    expect(parseServerFundChange({ goal: 1e9, donated: 5 }).ok).toBe(false);
    expect(parseServerFundChange(null).ok).toBe(false);
  });
});

describe("readServerFund: a broken row hides the card, never breaks the board", () => {
  test("anything malformed reads as no fund", () => {
    for (const raw of [null, "x", 3, [], { goal: "abc" }]) expect(readServerFund(raw).goal).toBe(0);
  });

  test("donations without a month read as none", () => {
    expect(readServerFund({ goal: 30, donated: 10 })).toEqual({ goal: 30, donated: 0, month: null });
  });
});

describe("the row in bym.game_setting", () => {
  test("saved, then read by a fresh server: the same figures under server_fund", async () => {
    const db = fakeDb();
    const at = Date.parse("2026-12-15T04:00:00Z");
    await saveServerFund(db.em, applyServerFundChange({ goal: 30, donated: 18 }, at), 2, at);
    expect(db.rows.get(SETTING_KEY)?.value).toEqual({ goal: 30, donated: 18, month: "2026-12" });
    resetServerFundCache();
    const read = await loadServerFund(db.em, { now: at });
    expect(read.value).toEqual({ goal: 30, donated: 18, month: "2026-12" });
    expect(read.updatedBy).toBe(2);
  });

  test("no row: no fund", async () => {
    expect((await loadServerFund(fakeDb().em)).value).toEqual(NO_FUND);
  });

  test("the game's reads reuse one read for a minute; the dashboard's are fresh", async () => {
    const db = fakeDb();
    await loadServerFund(db.em, { now: 1_000 });
    await loadServerFund(db.em, { now: 30_000 });
    expect(db.reads()).toBe(1);
    await loadServerFund(db.em, { now: 62_000 });
    expect(db.reads()).toBe(2);
    await loadServerFund(db.em, { now: 62_001, fresh: true });
    expect(db.reads()).toBe(3);
  });

  test("a failed read keeps the last figures", async () => {
    const db = fakeDb();
    const at = Date.parse("2026-12-15T04:00:00Z");
    await saveServerFund(db.em, applyServerFundChange({ goal: 30, donated: 18 }, at), 2, at);
    const broken = { execute: async () => Promise.reject(new Error("down")) } as unknown as EntityManager;
    expect((await loadServerFund(broken, { fresh: true })).value.donated).toBe(18);
    resetServerFundCache();
    expect((await loadServerFund(broken)).value).toEqual(NO_FUND);
  });
});
