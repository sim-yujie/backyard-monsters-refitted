import { loginWithToken, logout, pauseSession, restoreStoredSession } from "@/api/auth";
import { ApiError, NetworkError } from "@/api/http";
import { maintenanceRefusal } from "@/api/maintenance";
import { banRefusal } from "@/api/moderation";
import { setSignInNotice } from "@/app/signInNotice";
import { setMaintenanceBlock } from "../maintenanceBlock";
import type { Scene, SceneContext } from "../SceneManager";
import { SceneName } from "../sceneName";
import { bootButton, bootWindow, type BootWindow } from "./bootWindow";
import { resetTokenFromLocation } from "./passwordReset";
import { openWatchYard, takeWatchYardParam } from "@/game/watchYard";

/** How often the saved sign-in is tried again while the server does not answer, and for how long (a restart takes half a minute). */
export const RETRY_EVERY_MS = 3_000;
export const RETRY_FOR_MS = 60_000;

export const RETRYING_TEXT = "Can't reach the server. Trying again…";
export const NO_ANSWER_TEXT = "The server isn't answering. You are still signed in.";

/**
 * Whether a failed sign-in says nothing about the session itself: no
 * connection, or a server (or the proxy before it) that is down or restarting.
 */
export const serverAway = (error: unknown): boolean =>
  error instanceof NetworkError || (error instanceof ApiError && error.serverStatus >= 500);

/**
 * The first screen.
 *
 * Restores a stored session if there is one and revalidates it against the
 * server, then sends the player either to their yard or to the login form.
 * The yard is where every session starts (issue #172); the Map button goes
 * on from there through `MapGateScene`. The
 * token has to go back through the login route to be checked: the server keeps
 * one valid token per account and session type in Redis, so a JWT that still
 * parses may already have been superseded.
 *
 * A server that does not answer (a page reloaded during a release) keeps the
 * saved session: the scene tries again for a minute, then offers Try again.
 * Before 23 Dec 2026 it signed the player out.
 */
export class BootScene implements Scene {
  private window: BootWindow | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;

  async enter(context: SceneContext): Promise<void> {
    const window_ = bootWindow({ title: "Backyard Monsters", words: "Starting…", family: "win-boot" });
    this.window = window_;
    context.overlay.content.append(window_.wrapper);

    // The dashboard's Live yard (`/?watchYard=<id>`, owner only), taken off
    // the address at once so it opens only this once: a reload or a restored
    // tab opens the player's own yard (patch 11.4).
    const watched = takeWatchYardParam();

    // An emailed reset link goes to the form for it, signed in or not.
    if (resetTokenFromLocation(window.location)) {
      context.goTo(SceneName.LOGIN);
      return;
    }

    const stored = restoreStoredSession();
    if (!stored) {
      context.goTo(SceneName.LOGIN);
      return;
    }

    window_.working("Welcome back…");

    await this.resume(context, stored, watched, Date.now() + RETRY_FOR_MS);
  }

  /** Signs in with the saved session, again and again until `until` while the server is away. */
  private async resume(context: SceneContext, stored: NonNullable<ReturnType<typeof restoreStoredSession>>, watched: ReturnType<typeof takeWatchYardParam>, until: number): Promise<void> {
    try {
      await loginWithToken(stored.token, stored.sessionType);
      // The watched player's yard, live, until the owner leaves it (`withWatchYardLeave`).
      if (watched !== null) await openWatchYard(watched, () => context.goTo(SceneName.YARD)).catch(() => null);
      context.goTo(SceneName.YARD);
    } catch (caught) {
      // Left while the request was out: nothing here to show it on.
      if (!this.window) return;
      // Maintenance: the sign-in screen says so at once, and the saved
      // session is kept for its Try again (`app/maintenanceWatch.ts`).
      const maintenance = maintenanceRefusal(caught);
      if (maintenance) {
        setMaintenanceBlock(maintenance);
        pauseSession();
        context.goTo(SceneName.LOGIN);
        return;
      }
      if (serverAway(caught)) {
        if (Date.now() < until) {
          this.window.working(RETRYING_TEXT);
          this.retry = setTimeout(() => void this.resume(context, stored, watched, until), RETRY_EVERY_MS);
          return;
        }
        this.window.failed(NO_ANSWER_TEXT, bootButton("Try again", () => {
          this.window?.working(RETRYING_TEXT);
          void this.resume(context, stored, watched, Date.now() + RETRY_FOR_MS);
        }));
        return;
      }
      // A ban (a ban wave's suspension too) is told on the sign-in screen at once.
      const banned = banRefusal(caught);
      if (banned) setSignInNotice(banned);
      // Expired or superseded: the player needs the form; the specific reason
      // is surfaced there when they retry.
      logout();
      context.goTo(SceneName.LOGIN);
    }
  }

  exit(): void {
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    this.window?.panel.close();
    this.window = null;
  }
}
