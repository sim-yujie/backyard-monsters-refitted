import type { PitView } from "@/api/inferno";
import { PitScreen } from "./PitScreen";

/**
 * Moloch's Pit's window with fixed floors, no server (beta 12): for the
 * layout check (`web/e2e/layout`) and the pictures. Installed as
 * `window.__pitWindow(cleared)` in a dev build or one built with
 * VITE_LAYOUT_CHECK=1, never in a release build. Returns its close.
 */
export const previewPit = (cleared: number): PitView => ({
  open: true,
  raidWaiting: false,
  raidHall: 3,
  raid: { tries: 2, best: 0.93 },
  next: cleared >= 10 ? null : cleared + 1,
  floorsOpen: 10,
  floors: Array.from({ length: 10 }, (_, index) => {
    const floor = index + 1;
    return {
      floor,
      baseid: String(400 + floor),
      cleared: floor <= cleared,
      best: floor <= cleared ? 100 : floor === cleared + 1 ? 64 : 0,
      loot: floor <= 5 ? 400_000 : 700_000,
      ...(floor === 5 ? { milestone: { shiny: 25, decoration: "pitLantern" } } : {}),
      ...(floor === 10 ? { milestone: { shiny: 50, monster: "IC9" } } : {}),
    };
  }),
  monsters: [],
});

export const previewPitWindow = (modal: HTMLElement, cleared = 4): (() => void) => {
  const screen = new PitScreen(modal, { attack: () => undefined });
  screen.setData(previewPit(cleared));
  return () => screen.close();
};
