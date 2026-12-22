import { tutTarget, TutTarget } from "@/game/guide/targets";
import { el } from "@/ui/dom";
import { formatAmount } from "@/ui/format";
import { gameIcon } from "@/ui/gameIcon";
import { infoKey } from "@/ui/infoKey";
import { Popup } from "@/ui/Popup";
import "./damageWindow.css";
import type { ArmOffer } from "@/game/yard/usedTraps";
import { armAllButton, drawArmAll } from "./armAll";
import { whyWrap } from "./whyBubble";
import { artUrl } from "@/artUrl";

/**
 * Flash's "Call the repairman!" window, back in place of the one-line
 * "Your yard was attacked" banner (owner, Review Desk 9 Dec 2026): Flash's
 * `popup_damaged` (`client/scripts/BASE.as:2063-2110`), its words from
 * `english.json` (`pop_damaged_title`, `pop_damaged`,
 * `pop_damaged_repairall_btn`, `pop_damaged_repairnow_btn`).
 *
 * Flash's monster with duct tape on the left (both looks), the words beside it, and one
 * answer at the foot: **Repair now**, always free (every repair starts and the
 * buildings heal over at most an hour). Flash's second, paid answer is gone
 * (owner, 22 Dec 2026: "just be a repair now button", nothing to pay). No
 * close button, as Flash's `mcFrame.Setup(false)`: Escape and a tap on the
 * dark backdrop do nothing, so a stray key or tap never skips it and never
 * starts repairs the player did not ask for (sol, standing in for neon, r0).
 * The answer closes it, so it cannot trap the player; the yard's own teardown
 * closes it too.
 *
 * When it opens is `game/yard/plugins/damageWindow.ts`.
 *
 * Window roll-out batch 8 (owner, 18 Dec 2026: the junkyard kit; "replace
 * text with graphic where possible"): the count is a big number beside the
 * damage icon and Flash's second sentence waits behind a "?" key.
 */

/** The window's class: what the layout check and the pictures look for. */
export const DAMAGE_WINDOW_CLASS = "damage-window";

export const DAMAGE_TITLE = "Call the repairman!";
export const REPAIR_NOW = "Repair now";

/** Flash's `pop_damaged` first sentence, with `#v1#` the live count. */
export const damageCountText = (count: number): string =>
  `Your base has ${count} damaged ${count === 1 ? "building" : "buildings"}.`;

/** Flash's `pop_damaged` second sentence. */
export const DAMAGE_REASON = "Damaged buildings have reduced productivity or just don't work.";

/**
 * Dev only: `?damageWindow=1` opens the window under a test server's quiet
 * login (`plugins/damageWindow.ts`), for pictures. False in a release build.
 */
export const devShowDamageWindow = (search: string = window.location.search): boolean =>
  import.meta.env.DEV && new URLSearchParams(search).has("damageWindow");

/**
 * The picture: Flash's monster with duct tape, in both looks (owner, Review
 * Desk 9 Dec 2026: "use the Flash monster in Modern too"). Its 159 x 129
 * source is shown at that size or smaller, never enlarged.
 */
export const DAMAGE_PICTURE = artUrl(`${import.meta.env.BASE_URL}popups/duct-tape.png`);

export interface DamageWindowOptions {
  /** Where it mounts: the modal layer. */
  readonly container: HTMLElement;
  /** Buildings damaged and not repairing. */
  readonly count: number;
  /** Arming every used trap, or null for none. */
  readonly arm?: ArmOffer | null;
  /** Arm all was pressed. The window stays open. */
  readonly onArm?: () => void;
  /** Start the repairs (free). The window has closed by then. */
  readonly onStart: () => void;
}

export interface DamageWindow {
  readonly popup: Popup;
  /** Shows a new count while it is open. */
  setCount(count: number): void;
  /** Shows a new arming offer; null takes the button away. `busy` greys it while a request runs. */
  setArm(offer: ArmOffer | null, busy?: boolean): void;
  /** Closes it without an answer: the yard is going. */
  close(): void;
}

/** "damaged buildings" under the big number. */
const countLabel = (count: number): string => (count === 1 ? "damaged building" : "damaged buildings");

/** Opens the window with its two answers. */
export const openDamageWindow = (options: DamageWindowOptions): DamageWindow => {
  // `kit win-repair`: the junkyard kit (kit.css, kit-popups.css; window roll-out batch 8).
  const popup = new Popup({ title: DAMAGE_TITLE, className: `${DAMAGE_WINDOW_CLASS} kit win-repair`, dismissable: false });

  const picture = el("img", "damage-window__picture");
  picture.src = DAMAGE_PICTURE;
  picture.alt = "";
  picture.decoding = "async";

  // The count as a big number by the damage icon; the sentence is its words for a screen reader.
  const number = el("span", "damage-window__number", formatAmount(options.count));
  const label = el("span", "damage-window__what", countLabel(options.count));
  const count = el("p", "damage-window__count");
  count.setAttribute("aria-label", damageCountText(options.count));
  count.append(gameIcon("yarddamage", { size: 32, decorative: true, className: "damage-window__icon" }), number, label);
  // Flash's second sentence: small print behind the "?" (kept in the page for a screen reader).
  const reason = el("p", "damage-window__reason u-visually-hidden", DAMAGE_REASON);
  reason.id = "damage-window-reason";
  const why = infoKey(() => DAMAGE_REASON, "damaged buildings");
  why.setAttribute("aria-describedby", reason.id);
  const words = el("div", "damage-window__words");
  words.append(count, why, reason);

  const head = el("div", "damage-window__head");
  head.append(picture, words);

  // The one answer: free repairs, no way to pay here (owner, 22 Dec 2026).
  const start = el("button", "btn btn--primary damage-window__start", REPAIR_NOW);
  start.type = "button";
  tutTarget(start, TutTarget.REPAIR_ALL);

  let answered = false;
  const take = (run: () => void) => () => {
    if (answered) return;
    answered = true;
    popup.close();
    run();
  };
  start.addEventListener("click", take(options.onStart));

  const actions = el("div", "damage-window__actions");
  actions.append(start);

  const body = el("div", "damage-window__body");
  const armSlot = el("div", "damage-window__arm");
  let armButton: HTMLButtonElement | null = null;
  const setArm = (offer: ArmOffer | null, busy = false): void => {
    armSlot.hidden = offer === null;
    if (!offer) {
      // The focus never falls off the window with the button.
      if (armButton && document.activeElement === armButton) start.focus({ preventScroll: true });
      armSlot.replaceChildren();
      armButton = null;
      return;
    }
    if (armButton) drawArmAll(armButton, offer);
    else {
      armButton = armAllButton(offer, () => options.onArm?.());
      armSlot.replaceChildren(whyWrap(armButton, "arm-all-wrap"));
    }
    if (busy) armButton.disabled = true;
  };
  setArm(options.arm ?? null);
  body.append(head, actions, armSlot);
  popup.setContent(body).mount(options.container);
  start.focus({ preventScroll: true });

  return {
    popup,
    setCount: (value) => {
      number.textContent = formatAmount(value);
      label.textContent = countLabel(value);
      count.setAttribute("aria-label", damageCountText(value));
    },
    setArm,
    close: () => popup.close(),
  };
};
