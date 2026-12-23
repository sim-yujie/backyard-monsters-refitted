import type { BadgeTier } from "@/game/achievements/achievements";
import { artUrl } from "@/artUrl";

/**
 * Every achievement has a painted badge (#298): seventeen from beta.4, Huge Rage (9) added then, and in
 * beta 7 the Inferno five, Better Together and the five hidden ones (14, 18-21, 23-27), and beta 13's
 * twenty (28-47). A new achievement without one gets the CSS medal with a cup.
 */
export const PAINTED: ReadonlySet<number> = new Set(Array.from({ length: 47 }, (_, index) => index + 1));

/**
 * The painted badge for an achievement: its symbol on a round medal whose rim
 * is bronze, silver or gold by reward, 176 px square, shown at 60 px.
 */
export const badgeArtUrl = (id: number): string => artUrl(`${import.meta.env.BASE_URL}achievements/badge-${id}.webp`);

/** The CSS medal of `docs/design/achievements.md` §10.4: a cup on a disc in the tier's colour. */
const cup = (): HTMLElement => {
  const element = document.createElement("span");
  element.className = "ach-badge__cup";
  return element;
};

/**
 * An achievement's badge: the painted medal when there is one, else the CSS
 * medal with a cup (also the fallback should the picture fail to load).
 * Bronze, silver or gold by reward; grey while not earned.
 */
export const achievementBadge = (id: number, tier: BadgeTier, earned: boolean): HTMLElement => {
  const badge = document.createElement("span");
  badge.className = `ach-badge ach-badge--${tier}`;
  badge.classList.toggle("ach-badge--locked", !earned);
  badge.dataset["achievement"] = String(id);
  badge.setAttribute("aria-hidden", "true");
  if (!PAINTED.has(id)) {
    badge.append(cup());
    return badge;
  }
  const art = document.createElement("img");
  badge.classList.add("ach-badge--art");
  art.className = "ach-badge__art";
  art.src = badgeArtUrl(id);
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
