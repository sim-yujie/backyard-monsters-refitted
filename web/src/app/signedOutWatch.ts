import { isSignedOutRefusal, type ApiError } from "@/api/http";

/**
 * A running game whose sign-in is gone (beta 10, server fix 1): another tab
 * or device signed in with the same account, the session ran out, or the
 * player was banned. The first refusal that says so, for the session in use,
 * takes the player to the sign-in screen once, saying why; every request
 * still carrying the old token is refused in the browser from then on
 * (`api/http.ts`), so nothing keeps asking the server.
 *
 * The saved session is kept (`pauseSession`), not wiped: it may already hold
 * the newer tab's token, and the sign-in screen does not reuse it by itself,
 * so two open tabs never sign each other out in a loop.
 */

export const SIGNED_OUT_TEXT = "You were signed out: this account signed in somewhere else, or the session ran out. Sign in again.";

export interface SignedOutWatchDeps {
  /** Every refused request (`api/http.ts` `onRefusal`). */
  readonly onRefusal: (listener: (error: ApiError) => void) => () => void;
  /** The token in use now (`getAuthToken`). */
  readonly currentToken: () => string | null;
  /** The token the server last said is signed out (`signedOutToken`). */
  readonly lostToken: () => string | null;
  /** Stops the game's own watchers, puts the session aside and opens the sign-in screen. */
  readonly signOut: () => void;
}

/** Starts watching; returns the stop. */
export const watchSignedOut = (deps: SignedOutWatchDeps): (() => void) => {
  let handled: string | null = null;
  return deps.onRefusal((error) => {
    if (!isSignedOutRefusal(error)) return;
    const token = deps.currentToken();
    // A refusal for an older token (a request from before a new sign-in), or one already handled.
    if (token === null || token !== deps.lostToken() || token === handled) return;
    handled = token;
    deps.signOut();
  });
};
