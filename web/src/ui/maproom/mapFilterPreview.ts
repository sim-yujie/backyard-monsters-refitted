import { CampState, NO_FILTER } from "@/game/maproom/mapFilter";
import { HUD_ATTRIBUTE } from "@/ui/hudLayout";
import { MapFilterControl } from "./MapFilterControl";

/**
 * The layout check's way to the map's filter panel (owner, 9 Dec 2026, web/e2e/layout): the
 * sandbox yard is not on Map Room 2, so this puts the map's tool row (its dock and the Filter
 * button) over the yard and opens the panel at its busiest: idle only, destroyed camps, two
 * tribes, a count, and
 * - "few": eight idle outposts (some with long names), a jump button each, and Next idle;
 * - "many": 300 idle (more than 12: Next idle alone, "300 of 300");
 * - "nav": the panel shut and Next idle on the map, "300 of 300", with the folded chat where a map
 *   has it (bugs 126 and 127: on a phone it stood over Next idle).
 * Installed as `window.__mapFilterPreview(kind)` in a dev build or one built with VITE_LAYOUT_CHECK=1.
 */

export type MapFilterPreviewKind = "few" | "many" | "nav";

const FEW = [
  "Riverside", "238, 206", "Northern Goo Fields Outpost", "239, 207",
  "240, 209", "Twig Farm", "A very long outpost name here", "241, 210",
].map((label, index) => ({ cell: { col: 230 + index, row: 210 }, label }));

const MANY = Array.from({ length: 300 }, (_, index) => ({
  cell: { col: 100 + (index % 30), row: 100 + Math.floor(index / 30) },
  label: `${100 + (index % 30)}, ${100 + Math.floor(index / 30)}`,
}));

/** Opens the panel on `layer`; returns the function that takes it down. */
export const previewMapFilter = (layer: HTMLElement, kind: MapFilterPreviewKind = "few"): (() => void) => {
  const dock = document.createElement("div");
  dock.className = "map-dock map-dock--bottom-right mr2-tools-dock";
  const row = document.createElement("div");
  row.className = "mr2-toolrow";
  const control = new MapFilterControl({ onFilterChange: () => undefined, onJump: () => undefined });
  row.append(control.toggle, control.element);
  dock.append(control.nav, row);
  layer.append(dock);
  // A copy of the yard's folded chat over the tools, as MapRoom2Scene adds its own after them.
  const chat = kind === "nav" ? document.querySelector(".chat-box:not(.chat-box--open)")?.cloneNode(true) : null;
  if (chat instanceof HTMLElement) {
    chat.classList.add("chat-box--map");
    layer.append(chat);
  }
  // Only a yard wears the yard's screen layout; its rules would move the copy.
  const root = document.documentElement;
  const hud = kind === "nav" ? root.getAttribute(HUD_ATTRIBUTE) : null;
  if (hud !== null) root.removeAttribute(HUD_ATTRIBUTE);
  control.setFilter({ ...NO_FILTER, idleOnly: true, camps: CampState.DESTROYED, tribes: ["Legionnaire", "Kozu"] });
  if (kind === "few") control.setIdleOutposts(FEW, 11, 2);
  else control.setIdleOutposts(MANY, 300, 300);
  control.setCount({ outposts: kind === "few" ? 8 : 300, camps: 23 });
  control.setOpen(kind !== "nav");
  return () => {
    if (chat instanceof HTMLElement) chat.remove();
    if (hud !== null) root.setAttribute(HUD_ATTRIBUTE, hud);
    control.destroy();
    dock.remove();
  };
};
