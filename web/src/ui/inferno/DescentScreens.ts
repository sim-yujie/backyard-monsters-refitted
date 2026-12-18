import {
  ATTACK,
  CAPTURE_BODY,
  CAPTURE_BUTTON,
  CAPTURE_TITLE,
  DEPTH,
  DESCENT_MAP_ART,
  DESCENT_MAP_SIZE,
  DESCENT_TITLE,
  DESCENT_YARD_COUNT,
  DESCENT_YARD_SPOTS,
  RETURN_HOME,
  depthPercent,
  depthWarning,
  descentYardArt,
} from "@/game/inferno/descentText";
import { icon, type IconName } from "@/ui/icons";
import { Popup } from "@/ui/Popup";
import "@/ui/styles/inferno.css";
import "@/ui/styles/kit-modes.css";

/**
 * The screens of Moloch's Descent (WP 1.13, `docs/design/inferno.md` §2.4 and
 * §4): the map of his 13 yards with the next one to attack, his lines as a
 * yard opens and after the fight, and the capture. A popup
 * on a phone, centred on a desktop. The map and Moloch's three faces are
 * Flash's own pictures; the yard markers and the fog over the yards below are
 * stand-ins (`.descent-yard`, `.descent-map__fog`), Flash's being vector art
 * in `assets.swf` that was never exported.
 */

const element = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const button = (label: string, className: string, onClick: () => void): HTMLButtonElement => {
  const node = element("button", className, label);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
};

const picture = (src: string, className: string, alt: string): HTMLImageElement => {
  const image = element("img", className);
  image.src = src;
  image.alt = alt;
  image.decoding = "async";
  return image;
};

const actions = (...buttons: HTMLButtonElement[]): HTMLElement => {
  const row = element("div", "inferno-popup__actions kit-foot");
  row.append(...buttons);
  return row;
};

/* ── Moloch's lines ── */

/** One of the player's answers under a speaker's line: a button that closes the popup. */
export interface SpeakerAnswer {
  readonly label: string;
  /** The button's look beside `btn` (default `btn--primary`). */
  readonly className?: string;
  /** A line icon before the label (Frostmaw's trash talk: a warning sign); none by default. */
  readonly icon?: IconName;
  /** Runs as the popup closes on this answer. */
  readonly onPick?: () => void;
}

/** A speaker's line as Moloch's Descent popups show it ({@link speakerDialogue}). */
export interface SpeakerLine {
  /** The popup's title: who speaks. */
  readonly name: string;
  /** His face: a picture's address, or a ready element (Frostmaw's cropped painting). */
  readonly portrait: string | HTMLElement;
  /** His words: one line, or a few, each on its own line. */
  readonly words: readonly string[];
  /** The player's answer: the one button, which closes it; or several ({@link SpeakerAnswer}). */
  readonly reply: string | readonly SpeakerAnswer[];
  /** A short plain line under his words (Frostmaw is angry, as an angry yard opens); none by default. */
  readonly note?: string;
  /** The popup's own class, beside `inferno-popup`. */
  readonly className: string;
}

/**
 * A speaker's face beside his words, in italics, and the player's answer as
 * the one button: Moloch's Descent lines, and Frostmaw's after a Frozen
 * Wasteland battle, which show the same way (owner, 12 Dec 2026). Frostmaw's
 * after-battle popup has two answers (owner, 13 Dec 2026): each closes it.
 */
export const speakerDialogue = (host: HTMLElement, line: SpeakerLine, onClose: () => void = () => {}): Popup => {
  const popup = new Popup({ title: line.name, className: `inferno-popup kit win-inferno ${line.className}`, onClose });
  const head = element("div", "inferno-says");
  const words = element("p", "inferno-says__line inferno-says__line--descent");
  line.words.forEach((one, index) => {
    if (index > 0) words.append(document.createElement("br"));
    words.append(one);
  });
  head.append(typeof line.portrait === "string" ? picture(line.portrait, "inferno-says__portrait", line.name) : line.portrait, words);
  const answers: readonly SpeakerAnswer[] = typeof line.reply === "string" ? [{ label: line.reply }] : line.reply;
  const buttons = answers.map((answer) => {
    const node = button(answer.label, `btn ${answer.className ?? "btn--primary"}`, () => {
      answer.onPick?.();
      popup.close();
    });
    if (answer.icon) node.prepend(icon(answer.icon, 18, "inferno-popup__answer-icon"));
    return node;
  });
  const parts: HTMLElement[] = [head];
  if (line.note) parts.push(element("p", "inferno-says__note", line.note));
  parts.push(actions(...buttons));
  popup.setContent(...parts);
  return popup.mount(host);
};

