import type { ArmOffer } from "@/game/yard/usedTraps";
import { gameIcon } from "@/ui/gameIcon";
import { costAmounts } from "@/ui/resourceIcon";

/**
 * **Arm all traps** (owner, 22 Dec 2026): one button with how many used traps
 * there are and what arming them all costs. It stands beside the repair
 * answers of "Call the repairman!" and of a damaged building's panel, and on a
 * used trap's own panel. Never a window of its own: a yard full of used traps
 * opens nothing.
 */

export const armAllLabel = (count: number): string => (count === 1 ? "Arm 1 trap" : `Arm all ${count} traps`);

/** Why it is greyed, on a tap (`whyBubble.ts`) and on hover. */
export const armAllShortText = (count: number): string =>
  count === 1
    ? "Not enough resources to arm this trap."
    : `Not enough resources to arm all ${count}. Tap a used trap to arm just that one.`;

/** Fills `button` with an offer: the trap icon, the count and the price. */
export const drawArmAll = (button: HTMLButtonElement, offer: ArmOffer): void => {
  const count = offer.ids.length;
  const label = document.createElement("span");
  label.className = "arm-all__label";
  label.textContent = armAllLabel(count);
  const price = costAmounts(offer.cost);
  price?.classList.add("arm-all__price");
  button.replaceChildren(
    gameIcon("rearm2", { size: 32, decorative: true, className: "arm-all__icon" }),
    label,
    ...(price ? [price] : []),
  );
  button.disabled = offer.short;
  // Only a greyed one explains itself: on touch a title shows as a bubble on every tap.
  if (offer.short) button.title = armAllShortText(count);
  else button.removeAttribute("title");
};

export const armAllButton = (offer: ArmOffer, onArm: () => void): HTMLButtonElement => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn arm-all";
  button.addEventListener("click", onArm);
  drawArmAll(button, offer);
  return button;
};
