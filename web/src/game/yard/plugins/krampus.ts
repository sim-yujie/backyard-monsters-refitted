import { claimKrampus, markKrampusSeen } from "@/api/wasteland";
import { quietLogin } from "@/game/quietLogin";
import { boardHoldsScreen } from "@/game/noticeBoard/startupGate";
import { emergencePlaying } from "@/game/inferno/emergenceHold";
import {
  krampusClaimedStep,
  krampusHasRoom,
  krampusNoRoomStep,
  type KrampusStep,
} from "@/game/wasteland/krampusNotice";
import { noteKrampusClaimed } from "@/game/wasteland/riftLeaving";
import { bobOnScreen } from "@/ui/guide/BobBubble";
import { krampusUnlocked } from "@/ui/wasteland/KrampusUnlocked";
import { YARD_PLUGINS, type YardMounts } from "../yardPlugins";
import { guideOpen } from "./achievements";

/**
 * Own-yard plugin for Krampus (patch 11.10; owner 16-17 Dec 2026), as
 * `korath.ts` does Korath's pop-up. On the main yard, while the load says
 * the claim is open (`krampusclaim`: the Ice Throne fell, he is not claimed):
 *
 * - when "Krampus unlocked" is due (`krampusnotice`, not shown yet), it waits
 *   for a quiet moment, shows it once, tells the server
 *   (`/bm/wasteland/krampus/seen`) and claims him there and then through the
 *   yard's store (so the cage or the Chamber shows him at once); the pop-up
 *   says where he went and has only "Nice!";
 * - else (shown already, but he found no room or the call failed) it claims
 *   him quietly as the yard opens.
 *
 * With no room (a champion in the cage and no finished Chamber) the claim
 * stays open: it tries again on every later load, and within this visit as
 * soon as the yard has room (a Chamber finished). A test server's quiet
 * login skips all of it.
 */

const FIRST_LOOK_MS = 1_500;
const LOOK_AGAIN_MS = 1_000;

/** Shown in this tab already: a yard opened again on the same load does not show it twice. */
let shown = false;
/** Claimed in this tab: a yard opened again on the same load does not claim again. */
let claimed = false;

/** Forgets {@link shown} and {@link claimed}, for tests. */
export const resetKrampusPlugin = (): void => {
  shown = false;
  claimed = false;
};

const popupOpen = (): boolean => document.querySelector(".popup-backdrop") !== null || boardHoldsScreen();

export const krampusPlugin = (
  mounts: Pick<YardMounts, "store" | "overlay" | "scene">,
  seen: () => Promise<unknown> = markKrampusSeen,
): (() => void) | void => {
  const { store, overlay, scene } = mounts;
  const { save } = store;
  if (store.kind !== "main" || claimed) return;
  const notice = save.krampusnotice === true && !shown;
  if (!notice && save.krampusclaim !== true) return;
  if (quietLogin()) return;

  let alive = true;
  let trying = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const quiet = (): boolean =>
    !popupOpen() &&
    !bobOnScreen() &&
    !emergencePlaying() &&
    !guideOpen(store.save.onboarding) &&
    !scene.plannerOpen() &&
    !scene.carrying();

  const claim = async (): Promise<KrampusStep> => {
    trying = true;
    try {
      const result = await store.run({ key: "wasteland/krampus/claim", send: () => claimKrampus() });
      if (result.ok) {
        claimed = true;
        noteKrampusClaimed(store.save.baseid);
        return krampusClaimedStep(store.save, result.report.into);
      }
      if (result.refusal.reason === "krampusClaimed") {
        claimed = true;
        noteKrampusClaimed(store.save.baseid);
        return { kind: "claimed" };
      }
      if (result.refusal.reason === "krampusNoRoom") return krampusNoRoomStep(store.save);
      return { kind: "failed" };
    } finally {
      trying = false;
    }
  };

  // Within this visit: claim again the moment the yard gains room (a
  // Chamber finished, the cage emptied). Edge only, so a refusal the
  // client did not foresee is not asked again on every change.
  let roomBefore = krampusHasRoom(store.save);
  const stopWatching = store.subscribe(() => {
    const room = krampusHasRoom(store.save);
    const gained = room && !roomBefore;
    roomBefore = room;
    if (gained && alive && !claimed && !trying && (shown || !notice)) void claim();
  });

  if (!notice) {
    void claim();
  } else {
    const look = (): void => {
      timer = null;
      if (!alive || shown) return;
      if (!quiet()) {
        timer = setTimeout(look, LOOK_AGAIN_MS);
        return;
      }
      shown = true;
      krampusUnlocked(overlay.modal, claim());
      // Told: a failed call only means the next load asks again.
      void seen().catch(() => {});
    };
    timer = setTimeout(look, FIRST_LOOK_MS);
  }

  return () => {
    alive = false;
    stopWatching();
    if (timer !== null) clearTimeout(timer);
  };
};

YARD_PLUGINS.push(krampusPlugin);
