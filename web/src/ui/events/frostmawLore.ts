import { championNameOfType } from "@/game/combat/rules";
import { championPortrait, showPortrait } from "@/game/portraits";
import { FROSTMAW, FROSTMAW_LORE, frostmawPicture } from "@/game/raid/frostRaid";
import { el } from "@/ui/dom";

/**
 * Frostmaw's lore box on the Christmas card (beta 10, owner 30 Nov 2026,
 * desk card xmas-lore-box, answer B): only for a player one of his frost
 * raids has landed on (`EventView.frostmaw`, which the server sends to no
 * one else), so the frost raids stay a surprise. A keepsake of the reveal
 * (`ui/raid/RaidScreens.ts` `frostmawRevealPopup`): his portrait in the
 * look's own painting, his name, the reveal's lore line, and Krampus at his
 * side as a small chip (neon r0, direction A). At the bottom of the card,
 * under the prize track, so it never pushes the day's Claim down.
 */

/** Krampus: champion type 6, who leads every frost raid at level 6 (server `frostRaid.ts`). */
const KRAMPUS_TYPE = 6;
const KRAMPUS_LEVEL = 6;

/** What the box says after the reveal's line. */
export const FROSTMAW_LIST_LINE = "Your yard is on his list now.";

/** The box's words: the reveal's own lore line, then the player's part in it. */
export const FROSTMAW_LORE_TEXT = `${FROSTMAW_LORE} ${FROSTMAW_LIST_LINE}`;

export const frostmawLoreBox = (classic?: boolean): HTMLElement => {
  const box = el("section", "events-frostmaw");
  box.setAttribute("aria-label", `${FROSTMAW}, the Frost Shaman`);

  const art = el("div", "events-frostmaw__art");
  const portrait = el("img", "events-frostmaw__portrait");
  portrait.src = frostmawPicture(classic);
  portrait.alt = `${FROSTMAW}, the Frost Shaman`;
  portrait.decoding = "async";
  portrait.loading = "lazy";
  art.append(portrait);

  const words = el("div", "events-frostmaw__words");
  words.append(el("h4", "events-frostmaw__title", FROSTMAW), el("p", "events-frostmaw__body", FROSTMAW_LORE_TEXT));

  // Krampus, as the reveal showed him: the champion's own picture, his name and level.
  const krampus = championNameOfType(KRAMPUS_TYPE);
  const champion = el("p", "events-frostmaw__champion");
  const icon = el("img", "events-frostmaw__champion-icon");
  icon.alt = "";
  icon.decoding = "async";
  icon.loading = "lazy";
  showPortrait(icon, championPortrait(`G${KRAMPUS_TYPE}`, KRAMPUS_LEVEL, "icon"));
  champion.append(
    icon,
    el("span", "events-frostmaw__champion-lead", "Champion"),
    el("strong", "events-frostmaw__champion-name", krampus),
    el("span", "events-frostmaw__champion-level", `Lv ${KRAMPUS_LEVEL}`),
  );
  champion.title = `${FROSTMAW}'s champion, ${krampus}, leads every frost raid at level ${KRAMPUS_LEVEL}.`;
  words.append(champion);

  box.append(art, words);
  return box;
};
