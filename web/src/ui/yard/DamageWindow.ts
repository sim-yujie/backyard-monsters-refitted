import { classicLook } from "@/game/classicLook";
import { tutTarget, TutTarget } from "@/game/guide/targets";
import { el } from "@/ui/dom";
import { Popup } from "@/ui/Popup";
import "./damageWindow.css";

/**
 * Flash's "Call the repairman!" window, back in place of the one-line
 * "Your yard was attacked" banner (owner, Review Desk 9 Dec 2026): Flash's
 * `popup_damaged` (`client/scripts/BASE.as:2063-2110`), its words from
 * `english.json` (`pop_damaged_title`, `pop_damaged`,
 * `pop_damaged_repairall_btn`, `pop_damaged_repairnow_btn`).
 *
 * The monster with duct tape on the left, the words beside it, and two
 * answers at the foot: **Start the repairs** (free: every repair starts and
 * the buildings heal over at most an hour) and the highlighted **Repair
 * Now** (the same repairs, then the Shop on its Repairs card, where Shiny
 * finishes them at once). No close button, as Flash's `mcFrame.Setup(false)`:
 * Escape and a tap on the dark backdrop do nothing, so a stray key or tap
 * never skips it and never starts repairs the player did not ask for (sol,
 * standing in for neon, r0). Both answers close it, so it cannot trap the
 * player; the yard's own teardown closes it too.
 *
 * When it opens is `game/yard/plugins/damageWindow.ts`.
 */

/** The window's class: what the layout check and the pictures look for. */
export const DAMAGE_WINDOW_CLASS = "damage-window";

export const DAMAGE_TITLE = "Call the repairman!";
export const START_REPAIRS = "Start the repairs";
export const REPAIR_NOW = "Repair Now";

/** Flash's `pop_damaged` first sentence, with `#v1#` the live count. */
export const damageCountText = (count: number): string =>
  `Your base has ${count} damaged ${count === 1 ? "building" : "buildings"}.`;

/** Flash's `pop_damaged` second sentence. */
export const DAMAGE_REASON = "Damaged buildings have reduced productivity or just don't work.";

/** The Modern pictures painted for the owner to choose from (Review Desk); the first is the default. */
export const MODERN_DAMAGE_ART = ["a", "b", "c"] as const;
export type ModernDamageArt = (typeof MODERN_DAMAGE_ART)[number];

const isModernArt = (value: string | null | undefined): value is ModernDamageArt =>
  (MODERN_DAMAGE_ART as readonly string[]).includes(value ?? "");

/**
 * Dev only: `?damageWindow=b` shows Modern option b (and opens the window
 * under a test server's quiet login, `plugins/damageWindow.ts`). Null in a
 * release build or without the switch.
 */
export const devDamageArt = (search: string = window.location.search): ModernDamageArt | null => {
  if (!import.meta.env.DEV) return null;
  const value = new URLSearchParams(search).get("damageWindow");
  return isModernArt(value) ? value : null;
};

/** The picture: Flash's monster with duct tape in Classic, a painting of it in Modern. */
export const damagePictureUrl = (
  classic: boolean = classicLook(),
  modern: ModernDamageArt = devDamageArt() ?? MODERN_DAMAGE_ART[0],
): string =>
  `${import.meta.env.BASE_URL}popups/${classic ? "duct-tape-classic.png" : `duct-tape-modern-${modern}.webp`}`;

export interface DamageWindowOptions {
  /** Where it mounts: the modal layer. */
  readonly container: HTMLElement;
  /** Buildings damaged and not repairing. */
  readonly count: number;
  /** Start the repairs (free). The window has closed by then. */
  readonly onStart: () => void;
  /** Repair Now: the same repairs, then the Shop. The window has closed by then. */
  readonly onRepairNow: () => void;
  /** Its picture; the look's own by default. */
  readonly pictureUrl?: string;
}

export interface DamageWindow {
  readonly popup: Popup;
  /** Shows a new count while it is open. */
  setCount(count: number): void;
  /** Closes it without an answer: the yard is going. */
  close(): void;
}

/** The hints under the two labels (sol r1: say it is free, and that Repair Now goes to the Shop for Shiny). */
export const START_HINT = "Free · up to 1 hr";
export const NOW_HINT = "Shop · uses Shiny";

const answer = (label: string, hint: string, variant: string): HTMLButtonElement => {
  const button = el("button", `btn ${variant} damage-window__answer`);
  button.type = "button";
  button.append(el("span", "damage-window__label", label), el("span", "damage-window__hint", hint));
  return button;
};

/** Opens the window with its two answers. */
export const openDamageWindow = (options: DamageWindowOptions): DamageWindow => {
  const popup = new Popup({ title: DAMAGE_TITLE, className: DAMAGE_WINDOW_CLASS, dismissable: false });

  const picture = el("img", "damage-window__picture");
  picture.src = options.pictureUrl ?? damagePictureUrl();
  picture.alt = "";
  picture.decoding = "async";

  const count = el("p", "damage-window__count", damageCountText(options.count));
  const words = el("div", "damage-window__words");
  words.append(count, el("p", "damage-window__reason", DAMAGE_REASON));

  const head = el("div", "damage-window__head");
  head.append(picture, words);

  // The game's quieter answer, as the Wild Monster Alert's Prepare defences (sol r1).
  const start = answer(START_REPAIRS, START_HINT, "btn--ghost damage-window__start");
  start.setAttribute("aria-label", `${START_REPAIRS}: free, done within an hour`);
  tutTarget(start, TutTarget.REPAIR_ALL);
  const now = answer(REPAIR_NOW, NOW_HINT, "btn--primary damage-window__now");
  now.setAttribute("aria-label", `${REPAIR_NOW}: start the repairs, then finish them at once for Shiny in the Shop`);

  let answered = false;
  const take = (run: () => void) => () => {
    if (answered) return;
    answered = true;
    popup.close();
    run();
  };
  start.addEventListener("click", take(options.onStart));
  now.addEventListener("click", take(options.onRepairNow));

  const actions = el("div", "damage-window__actions");
  actions.append(start, now);

  const body = el("div", "damage-window__body");
  body.append(head, actions);
  popup.setContent(body).mount(options.container);
  // The free answer has the focus: Enter never opens the Shop by surprise.
  start.focus({ preventScroll: true });

  return {
    popup,
    setCount: (value) => {
      count.textContent = damageCountText(value);
    },
    close: () => popup.close(),
  };
};
