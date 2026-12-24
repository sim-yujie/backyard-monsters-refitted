import type { LoginTip } from "@/game/loginPrompt/loginTips";
import { monsterPortrait, showPortrait } from "@/game/portraits";
import { artUrl } from "@/artUrl";
import { ArtState, resolveArt } from "@/game/yard/buildingArt";
import { nameOf } from "@/game/yard/buildingCosts";
import { previewLayers } from "@/game/yard/upgradeLook";
import { el } from "@/ui/dom";
import { gameIcon } from "@/ui/gameIcon";
import { Popup } from "@/ui/Popup";
import { tipWords } from "./tipWords";
import "./loginPrompt.css";

const loaded = (url: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`No picture at ${url}`));
    image.src = artUrl(url);
  });

/**
 * The building as the yard draws it at rest, on one canvas the CSS scales: a
 * single picture, or in Classic its body with the roof, gun or lid that
 * Flash keeps in strips of their own (`previewLayers`). Empty until they load.
 */
const buildingPicture = (tip: LoginTip): HTMLElement => {
  const canvas = el("canvas", "login-prompt__building");
  // An upgrade shows what the building becomes.
  const art = resolveArt(tip.building.type, tip.to ?? tip.building.level, ArtState.DEFAULT);
  if (!art) return canvas;
  const layers = previewLayers(art);
  void Promise.all(layers.map((layer) => loaded(layer.url)))
    .then((images) => {
      const parts = layers.map((layer, i) => {
        const image = images[i]!;
        return { image, x: layer.x, y: layer.y, width: layer.frame?.width ?? image.naturalWidth, height: layer.frame?.height ?? image.naturalHeight };
      });
      const left = Math.min(...parts.map((part) => part.x));
      const top = Math.min(...parts.map((part) => part.y));
      canvas.width = Math.ceil(Math.max(...parts.map((part) => part.x + part.width)) - left);
      canvas.height = Math.ceil(Math.max(...parts.map((part) => part.y + part.height)) - top);
      const draw = canvas.getContext("2d");
      for (const { image, x, y, width, height } of parts) {
        draw?.drawImage(image, 0, 0, width, height, x - left, y - top, width, height);
      }
    })
    // The words and the button do without it.
    .catch(() => undefined);
  return canvas;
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
  /** It has closed, any way; `quiet`: with "Don't remind me again today" ticked. */
  readonly onClose: (quiet: boolean) => void;
}

/**
 * The login tip's window (beta 13, owner's pick "Scrap window", 22 Dec 2026;
 * `game/yard/plugins/loginPrompt.ts`): a small pop-up over the dimmed yard,
 * the monster's picture with its building on the corner (for an upgrade the
 * building alone, as it will look), the question, one button and a box to
 * tick for no more tips today (owner, 24 Dec 2026). The X,
 * Escape and a tap outside close it, as every {@link Popup}.
 */
export const openLoginPrompt = (container: HTMLElement, { tip, onGo, onClose }: LoginPromptOptions): Popup => {
  const words = tipWords(tip, nameOf(tip.building.type));
  const quiet = el("input", "");
  quiet.type = "checkbox";
  const popup = new Popup({ title: words.why, className: "login-prompt kit", onClose: () => onClose(quiet.checked) });

  const monster = monsterPicture(tip);
  const art = el("div", "login-prompt__art");
  art.classList.toggle("login-prompt__art--alone", !monster);
  art.append(...(monster ? [monster] : []), buildingPicture(tip));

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
  const quietRow = el("label", "login-prompt__quiet");
  quietRow.append(quiet, el("span", "", "Don't remind me again today"));
  text.append(go, quietRow);

  popup.setContent(art, text);
  return popup.mount(container);
};
