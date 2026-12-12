import { describe, expect, it } from "vitest";
import { CHECK_FIRST_TEXT, isCheckFirstRefusal } from "./botCheck";
import { ApiError } from "./http";

/** A real action refused while the picture check waits (owner, 12 Dec 2026). */

describe("isCheckFirstRefusal", () => {
  it("is the server's 409 with reason checkFirst, and nothing else", () => {
    const refusal = new ApiError(CHECK_FIRST_TEXT, { status: 409, details: { status: 409, data: { reason: "checkFirst" } } as never });
    expect(isCheckFirstRefusal(refusal)).toBe(true);
    expect(isCheckFirstRefusal(new ApiError("Busy", { status: 409, details: { status: 409, data: { reason: "busy" } } as never }))).toBe(false);
    expect(isCheckFirstRefusal(new ApiError("x", { status: 409 }))).toBe(false);
    expect(isCheckFirstRefusal(new Error("checkFirst"))).toBe(false);
  });

  it("does not send the player to the sign-in screen", () => {
    const refusal = new ApiError(CHECK_FIRST_TEXT, { status: 409, details: { status: 409, data: { reason: "checkFirst" } } as never });
    expect(refusal.isAuthFailure).toBe(false);
  });
});
