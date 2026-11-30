import { cannonOffer } from "@/game/events/clearPicks";
import { BLACK_SPURTZ_TYPE, SPURTZ_TYPE } from "@/game/yard/spurtzReward";
import { openClearPick } from "./ClearPrizePopup";

/**
 * The layout check's way to the event clear's pick pop-up (web/e2e/layout)
 * at its busiest: Brukkarg War cleared, 2 prizes waiting, a level 5 plain
 * Spurtz Cannon standing, so three prizes (another cannon, Gold, a crystal),
 * 3 crystals held; nothing is sent. Installed as
 * `window.__clearPick(state)` in a dev build or one built with
 * VITE_LAYOUT_CHECK=1, never in a release build. Returns its close.
 */
export const previewClearPick = (container: HTMLElement, state: "pick" | "crystal" = "pick"): (() => void) => {
  // One plain cannon won and standing: its tier up, another, or a crystal; or two Black: the crystal only.
  const rewards = { spurtzCannons: { id: "spurtzCannons", value: state === "crystal" ? [3, 3] : [1] } };
  const popup = openClearPick({
    container,
    clear: { run: "brukwar-preview", event: "brukwar", clearedAt: 0, pick: null },
    waiting: 2,
    offer: cannonOffer(rewards, [
      { id: 52, type: state === "crystal" ? BLACK_SPURTZ_TYPE : SPURTZ_TYPE, level: 5 },
      ...(state === "crystal" ? [{ id: 53, type: BLACK_SPURTZ_TYPE, level: 4 }] : []),
    ]),
    crystals: 3,
    canSpend: true,
    onPick: async () => ({ ok: false, message: "Preview: nothing is sent." }),
    onBuild: () => undefined,
    onSpend: () => undefined,
  });
  return () => popup.close();
};
