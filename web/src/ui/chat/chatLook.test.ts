import { describe, expect, it } from "vitest";
import { chatLookFrom, decorOf, splitName } from "./chatLook";

describe("chatLookFrom", () => {
  it("is off in a player's build, whatever the address asks", () => {
    expect(chatLookFrom("?chatlook=a", false)).toBe("off");
    expect(chatLookFrom("?chatlook=b", false)).toBe("off");
    expect(chatLookFrom("", false)).toBe("off");
  });

  it("reads a, b or c in a dev build, else off", () => {
    expect(chatLookFrom("?chatlook=a", true)).toBe("a");
    expect(chatLookFrom("?chatlook=C", true)).toBe("c");
    expect(chatLookFrom("?chatlook=z", true)).toBe("off");
    expect(chatLookFrom("?skin=flash", true)).toBe("off");
  });
});

describe("splitName", () => {
  it("splits the server's [level] name", () => {
    expect(splitName("[38] yardtester")).toEqual({ level: 38, name: "yardtester" });
  });

  it("keeps a name without a level whole", () => {
    expect(splitName("yardtester")).toEqual({ level: null, name: "yardtester" });
    expect(splitName("[x] odd")).toEqual({ level: null, name: "[x] odd" });
  });
});

describe("decorOf", () => {
  it("gives a speaker outside the demo no title and no alliance", () => {
    expect(decorOf(123456)).toEqual({});
  });
});
