import type { EmojiSet } from "./emojiNodes";

/**
 * The Pepe set: empty until its files arrive (owner, beta 13). To add it, put
 * `<code>.webp` files in `web/public/emoji/pepe/`, list each code here
 * (`pepelaugh: "haha lol"`) and in `server/src/config/ChatEmojiConfig.ts`,
 * then switch it on in the dashboard's Chat page. Chat and messages only:
 * never on rewards, the shop or anything that promotes the game.
 */
export const PEPE: EmojiSet = { id: "pepe", label: "Pepe", folder: "pepe", codes: {} };
