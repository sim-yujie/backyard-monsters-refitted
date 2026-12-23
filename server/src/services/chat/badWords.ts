import { Filter as BadWords } from "bad-words";

import { emojiReadings } from "./emojiText.js";
import { WordMatcher, type WordHit, type WordScan } from "./wordMatch.js";

/**
 * Filipino (Tagalog) swear words the word filter masks on top of the
 * library's English list (owner, 3 Nov 2026: "philippines first", after a
 * Tagalog swear word went through Global chat).
 *
 * Only clear swear words and their usual run-together spellings: words that
 * are also ordinary Tagalog ("ina", mother; "tae", "tanga", "bobo", "suso")
 * stay out, and so do words that are also ordinary English ("puke"), so
 * normal talk is never masked. The filter matches whole words,
 * so "putang ina" is caught by "putang" alone.
 */
export const FILIPINO_BAD_WORDS: readonly string[] = [
  "putangina",
  "putanginamo",
  "putang",
  "puta",
  "potangina",
  "potaena",
  "putaena",
  "tangina",
  "tanginamo",
  "tangena",
  "kingina",
  "kinginamo",
  "ampota",
  "amputa",
  "punyeta",
  "pakyu",
  "pakshet",
  "pakingshet",
  "gago",
  "gaga",
  "ulol",
  "ulul",
  "tarantado",
  "tarantada",
  "kupal",
  "hinayupak",
  "hindot",
  "pokpok",
  "kantot",
  "kantutan",
  "jakol",
  "burat",
  "bayag",
];

/**
 * Hate words about race, religion, sexuality, gender or disability. The
 * filter masks them like any other bad word; the dashboard's automatic chat
 * flags (`chatFlags.ts`) mark a line with one of them as a slur, more serious
 * than plain swearing. Lower case; most are on the library's list already,
 * the rest are added to the filter here. Words that are also ordinary
 * English (or Tagalog) stay out.
 */
export const SLUR_WORDS: readonly string[] = [
  // Race and origin.
  "nigger", "niggers", "nigga", "niggas", "niggaz", "niggah", "nigg3r", "nigg4h", "n1gga", "n1gger", "n1gr",
  "niiger", "niigr", "nigur", "sandnigger",
  "chink", "chinks", "gook", "gooks", "g00k", "spic", "spics", "wetback", "wetbacks", "beaner", "beaners",
  "coon", "coons", "jap", "japs", "paki", "pakis", "pakie", "paky", "packi", "packie", "packy",
  "honkey", "honky", "injun", "wop", "w0p", "dego", "daygo", "polack", "polak", "polac",
  // Religion.
  "kike", "kikes", "raghead", "ragheads", "towelhead", "towelheads",
  // Sexuality and gender.
  "faggot", "faggots", "fagot", "fagots", "fag", "fags", "fagz", "faggs", "faggit", "faggitt", "fagg0t", "fagg1t",
  "fag1t", "faget", "fagit", "faig", "faigs", "feg", "dyke", "dykes", "lesbo", "homo", "gaylord", "tranny",
  "trannies", "shemale", "heshe", "fudgepacker",
  // Disability.
  "retard", "retards", "retarded", "tard", "spaz", "spac",
];

/**
 * Words on the filter's list that are also ordinary English, or name a body
 * part or a thing rather than insult anyone ("hell", "damn", "balls").
 * The filter still masks them, as before; they never raise an automatic chat
 * flag on their own, so normal talk does not fill the dashboard.
 */
export const NOT_FLAGGED_WORDS: readonly string[] = [
  "hell", "hells", "damn", "bloody", "butt", "crap", "poop", "fart", "turd", "bum", "sex", "sexy", "lust",
  "lusting", "horny", "porn", "porno", "pron", "p0rn", "xxx", "xrated", "smut", "balls", "screw", "screwing",
  "willy", "willies", "knob", "knobs", "knobz", "muff", "bugger", "fanny", "snatch", "cox", "wang", "dink",
  "dinks", "flange", "boob", "boobs", "breasts", "piss", "pissed", "pisses", "pissing", "tit", "tits", "teets",
  "nazi", "nazis", "kraut", "sadist", "masochist", "rectum", "anus", "penis", "vagina", "vulva", "labia", "semen",
  "testicle", "testical", "scrotum", "clitoris", "enema", "orgasm", "orgasms", "feces", "ejaculate", "shag",
  "pecker", "doggin", "dogging", "kondum", "kondums", "viagra", "cyalis", "v14gra", "v1gra", "slag", "spunk",
];

