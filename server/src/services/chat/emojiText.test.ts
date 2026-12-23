import { describe, expect, test } from "bun:test";
import { EMOJI_CODES } from "../../config/ChatEmojiConfig.js";
import { makeWordFilter } from "./badWords.js";
import { compileWatchList, filterLine } from "./chatFilter.js";
import { codesAsUnicode, cutText, emojiSpans, fairLength } from "./emojiText.js";

const found = (text: string) => emojiSpans(text).map(({ start, end }) => text.slice(start, end));

describe("emojiSpans", () => {
  test("finds codes, joined emojis, skin tones, flags and keycaps whole", () => {
    const all = [":catangry:", "👩‍👩‍👧", "👍🏽", "🇲🇾", "1️⃣", "❤️"];
    expect(found(`a ${all.join(" b ")}`)).toEqual(all);
  });

  test("leaves unknown codes, numbers and marks as words", () => {
    expect(found("at 10:30:20 :nosuch: 5 # © ™ ®")).toEqual([]);
  });
});

describe("length", () => {
  test("an emoji or a code counts as two", () => {
    expect(fairLength("hi 👩‍👩‍👧:catlaughtears:")).toBe(7);
  });

  test("a cut never lands inside an emoji or code", () => {
    expect(cutText("ab:catangry:cd", 3, 200)).toBe("ab");
    expect(cutText("ab:catangry:cd", 5, 200)).toBe("ab:catangry:c");
    expect(cutText("ab:catangry:cd", 200, 8)).toBe("ab");
    expect(cutText("a👩‍👩‍👧b", 2)).toBe("a");
    expect(cutText("a𝕏b", 2)).toBe("a");
    expect(cutText("plain", 200)).toBe("plain");
  });

  test("a line holds a hundred emojis", () => {
    expect(cutText("👍".repeat(130), 200, 250)).toBe("👍".repeat(100));
  });
});

test("Telegram reads codes as ordinary emojis, and other colons as they are", () => {
  expect(codesAsUnicode("no :catangry: at 10:30:20 :nosuch:")).toBe("no 😾 at 10:30:20 :nosuch:");
});

describe("the word filter with emojis", () => {
  const filter = makeWordFilter({});

  test("never eats a code, even one holding listed words", () => {
    for (const code of EMOJI_CODES.keys()) expect(filter.clean(`x :${code}: y`)).toBe(`x :${code}: y`);
    expect(filter.isProfane("hi :catlaugh:")).toBe(false);
  });

  test("still masks a listed word beside a code, and an unknown code's word", () => {
    expect(filter.clean("shit:catlul:")).toBe("****:catlul:");
    expect(filter.clean(":catlul:shit")).toBe(":catlul:****");
    expect(filter.clean(":shit:")).toBe(":****:");
  });

  test("a word split by a code or an emoji is caught, the picture kept", () => {
    expect(filter.clean("oh sh:cathappy:it no")).toBe("oh **:cathappy:** no");
    expect(filter.clean("oh sh😂it no")).toBe("oh **😂** no");
    expect(filter.clean("s😂h:catlul:i👍🏽t")).toBe("*😂*:catlul:*👍🏽*");
    expect(filter.scan("sh:cathappy:it").hits.map((hit) => hit.word)).toEqual(["shit"]);
  });

  test("clean words around an emoji are left alone", () => {
    expect(filter.clean("nice😂one :catlul: gg")).toBe("nice😂one :catlul: gg");
  });

  test("plain text reads as before", () => {
    expect(filter.clean("shit happens")).toBe("**** happens");
  });
});

describe("watched words with emojis", () => {
  const list = compileWatchList([{ word: "telegram", kind: "always" }, { word: "cat", kind: "always" }, { word: "cathappy", kind: "always" }]);
  const read = (text: string) => filterLine(text, { isNew: true, staff: false }, list).words;

  test("found across an emoji, and never inside a code", () => {
    expect(read("on tele:cathappy:gram now")).toEqual(["telegram"]);
    expect(read("on tele😂gram now")).toEqual(["telegram"]);
    expect(read("hi :cathappy:")).toEqual([]);
  });
});
