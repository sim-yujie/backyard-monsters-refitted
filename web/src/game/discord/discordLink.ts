import { getSession } from "@/api/auth";
import type { DiscordLinkView } from "@/api/discordLink";
import { getEvents } from "@/api/events";

/**
 * What this page knows of the player's "Connect Discord": set from the Events
 * answer when the yard opens and after each step in the window. Null while the
 * feature is off, and then every place keeps its plain "Join the Discord".
 */
let current: { readonly userid: number | null; readonly view: DiscordLinkView | null } = { userid: null, view: null };
const listeners = new Set<() => void>();
const goalListeners = new Set<() => void>();

const me = (): number | null => getSession()?.userId ?? null;

/** The view for the player signed in now (never the last one's). */
export const discordLink = (): DiscordLinkView | null => (current.userid === me() ? current.view : null);

export const setDiscordLink = (view: DiscordLinkView | null): void => {
  current = { userid: me(), view };
  for (const listener of listeners) listener();
};

export const onDiscordLink = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** The goal "Fan-Tastic" is done: the yard asks again, for the badge on Goals. */
export const onDiscordGoal = (listener: () => void): (() => void) => {
  goalListeners.add(listener);
  return () => void goalListeners.delete(listener);
};

/** The goal's id in the book (`server/src/game-data/goals.ts`). */
export const DISCORD_GOAL = "FAN";

/** The Shiny of "Fan-Tastic" still to be collected in Goals, as the yard's Goals last read it; 0 for none. */
let waiting: { readonly userid: number | null; readonly shiny: number } = { userid: null, shiny: 0 };
export const discordShinyWaiting = (): number => (waiting.userid === me() ? waiting.shiny : 0);
export const setDiscordShinyWaiting = (shiny: number): void => void (waiting = { userid: me(), shiny });

/** The yard's Goals, opened with "Fan-Tastic" on top; null where there are none (an outpost, a visit). */
let goalsDoor: (() => void) | null = null;
export const setDiscordGoalDoor = (show: () => void): (() => void) => {
  goalsDoor = show;
  return () => {
    if (goalsDoor === show) goalsDoor = null;
  };
};
export const discordGoalDoor = (): (() => void) | null => goalsDoor;

export const discordGoalDone = (): void => {
  for (const listener of goalListeners) listener();
};

/** Asks the server whether the player is connected by now (another window or their Discord app did it): null while not, otherwise the Shiny that connecting left in Goals. */
export const readDiscordLinked = async (): Promise<{ readonly waiting: number } | null> => {
  const promised = discordLink()?.shiny ?? 0;
  setDiscordLink((await getEvents()).discordLink ?? null);
  const now = discordLink();
  if (!now?.linked) return null;
  // Still promised: this Discord account earned it before, for another game account.
  const waiting = now.shiny === 0 ? promised : 0;
  if (waiting > 0) discordGoalDone();
  return { waiting };
};
