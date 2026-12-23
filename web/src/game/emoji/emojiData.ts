import raw from "./unicode.txt?raw";
import { PICTURE_SETS } from "./emojiNodes";

/**
 * Every emoji by name, for the picker and the `:code:` suggestions; fetched
 * when the player first opens one or types a colon and two letters. The
 * ordinary ones' names are Emojibase's (MIT), written by
 * `tools/emoji/build.py`: a group per block, "<emoji> <codes> <more words>" a line.
 */

export interface Emoji {
  /** What goes into the text: the emoji itself, or its code with colons. */
  readonly insert: string;
  /** The code a player types and sees, with colons. */
  readonly code: string;
  readonly set: "standard" | "neocat" | "pepe";
  /** Its codes, then its other words, for finding it. */
  readonly names: readonly string[];
  readonly words: readonly string[];
}

export interface EmojiGroup {
  readonly label: string;
  /** The emoji that stands for the group on its button. */
  readonly sign: string;
  readonly emojis: readonly Emoji[];
}

const GROUPS: readonly (readonly [string, string])[] = [
  ["Smileys", "😀"],
  ["People", "👋"],
  ["Animals and nature", "🐻"],
  ["Food and drink", "🍔"],
  ["Travel and places", "✈️"],
  ["Activities", "⚽"],
  ["Objects", "💡"],
  ["Symbols", "❤️"],
  ["Flags", "🏁"],
];

/** The ordinary emojis, by group. */
export const STANDARD: readonly EmojiGroup[] = raw
  .trim()
  .split("\n\n")
  .map((block, at) => ({
    label: GROUPS[at]?.[0] ?? "More",
    sign: GROUPS[at]?.[1] ?? "",
    emojis: block.split("\n").map((line): Emoji => {
      const [insert = "", codes = "", ...words] = line.split(" ");
      const names = codes.split(",");
      return { insert, code: `:${names[0]}:`, set: "standard", names, words };
    }),
  }));

const pictures = (id: "neocat" | "pepe"): Emoji[] =>
  Object.entries(PICTURE_SETS.find((set) => set.id === id)?.codes ?? {}).map(([code, words]) => ({
    insert: `:${code}:`,
    code: `:${code}:`,
    set: id,
    names: [code, code.slice(id === "neocat" ? 3 : 4)],
    words: words.split(" ").filter(Boolean),
  }));

export const CATS = pictures("neocat");
export const PEPES = pictures("pepe");

const EVERY: readonly Emoji[] = [...CATS, ...PEPES, ...STANDARD.flatMap((group) => group.emojis)];
const byInsert = new Map(EVERY.map((emoji) => [emoji.insert, emoji]));
const byName = new Map(STANDARD.flatMap((group) => group.emojis).flatMap((emoji) => emoji.names.map((name) => [name, emoji] as const)));

export const emojiOf = (insert: string): Emoji | undefined => byInsert.get(insert);

/** How well `emoji` answers `query`, lower is better; null for not at all. */
const rank = (emoji: Emoji, query: string): number | null => {
  if (emoji.names.includes(query)) return 0;
  if (emoji.names.some((name) => name.startsWith(query))) return 1;
  if (emoji.names.some((name) => name.includes(query))) return 2;
  if (emoji.words.some((word) => word.startsWith(query))) return 3;
  return null;
};

/** The emojis `query` finds, best first; several words must all fit. */
export const findEmojis = (query: string, pepe: boolean, within: readonly Emoji[] = EVERY): Emoji[] => {
  const words = query.toLowerCase().replace(/:/g, "").split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return within
    .flatMap((emoji, at) => {
      if (emoji.set === "pepe" && !pepe) return [];
      let score = 0;
      for (const word of words) {
        const one = rank(emoji, word);
        if (one === null) return [];
        score = Math.max(score, one);
      }
      return [{ emoji, score, at }];
    })
    .sort((a, b) => a.score - b.score || a.at - b.at)
    .map((found) => found.emoji);
};

/** `text` with the ordinary emojis' codes (`:joy:`) turned into them; a cat's code stays, as it is what is sent. */
export const codesToEmojis = (text: string): string =>
  text.replace(/:([a-z0-9_+-]+):/g, (whole, name: string) => (byInsert.has(whole) ? whole : (byName.get(name)?.insert ?? whole)));
