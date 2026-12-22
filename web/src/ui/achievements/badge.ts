import type { BadgeTier } from "@/game/achievements/achievements";
import { artUrl } from "@/artUrl";
import { gameIconUrl, type GameIconName } from "@/ui/gameIcon";

/**
 * Every achievement has a painted badge (#298): seventeen from beta.4, Huge Rage (9) added then, and in
 * beta 7 the Inferno five, Better Together and the five hidden ones (14, 18-21, 23-27).
 */
export const PAINTED: ReadonlySet<number> = new Set([
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27,
]);

/**
 * The painted badge for an achievement: its symbol on a round medal whose rim
 * is bronze, silver or gold by reward, 176 px square, shown at 60 px.
 */
export const badgeArtUrl = (id: number): string => artUrl(`${import.meta.env.BASE_URL}achievements/badge-${id}.webp`);

const icon = (name: GameIconName): string => gameIconUrl(name, 64);
const page = (path: string): string => artUrl(`${import.meta.env.BASE_URL}${path}`);

/**
 * Beta 13's twenty have no painted medal yet: until they do, the CSS medal
 * holds a picture the game already has. Painting one means adding its number
 * to {@link PAINTED} and its file; its line here then goes.
 */
export const STAND_IN_ART: Readonly<Record<number, string>> = {
  28: icon("shield"),
  29: icon("range2"),
  30: icon("fist"),
  31: icon("resourcebomb"),
  32: icon("swords"),
  33: icon("damage"),
  34: icon("levelup"),
  35: icon("empire"),
  36: artUrl("/assets/buildings/mushrooms/modern-3@2x.webp"),
  37: artUrl("/assets/popups/goldmushroom.png"),
  38: icon("income"),
  39: icon("outpost"),
  40: page("portraits/G5-icon.webp"),
  41: icon("overdrive"),
  42: icon("friends"),
  43: icon("support"),
  44: icon("gift"),
  45: icon("event"),
  46: icon("eventcoin"),
  47: icon("time"),
};

/** An achievement's picture on its own, for a title: the painted medal, else the stand-in. */
export const achievementArtUrl = (id: number): string => STAND_IN_ART[id] ?? badgeArtUrl(id);

/** The CSS medal of `docs/design/achievements.md` §10.4: a cup on a disc in the tier's colour. */
const cup = (): HTMLElement => {
  const element = document.createElement("span");
  element.className = "ach-badge__cup";
  return element;
};

/**
 * An achievement's badge: the painted medal when there is one, else the CSS
 * medal, with a picture on it where {@link STAND_IN_ART} has one, else a cup
 * (also the fallback should a picture fail to load). Bronze, silver
 * or gold by reward; grey while not earned.
 */
export const achievementBadge = (id: number, tier: BadgeTier, earned: boolean): HTMLElement => {
  const badge = document.createElement("span");
  badge.className = `ach-badge ach-badge--${tier}`;
  badge.classList.toggle("ach-badge--locked", !earned);
  badge.dataset["achievement"] = String(id);
  badge.setAttribute("aria-hidden", "true");
  const standIn = STAND_IN_ART[id];
  if (!PAINTED.has(id) && !standIn) {
    badge.append(cup());
    return badge;
  }
  const art = document.createElement("img");
  if (standIn) {
    art.className = "ach-badge__icon";
    art.src = standIn;
  } else {
    badge.classList.add("ach-badge--art");
    art.className = "ach-badge__art";
    art.src = badgeArtUrl(id);
  }
  art.alt = "";
  art.decoding = "async";
  art.draggable = false;
  art.addEventListener(
    "error",
    () => {
      badge.classList.remove("ach-badge--art");
      art.replaceWith(cup());
    },
    { once: true },
  );
  badge.append(art);
  return badge;
};

/** A hidden achievement not earned yet (#299): a grey medal with a "?" and no art, so nothing gives it away. */
export const secretBadge = (id: number): HTMLElement => {
  const badge = document.createElement("span");
  badge.className = "ach-badge ach-badge--plain ach-badge--locked ach-badge--hidden";
  badge.dataset["achievement"] = String(id);
  badge.setAttribute("aria-hidden", "true");
  const mark = document.createElement("span");
  mark.className = "ach-badge__secret";
  mark.textContent = "?";
  badge.append(mark);
  return badge;
};
