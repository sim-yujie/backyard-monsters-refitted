/**
 * The Ticker Dock (owner, beta 12, 15 Dec 2026: "Trial Ticker Dock but I might
 * not like it and revert so take note"): World chat's look from neon's design
 * round 2, in place of the see-through box in the top-left corner.
 *
 * Folded, the chat is a two-line ticker of the room's newest lines, with a
 * count of lines that came in since it was folded and an "@" when one of them
 * names the player. Open, it is a parchment dock: the room tabs on one row,
 * the lines with the speaker's picture and level beside them, @names picked
 * out, and the input. A button takes it full screen.
 *
 * Where it sits (chat-ticker.css): on a phone held upright, folded under the
 * "?" and open in the middle band between the Events door and More; on its
 * side, folded in the bottom strip between Friends and Collect all and open
 * in the middle; on an iPad or a PC, folded beside Friends and open in the
 * bottom-left corner above the yard switcher. None of it covers a button.
 *
 * TO GO BACK to the old World chat box: set {@link CHAT_TICKER} to false.
 * Every Ticker Dock rule is under `.chat-box--ticker`, which the box then
 * never carries, so the old box draws exactly as before.
 */
export const CHAT_TICKER = true;

/** The Ticker Dock's words: its buttons' names and its marks' tooltips. */
export const CHAT_TICKER_TEXT = {
  open: "Open world chat",
  fold: "Fold world chat away",
  full: "Full screen chat",
  leaveFull: "Leave full screen",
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

const SVG = "http://www.w3.org/2000/svg";

/** The Ticker Dock's few drawn marks: a speech bubble, a chevron, and full screen in and out. */
export type TickerIcon = "bubble" | "chevron" | "expand" | "shrink";

const PATHS: Record<TickerIcon, string> = {
  bubble:
    "M3 4.5A2.5 2.5 0 0 1 5.5 2h9A2.5 2.5 0 0 1 17 4.5v6A2.5 2.5 0 0 1 14.5 13H9l-3.6 3.1A.55.55 0 0 1 4.5 15.7V13A2.5 2.5 0 0 1 3 10.5v-6Z",
  chevron: "M5 12.5l5-5 5 5",
  expand: "M3 7.5V3h4.5M12.5 3H17v4.5M17 12.5V17h-4.5M7.5 17H3v-4.5",
  shrink: "M7.5 3v4.5H3M17 7.5h-4.5V3M12.5 17v-4.5H17M3 12.5h4.5V17",
};

/** One of {@link TickerIcon}, drawn in the text's colour. */
export const tickerIcon = (name: TickerIcon, size: number, className: string): SVGSVGElement => {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 20 20");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", className);
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", PATHS[name]);
  if (name === "bubble") path.setAttribute("fill", "currentColor");
  else {
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "2.4");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
  }
  svg.append(path);
  return svg;
};
