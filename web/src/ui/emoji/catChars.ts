/**
 * In a typing box a cat is one private character, so the caret steps over it
 * and one Backspace takes it (`catPictures.ts`). Those characters stay in the
 * box: everything that reads it gets the cats' codes (`EmojiField.text`).
 */
export const CAT_CHAR = 0xee00;
/** Every such character, whether it stands for a cat or not. */
export const CAT_CHARS = /[\uEE00-\uEEFF]/g;
/** A text that may hold a cat's code. */
export const MAYBE_CAT = /:(?:cat|pepe)[a-z0-9]+:/;
