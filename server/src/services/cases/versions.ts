import { keyWords } from "../discordBot/gameNotes.js";
import { GAME_FIXES, RELEASES } from "../discordBot/gameNotes.generated.js";

/** Which version is live, and what was put right since a player's own (docs/releases, by `bun run gen:game-notes`). */

export const LIVE_VERSION = RELEASES.at(-1)![0];

/** "2.0.0-beta.13.4" and "v13.4" are both 13.4; "" when it is no version. */
export const shortVersion = (raw: string): string => /^(?:v?2\.0\.0-beta\.|v)?(\d+(?:\.\d+){0,3})$/i.exec(raw.trim())?.[1] ?? "";

export const compareVersions = (a: string, b: string): number => a.localeCompare(b, "en", { numeric: true });

export interface Fix {
  readonly version: string;
  readonly text: string;
}

const FIXES = GAME_FIXES.map(([version, , text]) => ({ version, text, words: keyWords(text) }));
const RARITY = new Map<string, number>();
for (const { words } of FIXES) for (const word of words) RARITY.set(word, (RARITY.get(word) ?? 0) + 1);

/** Two telling words in common at least, or it is only the same topic by chance. */
const SHARED_WORDS = 2;
/** A long message shares some words with everything: one more is wanted for each so many of its own. */
const WORDS_PER_SHARED = 15;
const LEAST_SCORE = 5;

/**
 * The fixes that went live after `since` ("" when the player's version is not
 * known: then the last `recent` releases) and share telling words with the
 * player's own, best first.
 */
export const fixesLike = (text: string, since: string, limit = 3, recent = 5): Fix[] => {
  const from = since || (RELEASES.at(-1 - recent)?.[0] ?? "0");
  const wanted = keyWords(text);
  const least = Math.max(SHARED_WORDS, Math.ceil(wanted.size / WORDS_PER_SHARED));
  return FIXES.filter(({ version }) => compareVersions(version, from) > 0)
    .map(({ version, text: fix, words }) => {
      const shared = [...words].filter((word) => wanted.has(word));
      return { version, text: fix, shared: shared.length, score: shared.reduce((sum, word) => sum + Math.log(1 + FIXES.length / RARITY.get(word)!), 0) };
    })
    .filter(({ shared, score }) => shared >= least && score >= LEAST_SCORE)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ version, text: fix }) => ({ version, text: fix }));
};
