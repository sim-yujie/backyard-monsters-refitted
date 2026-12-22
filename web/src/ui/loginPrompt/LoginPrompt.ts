import type { LoginTip } from "@/game/loginPrompt/loginTips";
import { monsterPortrait, showPortrait } from "@/game/portraits";
import { ArtState, resolveArt, stripCrop } from "@/game/yard/buildingArt";
import { nameOf } from "@/game/yard/buildingCosts";
import { el } from "@/ui/dom";
import { gameIcon } from "@/ui/gameIcon";
import { Popup } from "@/ui/Popup";
import { tipWords } from "./tipWords";
import "./loginPrompt.css";

/** The building in one picture, fitted into a `size` px square (the CSS scales the square). */
const buildingPicture = (tip: LoginTip, size: number): HTMLElement => {
  // An upgrade shows what the building becomes.
  const art = resolveArt(tip.building.type, tip.to ?? tip.building.level, ArtState.DEFAULT);
  const picture = art?.still ?? art?.top;
  const box = el("span", "login-prompt__building");
  if (!picture) return box;
  const image = el("img", "");
  image.src = picture.url;
  image.alt = "";
  image.draggable = false;
  const crop = picture.frame && stripCrop(picture.frame, size);
  if (crop) {
    // An animation strip: its first cell (`stripCrop`).
    const share = (value: number): string => `${(value / size) * 100}%`;
    box.classList.add("login-prompt__building--strip");
    image.style.height = share(crop.height);
    image.style.left = share(crop.left);
    image.style.top = share(crop.top);
  }
  box.append(image);
  return box;
};

const monsterPicture = (tip: LoginTip): HTMLElement | null => {
  if (!tip.monster) return null;
  const slot = el("span", "login-prompt__monster");
  const image = el("img", "");
  image.alt = "";
  image.draggable = false;
  showPortrait(image, monsterPortrait(tip.monster.id, "card"));
  slot.append(image);
  return slot;
};

export interface LoginPromptOptions {
  readonly tip: LoginTip;
  /** The button: opens the tip's window. The prompt has closed by then. */
  readonly onGo: () => void;
  readonly onClose: () => void;
}

/**
 * The login tip's window (beta 13, owner's pick "Scrap window", 22 Dec 2026;
 * `game/yard/plugins/loginPrompt.ts`): a small pop-up over the dimmed yard,
 * the monster's picture with its building on the corner (for an upgrade the
 * building alone, as it will look), the question and one button. The X,
 * Escape and a tap outside close it, as every {@link Popup}.
 */
export const openLoginPrompt = (container: HTMLElement, { tip, onGo, onClose }: LoginPromptOptions): Popup => {
  const words = tipWords(tip, nameOf(tip.building.type));
  const popup = new Popup({ title: words.why, className: "login-prompt kit", onClose });

  const monster = monsterPicture(tip);
  const art = el("div", "login-prompt__art");
  art.classList.toggle("login-prompt__art--alone", !monster);
  art.append(...(monster ? [monster] : []), buildingPicture(tip, 160));

  const text = el("div", "login-prompt__text");
  text.append(el("p", "login-prompt__ask", words.ask));
  if (tip.to !== undefined) {
    const levels = el("span", "login-prompt__levels");
    levels.append(`Level ${tip.from}`, gameIcon("levelup", { size: 24, decorative: true }), String(tip.to));
    text.append(levels);
  }
  const go = el("button", "btn btn--primary login-prompt__go", words.button);
  go.type = "button";
  go.addEventListener("click", () => {
    popup.close();
    onGo();
  });
  text.append(go);

  popup.setContent(art, text);
  return popup.mount(container);
};
