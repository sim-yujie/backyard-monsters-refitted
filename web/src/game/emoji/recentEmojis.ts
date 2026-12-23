/** The emojis the player used last, newest first, kept on this device. */
const KEY = "bym.emoji.recent";
const KEPT = 32;

export const recentEmojis = (): string[] => {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(kept) ? kept.filter((one): one is string => typeof one === "string").slice(0, KEPT) : [];
  } catch {
    return [];
  }
};

export const usedEmoji = (insert: string): void => {
  try {
    localStorage.setItem(KEY, JSON.stringify([insert, ...recentEmojis().filter((one) => one !== insert)].slice(0, KEPT)));
  } catch {
    // No storage (a private window): nothing is remembered.
  }
};
