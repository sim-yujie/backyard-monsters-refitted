import { showWhy } from "@/ui/yard/whyBubble";
import "./why.css";

const guarded = new WeakSet<HTMLButtonElement>();

/**
 * Grey a button out but keep it tappable: a tap shows why in a bubble. A touch
 * screen has no tooltip, so a plain disabled button would say nothing.
 */
export function allow(button: HTMLButtonElement, enabled: boolean, why: string): void {
  button.disabled = false;
  if (enabled) {
    button.removeAttribute("aria-disabled");
    delete button.dataset["why"];
    if (button.title === why) button.removeAttribute("title");
    return;
  }
  button.setAttribute("aria-disabled", "true");
  button.dataset["why"] = why;
  button.title = why;
  if (guarded.has(button)) return;
  guarded.add(button);
  button.addEventListener("click", event => {
    if (button.getAttribute("aria-disabled") !== "true") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    showWhy(button, button.dataset["why"] ?? "");
  }, true);
}
