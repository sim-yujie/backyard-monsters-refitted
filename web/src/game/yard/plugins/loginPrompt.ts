import { getAuthToken } from "@/api/http";
import { loginTipApi, type LoginTipApi } from "@/api/loginTip";
import { emergencePlaying } from "@/game/inferno/emergenceHold";
import { nextTip, TIP_KINDS, tipOf, type LoginTip, type TipKind } from "@/game/loginPrompt/loginTips";
import { yardAttack } from "@/game/presence/yardAttack";
import { quietLogin } from "@/game/quietLogin";
import { sceneLocked } from "@/game/raid/frostChain";
import { raidWatch } from "@/game/raid/raidWatch";
import { raidOnYard } from "@/game/raid/raidYardFlow";
import { yardViewActive } from "@/game/yard/ambient/yardView";
import { openLoginPrompt } from "@/ui/loginPrompt/LoginPrompt";
import { MonstersTabId } from "@/ui/monsters/monstersTab";
import type { Popup } from "@/ui/Popup";
import { YARD_PLUGINS, type YardMounts, type YardPlugin } from "../yardPlugins";
import { screenBusy } from "./announcements";

/**
 * Own-yard plugin for the login tip (beta 13, owner 22 and 24 Dec 2026):
 * after each login, a small window suggests one useful thing (`game/loginPrompt/`).
 *
 * - **Whether.** The load's `logintip` names the kinds that may show; the
 *   server puts them in turn (longest ago first), keeps the player's "Don't
 *   remind me again today", and leaves it out
 *   below level 10 and in the guided start. Never on a quiet login, an outpost or
 *   the Inferno yard, and no plugin mounts on a visit or in a battle.
 * - **When.** Once nothing else has the screen for {@link SETTLE_MS} on end:
 *   the Notice Board first (`screenBusy`), then every other pop-up and window,
 *   a raid, an attack on the yard, Daydream. It is a pop-up itself, so the
 *   others wait for it; a window or a raid that comes anyway takes it down.
 * - **Which.** Picked at that moment, never before, and again after the
 *   server's answer: a job started meanwhile gives another tip or none.
 * - **Once a login.** One free moment decides it: shown, refused by the server
 *   or nothing to suggest, it does not come back before the next login.
 * - **Shown** is told to the server once the browser has drawn it.
 */

const LOOK_MS = 400;
/** The screen is free this long before the tip comes, so it does not land on the heels of the board. */
export const SETTLE_MS = 1_200;
/** A "shown" or "quiet" that did not reach the server is sent once more after this. */
export const SHOWN_RETRY_MS = 3_000;

/** The login (its token) whose tip is decided. */
let decidedFor: string | null | undefined;

/** Forgets the login decided, for tests. */
export const resetLoginPrompt = (): void => {
  decidedFor = undefined;
};

/**
 * Dev only: `?loginTip=locker` (or any kind) opens that tip, idle or not, on a
 * quiet login too, and tells the server nothing; for pictures. Null in a release build.
 */
export const devLoginTip = (search: string = window.location.search): TipKind | null =>
  import.meta.env.DEV ? (TIP_KINDS.find((kind) => kind === new URLSearchParams(search).get("loginTip")) ?? null) : null;

/** Whether any window but the tip itself is showing. */
const windowOpen = (): boolean =>
  [...document.querySelectorAll<HTMLElement>(".overlay .panel")].some(
    (panel) => !panel.closest(".login-prompt") && panel.getClientRects().length > 0,
  );

const JOB_TAB: Readonly<Record<Exclude<TipKind, "upgrade">, MonstersTabId>> = {
  locker: MonstersTabId.UNLOCK,
  academy: MonstersTabId.TRAIN,
  lab: MonstersTabId.LAB,
  hatchery: MonstersTabId.HATCH,
};

