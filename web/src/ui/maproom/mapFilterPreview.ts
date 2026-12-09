import { CampState, NO_FILTER } from "@/game/maproom/mapFilter";
import { MapFilterControl } from "./MapFilterControl";

/**
 * The layout check's way to the map's filter panel (owner, 9 Dec 2026, web/e2e/layout): the
 * sandbox yard is not on Map Room 2, so this puts the map's tool row (its dock and the Filter
 * button) over the yard and opens the panel at its busiest: idle only, destroyed camps, two
 * tribes, eight idle outposts (some with long names) and a count. Installed as
 * `window.__mapFilterPreview()` in a dev build or one built with VITE_LAYOUT_CHECK=1.
 */

const IDLE = [
  "Riverside", "238, 206", "Northern Goo Fields Outpost", "239, 207",
  "240, 209", "Twig Farm", "A very long outpost name here", "241, 210",
].map((label, index) => ({ cell: { col: 230 + index, row: 210 }, label }));

/** Opens the panel on `layer`; returns the function that takes it down. */
export const previewMapFilter = (layer: HTMLElement): (() => void) => {
  const dock = document.createElement("div");
  dock.className = "map-dock map-dock--bottom-right mr2-tools-dock";
  const row = document.createElement("div");
  row.className = "mr2-toolrow";
  const control = new MapFilterControl({ onFilterChange: () => undefined, onJump: () => undefined });
  row.append(control.toggle, control.element);
  dock.append(row);
  layer.append(dock);
  control.setFilter({ ...NO_FILTER, idleOnly: true, camps: CampState.DESTROYED, tribes: ["Legionnaire", "Kozu"] });
  control.setIdleOutposts(IDLE, 11);
  control.setCount({ outposts: 8, camps: 23 });
  control.setOpen(true);
  return () => {
    control.destroy();
    dock.remove();
  };
};
