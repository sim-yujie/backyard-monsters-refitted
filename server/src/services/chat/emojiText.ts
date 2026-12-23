import { EMOJI_CODES } from "../../config/ChatEmojiConfig.js";

/**
 * Emojis inside a player's text (beta 13): where they are, how long the line
 * counts with them, and how to cut a text without cutting one in half. Pure.
 *
 * An emoji is an ordinary Unicode one (with its skin tone and joined parts)
 * or a known code (`config/ChatEmojiConfig.ts`). `:anything:` else is words.
 */

/** Where an emoji sits in a text, `[start, end)`. */
export interface EmojiSpan {
  readonly start: number;
  readonly end: number;
}

const CODES = [...EMOJI_CODES.keys()].map((code) => `:${code}:`);
const ONE = String.raw`\p{Extended_Pictographic}(?:\p{Emoji_Modifier}|\uFE0F)?`;
/** Tags, for the flags of England, Scotland and Wales. */
const TAGS = String.raw`[\u{E0020}-\u{E007F}]*`;
const UNICODE = String.raw`\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3|${ONE}${TAGS}(?:\u200D${ONE})*`;
const PATTERN = new RegExp(`${CODES.join("|")}|${UNICODE}`, "gu");

/** Marks such as "©" and "™" count as emojis in Unicode but are letters to a reader (and to the word filter). */
const isMark = (found: string): boolean => found.codePointAt(0)! < 0x2190 && !found.includes("\u20E3") && !found.startsWith(":");

/** Every emoji in `text`, in order. */
export const emojiSpans = (text: string): EmojiSpan[] => {
  const spans: EmojiSpan[] = [];
  for (const match of text.matchAll(PATTERN)) {
    if (isMark(match[0])) continue;
    spans.push({ start: match.index, end: match.index + match[0].length });
  }
  return spans;
};

/** What one emoji costs of a chat line, however many characters it is stored as. */
export const EMOJI_LENGTH = 2;

/** A line's length as the limit counts it: an emoji or code is {@link EMOJI_LENGTH}, the rest a character each. */
export const fairLength = (text: string): number =>
  emojiSpans(text).reduce((length, { start, end }) => length - (end - start) + EMOJI_LENGTH, text.length);

/** Whether a cut at `at` would land inside a surrogate pair. */
const splitsPair = (text: string, at: number): boolean =>
  /[\uD800-\uDBFF]/.test(text[at - 1] ?? "") && /[\uDC00-\uDFFF]/.test(text[at] ?? "");

/**
 * `text` cut to at most `max` characters as {@link fairLength} counts them and
 * `raw` characters as stored, never in the middle of an emoji.
 */
export const cutText = (text: string, max: number, raw: number = max): string => {
  if (text.length <= max && text.length <= raw) return text;
  let length = 0;
  let at = 0;
  const spans = emojiSpans(text);
  let next = 0;
  while (at < text.length) {
    const span = spans[next];
    const whole = span?.start === at;
    const end = whole ? span!.end : at + (splitsPair(text, at + 1) ? 2 : 1);
    const cost = whole ? EMOJI_LENGTH : end - at;
    if (length + cost > max || end > raw) break;
    length += cost;
    at = end;
    if (whole) next += 1;
  }
  return text.slice(0, at);
};

/** `text` with every known code as its ordinary emoji: for a reader that has no pictures (Telegram). */
export const codesAsUnicode = (text: string): string =>
  text.replace(/:([a-z0-9]+):/g, (whole, code: string) => EMOJI_CODES.get(code) ?? whole);

/** The text without its emojis, and where each character left came from. */
const withoutEmojis = (text: string, spans: readonly EmojiSpan[]): { joined: string; from: number[]; seams: Set<number> } => {
  let joined = "";
  const from: number[] = [];
  /** Positions in `joined` just after a removed emoji. */
  const seams = new Set<number>();
  let at = 0;
  for (const span of [...spans, { start: text.length, end: text.length }]) {
    for (let i = at; i < span.start; i += 1) {
      joined += text[i];
      from.push(i);
    }
    if (span.end > span.start) seams.add(joined.length);
    at = span.end;
  }
  return { joined, from, seams };
};

/** The two ways a filter must read a text with emojis in it. */
export interface EmojiReadings {
  /** Codes as spaces, everything else where it was: "hi :catlul: you" has no word "catlul". */
  readonly spaced: string;
  /** Emojis taken out, so a word one was put into is whole again: "sh😂it". */
  readonly joined: string;
  /** Where each character of {@link joined} is in the text. */
  readonly from: readonly number[];
  readonly spans: readonly EmojiSpan[];
  /** Whether `[start, end)` of {@link joined} runs over a removed emoji. */
  crosses(start: number, end: number): boolean;
}

/** The readings of a text, or null for one with no emoji (read as it is). */
export const emojiReadings = (text: string): EmojiReadings | null => {
  const spans = emojiSpans(text);
  if (spans.length === 0) return null;
  let spaced = text;
  for (const { start, end } of spans) spaced = spaced.slice(0, start) + " ".repeat(end - start) + spaced.slice(end);
  const { joined, from, seams } = withoutEmojis(text, spans);
  return {
    spaced,
    joined,
    from,
    spans,
    crosses: (start, end) => [...seams].some((seam) => seam > start && seam < end),
  };
};
