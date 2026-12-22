import { describe, expect, test } from "bun:test";
import { architectUserId } from "./StaffTitleConfig.js";

describe("ARCHITECT_USER_ID", () => {
  test("one whole number above 0, or nobody", () => {
    expect(architectUserId({ ARCHITECT_USER_ID: " 42 " })).toBe(42);
    for (const raw of [undefined, "", "0", "-1", "1.5", "1,2", "abc"]) expect(architectUserId({ ARCHITECT_USER_ID: raw })).toBeNull();
  });
});
