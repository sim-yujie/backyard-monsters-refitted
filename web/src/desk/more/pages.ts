import { count, plural } from "../../admin/format";
import type { HelperKey, MoreSummary } from "../calls";
import { when } from "../parts";
import { moreHash, type PageId } from "../route";

/**
 * Every page under More, in the groups the owner thinks in, with one line on
 * what it is for, what is on there now, and the plain words that find it from
 * the search in the top bar.
 */

export interface PageInfo {
  readonly id: PageId;
  readonly label: string;
  readonly line: string;
  /** Other words the owner may type for it. */
  readonly words: string;
  /** What is on now; null while unknown. `on`: worth a look. */
  readonly now?: (more: MoreSummary) => { text: string; on?: boolean } | null;
  /** The page it is reached from, for one that is not in the menu itself. */
  readonly from?: PageId;
}

export const HELPER_NAMES: Readonly<Record<HelperKey, string>> = {
  discordBot: "Discord bot",
  discordLink: "Connect Discord",
  serviceAccount: "Service account",
  telegramBridge: "Chat on Telegram",
  scriptFlagBlock: "Script block",
  longDayChecks: "Long-day checks",
  turnstile: "Cloudflare check",
  mouseCheck: "Mouse check",
};
const HELPERS_IN_ALL = Object.keys(HELPER_NAMES).length;

const money = (value: number): string => `$${Number.isInteger(value) ? value : value.toFixed(2)}`;

export const GROUPS: readonly { readonly title: string; readonly pages: readonly PageInfo[] }[] = [
  {
    title: "Tell players",
    pages: [
      {
        id: "announcements",
        label: "Announcements",
        line: "Pop-ups with news, pictures and gifts",
        words: "news popup pop-up message gift shiny glimmers picture draft publish",
        now: ({ announcements: a }) => a && { text: a.live ? `${a.live} showing` : a.coming ? `${a.coming} coming` : a.drafts ? plural(a.drafts, "draft") : "None showing", on: a.live > 0 },
      },
      {
        id: "events",
        label: "Events",
        line: "What runs when, and the weekend boosts",
        words: "schedule calendar weekend boost repeat cancel",
        now: ({ events: e }) => e && { text: e.now.length ? (e.now.length === 1 ? e.now[0]! : `${e.now.length} running`) : e.next ? `${e.next.name}, ${when(new Date(e.next.startsAt * 1000).toISOString())}` : "Nothing planned", on: e.now.length > 0 },
      },
      { id: "dominion", from: "events", label: "Monster Dominion", line: "The season: start, registration, on and off", words: "season worlds registration register bots start" },
      { id: "wasteland", from: "events", label: "Everyday Frozen Wasteland", line: "For each player alone, at any time of the year", words: "ice throne krampus portal town hall 7 solo switch" },
      {
        id: "fund",
        label: "Server fund",
        line: "The donations card on the News tab",
        words: "donation donations money cost patreon ko-fi kofi stripe support",
        now: ({ fund: f }) => f && { text: !f.goal ? "Hidden" : f.donated === null ? `Goal ${money(f.goal)}` : `${money(f.donated)} of ${money(f.goal)}` },
      },
      { id: "chat", label: "Game chat", line: "Read along and write as the game team", words: "talk rooms global write pepe emoji emojis" },
      { id: "lines", from: "chat", label: "Old chat lines", line: "Search what was said in every room", words: "chat log history search said" },
    ],
  },
  {
    title: "Watch the game",
    pages: [
      {
        id: "suspicious",
        label: "Suspicious play",
        line: "Robots, shared accounts and odd growth",
        words: "cheat cheating bot bots script scan farm alt",
        now: ({ scan: s }) => s && { text: `${s.robots ? `${count(s.robots)} like a robot` : "None like a robot"}, ${when(s.ranAt)}` },
      },
      { id: "refused", from: "suspicious", label: "Refused saves", line: "What the server did not accept", words: "flagged cheat hack save attack loot flags" },
      { id: "bans", from: "suspicious", label: "Ban several robots", line: "Pick from a list with the proof", words: "ban wave bot ban log lift" },
      { id: "watch", label: "Being watched", line: "Follow one player's presses live", words: "watch player live feed clicks yard", now: ({ watching: n }) => (n === null ? null : { text: n ? plural(n, "player") : "Nobody", on: n > 0 }) },
      { id: "numbers", label: "Player numbers", line: "Who plays, joins and stops, day by day", words: "stats statistics players activity charts tutorial attacks raids modern classic" },
      { id: "monsters", label: "Monsters", line: "Which monsters and camps players use", words: "stats flung champions camps tribes" },
      { id: "ideas", label: "Suggestions record", line: "What players asked for and what was built", words: "ideas built version discord" },
      { id: "done", label: "Everything done", line: "Every repair, ban, gift and change", words: "log history record audit shiny given automatic" },
    ],
  },
  {
    title: "Settings",
    pages: [
      {
        id: "server",
        label: "Server",
        line: "Maintenance, health and backups",
        words: "maintenance health disk database backup down restart",
        now: ({ maintenance: m }) => m && { text: m.on ? "Maintenance is ON" : "Maintenance: off", on: m.on },
      },
      { id: "errors", from: "server", label: "Errors", line: "What went wrong in the game's code", words: "error crash bug exception stack" },
      {
        id: "helpers",
        label: "Automatic helpers",
        line: "What runs by itself, each with a switch",
        words: "switch switches on off setting settings",
        now: ({ helpersOff: off }) => off && { text: off.length === 0 ? "All on" : `${HELPERS_IN_ALL - off.length} of ${HELPERS_IN_ALL} on` },
      },
      { id: "moderators", label: "Moderators", line: "Who has the badge, and what they did", words: "mod mods badge team undo", now: ({ moderators: n }) => (n === null ? null : { text: n ? count(n) : "None" }) },
      { id: "modmail", from: "moderators", label: "Moderators' mail", line: "What they wrote to players", words: "mail messages mod" },
      { id: "words", label: "Watched words", line: "What the chat filter looks for", words: "spam filter chat swear link block", now: ({ words: n }) => (n === null ? null : { text: count(n) }) },
    ],
  },
];

