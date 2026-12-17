import { claimKrampus, markKrampusSeen } from "@/api/wasteland";
import { quietLogin } from "@/game/quietLogin";
import { boardHoldsScreen } from "@/game/noticeBoard/startupGate";
import { emergencePlaying } from "@/game/inferno/emergenceHold";
import { krampusClaimedStep, krampusNoRoomStep, type KrampusStep } from "@/game/wasteland/krampusNotice";
import { bobOnScreen } from "@/ui/guide/BobBubble";
import { krampusUnlocked } from "@/ui/wasteland/KrampusUnlocked";
import { CHAMPION_CAGE_TYPE, CHAMPION_CHAMBER_TYPE } from "../championModel";
import { YARD_PLUGINS, type YardMounts } from "../yardPlugins";
import { guideOpen } from "./achievements";

/**
 * Own-yard plugin for "Krampus unlocked" (patch 11.10, owner 16 Dec 2026),
 * as `korath.ts` does Korath's: on the main yard, when the load says it is
 * due (`krampusnotice`: the Ice Throne fell, the claim is open, not shown
 * yet), it waits for a quiet moment and shows it once, then tells the server
 * (`/bm/wasteland/krampus/seen`). Its button claims him through the yard's
 * store (so the cage or the Chamber shows him at once), then goes where he
 * went (`game/wasteland/krampusNotice.ts`): the Cage's or Chamber's own
 * window, which opens on its Champion or Freeze tab. A test server's quiet login
 * skips it.
 */

const FIRST_LOOK_MS = 1_500;
const LOOK_AGAIN_MS = 1_000;

/** Shown in this tab already: a yard opened again on the same load does not show it twice. */
let shown = false;

/** Forgets {@link shown}, for tests. */
export const resetKrampusPlugin = (): void => {
  shown = false;
};

// As Korath's: it waits while the Notice Board has the screen (beta 12).
const popupOpen = (): boolean => document.querySelector(".popup-backdrop") !== null || boardHoldsScreen();

export const krampusPlugin = (
  mounts: Pick<YardMounts, "store" | "overlay" | "scene">,
  seen: () => Promise<unknown> = markKrampusSeen,
): (() => void) | void => {
  const { store, overlay, scene } = mounts;
  if (store.kind !== "main" || shown || store.save.krampusnotice !== true) return;
  if (quietLogin()) return;

  let alive = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const quiet = (): boolean =>
    !popupOpen() &&
    !bobOnScreen() &&
    !emergencePlaying() &&
    !guideOpen(store.save.onboarding) &&
    !scene.plannerOpen() &&
    !scene.carrying();

  const claim = async (): Promise<KrampusStep> => {
    const result = await store.run({ key: "wasteland/krampus/claim", send: () => claimKrampus() });
    if (result.ok) return krampusClaimedStep(store.save, result.report.into);
    if (result.refusal.reason === "krampusNoRoom") return krampusNoRoomStep(store.save);
    return { kind: "failed", message: result.refusal.message };
  };

  const go = (step: KrampusStep): void => {
    switch (step.kind) {
      case "openCage":
        scene.focusBuilding(step.cage);
        break;
      case "openChamber":
        scene.focusBuilding(step.chamber);
        break;
      case "buildCage":
        scene.openBuildMenu(CHAMPION_CAGE_TYPE);
        break;
      case "noRoomBuild":
        scene.openBuildMenu(CHAMPION_CHAMBER_TYPE);
        break;
      case "cageBuilding":
      case "noRoomWait":
      case "failed":
        break;
    }
  };

  const look = (): void => {
    timer = null;
    if (!alive || shown) return;
    if (!quiet()) {
      timer = setTimeout(look, LOOK_AGAIN_MS);
      return;
    }
    shown = true;
    krampusUnlocked(overlay.modal, claim, go);
    // Told: a failed call only means the next load asks again.
    void seen().catch(() => {});
  };
  timer = setTimeout(look, FIRST_LOOK_MS);

  return () => {
    alive = false;
    if (timer !== null) clearTimeout(timer);
  };
};

YARD_PLUGINS.push(krampusPlugin);
