import { describe, expect, test } from "bun:test";
import { architectUserId, givenTitleIdsOf } from "./StaffTitleConfig.js";

describe("ARCHITECT_USER_ID", () => {
  test("one whole number above 0, or nobody", () => {
    expect(architectUserId({ ARCHITECT_USER_ID: " 42 " })).toBe(42);
    for (const raw of [undefined, "", "0", "-1", "1.5", "1,2", "abc"]) expect(architectUserId({ ARCHITECT_USER_ID: raw })).toBeNull();
  });
});

describe("GIVEN_TITLES", () => {
  test("title:account pairs, bad ones skipped, nobody without it", () => {
    const env = { GIVEN_TITLES: " winters-wrath:7 , other:8,winters-wrath:9,winters-wrath:,:7,winters-wrath:7.5" };
    expect([...givenTitleIdsOf(7, env)]).toEqual(["winters-wrath"]);
    expect([...givenTitleIdsOf(8, env)]).toEqual(["other"]);
    expect(givenTitleIdsOf(75, env).size).toBe(0);
    expect(givenTitleIdsOf(7, {}).size).toBe(0);
  });
});
