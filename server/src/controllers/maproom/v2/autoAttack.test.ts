import { describe, expect, test } from "bun:test";
import { RunAutoAttackSchema } from "./autoAttack.js";

/**
 * `POST /worldmapv2/autoattack`'s body (patch 10.1): the web posts a form, so
 * the plan the window showed comes as text, and an older page sends none.
 */
describe("RunAutoAttackSchema", () => {
  test("the plan's recordedAt and fee, as the form sends them", () => {
    expect(RunAutoAttackSchema.parse({ baseid: "22913802236210", recordedAt: "1794211896", fee: "1500000" })).toEqual({
      baseid: "22913802236210",
      recordedAt: 1794211896,
      fee: 1500000,
    });
  });

  test("an older page sends neither: nothing to compare", () => {
    expect(RunAutoAttackSchema.parse({ baseid: "22913802236210", moves: "k" })).toEqual({ baseid: "22913802236210", moves: "k" });
  });

  test("anything but a number is refused", () => {
    expect(RunAutoAttackSchema.safeParse({ baseid: "22913802236210", recordedAt: "soon" }).success).toBe(false);
    expect(RunAutoAttackSchema.safeParse({ baseid: "22913802236210", fee: "-1" }).success).toBe(false);
  });
});
