import { artUrl } from "../../artUrl";
import "@/ui/styles/dock-art.css";

/**
 * The dock's painted buttons (owner, 15 Dec 2026, Notice Board follow-up 4):
 * each round button's name is stamped into a thick crescent at the bottom of
 * its rim, Modern and Classic, and the label signs under the buttons are
 * gone. Style B "stamped rim" (desk cards hud-buttons1, hud-names1: the owner
 * first took C, the nameplate, then switched to B because long names took
 * almost half the disc; "Notice board can be trimmed to Board"). Made from
 * one painted base per look, one painted icon per button and the word in the
 * game's own lettering, bent along the rim, by `art-samples/hud-names/make.py`.
 *
 * A painted button keeps its word as text, visually hidden, so its name is
 * still what a screen reader says; badges, Collect all's amount and the
 * Notice Board's glow stay real. Which picture shows follows the skin, as the
 * windows' painted frames do: `data-skin="flash"` (Classic) shows the Classic
 * one, any other skin the Modern one (dock-art.css).
 */

/** Every painted button, by its `data-dock` name. */
export const DOCK_ART = [
  "map",
  "friends",
  "build",
  "more",
  "collect",
  "board",
  "layout",
  "goals",
  "defences",
  "mail",
  "alliance",
  "reports",
  "daydream",
  // A state and the buttons of other yards, so no dock button keeps an old sign.
  "stop",
  "home",
  "attack",
  "kits",
  // A friend's yard: Prev and Next (FriendHopButtons), the game's painted arrows on the same disc.
  "friend-prev",
  "friend-next",
  // The new HUD's right-hand column (owner, 16 Dec 2026): the game's existing tools icon and Shiny coins
  // on the same disc for now (art-samples/hud-names/make.py), until they are painted.
  "settings",
  "shop",
] as const;
export type DockArtName = (typeof DOCK_ART)[number];

export const DOCK_ART_LOOKS = ["modern", "classic"] as const;
export type DockArtLook = (typeof DOCK_ART_LOOKS)[number];

export const isDockArt = (name: string): name is DockArtName =>
  (DOCK_ART as readonly string[]).includes(name);

/** Where a button's picture is: `web/public/ui/dock/<look>/<name>.webp`. */
export const dockArtPath = (look: DockArtLook, name: DockArtName): string => `/ui/dock/${look}/${name}.webp`; // art path, not fetched (dockArtUrl asks for it)

/** The address to ask for (`artUrl`, as all game art). */
export const dockArtUrl = (look: DockArtLook, name: DockArtName): string => artUrl(dockArtPath(look, name));

/**
 * Puts `name`'s painted picture on a round button's disc: the disc shows the
 * picture for the skin in use and nothing of its own (no rim, no fill). The
 * caller leaves the old icon out; a badge in the disc stays on top.
 */
export const paintDisc = (disc: HTMLElement, name: DockArtName): void => {
  disc.classList.add("yard-dock__disc--painted");
  disc.dataset["art"] = name;
  for (const look of DOCK_ART_LOOKS) disc.style.setProperty(`--dock-art-${look}`, `url("${dockArtUrl(look, name)}")`);
};

/**
 * A dock button wearing its painted picture: the disc as {@link paintDisc},
 * and the button's own word (`.yard-dock__label`) kept for screen readers but
 * no longer shown, as the picture says it.
 */
export const paintDockButton = (button: HTMLElement, disc: HTMLElement, name: DockArtName): void => {
  button.classList.add("yard-dock__button--painted");
  paintDisc(disc, name);
  // The full name in straight letters on a computer's hover (astra, round 2:
  // the rim's small curved words; BOARD is the Notice Board), unless the
  // button has a title of its own.
  const word = button.querySelector(".yard-dock__label")?.textContent?.trim();
  if (word && !button.title) button.title = word;
};
