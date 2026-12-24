import { artUrl } from "@/artUrl";
import { countryFlagUrl } from "@/game/account/countries";
import { UNICODE_EMOJI } from "./emojiText";
import { NEOCAT } from "./neocat";
import { PEPE } from "./pepe";
import { prefersReducedMotion } from "@/ui/reducedMotion";
import "@/ui/styles/emoji.css";

/**
 * Drawing emojis (beta 13), fetched with the first one a player meets
 * (`emojiText.ts`): the sets' codes and where each picture is. Everything is
 * served by the game itself.
 *
 * Ordinary emojis are Twemoji's drawings (jdecked/twemoji, art CC BY 4.0;
 * `web/public/emoji/twemoji/`) so they look the same on every phone and PC;
 * country flags are the ones the game already had. One with no drawing here
 * (a newer emoji) falls back to the device's own.
 */

export interface EmojiSet {
  readonly id: "neocat" | "pepe";
  readonly label: string;
  /** Under `/emoji/`; each picture is `<code>.webp`. */
  readonly folder: string;
  /** Each code, without its colons, and more words that find it. */
  readonly codes: Readonly<Record<string, string>>;
  /** Those that move: a player who asked for less motion gets `<code>-still.webp`. */
  readonly moving?: ReadonlySet<string>;
}

export const PICTURE_SETS: readonly EmojiSet[] = [NEOCAT, PEPE];

const setOf = new Map(PICTURE_SETS.flatMap((set) => Object.keys(set.codes).map((code) => [code, set] as const)));

/** A code's picture, or null for no such code, or a Pepe while they are switched off. */
export const codeUrl = (code: string, pepe: boolean): string | null => {
  const set = setOf.get(code);
  if (!set || (set.id === "pepe" && !pepe)) return null;
  const still = set.moving?.has(code) && prefersReducedMotion() ? "-still" : "";
  return artUrl(`/emoji/${set.folder}/${code}${still}.webp`);
};

const REGIONAL_A = 0x1f1e6;

/** An ordinary emoji's picture: Twemoji's file name is its code points, the "draw as picture" mark left out of short ones. */
export const unicodeUrl = (emoji: string): string => {
  const points = [...emoji].map((ch) => ch.codePointAt(0)!);
  if (points.length === 2 && points.every((point) => point >= REGIONAL_A && point < REGIONAL_A + 26)) {
    const flag = countryFlagUrl(points.map((point) => String.fromCharCode(65 + point - REGIONAL_A)).join(""));
    if (flag) return flag;
  }
  const named = points.includes(0x200d) ? points : points.filter((point) => point !== 0xfe0f);
  return artUrl(`/emoji/twemoji/${named.map((point) => point.toString(16)).join("-")}.svg`);
};

/** One emoji's picture. `plain` is what it stands for: read out, copied, and shown if the picture fails. */
export const emojiImage = (url: string, plain: string): HTMLImageElement => {
  const image = document.createElement("img");
  image.className = /\/flags\//.test(url) ? "emoji emoji--flag" : "emoji";
  // Before the address, so the picture is not asked for until it is near the screen.
  image.loading = "lazy";
  image.decoding = "async";
  image.draggable = false;
  image.alt = plain;
  if (plain.startsWith(":")) image.title = plain;
  image.addEventListener("error", () => image.replaceWith(document.createTextNode(plain)), { once: true });
  image.src = url;
  return image;
};

const EMOJI = new RegExp(`:(${[...setOf.keys()].join("|")}):|${UNICODE_EMOJI}`, "gu");

/** "©", "™" and the like count as emojis but are letters to a reader. */
const isMark = (emoji: string): boolean => emoji.codePointAt(0)! < 0x2190 && !emoji.includes("\u20E3");

/** `text` as nodes, its emojis as pictures; an unknown code stays as typed. */
export const nodesOf = (text: string, pepe: boolean): Node[] => {
  const nodes: Node[] = [];
  let from = 0;
  for (const match of text.matchAll(EMOJI)) {
    const code = match[1];
    const url = code ? codeUrl(code, pepe) : isMark(match[0]) ? null : unicodeUrl(match[0]);
    if (!url) continue;
    if (match.index > from) nodes.push(document.createTextNode(text.slice(from, match.index)));
    nodes.push(emojiImage(url, match[0]));
    from = match.index + match[0].length;
  }
  if (from < text.length) nodes.push(document.createTextNode(text.slice(from)));
  return nodes;
};
