import { describe, expect, it } from "vitest";
import { lastLine } from "./messageText";

describe("the list's last line", () => {
  const row = { last: "text", lastType: "message", mine: false };

  it("is the message's own words, with You before the player's", () => {
    expect(lastLine(row)).toBe("text");
    expect(lastLine({ ...row, mine: true })).toBe("You: text");
  });

  it("says a request waits only while it does, and names the alliance", () => {
    expect(lastLine({ ...row, lastType: "trucerequest", waiting: true })).toBe("Truce request: waiting for you");
    expect(lastLine({ ...row, lastType: "trucerequest", waiting: true, mine: true })).toBe("You: Truce request, no answer yet");
    expect(lastLine({ ...row, lastType: "trucerequest", waiting: false })).toBe("Truce request");
    expect(lastLine({ ...row, lastType: "allianceinvite", waiting: true, alliance: "Iron Fang Horde" })).toBe("Alliance invite: Iron Fang Horde");
  });
});
