import type { Season } from "@/game/season";
import { Popup } from "@/ui/Popup";
import { formatAmount } from "@/ui/format";
import { resourceAmount } from "@/ui/resourceIcon";
import { artUrl } from "../../artUrl";
import { GOLDEN_PRESENT_ART } from "@/game/yard/presentArt";

/**
 * The golden mushroom popup (`docs/design/yard-buildings.md` §5.6), or at
 * Halloween the jack-o'-lantern one, at Thanksgiving the golden turkey, at
 * Christmas the golden present: the
 * original's `popup_mushroomshiny` with its title, its line and the
 * `goldmushroom.png` picture (`client/scripts/MUSHROOMS.as:246-250`; strings
 * `pop_goldenmushroom_title` and `pop_goldenmushroom_desc`). The Shiny is
 * spelled with the shared icon helper (#93).
 */

/** The picture, served by the game server (`server/public/assets/popups/goldmushroom.png`). */
export const GOLDEN_MUSHROOM_ART = artUrl("/assets/popups/goldmushroom.png");

export const GOLDEN_TITLE = "Your worker struck gold!";

/**
 * The Halloween dress of the same popup: the golden mushroom is a glowing
 * jack-o'-lantern (`game/season.ts`). Same reward, same roll.
 */
export const JACK_O_LANTERN_ART = artUrl("/assets/popups/jack-o-lantern.png");
export const JACK_O_LANTERN_TITLE = "Your worker found a jack-o'-lantern!";

/**
 * The Thanksgiving dress: the golden find is a golden turkey
 * (`server/public/assets/specialevent/thanksgiving/golden-turkey.png`, Codex,
 * from the game's own worker art). Same reward, same roll. The title is
 * short so the title bar shows it whole, phone width included (the longer
 * "Your worker caught a golden turkey!" was cut to "Your worker caught a g...").
 */
export const GOLDEN_TURKEY_ART = artUrl("/assets/specialevent/thanksgiving/golden-turkey.png");
export const GOLDEN_TURKEY_TITLE = "A golden turkey!";

/** The Christmas dress: a golden present (`game/yard/presentArt.ts`, placeholder art). Short title, as the turkey's. */
export const GOLDEN_PRESENT_TITLE = "A golden present!";

/** What the popup says in each season: picture, title, and the line around the Shiny. */
const DRESS: Readonly<Record<Season, { art: string; title: string; before: string; after: string }>> = {
  normal: {
    art: GOLDEN_MUSHROOM_ART,
    title: GOLDEN_TITLE,
    before: "You've picked a golden mushroom worth ",
    after: ". Mushrooms grow back every day.",
  },
  halloween: {
    art: JACK_O_LANTERN_ART,
    title: JACK_O_LANTERN_TITLE,
    before: "You've picked a glowing jack-o'-lantern worth ",
    after: ". Pumpkins keep growing while Halloween lasts.",
  },
  thanksgiving: {
    art: GOLDEN_TURKEY_ART,
    title: GOLDEN_TURKEY_TITLE,
    before: "You've caught a shining golden turkey worth ",
    after: ". More turkeys wander in while Thanksgiving lasts.",
  },
  christmas: {
    art: GOLDEN_PRESENT_ART,
    title: GOLDEN_PRESENT_TITLE,
    before: "You've found a golden present worth ",
    after: ". More presents turn up while Christmas lasts.",
  },
};

/**
 * Shows the popup in `container` (the overlay's modal layer) and returns it.
 * One button closes it, as do Escape and a click on the scrim.
 */
export const showGoldenMushroom = (container: HTMLElement, shiny: number, season: Season = "normal"): Popup => {
  const dress = DRESS[season];
  // `kit win-mushroom`: the junkyard kit (kit.css, kit-popups.css; window roll-out batch 8).
  const popup = new Popup({ title: dress.title, className: "mushroom-reward kit win-mushroom" });

  const art = document.createElement("img");
  art.className = "mushroom-reward__art";
  art.src = dress.art;
  art.alt = "";

  const line = document.createElement("p");
  line.className = "mushroom-reward__text u-visually-hidden";
  line.append(dress.before, resourceAmount("shiny", shiny), dress.after);

  // What it was worth, as a picture (owner, 18 Dec 2026: "replace text with
  // graphic where possible"): "+25" and the Shiny coin on a riveted plate;
  // the season's sentence above stays for a screen reader.
  const prize = document.createElement("p");
  prize.className = "mushroom-reward__prize";
  prize.setAttribute("aria-hidden", "true");
  prize.append(resourceAmount("shiny", `+${formatAmount(shiny)}`));

  const ok = document.createElement("button");
  ok.type = "button";
  ok.className = "btn btn--primary";
  ok.textContent = "OK";
  ok.addEventListener("click", () => popup.close());

  popup.setContent(art, line, prize, ok);
  return popup.mount(container);
};
