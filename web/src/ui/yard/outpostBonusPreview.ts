import { LandFeature } from "@/game/combat/rules";
import { OutpostBonus } from "./OutpostBonus";

/**
 * The outpost view's bonus chips at their busiest, on whatever yard is open:
 * Rocks (three numbers), a high cell and six friendly neighbours, all three
 * chips. For the layout check (web/e2e/layout/outpostBonus.ts), whose sandbox
 * yard has no outposts. Installed as `window.__outpostBonusPreview()` in a
 * dev build or one built with VITE_LAYOUT_CHECK=1; it returns a function that
 * takes the chips away again.
 */
export const previewOutpostBonus = (corner: HTMLElement): (() => void) => {
  corner.querySelector(":scope > .outpost-bonus")?.remove();
  const chips = new OutpostBonus({ land: LandFeature.ROCKS, height: 250, neighbours: 6 });
  corner.append(chips.element);
  return () => chips.destroy();
};
