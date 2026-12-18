import { KORATH_NICE, KORATH_UNLOCKED_LINE, KORATH_UNLOCKED_TITLE, korathStepLine, type KorathStep } from "@/game/inferno/korathNotice";
import { championPortrait, showPortrait } from "@/game/portraits";
import { Popup } from "@/ui/Popup";
import "@/ui/styles/inferno.css";
import "@/ui/styles/kit-modes.css";

/** Korath's last evolution, whose painting the popup shows. */
const KORATH_TOP_LEVEL = 6;

/**
 * "Korath unlocked" (Inferno WP 5.2, `game/inferno/korathNotice.ts`): Korath's
 * painted portrait, Flash's line and what to do next, then the X and one
 * button, "Nice!", that only closes it (owner, 17 Dec 2026: like Krampus's).
 * Flash's own picture for it was a video of Korath walking
 * (`mc_promo_walk.flv`), which the game server does not have; the portrait
 * is the Champion Cage's own painting at his top level (level 1 is a small
 * lava rock), so the player sees what he grows into.
 */
export const korathUnlocked = (host: HTMLElement, step: KorathStep, onClose: () => void = () => {}): Popup => {
  const popup = new Popup({ title: KORATH_UNLOCKED_TITLE, className: "inferno-popup kit win-inferno inferno-popup--korath", onClose });
  const art = document.createElement("img");
  art.className = "inferno-korath__art";
  art.alt = "Korath";
  art.decoding = "async";
  showPortrait(art, championPortrait("G4", KORATH_TOP_LEVEL, "card"));

  const lead = document.createElement("p");
  lead.className = "inferno-korath__lead";
  lead.textContent = KORATH_UNLOCKED_LINE;
  const line = document.createElement("p");
  line.className = "inferno-complete__line inferno-korath__line";
  line.textContent = korathStepLine(step);

  const actions = document.createElement("div");
  actions.className = "inferno-popup__actions kit-foot";
  const nice = document.createElement("button");
  nice.type = "button";
  nice.className = "btn btn--primary";
  nice.textContent = KORATH_NICE;
  nice.addEventListener("click", () => popup.close());
  actions.append(nice);

  popup.setContent(art, lead, line, actions);
  return popup.mount(host);
};
