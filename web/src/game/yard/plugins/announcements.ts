import { quietLogin } from "@/game/quietLogin";
import { boardHoldsScreen } from "@/game/noticeBoard/startupGate";
import { boardTakesOver } from "@/ui/noticeBoard/contract";
import { sceneLocked } from "@/game/raid/frostChain";
import { dismissAnnouncement, announcementsForVisit } from "@/api/announcements";
import { AnnouncementQueue, guideRunning } from "@/game/announcements/announcementQueue";
import { SEASONAL_DECOR_KIND } from "@/game/yard/decorShop";
import { openAnnouncement } from "@/ui/announcements/AnnouncementDialog";
import { onGiftClaimed } from "@/ui/announcements/announcementGift";
import { frostmawTalking } from "@/ui/frostmaw/FrostmawSays";
import { isPopupOver } from "@/ui/Popup";
import { YARD_PLUGINS, type YardMounts, type YardPlugin } from "../yardPlugins";

/**
 * Own-yard plugin for the owner's announcements
 * (`game/announcements/announcementQueue.ts`): after the yard loads, each
 * current one the player has not pressed "Got it" on pops up, one at a time,
 * once nothing else has the screen. A gift claimed here or in "News" moves
 * the HUD's Shiny through the yard's next answer; its Glimmers come in the
 * claim's own answer. A gift with Glimmers offers "Shop" (the decorations).
 */

/** Whether Bob is talking: the guided start, Help's tour of it, or a tip. */
const bobTalking = (): boolean =>
  [...document.querySelectorAll<HTMLElement>(".guide-bob")].some(
    (bubble) => !bubble.hidden && bubble.isConnected,
  );

/**
 * Whether one of the yard's own screens has it: the guided start, a popup,
 * Bob, Frostmaw talking (`FrostmawSays`), or the planner. Frostmaw's scene waits for these to go before its
 * watchers come (`plugins/frostChain.ts`).
 */
export const screenTaken = (mounts: Pick<YardMounts, "store" | "scene">): boolean =>
  screenTakenExceptBoard(mounts) || boardHoldsScreen();

/**
 * {@link screenTaken} without the Notice Board: what the board itself waits
 * for before it opens by itself (`plugins/noticeBoard.ts`). The board goes
 * first in the yard's one startup queue (`game/noticeBoard/startupGate.ts`):
 * while it is deciding or open, every other pop-up here waits.
 */
export const screenTakenExceptBoard = (mounts: Pick<YardMounts, "store" | "scene">): boolean =>
  guideRunning(mounts.store.save.onboarding?.guide.state) ||
  isPopupOver(document.body) ||
  bobTalking() ||
  frostmawTalking() ||
  mounts.scene.plannerOpen();

/**
 * Whether something else has the screen ({@link screenTaken}), or a scene of
 * Frostmaw's chain has the yard (owner, 10 Dec 2026: the yard locked from its
 * storm until the watchers have gone; a pop-up over it and the player misses
 * them, so they wait until after).
 */
export const screenBusy = (mounts: Pick<YardMounts, "store" | "scene">): boolean =>
  screenTaken(mounts) || sceneLocked();

/** {@link screenBusy} without the Notice Board. */
export const screenBusyExceptBoard = (mounts: Pick<YardMounts, "store" | "scene">): boolean =>
  screenTakenExceptBoard(mounts) || sceneLocked();

export const announcementsPlugin: YardPlugin = (mounts) => {
  const queue = new AnnouncementQueue({
    load: () => announcementsForVisit(mounts.store.save.announcementMarker),
    dismiss: dismissAnnouncement,
    show: (item, step, closed) =>
      openAnnouncement({
        container: mounts.overlay.modal,
        announcement: item,
        step,
        onClose: closed,
        ...(mounts.binding.scene.openDecorations && {
          openShop: () => mounts.binding.scene.openDecorations?.(SEASONAL_DECOR_KIND),
        }),
      }),
    blocked: () => screenBusy(mounts),
    setTimer: (run, ms) => window.setTimeout(run, ms),
    clearTimer: (handle) => window.clearTimeout(handle as number),
  });
  // A test server's quiet login: none pops up; News still lists them. Nor
  // once the Notice Board's News tab has them as posters (beta 12).
  if (!quietLogin() && !boardTakesOver("announcements")) void queue.start();
  const stopGifts = onGiftClaimed(() => void mounts.store.refresh());
  return () => {
    stopGifts();
    queue.stop();
  };
};

YARD_PLUGINS.push(announcementsPlugin);
