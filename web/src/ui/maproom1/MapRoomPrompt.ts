import { buildPictureUrl } from "@/game/yard/buildButtonArt";
import { NO_MAP_ROOM_TEXT } from "@/game/maproom/mapRoute";
import { Popup } from "@/ui/Popup";
import { button, el } from "./icons";

/** The Map Room's building type (`buildingArtInfernoData.ts`: 11). */
const MAP_ROOM_TYPE = 11;

/**
 * What the Map button says with no Map Room in the yard (issue #162): there
 * is no map yet, and the one button that gets one. Flash said "You need to
 * build a Map Room first" (`MAPROOM.as:126`, `map_msg_notbuilt`) and left
 * the player to find it; this opens the Build window on its tile.
 *
 * Window roll-out batch 9: the junkyard kit, and the Map Room itself (its
 * Build menu picture) on a tin plate beside the line, so the player sees what
 * to build.
 */
export const showBuildMapRoom = (container: HTMLElement, onBuild: () => void): Popup => {
  const popup = new Popup({ title: "No map yet", className: "map-prompt kit win-nomap" });
  const picture = el("img", "map-prompt__picture");
  picture.src = buildPictureUrl(MAP_ROOM_TYPE);
  picture.alt = "Map Room";
  picture.decoding = "async";
  picture.draggable = false;
  // On a tin plate; the picture's own empty ground is cropped by the plate (kit-doors.css).
  const plate = el("span", "map-prompt__plate");
  plate.append(picture);
  picture.addEventListener("error", () => plate.remove(), { once: true });
  const text = el("p", "map-prompt__text", NO_MAP_ROOM_TEXT);
  const offer = el("div", "map-prompt__offer");
  offer.append(plate, text);
  const actions = el("div", "map-prompt__actions");
  const build = button("btn btn--primary", "Build Map Room");
  build.addEventListener("click", () => {
    popup.close();
    onBuild();
  });
  const later = button("btn", "Not now");
  later.addEventListener("click", () => popup.close());
  actions.append(build, later);
  popup.setContent(offer, actions);
  return popup.mount(container);
};
