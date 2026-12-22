import type { WastelandHelp, WastelandState } from "@/api/wasteland";
import type { FameTo } from "@/api/fame";
import { yardName } from "./wastelandMap";

/**
 * Who helped (patch 11.9, owner 16 Dec 2026): a player who called for help is
 * shown which friends helped, each with the damage their attacks on the yard
 * added. From patch 11.10 every friend whose attacks on the yard added up to
 * the run's `helperMinDamage` (20%), paid Shiny or not, the same way (the
 * server sends only those). On the yard's card, "Helped by Shiro (+34%)";
 * and once, in a note, the helps new since the last one ("Shiro helped on
 * Drift 3 (+34%)"). The helper is thanked once too ("Your help on
 * uwupeasant's Gate 2 did +34%"). The server keeps what was seen
 * (`POST /bm/wasteland/helped/seen`, `/thanks/seen`), so neither note comes
 * back on another device. Pure.
 */

/** How many friends a card names before "and N more". */
export const CARD_NAMES = 3;
/** How many helps the note lists before "and N more". */
export const NOTE_LINES = 4;

const helpsOf = (state: WastelandState): readonly WastelandHelp[] =>
  // Only the own map has them; a server before patch 11.9 sends none.
  state.on && state.owner === null && Array.isArray(state.helped) ? state.helped : [];

const points = (help: WastelandHelp): string => `+${Math.max(0, Math.round(help.damage))}%`;

/** The helps on one yard, newest first, one per friend (the server sums a friend's attacks on a yard). */
export const yardHelps = (state: WastelandState, baseid: string): WastelandHelp[] =>
  helpsOf(state).filter((help) => help.baseid === baseid);

/** The card's line: "Helped by Shiro (+34%), Kuro (+21%) and 2 more"; null with no help. */
export const helpedByWords = (helps: readonly WastelandHelp[], max = CARD_NAMES): string | null => {
  if (helps.length === 0) return null;
  const named = helps.slice(0, max).map((help) => `${help.username} (${points(help)})`);
  const more = helps.length - named.length;
  if (more > 0) return `Helped by ${named.join(", ")} and ${more} more`;
  if (named.length === 1) return `Helped by ${named[0]}`;
  return `Helped by ${named.slice(0, -1).join(", ")} and ${named[named.length - 1]}`;
};

/** The helps the note has not shown yet, newest first. */
export const newHelps = (state: WastelandState): WastelandHelp[] => helpsOf(state).filter((help) => !help.seen);

/** What the note marks seen: the newest help it shows (a help landing later stays new). */
export const newestAt = (helps: readonly WastelandHelp[]): number => helps.reduce((most, help) => Math.max(most, help.at), 0);

const yardWords = (state: WastelandState, baseid: string): string | null => {
  const yard = state.yards.find((one) => one.baseid === baseid);
  return yard ? yardName(yard) : null;
};

const noteLines = (helps: readonly WastelandHelp[], max: number, line: (help: WastelandHelp) => string): string[] => {
  const shown = helps.length > max ? helps.slice(0, max - 1) : helps;
  const lines = shown.map(line);
  const more = helps.length - shown.length;
  if (more > 0) lines.push(`and ${more} more ${more === 1 ? "help" : "helps"}`);
  return lines;
};

/** The note's lines: "Shiro helped on Drift 3 (+34%)", then "and N more" past {@link NOTE_LINES}. */
export const helpedNoteLines = (state: WastelandState, helps: readonly WastelandHelp[], max = NOTE_LINES): string[] =>
  noteLines(helps, max, (help) => `${help.username} helped on ${yardWords(state, help.baseid) ?? "your yard"} (${points(help)})`);

/** One friend's help in the note that offers fame: the name over "Drift 3 · +34%", and who the button gives to. */
export interface HelpedFameRow {
  readonly name: string;
  readonly detail: string;
  readonly to: FameTo | null;
}

/**
 * The note's lines as rows with "Give fame" (beta 13), only for a friend the
 * player can give it to now, and each friend once. Empty with nobody to offer
 * it for: the note keeps its plain lines.
 */
export const helpedNoteFame = (state: WastelandState, helps: readonly WastelandHelp[], max = NOTE_LINES): HelpedFameRow[] => {
  const offered = new Set<number>();
  const rows = (helps.length > max ? helps.slice(0, max - 1) : helps).map((help): HelpedFameRow => {
    const row = { name: help.username, detail: `${yardWords(state, help.baseid) ?? "Your yard"} · ${points(help)}` };
    if (help.fame !== true || help.userid === undefined || offered.has(help.userid)) return { ...row, to: null };
    offered.add(help.userid);
    return { ...row, to: { userid: help.userid, username: help.username } };
  });
  return offered.size > 0 ? rows : [];
};

/**
 * The player's own helps not thanked yet (patch 11.10, owner 16 Dec 2026),
 * newest first: the server sends them on the player's own map while the run
 * is on (a friend's map is their called yard alone, patch 11.10).
 */
export const newThanks = (state: WastelandState): WastelandHelp[] =>
  state.on && state.owner === null && Array.isArray(state.thanks) ? state.thanks.filter((help) => !help.seen) : [];

/** The thank-you note's lines: "Your help on uwupeasant's Gate 2 did +34%", then "and N more" past {@link NOTE_LINES}. */
export const thanksNoteLines = (state: WastelandState, helps: readonly WastelandHelp[], max = NOTE_LINES): string[] =>
  noteLines(helps, max, (help) => {
    const yard = yardWords(state, help.baseid);
    return `Your help on ${help.username}'s ${yard ?? "yard"} did ${points(help)}`;
  });
