import { artUrl } from "../../artUrl";
import "@/ui/styles/dock-art.css";

/**
 * The dock's painted buttons (owner, 15 Dec 2026, Notice Board follow-up 4):
 * each round button is a painted disc with its icon, and its word on a small
 * straight plate over the disc's foot.
 *
 * The word was first painted into a yellow band along the rim, bent; on a phone
 * its letters were 5 to 7 px tall, and players could not read them (owner, 20
 * Dec 2026, desk hudfb1: clear, straight labels for everyone). Now
 * {@link paintDisc} writes it, and the empty band is gone too, which leaves
 * room for larger icons (owner, 23 Dec 2026; `art-samples/hud-names/make.py
 * --bare`) ({@link DOCK_WORDS}, dock-art.css).
 *
 * That plate is for the eye only: the button's own word stays as hidden text
 * (`.yard-dock__label`), so its name is still what a screen reader says;
 * badges, Collect all's amount and the Notice Board's glow stay real.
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

/** The word on each button's plate: one short word, whatever the button's full name is. */
export const DOCK_WORDS: Readonly<Record<DockArtName, string>> = {
  map: "Map",
  friends: "Friends",
  build: "Build",
  more: "More",
  collect: "Collect",
  // "Notice board can be trimmed to Board" (owner, 15 Dec 2026).
  board: "Board",
  layout: "Layout",
  goals: "Goals",
  defences: "Defences",
  mail: "Mail",
  alliance: "Alliance",
  reports: "Reports",
  daydream: "Daydream",
  stop: "Stop",
  home: "Home",
  attack: "Attack",
  kits: "Kits",
  "friend-prev": "Prev",
  "friend-next": "Next",
  settings: "Settings",
  shop: "Shop",
};

export const isDockArt = (name: string): name is DockArtName =>
  (DOCK_ART as readonly string[]).includes(name);

/** Where a button's picture is: `web/public/ui/dock/bare/<name>.webp`. */
export const dockArtPath = (name: DockArtName): string => `/ui/dock/bare/${name}.webp`; // art path, not fetched (dockArtUrl asks for it)

/** The address to ask for (`artUrl`, as all game art). */
export const dockArtUrl = (name: DockArtName): string => artUrl(dockArtPath(name));

/** The class of the plate with the button's word, in its disc. */
export const DOCK_WORD_CLASS = "yard-dock__word";

/**
 * Puts `name`'s painted picture on a round button's disc, and its word on the
 * plate over it: the disc shows the picture and nothing of its own (no rim, no
 * fill). The caller leaves the old icon out; a badge in the disc stays on top.
 */
export const paintDisc = (disc: HTMLElement, name: DockArtName): void => {
  disc.classList.add("yard-dock__disc--painted");
  disc.dataset["art"] = name;
  disc.style.setProperty("--dock-art", `url("${dockArtUrl(name)}")`);
  let word = disc.querySelector<HTMLElement>(`:scope > .${DOCK_WORD_CLASS}`);
  if (!word) {
    word = document.createElement("span");
    word.className = DOCK_WORD_CLASS;
    word.setAttribute("aria-hidden", "true");
    disc.prepend(word);
  }
  word.textContent = DOCK_WORDS[name];
};

/**
 * A dock button wearing its painted picture: the disc as {@link paintDisc},
 * and the button's own word (`.yard-dock__label`) kept for screen readers but
 * not shown, as the plate says it.
 */
export const paintDockButton = (button: HTMLElement, disc: HTMLElement, name: DockArtName): void => {
  button.classList.add("yard-dock__button--painted");
  paintDisc(disc, name);
  // The full name on a computer's hover (BOARD is the Notice Board), unless the button has a title of its own.
  const word = button.querySelector(".yard-dock__label")?.textContent?.trim();
  if (word && !button.title) button.title = word;
};
