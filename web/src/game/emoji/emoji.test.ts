// @vitest-environment jsdom
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { cutLine, cutPreview, lineLength, loadEmojiNodes, LINE_LENGTH, LINE_STORED, withEmojis } from "./emojiText";
import { codeUrl, nodesOf, unicodeUrl } from "./emojiNodes";
import { codesToEmojis, findEmojis, STANDARD } from "./emojiData";
import { NEOCAT } from "./neocat";
import { PEPE } from "./pepe";

const at = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
const drawn = (text: string, pepe = false): string =>
  nodesOf(text, pepe)
    .map((node) => (node instanceof HTMLImageElement ? `<${node.alt}>` : node.textContent))
    .join("");

describe("the emoji lists", () => {
  it("names the same cats on the server, in the picker and on disk", () => {
    const server = readFileSync(at("../../../../server/src/config/ChatEmojiConfig.ts"), "utf8");
    const block = server.slice(server.indexOf("NEOCAT_CODES"), server.indexOf("};", server.indexOf("NEOCAT_CODES")));
    const served = [...block.matchAll(/^ {2}(\w+):/gm)].map((match) => match[1]!).sort();
    const files = readdirSync(at("../../../public/emoji/neocat"))
      .filter((name) => name.endsWith(".webp"))
      .map((name) => name.slice(0, -5))
      .sort();
    expect(Object.keys(NEOCAT.codes).sort()).toEqual(served);
    expect(files).toEqual(served);
  });

  it("keeps both licences beside the pictures, and no Pepe until the owner adds it", () => {
    expect(readFileSync(at("../../../public/emoji/neocat/LICENSE"), "utf8")).toMatch(/NonCommercial-ShareAlike/i);
    expect(existsSync(at("../../../public/emoji/twemoji/LICENSE"))).toBe(true);
    expect(Object.keys(PEPE.codes)).toEqual([]);
    expect(existsSync(at("../../../public/emoji/pepe"))).toBe(false);
  });

  it("has a picture for every ordinary emoji it offers", () => {
    const missing = STANDARD.flatMap((group) => group.emojis)
      .map((emoji) => unicodeUrl(emoji.insert))
      .filter((url) => url.includes("/twemoji/"))
      .filter((url) => !existsSync(at(`../../../public${url.replace(/^.*?\/emoji\//, "/emoji/").replace(/\?.*$/, "")}`)));
    expect(missing).toEqual([]);
  });
});

describe("drawing", () => {
  it("draws emojis and cats as pictures and leaves everything else as text", () => {
    expect(drawn("gg 😀 at 10:30 :catangry: :nosuch: ©")).toBe("gg <😀> at 10:30 <:catangry:> :nosuch: ©");
    expect(drawn("👨‍👩‍👧👍🏽1️⃣")).toBe("<👨‍👩‍👧><👍🏽><1️⃣>");
  });

  it("never turns a message into HTML", () => {
    const nodes = nodesOf('<img src=x onerror=alert(1)> :catangry:" onload="x', false);
    const box = document.createElement("p");
    box.append(...nodes);
    expect(box.querySelectorAll("img")).toHaveLength(1);
    expect(box.querySelector("img")!.hasAttribute("onload")).toBe(false);
    expect(box.textContent).toContain("<img src=x onerror=alert(1)>");
  });

  it("asks for pictures from the game itself, and only near the screen", () => {
    const [image] = nodesOf("😀", false) as HTMLImageElement[];
    expect(new URL(image!.src).origin).toBe(location.origin);
    expect(image!.loading).toBe("lazy");
  });

  it("shows a Pepe's code as plain text while they are off", () => {
    expect(codeUrl("pepehappy", false)).toBeNull();
    expect(drawn("hi :pepehappy:")).toBe("hi :pepehappy:");
  });

  it("keeps the elements among the text (a name, a cut link)", async () => {
    await loadEmojiNodes();
    const name = document.createElement("b");
    const nodes = withEmojis([document.createTextNode("😀"), name]);
    expect(nodes[0]).toBeInstanceOf(HTMLImageElement);
    expect(nodes[1]).toBe(name);
  });
});

describe("length", () => {
  it("counts an emoji or a code as two, and never cuts one in half", () => {
    expect(lineLength("ab:catangry:")).toBe(4);
    expect(lineLength("👨‍👩‍👧")).toBe(2);
    const line = "a".repeat(LINE_LENGTH - 1);
    expect(cutLine(`${line}:catangry:`)).toBe(line);
    expect(cutLine("x".repeat(300))).toHaveLength(LINE_LENGTH);
    expect(cutLine(":catlaughtears:".repeat(60)).length).toBeLessThanOrEqual(LINE_STORED);
    expect(cutPreview("hello :catangry: there", 12)).toBe("hello …");
  });
});

describe("finding", () => {
  afterEach(() => localStorage.clear());

  it("finds by name and by other words, and no Pepe while off", () => {
    expect(findEmojis("catang", false).map((emoji) => emoji.code)).toContain(":catangry:");
    expect(findEmojis("joy", false).some((emoji) => emoji.insert === "😂")).toBe(true);
  });

  it("turns a typed code into the plain emoji, and leaves a cat's code", () => {
    expect(codesToEmojis("ha :joy: :catangry: :nosuch:")).toBe("ha 😂 :catangry: :nosuch:");
  });
});
