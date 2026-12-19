import {
  KRAMPUS_CLAIMING_LINE,
  KRAMPUS_NICE,
  KRAMPUS_UNLOCKED_LINE,
  KRAMPUS_UNLOCKED_TITLE,
  krampusStepLine,
  krampusStepWaits,
  type KrampusStep,
} from "@/game/wasteland/krampusNotice";
import { championPortrait, showPortrait } from "@/game/portraits";
import { Popup } from "@/ui/Popup";
import "@/ui/styles/krampus-unlocked.css";
import "@/ui/styles/kit-modes.css";

/** Krampus's last evolution, whose painting the pop-up shows (as Korath's shows his). */
const KRAMPUS_TOP_LEVEL = 6;

/**
 * "Krampus unlocked" (patch 11.10, `game/wasteland/krampusNotice.ts`): the
 * owned Krampus's painting, the line, and one button, "Nice!", that only
 * closes it (owner, 17 Dec 2026: no claim button). The game claims him as
 * it opens (`claim`); the short line under the title then says where he went.
 */
export const krampusUnlocked = (
  host: HTMLElement,
  claim: Promise<KrampusStep>,
  onClose: () => void = () => {},
): Popup => {
  const popup = new Popup({ title: KRAMPUS_UNLOCKED_TITLE, className: "krampus-popup kit win-wasteland", onClose });
  const art = document.createElement("img");
  art.className = "krampus-popup__art";
  art.alt = "Krampus";
  art.decoding = "async";
  showPortrait(art, championPortrait("G7", KRAMPUS_TOP_LEVEL, "card"));

  const lead = document.createElement("p");
  lead.className = "krampus-popup__lead";
  lead.textContent = KRAMPUS_UNLOCKED_LINE;
  const line = document.createElement("p");
  line.className = "krampus-popup__line";
  line.textContent = KRAMPUS_CLAIMING_LINE;
  void claim.then((step) => {
    line.textContent = krampusStepLine(step);
    line.classList.toggle("krampus-popup__line--refused", krampusStepWaits(step));
  });

  const actions = document.createElement("div");
  actions.className = "krampus-popup__actions kit-foot";
  const nice = document.createElement("button");
  nice.type = "button";
  nice.className = "btn btn--primary";
  nice.textContent = KRAMPUS_NICE;
  nice.addEventListener("click", () => popup.close());
  actions.append(nice);

  popup.setContent(art, lead, line, actions);
  return popup.mount(host);
};
