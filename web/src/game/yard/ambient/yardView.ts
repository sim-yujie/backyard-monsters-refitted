/**
 * Daydream (owner, 5 Dec 2026): a hands-free screen to leave on while
 * working. Modern look, own main yard only.
 *
 * Opening it goes offline as the Away screen does (`App.ts`: every request
 * held, world chat stopped, the presence ping, protection and bot checks and
 * maintenance watch paused, so the player reads as offline and the server
 * hears nothing at all), but the main yard stays alive on screen: weather,
 * day and night, the living ground, the monsters wandering, the buildings'
 * animations. The HUD hides; a tap shows a small "Back to game" bar, which
 * reloads the game, as the Away screen's Reconnect does. Only here does the
 * Settings Time pick show (owner, 6 Dec 2026); normal play is always day
 * (`yardChoice.ts` `yardMinutes`). The yard music
 * stops; only the weather sounds play (if their switch is on). The camera
 * drifts slowly round the yard, the screen is kept awake (Screen Wake Lock,
 * where the browser has it) and the idle disconnect is held off.
 *
 * Two sides meet here: the yard screen, which can show it
 * ({@link offerYardView}, only while the own Modern main yard is up), and the
 * app, which takes the game offline ({@link setYardViewDisconnect}). The More
 * fan's Daydream bubble (`ui/yard/DaydreamButton.ts`; owner, 5 Dec 2026: it
 * left the account menu) and the idle warning's offer ask
 * {@link yardViewAvailable} and call {@link enterYardView}.
 *
 * (The code keeps its first name, Yard view, in `yardView*`; players read
 * "Daydream".)
 */

import { livingYardOn } from "./ship";

export interface YardViewHost {
  /** Hides the HUD, starts the drift, wake lock and Back bar. */
  enter(): void;
  /** Whether it can open right now (not while the planner or a compare is open); always, without. */
  ready?(): boolean;
}

let host: YardViewHost | null = null;
let disconnect: (() => void) | null = null;
let active = false;
const listeners = new Set<(available: boolean) => void>();

const tell = (): void => {
  const available = yardViewAvailable();
  for (const listener of listeners) listener(available);
};

/** The yard screen offers Daydream (null: it no longer can). Returns the withdrawal. */
export const offerYardView = (next: YardViewHost | null): (() => void) => {
  host = next;
  tell();
  return () => {
    if (host !== next) return;
    host = null;
    tell();
  };
};

/** The app's half: goes offline as the Away screen does, without leaving the yard. */
export const setYardViewDisconnect = (run: (() => void) | null): void => {
  disconnect = run;
  tell();
};

/**
 * Whether Daydream can open now (the own Modern main yard is up, not already
 * in it). Never in a production build with the living yard switched off (`ship.ts`).
 */
export const yardViewAvailable = (): boolean =>
  livingYardOn() && host !== null && disconnect !== null && !active && (host.ready?.() ?? true);

/**
 * The yard screen's state changed in a way {@link YardViewHost.ready} reads
 * (its yard loaded, the planner opened or closed, the attack lock came or
 * went): tells the listeners whether Daydream can open now.
 */
export const yardViewChanged = (): void => tell();

/** Whether Daydream is open. */
export const yardViewActive = (): boolean => active;

/** Hears when Daydream comes and goes as an option; returns the unsubscribe. */
export const onYardViewAvailable = (listener: (available: boolean) => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Opens Daydream. False (and nothing done) when it is not available. */
export const enterYardView = (): boolean => {
  if (!yardViewAvailable()) return false;
  const yard = host!;
  active = true;
  disconnect!();
  yard.enter();
  tell();
  return true;
};

/**
 * Daydream closed without the reload (the yard screen went away under it):
 * the yard goes back to the day (owner, 6 Dec 2026, `yardChoice.ts`). The
 * Back bar's reload starts the page over, which closes it too.
 */
export const leaveYardView = (): void => {
  if (!active) return;
  active = false;
  tell();
};

/** Forgets everything (tests). */
export const resetYardViewForTests = (): void => {
  host = null;
  disconnect = null;
  active = false;
  listeners.clear();
};
