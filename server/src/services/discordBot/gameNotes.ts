import { GAME_NOTES, RELEASES } from "./gameNotes.generated.js";

/**
 * What the game already has, for the "Already exists" suggestion: one short
 * line per change in the release notes (docs/releases), fixes left out. The
 * game server's image has no docs, so the lines are a file of their own,
 * written by `bun run gen:game-notes`. Run it after a release's notes are
 * done; `gameNotes.test.ts` says when it was forgotten.
 *
 * All of it is about 25,000 tokens. A backlog sends the whole list, which
 * Claude keeps between questions at a twentieth of the price. A lone new
 * suggestion would pay for the whole list alone, so it gets only the lines
 * that share words with it ({@link notesFor}).
 */

export interface GameNote {
  /** "13.3", as players say it. */
  readonly version: string;
  readonly section: string;
  readonly text: string;
}

const MAX_LINE = 150;

/** The short lines of one release's notes: what is new, or (`fixes`) what was put right. */
export const notesOfRelease = (version: string, markdown: string, fixes = false): GameNote[] => {
  let section = "";
  const items: { section: string; text: string }[] = [];
  for (const line of markdown.split("\n")) {
    if (/^#+ /.test(line)) section = line.replace(/^#+ /, "").trim();
    else if (/^\s*[-*] /.test(line)) items.push({ section, text: line.replace(/^\s*[-*] /, "") });
    else if (/^\s+\S/.test(line) && items.length) items[items.length - 1]!.text += ` ${line.trim()}`;
  }
  return items.flatMap(({ section: where, text: raw }) => {
    const text = raw.replace(/\*\*|`/g, "");
    if ((/fix/i.test(where) || /^fix/i.test(text)) !== fixes) return [];
    const sentences = text.split(/(?<=[.!?])\s/);
    const short = sentences[0]!.length < 45 && sentences[1] ? `${sentences[0]} ${sentences[1]}` : sentences[0]!;
    return [{ version, section: where, text: short.slice(0, MAX_LINE) }];
  });
};

export const VERSIONS: ReadonlySet<string> = new Set(GAME_NOTES.map(([version]) => version));

const RELEASED: ReadonlyMap<string, Date> = new Map(RELEASES.map(([version, at]) => [version, new Date(at)]));

/** When a version went live ("13.3"), or null for one this server does not know. */
export const releasedAt = (version: string): Date | null => RELEASED.get(version) ?? null;

const lineOf = ([version, section, text]: readonly [string, string, string]): string => `${version} | ${section} | ${text}`;

let all: string | null = null;
export const allNotes = (): string => (all ??= GAME_NOTES.map(lineOf).join("\n"));

/** Words that say nothing about what a suggestion is about. */
const COMMON = new Set(
  "about after again also and are because been before being both but can cant could does dont each every for from game games get give good great have having here how idea into its just know like lot make many maybe more most much need new nice not now one only other our out over player players please should some something suggestion suggestions than that thats the their them then there these they thing things think this those time too use very want was way well were what when where which while who will with would you your add added adding able able".split(" ")
);

/** The words of a text worth comparing, cut to their stem so "towers" meets "tower". */
export const keyWords = (text: string): Set<string> =>
  new Set(
    (text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])
      .filter((word) => !COMMON.has(word))
      .map((word) => (word.length > 4 ? word.replace(/(ings?|ies|es|ed|s)$/, "") : word))
  );

let indexed: { line: string; words: Set<string> }[] | null = null;
let rarity: Map<string, number> | null = null;

/** The lines that share the most telling words with the text, best first; a word few lines have counts for more. */
export const notesFor = (text: string, limit = 80): string => {
  if (!indexed || !rarity) {
    indexed = GAME_NOTES.map((note) => ({ line: lineOf(note), words: keyWords(`${note[1]} ${note[2]}`) }));
    rarity = new Map();
    for (const { words } of indexed) for (const word of words) rarity.set(word, (rarity.get(word) ?? 0) + 1);
  }
  const wanted = keyWords(text);
  const weight = (word: string) => Math.log(1 + GAME_NOTES.length / (rarity!.get(word) ?? 1));
  return indexed
    .map(({ line, words }) => ({ line, score: [...wanted].reduce((sum, word) => sum + (words.has(word) ? weight(word) : 0), 0) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ line }) => line)
    .join("\n");
};