/**
 * One of Moloch's Descent lines (`POPUPS.DisplayDialogue` through
 * `ShowTauntDialog`, `ShowGloatDialog`, `ShowWhimperDialog`): his face beside
 * his words, in italics, and the player's answer as the one button.
 */
export const descentDialogue = (
  host: HTMLElement,
  portrait: string,
  line: { readonly moloch: string; readonly reply: string },
  onClose: () => void = () => {},
): Popup =>
  speakerDialogue(
    host,
    { name: "Moloch", portrait, words: [line.moloch], reply: line.reply, className: "inferno-popup--moloch" },
    onClose,
  );

/* ── The capture ── */

/**
 * After the 13th win (`ShowCapturePopup`): Moloch is gone and his yard is the
 * player's. Its one button, Start Building!, opens the Inferno yard
 * (`ClosedCapturePopup`); it must be answered.
 */
export const descentCapture = (host: HTMLElement, startBuilding: () => void): Popup => {
  const popup = new Popup({
    title: CAPTURE_TITLE,
    className: "inferno-popup kit win-inferno descent-capture",
    closable: false,
    dismissable: false,
  });
  popup.setContent(
    element("p", "inferno-complete__line", CAPTURE_BODY),
    actions(
      button(CAPTURE_BUTTON, "btn btn--primary", () => {
        popup.close();
        startBuilding();
      }),
    ),
  );
  return popup.mount(host);
};

/* ── The map ── */

/** The Descent as the map shows it: the server's `descent` state. */
export interface DescentMapState {
  /** Flash's counter: 1 + yards beaten. The next yard to attack is this one. */
  readonly level: number;
  /** One per yard: 1 once beaten. */
  readonly destroyed: readonly number[];
}

export interface DescentMapActions {
  /** Attack on the next yard, 1-13. Resolves once the attack scene opens or the start failed. */
  readonly attack: (yard: number) => Promise<void> | void;
  readonly onClose?: () => void;
}

/** The yard to attack next: the first not beaten, or null once all 13 are. */
export const nextDescentYard = (state: DescentMapState): number | null => {
  for (let yard = 1; yard <= DESCENT_YARD_COUNT; yard += 1) {
    if (state.destroyed[yard - 1] !== 1) return yard;
  }
  return null;
};

const percentOf = (value: number, of: number): string => `${+((value / of) * 100).toFixed(3)}%`;

/**
 * Flash's Descent map (`MAPROOM_DESCENT.Show`, `DescentMapRoom`,
 * `DescentView`): Moloch's yards down the 700 x 1842 map, one after the
 * other. A beaten yard is gone from the map (`SetLevelArt` hides it), the
 * yards past the next one are dark, and the fog covers the map below the
 * next one (`PositionShroud`). Only the next yard answers a tap: its card
 * shows the depth bar and Attack (`DescentBasePopup`, `PlayerHandler`).
 * Flash's View button looked at the yard first; no route serves that look,
 * so it is left out. The map scrolls down to the next yard as it opens.
 */
