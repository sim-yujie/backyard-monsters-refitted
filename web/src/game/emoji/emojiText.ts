import type * as EmojiNodesModule from "./emojiNodes";
import { pepeOn } from "./pepeSwitch";

/**
 * Emojis in chat and messages (beta 13), the part every line needs: whether a
 * text holds one, how long the line counts, and drawing it. Small on purpose:
 * the pictures' names, the picker and its list (`emojiNodes.ts`,
 * `ui/emoji/EmojiPicker.ts`) are fetched only when a text or the player first
 * needs them.
 *
 * A text is only ever plain characters: an ordinary emoji as itself, a cat as
 * its code (`:catangry:`). The pictures are elements built here, never HTML
 * from the text.
 */

const ONE = String.raw`\p{Extended_Pictographic}(?:\p{Emoji_Modifier}|\uFE0F)?`;
/** An ordinary emoji, whole: a flag, a keycap, or one or more joined pictures with their skin tones. */
export const UNICODE_EMOJI = String.raw`\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3|${ONE}[\u{E0020}-\u{E007F}]*(?:\u200D${ONE})*`;
/** What may be a picture's code: the sets' own prefixes. */
const CODE = ":(?:cat|pepe)[a-z0-9]+:";
const EMOJI = new RegExp(`${CODE}|${UNICODE_EMOJI}`, "gu");
const MAYBE = new RegExp(EMOJI.source, "u");

/** The longest chat line, an emoji or a code counting as two (the server's `MAX_MSG_LEN`), and as stored. */
export const LINE_LENGTH = 200;
export const LINE_STORED = 250;

type EmojiNodes = typeof EmojiNodesModule;
let drawn: EmojiNodes | null = null;
let loading: Promise<EmojiNodes> | null = null;

/** Fetches the pictures' part, once. */
export const loadEmojiNodes = (): Promise<EmojiNodes> => {
  loading ??= import("./emojiNodes").then(
    (loaded) => (drawn = loaded),
    (error: unknown) => {
      loading = null;
      throw error;
    },
  );
  return loading;
};

/**
 * `text` as nodes, its emojis as pictures. The first emoji of a visit shows as
 * its characters until the pictures' part is in.
 */
export const emojiNodes = (text: string): Node[] => {
  if (!MAYBE.test(text)) return text ? [document.createTextNode(text)] : [];
  if (drawn) return drawn.nodesOf(text, pepeOn());
  const plain = document.createTextNode(text);
  loadEmojiNodes().then(
    (loaded) => plain.replaceWith(...loaded.nodesOf(text, pepeOn())),
    () => {},
  );
  return [plain];
};

/** `nodes` with the emojis in their plain text drawn; elements among them stay. */
export const withEmojis = (nodes: readonly Node[]): Node[] =>
  nodes.flatMap((node) => (node instanceof Text ? emojiNodes(node.data) : [node]));

/** A text in its emojis and single characters. */
const pieces = (text: string): string[] => {
  const found: string[] = [];
  let at = 0;
  for (const match of text.matchAll(EMOJI)) {
    found.push(...text.slice(at, match.index), match[0]);
    at = match.index + match[0].length;
  }
  found.push(...text.slice(at));
  return found;
};

const costOf = (piece: string): number => Math.min(2, piece.length);

/** How much of a chat line `text` takes. */
export const lineLength = (text: string): number => pieces(text).reduce((sum, piece) => sum + costOf(piece), 0);

/** `text` cut to what a chat line holds, never in the middle of an emoji. */
export const cutLine = (text: string): string => {
  if (text.length <= LINE_LENGTH) return text;
  let length = 0;
  let cut = "";
  for (const piece of pieces(text)) {
    length += costOf(piece);
    if (length > LINE_LENGTH || cut.length + piece.length > LINE_STORED) break;
    cut += piece;
  }
  return cut;
};

/** `text` cut to `max` characters with "…", never in the middle of an emoji: a preview. */
export const cutPreview = (text: string, max: number): string => {
  if (text.length <= max) return text;
  let cut = "";
  for (const piece of pieces(text)) {
    if (cut.length + piece.length > max - 1) break;
    cut += piece;
  }
  return `${cut}…`;
};
