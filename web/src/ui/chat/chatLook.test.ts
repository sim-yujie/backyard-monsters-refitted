import { describe, expect, it } from "vitest";
import { chatLookFrom, decorOf, isRichLook, splitName, titleIn } from "./chatLook";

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

  it("reads round 2's calm looks d, e and f in a dev build only", () => {
    expect(chatLookFrom("?chatlook=d", true)).toBe("d");
    expect(chatLookFrom("?chatlook=e", true)).toBe("e");
    expect(chatLookFrom("?chatlook=f", true)).toBe("f");
    expect(chatLookFrom("?chatlook=e", false)).toBe("off");
  });
});

describe("titleIn", () => {
  it("puts the title in the line only for A, B, C and E; in the strip for all but F", () => {
    expect(titleIn("off")).toEqual({ line: false, strip: false });
    expect(titleIn("b")).toEqual({ line: true, strip: true });
    expect(titleIn("d")).toEqual({ line: false, strip: true });
    expect(titleIn("e")).toEqual({ line: true, strip: true });
    expect(titleIn("f")).toEqual({ line: false, strip: false });
    expect(isRichLook("e")).toBe(false);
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
