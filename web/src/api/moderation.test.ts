// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { ApiError } from "./http";
import { DISCORD_URL } from "@/config";
import { appealPieces, banRefusal, banWords, localWhen, showRefusal, SUSPENDED_WORDS } from "./moderation";

describe("a ban's words", () => {
  it("says until when in the player's own time, and why", () => {
    const until = "2026-11-10T14:05:00.000Z";
    expect(banWords(until, "Swearing in chat")).toBe(
      `Your account is banned until ${localWhen(until)}. Reason: Swearing in chat`,
    );
    expect(banWords(null, " ")).toBe("Your account is banned for good.");
  });

  it("reads the sign-in refusal for a ban, and nothing else", () => {
    const banned = new ApiError("Your account is banned until 2026-11-10 14:05 UTC.", {
      status: 403,
      details: { data: { reason: "banned", until: "2026-11-10T14:05:00.000Z", banReason: "Swearing" } },
    });
    expect(banRefusal(banned)).toBe(banWords("2026-11-10T14:05:00.000Z", "Swearing"));
    expect(banRefusal(new ApiError("Wrong password", { status: 401 }))).toBeNull();
    expect(banRefusal(new Error("x"))).toBeNull();
  });
});

describe("a ban wave's suspension (patch 11.5)", () => {
  const suspended = new ApiError("This account is suspended.", {
    status: 403,
    details: { data: { reason: "banned", suspended: true, until: null, banReason: null } },
  });

  it("says only that the account is suspended, and how to appeal on Discord", () => {
    expect(banRefusal(suspended)).toBe(SUSPENDED_WORDS);
    expect(SUSPENDED_WORDS).toMatch(/^This account is suspended\./);
    expect(SUSPENDED_WORDS).toContain(DISCORD_URL);
    expect(SUSPENDED_WORDS).not.toMatch(/bot|script|automat|banned/i);
  });

  it("the Discord address shows as a link that opens apart from the game", () => {
    expect(appealPieces(SUSPENDED_WORDS)).toEqual([
      { text: "This account is suspended. To appeal, write to the game team on Discord: " },
      { text: DISCORD_URL, href: DISCORD_URL },
    ]);
    expect(appealPieces("Wrong password")).toEqual([{ text: "Wrong password" }]);
    const line = document.createElement("p");
    showRefusal(line, SUSPENDED_WORDS);
    const link = line.querySelector("a")!;
    expect(link.getAttribute("href")).toBe(DISCORD_URL);
    expect(link.target).toBe("_blank");
    expect(link.rel).toContain("noopener");
    expect(line.textContent).toBe(SUSPENDED_WORDS);
  });
});
