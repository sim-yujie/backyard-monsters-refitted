import { expect, test } from "bun:test";
import type { EntityManager } from "@mikro-orm/postgresql";
import { linkedEntrants, dominionPracticeBots, dominionStart, dominionView, registerDominion } from "./roster.js";
import { DAY } from "./rules.js";

const start = 1_893_456_000;

test("an exact UTC date enables local development, other environments require explicit enablement", () => {
  const env = { ENV: "local", DOMINION_START_UTC: "2030-01-01T00:00:00Z" };
  expect(dominionStart(env)).toBe(start);
  expect(dominionStart({ ...env, ENV: "production" })).toBeNull();
  expect(dominionStart({ ...env, NODE_ENV: "production" })).toBeNull();
  const release = { ...env, NODE_ENV: "production", ENV: "production", DOMINION_ENABLED: "on", DOMINION_PRACTICE_BOTS: "on" };
  expect(dominionStart(release)).toBe(start);
  expect(dominionPracticeBots(release)).toBe(false);
  expect(dominionStart({ ...release, DOMINION_START_UTC: "" })).toBeNull();
  for (const date of ["", "2030-02-30T00:00:00Z", "2030-01-01", "2030-01-01T00:00:00"]) {
    expect(dominionStart({ ...env, DOMINION_START_UTC: date })).toBeNull();
  }
});

test("practice seats require a local server and an explicit opt-in", () => {
  const env = { ENV: "local", DOMINION_PRACTICE_BOTS: "on" };
  expect(dominionPracticeBots(env)).toBe(true);
  expect(dominionPracticeBots({ ...env, DOMINION_PRACTICE_BOTS: undefined })).toBe(false);
  expect(dominionPracticeBots({ ...env, ENV: "production" })).toBe(false);
  expect(dominionPracticeBots({ ...env, NODE_ENV: "production" })).toBe(false);
});

test("disabled, stale or closed registration needs no database access", async () => {
  const em = {} as EntityManager;
  expect(await dominionView(em, 5, null, start)).toBeNull();
  expect(await dominionView(em, 5, start, start - 8 * DAY)).toBeNull();
  expect(await registerDominion(em, 5, null, start, start - 1)).toBeNull();
  expect(await registerDominion(em, 5, start, start + 1, start - 1)).toBeNull();
  expect(await registerDominion(em, 5, start, start, start)).toBeNull();
});

test("a live response discards unexpected private columns even on the last second", async () => {
  const em = { execute: async () => [{
    alias: "Iron Mantis", world: 2, you: true, username: "secret", userid: 5,
    pic_square: "url", alliance_id: 12, group_key: "private",
  }] } as unknown as EntityManager;
  const live = await dominionView(em, 5, start, start + 14 * DAY - 1);
  expect(live?.players).toStrictEqual([{ alias: "Iron Mantis", you: true }]);
});

test("confirmed and verified account links are transitive and never forwarded to the draw", () => {
  const draw = linkedEntrants([
    { entryId: 1, groupKey: "private", verifiedId: null },
    { entryId: 2, groupKey: "private", verifiedId: "linked" },
    { entryId: 3, groupKey: null, verifiedId: "linked" },
    { entryId: 4, groupKey: null, verifiedId: null },
    { entryId: 5, groupKey: "linked", verifiedId: null },
  ]);
  expect(draw.map(e => e.groupKey)).toEqual(["0", "0", "0", null, "1"]);
  expect(JSON.stringify(draw)).not.toMatch(/linked|private|verified/);
});