/**
 * Extra words the owner adds without a release: `CHAT_EXTRA_BAD_WORDS`,
 * comma separated, read when the server starts.
 *
 * @param {Record<string, string | undefined>} env - Where to read it from.
 * @returns {string[]} The extra words, lower case, blanks dropped.
 */
export const extraBadWords = (env: Record<string, string | undefined> = process.env): string[] =>
  (env.CHAT_EXTRA_BAD_WORDS ?? "")
    .split(",")
    .map((word) => word.trim().toLowerCase())
    .filter((word) => word.length > 0);

/**
 * Words on the library's list that are ordinary words, so the filter neither
 * masks nor flags them (lead, 4 Nov 2026): Tagalog "puto" (rice cake), "pula"
 * (red) and "suka" (vinegar), English "pawn" and "god". "nob" too, because
 * the matcher reads stretched letters and "nooob" would otherwise be "nob".
 */
export const UNMASKED_WORDS: readonly string[] = ["puto", "pula", "suka", "pawn", "god", "nob"];

/** The game's word filter, as chat, mail, names and the chat flags use it. */
export interface WordFilter {
  /** The text with every caught word masked where the player typed it. */
  clean(text: string): string;
  /** Whether the text holds a caught word. */
  isProfane(text: string): boolean;
  /** The masked text and every caught word, with where it was and whether it was disguised. */
  scan(text: string): WordScan;
}

/**
 * A line with emojis in it, read twice (beta 13): with them as spaces, so a
 * picture code is never taken for a word nor masked, and with them taken out,
 * so a word split by one ("sh😂it", "sh:cathappy:it") is still caught. Only
 * the letters are masked; the emojis stay.
 */
const scanWithEmojis = (matcher: WordMatcher, text: string): WordScan => {
  const readings = emojiReadings(text);
  if (!readings) return matcher.scan(text);
  const { spaced, joined, from, spans } = readings;
  const split: WordHit[] = matcher
    .hits(joined)
    .filter((hit) => readings.crosses(hit.start, hit.end))
    .map((hit) => ({ word: hit.word, start: from[hit.start]!, end: from[hit.end - 1]! + 1, disguised: true }));
  const whole = matcher.hits(spaced).filter((hit) => !split.some((one) => hit.start < one.end && one.start < hit.end));
  const hits = [...whole, ...split].sort((a, b) => a.start - b.start);
  if (hits.length === 0) return { shown: text, hits };
  const inEmoji = (at: number): boolean => spans.some((span) => at >= span.start && at < span.end);
  let shown = "";
  let at = 0;
  for (const ch of text) {
    const masked = hits.some((hit) => at >= hit.start && at < hit.end) && !inEmoji(at) && /\S/u.test(ch);
    shown += masked ? "*" : ch;
    at += ch.length;
  }
  return { shown, hits };
};

/**
 * The game's word filter (chat, mail, alliance text, player and champion
 * names): the library's English list, the Filipino list, the slurs and the
 * extra words, matched whole and also when disguised (`wordMatch.ts`:
 * leetspeak, stretched or split letters, accents, look-alike letters).
 */
export const makeWordFilter = (env: Record<string, string | undefined> = process.env): WordFilter => {
  const matcher = new WordMatcher([...new BadWords().list, ...FILIPINO_BAD_WORDS, ...SLUR_WORDS, ...extraBadWords(env)], {
    allowed: UNMASKED_WORDS,
  });
  return {
    clean: (text) => scanWithEmojis(matcher, text).shown,
    isProfane: (text) => scanWithEmojis(matcher, text).hits.length > 0,
    scan: (text) => scanWithEmojis(matcher, text),
  };
};

let shared: WordFilter | null = null;

/** One word filter for the whole server, built on first use (building one takes a couple of ms). */
export const sharedWordFilter = (): WordFilter => (shared ??= makeWordFilter());
