import { quietLogin } from "@/game/quietLogin";
import { watcherOut } from "@/game/raid/frostChain";
import { dismissAnnouncement, announcementsForVisit } from "@/api/announcements";
import { AnnouncementQueue, guideRunning } from "@/game/announcements/announcementQueue";
import { SEASONAL_DECOR_KIND } from "@/game/yard/decorShop";
import { openAnnouncement } from "@/ui/announcements/AnnouncementDialog";
import { onGiftClaimed } from "@/ui/announcements/announcementGift";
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
 * Whether something else has the screen: the guided start, a popup, Bob, the
 * planner, or Frostmaw's watcher out on the yard (owner, 10 Dec 2026: a
 * pop-up over it and the player misses it; they wait until it has gone).
 */
export const screenBusy = (mounts: Pick<YardMounts, "store" | "scene">): boolean =>
  guideRunning(mounts.store.save.onboarding?.guide.state) ||
  isPopupOver(document.body) ||
  bobTalking() ||
  mounts.scene.plannerOpen() ||
  watcherOut();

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
  // A test server's quiet login: none pops up; News still lists them.
  if (!quietLogin()) void queue.start();
  const stopGifts = onGiftClaimed(() => void mounts.store.refresh());
  return () => {
    stopGifts();
    queue.stop();
  };
};

YARD_PLUGINS.push(announcementsPlugin);
