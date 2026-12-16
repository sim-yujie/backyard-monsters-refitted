import type { WastelandHelp, WastelandState } from "@/api/wasteland";
import { yardName } from "./wastelandMap";

/**
 * Who helped (patch 11.9, owner 16 Dec 2026): a player who called for help is
 * shown which friends were paid for helping (20% or more of their own damage,
 * within their paid helps a day), each with the damage their attack added.
 * On the yard's card, "Helped by Shiro (+34%)"; and once, in a note, the
 * helps new since the last one ("Shiro helped on Drift 3 (+34%)"). The
 * server keeps what was seen (`POST /bm/wasteland/helped/seen`), so the note
 * does not come back on another device. Pure.
 */

/** How many friends a card names before "and N more". */
export const CARD_NAMES = 3;
/** How many helps the note lists before "and N more". */
export const NOTE_LINES = 4;

const helpsOf = (state: WastelandState): readonly WastelandHelp[] =>
  // Only the own map has them; a server before patch 11.9 sends none.
  state.on && state.owner === null && Array.isArray(state.helped) ? state.helped : [];

const points = (help: WastelandHelp): string => `+${Math.max(0, Math.round(help.damage))}%`;

/** The paid helps on one yard, newest first, one per friend (a friend is paid once per yard). */
export const yardHelps = (state: WastelandState, baseid: string): WastelandHelp[] =>
  helpsOf(state).filter((help) => help.baseid === baseid);

/** The card's line: "Helped by Shiro (+34%), Kuro (+21%) and 2 more"; null with no paid help. */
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

/** The note's lines: "Shiro helped on Drift 3 (+34%)", then "and N more" past {@link NOTE_LINES}. */
export const helpedNoteLines = (state: WastelandState, helps: readonly WastelandHelp[], max = NOTE_LINES): string[] => {
  const shown = helps.length > max ? helps.slice(0, max - 1) : helps;
  const lines = shown.map((help) => {
    const yard = state.yards.find((one) => one.baseid === help.baseid);
    return `${help.username} helped on ${yard ? yardName(yard) : "your yard"} (${points(help)})`;
  });
  const more = helps.length - shown.length;
  if (more > 0) lines.push(`and ${more} more ${more === 1 ? "help" : "helps"}`);
  return lines;
};
