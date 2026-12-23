import { brukkargPicture } from "@/game/maproom/tribeAvatars";
import { el } from "@/ui/dom";
import { Popup } from "@/ui/Popup";
import "@/ui/styles/brukkargIntro.css";
import "@/ui/styles/kit-modes.css";

/**
 * Brukkarg War's arrival on the yard (beta 12; owner: "an intro pop-up",
 * astra's direction 1, "Meet Brukkarg"): the boss's portrait beside two
 * short lines, and one button that opens the event's card on the Events
 * page. No word of points or Ranks here (owner, desk 13 Dec: "No need for
 * ranking currently"); the event's own card and board still show them. The close X only dismisses. Shown once per run on this device, in
 * place of the wave events' shared arrival (`waveIntroPopup`).
 */

/**
 * The lines. Not "Then wreck his 5 yards": the yards open while the
 * waves go on, every 5th wave one (astra, 13 Dec: "Then" read as all 25
 * waves first).
 */
export const BRUKKARG_INTRO_LINES: readonly string[] = [
  "Hold off 25 waves of Brukkarg's monsters at your yard.",
  "From wave 11 his catapult joins in. A red circle shows where each shot lands.",
  "Every 5 waves won opens one of his 5 yards. Deal 90% damage to beat it.",
  "His yards hide new towers and poison mist. The last one is a twisted copy of yours!",
];

export const BRUKKARG_INTRO_BUTTON = "View event";

export const brukkargIntroPopup = (onView: () => void, onClose: () => void): Popup => {
  const popup = new Popup({ title: "Brukkarg War", className: "bruk-intro wave-sheet kit win-event", onClose });
  const body = el("div", "bruk-intro__body");
  const portrait = el("img", "bruk-intro__portrait");
  portrait.src = brukkargPicture();
  portrait.alt = "Brukkarg";
  portrait.decoding = "async";
  portrait.addEventListener("error", () => portrait.remove(), { once: true });
  const words = el("div", "bruk-intro__words");
  for (const line of BRUKKARG_INTRO_LINES) words.append(el("p", "bruk-intro__line", line));
  body.append(portrait, words);
  const row = el("div", "bruk-intro__actions kit-foot");
  const view = el("button", "btn btn--primary bruk-intro__view", BRUKKARG_INTRO_BUTTON);
  view.type = "button";
  view.addEventListener("click", () => {
    popup.close();
    onView();
  });
  row.append(view);
  popup.setContent(body, row);
  return popup;
};
