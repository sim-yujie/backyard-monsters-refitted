import {
  KRAMPUS_CLAIM_TEXT,
  KRAMPUS_UNLOCKED_LINE,
  KRAMPUS_UNLOCKED_TITLE,
  krampusStepText,
  type KrampusStep,
} from "@/game/wasteland/krampusNotice";
import { championPortrait, showPortrait } from "@/game/portraits";
import { Popup } from "@/ui/Popup";
import "@/ui/styles/krampus-unlocked.css";

/** Krampus's last evolution, whose painting the pop-up shows (as Korath's shows his). */
const KRAMPUS_TOP_LEVEL = 6;

/**
 * "Krampus unlocked" (patch 11.10, `game/wasteland/krampusNotice.ts`): the
 * owned Krampus's painting, the line, and one button. First it claims him
 * (`claim`, which answers the step it came to); then the same pop-up says
 * where he went and its button goes there (`act`, after it closes).
 */
export const krampusUnlocked = (
  host: HTMLElement,
  claim: () => Promise<KrampusStep>,
  act: (step: KrampusStep) => void,
  onClose: () => void = () => {},
): Popup => {
  const popup = new Popup({ title: KRAMPUS_UNLOCKED_TITLE, className: "krampus-popup", onClose });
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
  line.textContent = KRAMPUS_CLAIM_TEXT.line;

  const actions = document.createElement("div");
  actions.className = "krampus-popup__actions";
  const go = document.createElement("button");
  go.type = "button";
  go.className = "btn btn--primary";
  go.textContent = KRAMPUS_CLAIM_TEXT.button;
  let step: KrampusStep | null = null;
  go.addEventListener("click", () => {
    if (step) {
      const done = step;
      popup.close();
      act(done);
      return;
    }
    if (go.disabled) return;
    go.disabled = true;
    go.textContent = "Claiming…";
    void claim().then((next) => {
      step = next;
      const text = krampusStepText(next);
      line.textContent = text.line;
      line.classList.toggle("krampus-popup__line--refused", next.kind.startsWith("noRoom") || next.kind === "failed");
      go.textContent = text.button;
      go.disabled = false;
      go.focus();
    });
  });
  actions.append(go);

  popup.setContent(art, lead, line, actions);
  return popup.mount(host);
};
