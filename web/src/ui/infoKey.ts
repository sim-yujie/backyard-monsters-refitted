import { showWhy } from "@/ui/yard/whyBubble";

/**
 * A small "?" key that shows a line of small print in the short bubble greyed
 * buttons use (`yard/whyBubble.ts`), on a tap (owner, 18 Dec 2026: "too
 * wordy", "replace text with graphic where possible"; rule 9 in
 * notes/decisions/window-layout.md: at most one short hint per card). The
 * window shows the setting, the bar or the number; what it means waits
 * behind the key until the player asks.
 *
 * `text` is read on each tap, so a line that changes (a countdown, a saved
 * state) is always the current one. `label` names the key for a screen
 * reader ("About World chat"); the line itself stays in the page for one
 * (the caller keeps it, visually hidden, as the control's description).
 *
 * `inLabel`: inside a `<label>`, a real button would become the label's
 * control and its words part of the switch's name, so the key is a plain
 * `span`, hidden from a screen reader (which hears the line as the switch's
 * description already), its "?" drawn by CSS; its tap does not flip the
 * label's switch.
 */
export const infoKey = (text: () => string, label: string, inLabel = false): HTMLElement => {
  const key: HTMLElement = document.createElement(inLabel ? "span" : "button");
  key.className = inLabel ? "info-key info-key--glyph" : "info-key";
  if (key instanceof HTMLButtonElement) {
    key.type = "button";
    key.textContent = "?";
    key.setAttribute("aria-label", `About ${label}`);
  } else key.setAttribute("aria-hidden", "true");
  const show = (event: Event): void => {
    event.preventDefault();
    event.stopPropagation();
    const line = text().trim();
    if (line) showWhy(key, line);
  };
  key.addEventListener("click", show);
  key.addEventListener("keydown", (event: KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") show(event);
  });
  return key;
};
