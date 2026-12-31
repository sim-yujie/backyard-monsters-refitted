import type { PitView } from "@/api/inferno";
import { PitScreen } from "./PitScreen";

/**
 * The Cinder Pit's window with fixed floors, no server (beta 12): for the
 * layout check (`web/e2e/layout`) and the pictures. Installed as
 * `window.__pitWindow(cleared)` in a dev build or one built with
 * VITE_LAYOUT_CHECK=1, never in a release build. Returns its close.
 */
const FLOORS = 40;

export const previewPit = (cleared: number): PitView => ({
  open: true,
  raidWaiting: false,
  raidHall: 3,
  raid: { tries: 2, best: 0.93 },
  next: cleared >= FLOORS ? null : cleared + 1,
  floorsOpen: FLOORS,
  floors: Array.from({ length: FLOORS }, (_, index) => {
    const floor = index + 1;
    return {
      floor,
      baseid: String(400 + floor),
      cleared: floor <= cleared,
      best: floor <= cleared ? 100 : floor === cleared + 1 ? 64 : 0,
      loot: floor <= 10 ? 300_000 : 2_500_000,
      ...(floor % 20 === 10 ? { milestone: { shiny: 50 } } : {}),
      ...(floor === 20 ? { milestone: { shiny: 100, monster: "IC9" } } : {}),
      ...(floor === 40 ? { milestone: { shiny: 100, storage: 10 } } : {}),
    };
  }),
  monsters: [],
});

export const previewPitWindow = (modal: HTMLElement, cleared = 4): (() => void) => {
  const screen = new PitScreen(modal, { attack: () => undefined });
  screen.setData(previewPit(cleared));
  return () => screen.close();
};
