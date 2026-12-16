/**
 * The Ticker Dock (owner, beta 12, 15 Dec 2026: "Trial Ticker Dock but I might
 * not like it and revert so take note"): World chat's look from neon's design
 * round 2, in place of the see-through box in the top-left corner.
 *
 * Folded, the chat is a two-line ticker of the room's newest lines on the
 * HUD's painted plate, with the painted speech bubble, a count of lines that
 * came in since it was folded and an "@" when one of them names the player.
 * Open (owner, beta 12, 16 Dec 2026: "Chat look and feel doesn't match the
 * theme at all"), it is a game window in the player's look, Modern's steel or
 * Classic's parchment (skin.css): the "Chat" sign on its top edge, the
 * painted close disc (which folds it back to the ticker), the room tabs, the
 * lines with the speaker's picture and level, @names picked out, and the
 * input with the Send plate. There is no full-screen mode any more.
 *
 * Where it sits (chat-ticker.css): on an iPad or a PC (owner's pick, layout
 * A of three, 16 Dec 2026), the yard switcher's capsule moves to the top
 * left, the ticker takes its place over Map and Friends and the open chat
 * grows up out of it, the yards list opening beside it. On a phone, either
 * way up, a bottom sheet: folded the ticker just above the dock, open half
 * way up (clear of the dock) or to the whole screen, dragged by its head.
 *
 * TO GO BACK to the old World chat box: set {@link CHAT_TICKER} to false.
 * Every Ticker Dock rule is under `.chat-box--ticker`, which the box then
 * never carries, so the old box draws exactly as before.
 */
export const CHAT_TICKER = true;

/** The Ticker Dock's words: its buttons' names, its window's sign and its marks' tooltips. */
export const CHAT_TICKER_TEXT = {
  open: "Open world chat",
  fold: "Fold world chat away",
  /** The open chat's sign: "Chat", as World would be wrong in the Alliance room (astra, 16 Dec 2026). */
  title: "Chat",
  /** The close disc (its name starts "Close", as every window's does). */
  close: "Close chat",
  newLines: (count: number): string => (count === 1 ? "1 new line" : `${count} new lines`),
  mentioned: "Someone mentioned you",
} as const;

/** "[45] Bob" → "Bob"; a name with no level stays as it is. */
export const nameOnly = (displayName: string): string => displayName.replace(/^\[\d+\]\s*/, "");

/** "[45] Bob" → "45"; null when the name carries no level. */
export const levelOf = (displayName: string): string | null => /^\[(\d+)\]/.exec(displayName)?.[1] ?? null;

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether `body` names `username` with an "@" ("@Bob", "hey @bob!"), not inside a longer name. */
export const mentions = (body: string, username: string | null): boolean => {
  if (!username) return false;
  return new RegExp(`(^|[^\\w@])@${escapeRegExp(username)}(?![\\w])`, "i").test(body);
};

/** An "@name" in a line: letters, digits and underscores after the "@". */
const AT_NAME = /(^|[^\w@])(@\w+)/g;

/**
 * A line's words with every "@name" in its own span (`chat-line__at`), the
 * player's own name marked `chat-line__at--me`; the text reads the same.
 */
export const atNodes = (text: string, username: string | null): Node[] => {
  const nodes: Node[] = [];
  let from = 0;
  for (const match of text.matchAll(AT_NAME)) {
    const lead = match[1] ?? "";
    const at = match[2] ?? "";
    const start = (match.index ?? 0) + lead.length;
    if (start > from) nodes.push(document.createTextNode(text.slice(from, start)));
    const span = document.createElement("span");
    span.className = "chat-line__at";
    if (username && at.slice(1).toLowerCase() === username.toLowerCase()) span.classList.add("chat-line__at--me");
    span.textContent = at;
    nodes.push(span);
    from = start + at.length;
  }
  if (from < text.length) nodes.push(document.createTextNode(text.slice(from)));
  return nodes;
};
