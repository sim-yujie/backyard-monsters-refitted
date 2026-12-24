import { CATS, PEPES } from "@/game/emoji/emojiData";
import { codeUrl } from "@/game/emoji/emojiNodes";
import { pepeOn } from "@/game/emoji/pepeSwitch";
import { CAT_CHAR, CAT_CHARS, MAYBE_CAT } from "./catChars";
import "@/ui/styles/emoji-cats.css";

/**
 * Cats as pictures in a typing box (beta 13), as in Discord. A plain box
 * holds only characters, so there a cat is one private character, blank and
 * as wide as its picture in a tiny font of our own, and a layer over the box
 * with the same words, unseen, draws the picture behind that character.
 */

const FONT = "BYM Emoji Cats";
const CODES = [...CATS, ...PEPES].map((emoji) => emoji.insert);
const charOf = new Map(CODES.map((code, at) => [code, String.fromCharCode(CAT_CHAR + at)]));
const codeOf = (char: string): string => CODES[char.charCodeAt(0) - CAT_CHAR] ?? "";

/** Pictures asked for, and those that did not come: their cats stay codes. */
const asked = new Set<string>();
const broken = new Set<string>();

const urlOf = (code: string): string | null => codeUrl(code.slice(1, -1), pepeOn());

/** Fetches the font; without it the box keeps the codes. */
export const loadCatFont = async (): Promise<void> => {
  const faces = await document.fonts.load(`16px "${FONT}"`, String.fromCharCode(CAT_CHAR));
  if (faces.length === 0) throw new Error("No font for the cats");
};

/** `text` with its cats' codes as their characters. */
export const toChars = (text: string): string =>
  text.replace(new RegExp(MAYBE_CAT, "g"), (code) => (broken.has(code) || !urlOf(code) ? code : (charOf.get(code) ?? code)));

/** What the box holds, its cats as their codes. */
export const toCodes = (value: string): string => value.replace(CAT_CHARS, codeOf);

const px = (length: string): number => parseFloat(length) || 0;

/** The box's own look, copied so the layer's words fall on the box's. */
const COPIED = [
  "font-style", "font-weight", "font-stretch", "font-size", "font-kerning", "font-feature-settings",
  "font-variation-settings", "font-variant-ligatures", "line-height", "letter-spacing", "word-spacing",
  "text-align", "text-indent", "text-rendering", "text-transform", "tab-size", "direction",
];

export class CatPictures {
  private readonly layer = document.createElement("div");
  private readonly words = document.createElement("div");
  private readonly sizes: ResizeObserver | null;
  private readonly follow = (): void => this.scroll();

  /** `onBroken`: a picture did not come, so its cat goes back to its code. */
  constructor(
    private readonly input: HTMLInputElement | HTMLTextAreaElement,
    private readonly onBroken: () => void,
  ) {
    this.layer.className = `emoji-cats emoji-cats--${input instanceof HTMLTextAreaElement ? "lines" : "line"}`;
    this.layer.setAttribute("aria-hidden", "true");
    this.words.className = "emoji-cats__words";
    this.layer.append(this.words);
    input.addEventListener("scroll", this.follow);
    document.addEventListener("selectionchange", this.follow);
    this.sizes = typeof ResizeObserver === "function" ? new ResizeObserver(() => this.draw()) : null;
    this.sizes?.observe(input);
  }

  destroy(): void {
    this.input.removeEventListener("scroll", this.follow);
    document.removeEventListener("selectionchange", this.follow);
    this.sizes?.disconnect();
    this.layer.remove();
  }

  /** Draws the box's cats where they stand now. */
  draw(): void {
    const { input, layer, words } = this;
    const { value } = input;
    input.style.fontFamily = "";
    if (value.search(CAT_CHARS) < 0) {
      layer.remove();
      input.removeAttribute("aria-description");
      return;
    }
    // A screen reader has no name for the characters.
    input.setAttribute("aria-description", toCodes(value));
    words.replaceChildren(...value.split(/([\uEE00-\uEEFF])/).filter(Boolean).map((part) => this.part(part)));

    const look = getComputedStyle(input);
    input.style.fontFamily = `"${FONT}", ${look.fontFamily}`;
    words.style.fontFamily = input.style.fontFamily;
    for (const name of COPIED) words.style.setProperty(name, look.getPropertyValue(name));
    const left = px(look.borderLeftWidth) + px(look.paddingLeft);
    const edges = left + px(look.paddingRight) + px(look.borderRightWidth);
    const whole = px(look.width) + (look.boxSizing === "border-box" ? 0 : edges);
    // What a scroll bar takes from the words.
    const bar = Math.max(0, input.offsetWidth - input.clientWidth - Math.round(px(look.borderLeftWidth) + px(look.borderRightWidth)));
    layer.style.left = `${input.offsetLeft + left}px`;
    layer.style.top = `${input.offsetTop + input.clientTop}px`;
    layer.style.width = `${whole - edges - bar}px`;
    layer.style.height = `${input.clientHeight}px`;
    words.style.paddingTop = look.paddingTop;
    words.style.paddingBottom = look.paddingBottom;
    if (input.nextSibling !== layer) input.after(layer);
    this.scroll();
  }

  private part(text: string): Node {
    if (text.search(CAT_CHARS) < 0) return document.createTextNode(text);
    const cat = document.createElement("span");
    cat.className = "emoji-cats__cat";
    cat.textContent = text;
    const code = codeOf(text);
    const url = urlOf(code);
    if (url) {
      cat.style.backgroundImage = `url("${url}")`;
      this.ask(code, url);
    }
    return cat;
  }

  private ask(code: string, url: string): void {
    if (asked.has(code)) return;
    asked.add(code);
    const picture = new Image();
    picture.addEventListener("error", () => {
      broken.add(code);
      this.onBroken();
    });
    picture.src = url;
  }

  private scroll(): void {
    if (this.layer.isConnected) this.words.style.transform = `translate(${-this.input.scrollLeft}px, ${-this.input.scrollTop}px)`;
  }
}
