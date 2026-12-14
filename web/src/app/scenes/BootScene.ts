import { loginWithToken, logout, pauseSession, restoreStoredSession } from "@/api/auth";
import { maintenanceRefusal } from "@/api/maintenance";
import { banRefusal } from "@/api/moderation";
import { setSignInNotice } from "@/app/signInNotice";
import { setMaintenanceBlock } from "../maintenanceBlock";
import { Panel } from "@/ui/Panel";
import type { Scene, SceneContext } from "../SceneManager";
import { SceneName } from "../sceneName";
import { resetTokenFromLocation } from "./passwordReset";
import { openWatchYard, takeWatchYardParam } from "@/game/watchYard";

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
 */
export class BootScene implements Scene {
  private panel: Panel | null = null;

  async enter(context: SceneContext): Promise<void> {
    const status = document.createElement("div");
    status.className = "boot-status";
    status.textContent = "Starting…";

    const wrapper = document.createElement("div");
    wrapper.className = "scene-centre";

    this.panel = new Panel({ title: "Backyard Monsters", closable: false, className: "boot-panel" });
    this.panel.setContent(status);
    wrapper.append(this.panel.element);
    context.overlay.content.append(wrapper);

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

    status.textContent = "Resuming your session…";

    try {
      await loginWithToken(stored.token, stored.sessionType);
      // The watched player's yard, live, until the owner leaves it (`withWatchYardLeave`).
      if (watched !== null) await openWatchYard(watched, () => context.goTo(SceneName.YARD)).catch(() => null);
      context.goTo(SceneName.YARD);
    } catch (caught) {
      // Maintenance: the sign-in screen says so at once, and the saved
      // session is kept for its Try again (`app/maintenanceWatch.ts`).
      const maintenance = maintenanceRefusal(caught);
      if (maintenance) {
        setMaintenanceBlock(maintenance);
        pauseSession();
        context.goTo(SceneName.LOGIN);
        return;
      }
      // A ban (a ban wave's suspension too) is told on the sign-in screen at once.
      const banned = banRefusal(caught);
      if (banned) setSignInNotice(banned);
      // Expired, superseded or the server is down. Either way the player needs
      // the form; the specific reason is surfaced there when they retry.
      logout();
      context.goTo(SceneName.LOGIN);
    }
  }

  exit(): void {
    this.panel?.close();
    this.panel = null;
  }
}
