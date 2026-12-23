import { codeUrl, emojiImage, unicodeUrl } from "@/game/emoji/emojiNodes";
import type { Emoji } from "@/game/emoji/emojiData";

/** An emoji of the list as its picture. */
export const pictureOf = (emoji: Emoji): HTMLImageElement =>
  emojiImage(emoji.set === "standard" ? unicodeUrl(emoji.insert) : (codeUrl(emoji.insert.slice(1, -1), true) ?? ""), emoji.insert);
