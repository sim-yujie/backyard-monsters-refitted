import { afterEach, describe, expect, it } from "vitest";
import { authGeneration, setAuthToken } from "@/api/http";
import { setSignInNotice, takeSignInNotice } from "./signInNotice";

/** Words for the sign-in screen: once, or for as long as a condition holds. */

describe("the sign-in screen's notice", () => {
  afterEach(() => {
    setAuthToken(null);
    while (takeSignInNotice() !== null) {
      // drain
    }
  });

  it("a plain notice (a ban) is taken once", () => {
    setSignInNotice("Banned until Friday.");
    expect(takeSignInNotice()).toBe("Banned until Friday.");
    expect(takeSignInNotice()).toBeNull();
  });

  it("a lost sign-in's words stay for a second sign-in screen, and go with the next sign-in", () => {
    setAuthToken("old");
    setAuthToken(null);
    const generation = authGeneration();
    setSignInNotice("You were signed out.", { while: () => authGeneration() === generation });
    expect(takeSignInNotice()).toBe("You were signed out.");
    // A late refusal opens the sign-in screen again: still said.
    expect(takeSignInNotice()).toBe("You were signed out.");
    // Signed in again, later signed out by hand: not said any more.
    setAuthToken("new");
    setAuthToken(null);
    expect(takeSignInNotice()).toBeNull();
  });
});
