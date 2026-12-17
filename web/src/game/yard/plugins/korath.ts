import { quietLogin } from "@/game/quietLogin";
import { boardHoldsScreen } from "@/game/noticeBoard/startupGate";
import { markKorathSeen } from "@/api/inferno";
import { emergencePlaying } from "@/game/inferno/emergenceHold";
import { korathStep } from "@/game/inferno/korathNotice";
import { bobOnScreen } from "@/ui/guide/BobBubble";
import { korathUnlocked } from "@/ui/inferno/KorathUnlocked";
import { YARD_PLUGINS, type YardMounts } from "../yardPlugins";
import { guideOpen } from "./achievements";

/**
 * Own-yard plugin for "Korath unlocked" (Inferno WP 5.2, owner I10): on the
 * main yard, when the load says the player has not been told yet
 * (`infernostate.korathNotice`, sent only with the new Inferno on), it waits
 * for a quiet moment (no popup, no Bob, no guided start, no emergence, nothing
 * in hand) and shows it once, then tells the server (`/bm/inferno/korath/seen`),
 * so the next load does not ask again. Like Krampus's (owner, 17 Dec 2026):
 * the line says what to do next and its one button, "Nice!", closes it. It
 * is no Notice Board poster any more: it waits while the board holds the
 * screen and shows after it closes.
 */

/** First look a moment after the yard opens, then every second until quiet. */
const FIRST_LOOK_MS = 1_500;
const LOOK_AGAIN_MS = 1_000;

/**
 * Shown in this tab already, so a yard opened again on the same load (a store
 * kept across a scene) does not show it twice before the server hears.
 */
let shown = false;

/** Forgets {@link shown}, for tests. */
export const resetKorathPlugin = (): void => {
  shown = false;
};

const popupOpen = (): boolean => document.querySelector(".popup-backdrop") !== null || boardHoldsScreen();

export const korathPlugin = (
  mounts: Pick<YardMounts, "store" | "overlay" | "scene">,
  seen: () => Promise<unknown> = markKorathSeen,
): (() => void) | void => {
  const { store, overlay, scene } = mounts;
  if (store.kind !== "main" || shown || store.save.infernostate?.korathNotice !== true) return;
  // A test server's quiet login: not shown, and the server not told.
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

  const look = (): void => {
    timer = null;
    if (!alive || shown) return;
    if (!quiet()) {
      timer = setTimeout(look, LOOK_AGAIN_MS);
      return;
    }
    shown = true;
    korathUnlocked(overlay.modal, korathStep(store.save));
    // Told: a failed call only means the next load asks again.
    void seen().catch(() => {});
  };
  timer = setTimeout(look, FIRST_LOOK_MS);

  return () => {
    alive = false;
    if (timer !== null) clearTimeout(timer);
  };
};

YARD_PLUGINS.push(korathPlugin);
