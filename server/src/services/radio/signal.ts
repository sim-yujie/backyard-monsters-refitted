import { SIGNALS_MOST, type RadioKind } from "../../config/RadioTowerConfig.js";
import { radioOn, wakeRadio } from "./state.js";
import type { MailDetail, NewsDetail } from "./words.js";

/**
 * What just happened, told to the Radio Tower's worker (`run.ts`) through this
 * process's memory. Nothing here touches the database, waits or throws, so an
 * attack, a mail or a friend request can neither fail nor be held up by it.
 *
 * An attack, and the jobs somebody else's request finished in a yard
 * (`tellFinished`), are told by their notice's id alone: the worker reads the
 * notice once it is committed, so one that is rolled back is never told, and at
 * a start it looks for the last half hour's notices nobody read. A mail or friend notice
 * that waits here when the server stops is lost; the game's bell still has it.
 */

export type Signal =
  | { readonly notice: string; readonly at: number }
  /** `notification.id`. */
  | { readonly finished: number; readonly at: number }
  | { readonly userid: number; readonly kind: Extract<RadioKind, "mail" | "friends">; readonly detail: MailDetail | NewsDetail; readonly at: number };

let waiting: Signal[] = [];
let lost = 0;

const add = (signal: Signal): void => {
  if (!radioOn()) return;
  if (waiting.length >= SIGNALS_MOST) {
    // The worker says so: a log line here would hold up the attack.
    lost += 1;
    return;
  }
  waiting.push(signal);
  wakeRadio();
};

export const signalAttack = (notice: string, at: number): void => add({ notice, at });
export const signalFinished = (finished: number, at: number): void => add({ finished, at });
export const signalMail = (userid: number, detail: MailDetail, at: number): void => {
  if (userid > 0) add({ userid, kind: "mail", detail, at });
};
export const signalFriend = (userid: number, detail: NewsDetail, at: number): void => {
  if (userid > 0) add({ userid, kind: "friends", detail, at });
};

/** Hands over up to `limit`, oldest first. */
export const takeSignals = (limit: number): Signal[] => waiting.splice(0, limit);
/** Not there yet, or the database failed: asked again. */
export const returnSignals = (signals: readonly Signal[]): void => {
  waiting = [...waiting, ...signals].slice(0, SIGNALS_MOST);
};
/** How many found no room since last asked. */
export const takeLost = (): number => {
  const n = lost;
  lost = 0;
  return n;
};
export const signalsWaiting = (): number => waiting.length;
export const forgetSignals = (): void => void (waiting = []);
