import { createHash } from "node:crypto";

import { cleanerFor } from "../serviceAccount/claudeTriage.js";
import type { DiscordAttachment, DiscordMessage, DiscordUser } from "./types.js";

/**
 * Players' words on their way to Claude. Taken out: email and IP addresses,
 * keys and sign-in codes, passwords, Discord mentions and ids, and the names
 * of everyone who wrote or was mentioned (Discord names, and the game name of
 * an account linked to that Discord account). A name typed out by someone
 * else, of a player not in the conversation, cannot be known and stays.
 */

/** Longest single message, and longest conversation, sent. */
const MAX_MESSAGE = 1500;
const MAX_CONVERSATION = 12_000;

const SECRET =
  /\b((?:my\s+|the\s+)?(?:password|passwort|passcode|pwd|pin|otp|2fa(?:\s+code)?|(?:log[\s-]?in|sign[\s-]?in|verification|security|reset|confirmation)\s+code))(\s*(?:is|was|:|=)\s*)\S+/gi;

export const namesOf = (users: readonly (DiscordUser | undefined)[]): string[] =>
  users.flatMap((user) => [user?.username, user?.global_name]).filter((name): name is string => Boolean(name));

/** The cleaning for one text or conversation with these names in it. */
export const cleaner = (names: readonly string[]): ((text: string) => string) => {
  const clean = cleanerFor(names);
  return (text) =>
    clean(
      text
        .replace(/<@[!&]?\d+>/g, "[player]")
        .replace(/<#\d+>/g, "[channel]")
        .replace(/<a?:(\w+):\d+>/g, ":$1:")
        .replace(SECRET, "$1$2[removed]")
    )
      .replace(/\b\d{16,21}\b/g, "[id]")
      .trim();
};

const cut = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** One line of plain text from Claude, cleaned like a player's words in case it repeats some. */
export const plainLine = (raw: string, max: number, clean: (text: string) => string = cleaner([])): string =>
  cut(clean(raw).replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim(), max);

export const hashOf = (value: unknown): string => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 32);

const everyoneIn = (messages: readonly DiscordMessage[]): string[] =>
  namesOf(messages.flatMap((message) => [message.author?.bot ? undefined : message.author, ...(message.mentions ?? [])]));

export interface Post {
  readonly title: string;
  readonly text: string;
}

/** A suggestion's title and words, cleaned. */
export const postWords = (title: string, message: DiscordMessage, gameNames: readonly string[]): Post => {
  const clean = cleaner([...everyoneIn([message]), ...gameNames]);
  return { title: cut(clean(title), 100), text: cut(clean(message.content ?? ""), MAX_MESSAGE) };
};

export interface Conversation {
  /** Oldest first, as "Player 1: ..." lines. Empty: no player has said anything. */
  readonly lines: readonly string[];
  readonly pictures: readonly DiscordAttachment[];
  /** Changes when a player's words or pictures do. */
  readonly hash: string;
  readonly clean: (text: string) => string;
}

const isPicture = (file: DiscordAttachment): boolean => /^image\/(png|jpeg|webp)\b/.test(file.content_type ?? "");

/**
 * A ticket's messages as Claude gets them. The ticket tool's own messages are
 * kept only when they carry the player's answers to its form (embed fields),
 * marked as such; greetings and buttons are left out. The team's words are
 * kept as background and never count as a player's.
 */
export const conversationOf = (
  newestFirst: readonly DiscordMessage[],
  isTeam: (userId: string) => boolean,
  gameNames: readonly string[]
): Conversation => {
  const messages = [...newestFirst].reverse();
  const clean = cleaner([...everyoneIn(messages), ...gameNames]);
  const players = new Map<string, string>();
  const lines: string[] = [];
  const pictures: DiscordAttachment[] = [];
  const said: unknown[] = [];
  for (const message of messages) {
    const author = message.author;
    if (!author) continue;
    if (author.bot || message.webhook_id) {
      const answers = (message.embeds ?? [])
        .flatMap((embed) => embed.fields ?? [])
        .filter((field) => field.value?.trim())
        .map((field) => `${clean(field.name ?? "")}: ${cut(clean(field.value ?? ""), MAX_MESSAGE)}`);
      if (answers.length === 0) continue;
      lines.push(`Ticket form: ${answers.join(" / ")}`);
      said.push(answers);
      continue;
    }
    const text = cut(clean(message.content ?? ""), MAX_MESSAGE);
    if (isTeam(author.id)) {
      if (text) lines.push(`Team: ${text}`);
      continue;
    }
    if (!players.has(author.id)) players.set(author.id, `Player ${players.size + 1}`);
    const files = message.attachments ?? [];
    const shown = files.filter(isPicture);
    pictures.push(...shown);
    const others = files.length - shown.length;
    const extras = [shown.length ? `[${shown.length} picture${shown.length > 1 ? "s" : ""}]` : "", others ? `[${others} other file${others > 1 ? "s" : ""}]` : ""];
    const line = [text, ...extras].filter(Boolean).join(" ");
    if (!line) continue;
    lines.push(`${players.get(author.id)}: ${line}`);
    said.push([text, files.map((file) => file.id)]);
  }
  // The first messages say what it is about and the last what is new: a long middle goes.
  let size = lines.reduce((sum, line) => sum + line.length, 0);
  const kept = [...lines];
  while (size > MAX_CONVERSATION && kept.length > 4) size -= kept.splice(Math.floor(kept.length / 3), 1)[0]!.length;
  return {
    lines: said.length ? kept : [],
    pictures,
    hash: hashOf(said),
    clean,
  };
};