export const PAGES: readonly PageInfo[] = GROUPS.flatMap((group) => group.pages);
export const pageInfo = (id: PageId): PageInfo => PAGES.find((page) => page.id === id)!;

export interface Find {
  readonly href: string;
  readonly label: string;
  readonly line: string;
}

/** Settings and things inside a page that the owner looks for by their own name. */
const INSIDE: readonly (readonly [label: string, page: PageId, words: string, at?: string])[] = [
  ["Maintenance", "server", "maintenance down sign out countdown close", "maintenance"],
  ["Backups", "server", "backup copy database"],
  ["Discord bot", "helpers", "discord bot tickets reader", "discordBot"],
  ["Connect Discord", "helpers", "link account button goal fan-tastic shiny join server", "discordLink"],
  ["Service account", "helpers", "claude ai robot helper automatic", "serviceAccount"],
  ["Chat on Telegram", "helpers", "telegram bridge", "telegramBridge"],
  ["Script block", "helpers", "script browser robot sign in", "scriptFlagBlock"],
  ["Long-day checks", "helpers", "picture check 12 hours captcha", "longDayChecks"],
  ["Cloudflare check", "helpers", "turnstile captcha", "turnstile"],
  ["Mouse check", "helpers", "mouse clicks", "mouseCheck"],
  ["Pepe emojis", "chat", "pepe emoji emojis frog", "pepe"],
  ["Weekend boosts", "events", "weekend builders harvest boost double", "weekend"],
  ["Christmas and Frostmaw", "events", "christmas xmas snow snowstorm frost frostmaw krampus winter calendar"],
  ["Halloween", "events", "halloween pumpkin"],
  ["Thanksgiving", "events", "thanksgiving"],
  ["Krallen Hunt", "events", "krallen hunt"],
  ["Wild Monster Invasion", "events", "wmi wave invasion totem brukkarg creature carnage"],
  ["Monster Madness", "events", "madness korath"],
  ["Tutorial", "numbers", "tutorial new players stuck bob"],
  ["Shiny given", "done", "shiny gift award", "shiny"],
];

const parts = (text: string): string[] => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** The pages and settings whose words begin with every word typed; names first. */
export const findPages = (typed: string, most = 5): Find[] => {
  const wanted = parts(typed);
  if (!wanted.length || wanted.join("").length < 2) return [];
  const score = (label: string, words: string): number => {
    const own = parts(label);
    const all = [...own, ...parts(words)];
    if (!wanted.every((word) => all.some((one) => one.startsWith(word)))) return 0;
    return wanted.every((word) => own.some((one) => one.startsWith(word))) ? 2 : 1;
  };
  const found = [
    ...PAGES.map((page) => ({ score: score(page.label, page.words), href: moreHash(page.id), label: page.label, line: page.line })),
    ...INSIDE.map(([label, page, words, at]) => ({ score: score(label, words), href: moreHash(page, "", { at }), label, line: `In ${pageInfo(page).label}` })),
  ].filter((one) => one.score > 0);
  // Two ways to the same place are one line, the better match.
  const places = new Map<string, (typeof found)[number]>();
  for (const one of found.sort((a, b) => b.score - a.score)) if (!places.has(one.href)) places.set(one.href, one);
  return [...places.values()].slice(0, most).map(({ href, label, line }) => ({ href, label, line }));
};