/** Opens the tip's own building: its job with the monster picked, or its Upgrade tab. */
export const followTip = (tip: LoginTip, scene: Pick<YardMounts["scene"], "openMonsters" | "openUpgrade">): void => {
  if (tip.kind === "upgrade") {
    scene.openUpgrade(tip.building.id);
    return;
  }
  scene.openMonsters(JOB_TAB[tip.kind], {
    buildingId: tip.building.id,
    ...(tip.monster && { monster: tip.monster.id }),
  });
};

export interface LoginPromptDeps {
  readonly api?: LoginTipApi;
  /** What a tip is picked with; the yard's store and `nextTip`. */
  readonly pick?: (kinds: readonly TipKind[]) => LoginTip | null;
}

export const loginPromptPlugin =
  ({ api = loginTipApi, pick }: LoginPromptDeps = {}): YardPlugin =>
  (mounts) => {
    const { store, scene, overlay } = mounts;
    if (store.kind !== "main") return;
    const forced = devLoginTip();
    const login = getAuthToken();
    const kinds = store.save.logintip ?? [];
    if (!forced && (quietLogin() || decidedFor === login || kinds.length === 0)) return;

    const choose = pick ?? ((some: readonly TipKind[]) => nextTip(some, store));
    let popup: Popup | null = null;
    let freeSince: number | null = null;
    let asking = false;
    let stopped = false;

    const stop = (): void => {
      stopped = true;
      window.clearInterval(timer);
    };
    /** This login has had its chance. */
    const decided = (): void => {
      decidedFor = login;
    };

    /** Something the tip must never be over, pop-ups apart (it is one itself). */
    const interrupted = (): boolean =>
      windowOpen() ||
      sceneLocked() ||
      emergencePlaying() ||
      yardAttack.current !== null ||
      (raidWatch.current !== null && raidOnYard(raidWatch.current, "main")) ||
      yardViewActive() ||
      scene.plannerOpen() ||
      scene.carrying();
    const busy = (): boolean => document.visibilityState === "hidden" || screenBusy(mounts) || interrupted();

    /** Sends it, and once more when it did not get through. */
    const sendTwice = (send: () => Promise<unknown>): void => {
      void send().catch(() => {
        window.setTimeout(() => void send().catch(() => undefined), SHOWN_RETRY_MS);
      });
    };

    const closed = (quiet: boolean): void => {
      stop();
      if (quiet && !forced) sendTwice(() => api.quiet());
    };

    const open = (tip: LoginTip): void => {
      decided();
      const opened = openLoginPrompt(overlay.modal, { tip, onGo: () => followTip(tip, scene), onClose: closed });
      popup = opened;
      if (forced) return;
      // The second frame starts once the first, with the window in it, is drawn.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (opened.element.isConnected) sendTwice(() => api.shown(tip.kind));
        }),
      );
    };

    const ask = async (): Promise<void> => {
      if (!choose(kinds)) {
        decided();
        stop();
        return;
      }
      asking = true;
      const allowed = await api.claim().catch(() => []);
      asking = false;
      if (stopped) return;
      if (allowed.length > 0 && busy()) {
        // Something came while the server answered: wait for it, then ask again.
        freeSince = null;
        return;
      }
      const tip = choose(allowed);
      if (tip) {
        open(tip);
        return;
      }
      decided();
      stop();
    };

    const look = (): void => {
      if (popup) {
        if (interrupted()) popup.close();
        return;
      }
      if (asking) return;
      if (busy()) {
        freeSince = null;
        return;
      }
      freeSince ??= Date.now();
      if (Date.now() - freeSince < SETTLE_MS) return;
      if (!forced) {
        void ask();
        return;
      }
      const tip = tipOf(forced, store, true);
      if (tip) open(tip);
      else stop();
    };
    const timer = window.setInterval(look, LOOK_MS);

    return () => {
      stop();
      popup?.close();
    };
  };

YARD_PLUGINS.push(loginPromptPlugin());
