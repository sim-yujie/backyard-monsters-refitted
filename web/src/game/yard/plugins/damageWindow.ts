import { repairActions, type RepairActions } from "@/api/yardRepair";
import { ARM_TRAPS_KEY, armTrapsAction } from "@/api/yardTraps";
import { quietLogin } from "@/game/quietLogin";
import { playEffect } from "@/game/sound/sound";
import { unrepairedCount } from "@/game/yard/repair";
import { armOffer } from "@/game/yard/usedTraps";
import { devShowDamageWindow, openDamageWindow, type DamageWindow } from "@/ui/yard/DamageWindow";
import { YARD_PLUGINS, type YardMounts, type YardPlugin } from "../yardPlugins";
import { screenBusy } from "./announcements";

/**
 * Own-yard plugin for Flash's "Call the repairman!" window
 * (`ui/yard/DamageWindow.ts`; Flash `client/scripts/BASE.as:2063-2110`): on
 * each visit to an own yard (main, outpost or Inferno) with buildings below
 * full health and not repairing, it opens once, as Flash did on each base
 * load in build mode. It replaces the "Your yard was attacked" banner (owner,
 * Review Desk 9 Dec 2026).
 *
 * It takes its turn with the yard's other pop-ups (`screenBusy`, as the
 * announcements, the weekend pop-up and the team notice do): it waits while
 * Bob's guided start, another pop-up (a raid's alert or result, "What's
 * new"), Bob talking or the Planner has the screen, and once open it is a
 * pop-up itself, so they wait for it. It looks first {@link FIRST_LOOK_MS}
 * after the yard mounts, ahead of the announcements' 1.5 s, so the yard's
 * own state comes before news, and again every {@link RETRY_MS} while busy.
 * Nothing is left to show when the count is 0 by then (a repair from the
 * building panel, or another device's).
 *
 * A wild monster fight is its own scene and a visit to someone else's yard
 * mounts no plugins, so neither shows it. A test server's quiet login keeps
 * it shut like the other pop-ups that open by themselves (`quietLogin.ts`),
 * except with the dev switch `?damageWindow=1`, for pictures.
 *
 * **Start the repairs** is Repair all (`POST /bm/yard/repair` `all=1`), with
 * Flash's `repair1` sound. **Repair Now** starts the same repairs and opens
 * the Shop on its Repairs card (Flash's `STORE.ShowB(3, 1, ["FIX"])`), where
 * Repair everything now (`FIX`) is priced as the building panel prices it.
 *
 * Used traps alone never open it (owner, 22 Dec 2026: no pop-up for them);
 * when damage does, its Arm all button arms them (`usedTraps.ts`).
 */

/** When it first looks, after the yard mounts. */
export const FIRST_LOOK_MS = 800;
/** How often it looks again while something else has the screen. */
export const RETRY_MS = 1_000;
/** A refused Repair all's line in the yard's notices. */
export const DAMAGE_NOTICE = "yard-damage";

export interface DamageWindowDeps {
  readonly actions?: RepairActions;
  readonly arm?: typeof armTrapsAction;
  readonly open?: typeof openDamageWindow;
  readonly busy?: () => boolean;
  readonly sound?: () => void;
  /** Whether it may open by itself: not under a test server's quiet login, unless the dev switch says so. */
  readonly allowed?: () => boolean;
}

/** Flash's `SOUNDS.Play("repair1", 0.25)`. */
const repairSound = (): void => playEffect("repair1");

export const damageWindowPlugin =
  (deps: DamageWindowDeps = {}): YardPlugin =>
  (mounts: YardMounts) => {
    const { store, notices } = mounts;
    const allowed = deps.allowed ?? (() => !quietLogin() || devShowDamageWindow());
    if (!allowed()) return;
    const actions = deps.actions ?? repairActions(store);
    const arm = deps.arm ?? armTrapsAction;
    const open = deps.open ?? openDamageWindow;
    const busy = deps.busy ?? (() => screenBusy(mounts));
    const sound = deps.sound ?? repairSound;
    const count = (): number => unrepairedCount(store.save, store.now());

    let timer: ReturnType<typeof setTimeout> | null = null;
    let view: DamageWindow | null = null;
    let unsubscribe: (() => void) | null = null;
    let done = false;

    const stopWatching = (): void => {
      unsubscribe?.();
      unsubscribe = null;
    };

    const repairAll = async (): Promise<void> => {
      const result = await actions.all();
      if (result.ok || (result.refusal.local && result.refusal.reason === "notDamaged")) return;
      notices.show(DAMAGE_NOTICE, result.refusal.message, { level: "error", timeoutMs: 6_000 });
    };

    const armAll = async (): Promise<void> => {
      const offer = armOffer(store);
      if (!offer) return;
      const result = await arm(store, offer.ids);
      if (result.ok || (result.refusal.local && result.refusal.reason === "notUsed")) return;
      notices.show(DAMAGE_NOTICE, result.refusal.message, { level: "error", timeoutMs: 6_000 });
    };

    const answered = (then?: () => void): void => {
      done = true;
      view = null;
      stopWatching();
      void repairAll();
      then?.();
    };

    const look = (): void => {
      timer = null;
      if (done) return;
      if (count() === 0) {
        // Nothing waiting this visit: repaired before it could show.
        done = true;
        return;
      }
      if (busy()) {
        timer = setTimeout(look, RETRY_MS);
        return;
      }
      done = true;
      view = open({
        container: mounts.overlay.modal,
        count: count(),
        arm: armOffer(store),
        onArm: () => void armAll(),
        onStart: () =>
          answered(() => {
            sound();
          }),
        onRepairNow: () => answered(() => mounts.scene.openShop("repairs")),
      });
      // The count follows the store while it is open; it goes by itself once
      // nothing is left to start (another device repaired them).
      unsubscribe = store.subscribe(() => {
        if (!view) return;
        const now = count();
        if (now > 0) {
          view.setCount(now);
          view.setArm(armOffer(store), store.isRunning(ARM_TRAPS_KEY));
          return;
        }
        view.close();
        view = null;
        stopWatching();
      });
    };

    timer = setTimeout(look, FIRST_LOOK_MS);

    return () => {
      done = true;
      if (timer !== null) clearTimeout(timer);
      timer = null;
      stopWatching();
      view?.close();
      view = null;
    };
  };

/** The one the own yard mounts. */
export const damageWindowYardPlugin = damageWindowPlugin();

YARD_PLUGINS.push(damageWindowYardPlugin);