export const descentMap = (host: HTMLElement, state: DescentMapState, actions_: DescentMapActions): Popup => {
  const popup = new Popup({
    title: DESCENT_TITLE,
    className: "inferno-popup kit win-inferno descent-map",
    ...(actions_.onClose ? { onClose: actions_.onClose } : {}),
  });
  const next = nextDescentYard(state);

  const scroller = element("div", "descent-map__scroll");
  const map = element("div", "descent-map__map");
  map.style.aspectRatio = `${DESCENT_MAP_SIZE.width} / ${DESCENT_MAP_SIZE.height}`;
  map.append(picture(DESCENT_MAP_ART, "descent-map__art", ""));

  if (next !== null) {
    const spot = DESCENT_YARD_SPOTS[next - 1]!;
    const fog = element("div", "descent-map__fog");
    fog.style.top = percentOf(spot.y, DESCENT_MAP_SIZE.height);
    map.append(fog);
  }

  let card: HTMLElement | null = null;
  const closeCard = (): void => {
    card?.remove();
    card = null;
  };

  DESCENT_YARD_SPOTS.forEach((spot, index) => {
    const yard = index + 1;
    if (state.destroyed[index] === 1) return;
    const isNext = yard === next;
    const marker = element("button", `descent-yard descent-yard--art${descentYardArt(yard)}${isNext ? " descent-yard--next" : " descent-yard--dark"}`);
    marker.type = "button";
    marker.style.left = percentOf(spot.x, DESCENT_MAP_SIZE.width);
    marker.style.top = percentOf(spot.y, DESCENT_MAP_SIZE.height);
    marker.dataset["yard"] = String(yard);
    marker.setAttribute("aria-label", `Moloch's yard ${yard}${isNext ? "" : " (not yet)"}`);
    marker.append(element("span", "descent-yard__number", String(yard)));
    if (!isNext) {
      marker.disabled = true;
    } else {
      marker.addEventListener("click", () => {
        if (card) {
          closeCard();
          return;
        }
        card = yardCard(yard, () => void actions_.attack(yard));
        card.style.left = marker.style.left;
        card.style.top = marker.style.top;
        if (spot.x > DESCENT_MAP_SIZE.width / 2) card.classList.add("descent-card--left");
        if (spot.y > DESCENT_MAP_SIZE.height / 2) card.classList.add("descent-card--up");
        map.append(card);
        keepInside(card, map);
      });
    }
    map.append(marker);
  });

  scroller.append(map);
  popup.setContent(scroller, actions(button(RETURN_HOME, "btn", () => popup.close())));
  popup.mount(host);

  // Down to the next yard, a little above it so its card shows.
  if (next !== null) {
    const spot = DESCENT_YARD_SPOTS[next - 1]!;
    requestAnimationFrame(() => {
      const height = map.getBoundingClientRect().height;
      scroller.scrollTop = Math.max(0, (spot.y / DESCENT_MAP_SIZE.height) * height - scroller.clientHeight / 2);
    });
  }
  return popup;
};

/** Nudges a card that runs past the map's side (a narrow screen) back inside it. */
const keepInside = (card: HTMLElement, map: HTMLElement): void => {
  const box = card.getBoundingClientRect();
  const edge = map.getBoundingClientRect();
  const nudge = Math.max(edge.left - box.left, 0) + Math.min(edge.right - box.right, 0);
  if (nudge !== 0) card.style.marginLeft = `${nudge}px`;
};

/** The next yard's card: how deep it is, a warning from yard 9, and Attack. */
const yardCard = (yard: number, attack: () => void): HTMLElement => {
  const card = element("div", "descent-card");
  card.setAttribute("role", "group");
  card.setAttribute("aria-label", `Moloch's yard ${yard}`);
  const depth = element("div", "descent-card__depth");
  const label = element("span", "descent-card__label", DEPTH);
  const bar = element("span", "descent-card__bar");
  const fill = element("span", "descent-card__fill");
  fill.style.width = `${depthPercent(yard)}%`;
  bar.append(fill);
  depth.append(label, bar);
  card.append(depth);
  const warning = depthWarning(yard);
  if (warning) card.append(element("p", "descent-card__warning", warning));
  const go = button(ATTACK, "btn btn--primary descent-card__attack", () => {
    go.disabled = true;
    attack();
  });
  card.append(go);
  return card;
};

/** Lets the card's Attack be pressed again, after a start that failed. */
export const enableDescentAttack = (popup: Popup): void => {
  const go = popup.element.querySelector<HTMLButtonElement>(".descent-card__attack");
  if (go) go.disabled = false;
};
