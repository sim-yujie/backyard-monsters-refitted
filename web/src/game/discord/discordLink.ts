import { getSession } from "@/api/auth";
import type { DiscordLinkView } from "@/api/discordLink";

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

export const discordGoalDone = (): void => {
  for (const listener of goalListeners) listener();
};
