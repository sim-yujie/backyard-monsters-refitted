import type { PitFloorView, PitView } from "@/api/inferno";
import "@/ui/styles/kit-modes.css";
import "@/ui/styles/kit-notices.css";
import { classicLook } from "@/game/classicLook";
import {
  PIT_CAGE_BOX,
  PIT_FLOOR_SPOTS,
  PIT_LAIR_SPOT,
  PIT_MAP_SIZE,
  pitBadgeArt,
  pitCageArt,
  pitMapArt,
  pitSpotPercent,
} from "@/game/inferno/pitMap";
import {
  PIT_DONE,
  PIT_TITLE,
  bestDamageText,
  floorLine,
  milestoneName,
  pitFloorState,
  shortAmount,
  type PitFloorState,
} from "@/game/inferno/pitText";
import { Popup } from "@/ui/Popup";
import { RESOURCE_KEYS, resourceIcon } from "@/ui/resourceIcon";
import "@/ui/styles/inferno.css";

/**
 * Moloch's Pit's window (beta 12, round 2): a painted map you travel down,
 * as Moloch's Descent's (owner, desk pit-pick, 13 Dec 2026: "Its meant to be
 * a game"). Each floor is a badge on its landing: lit for the next floor,
 * ticked once cleared, chained while locked; Gobbard's shape waits in the
 * cage at the bottom. A tap on a badge opens its card beside it: the floor's loot and
 * reward, and Attack on the next one, whose card opens by itself. Only the
 * map scrolls; the title, the progress line and the close button stay
 * (layout rules).
 */

export interface PitScreenActions {
  /** Attack on the next floor. Resolves once the attack scene opens, or the start failed. */
  readonly attack: (floor: PitFloorView) => Promise<void> | void;
  readonly onClose?: () => void;
}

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

/** Landings on one painting. */
const FLOORS_A_MAP = PIT_FLOOR_SPOTS.length;

const STATE_WORD: Readonly<Record<PitFloorState, string>> = { cleared: "Cleared", next: "Next", locked: "Locked" };

export class PitScreen {
  private readonly popup: Popup;
  private readonly progress: HTMLElement;
  private readonly map: HTMLElement;
  private readonly status: HTMLElement;
  private readonly classic = classicLook();
  private floors: readonly PitFloorView[] = [];
  private next: number | null = null;
  private card: HTMLElement | null = null;
  private busy = false;
  private playtest = false;
  private maps = 0;

  constructor(
    host: HTMLElement,
    private readonly actions: PitScreenActions,
  ) {
    this.popup = new Popup({
      title: PIT_TITLE,
      className: `inferno-popup kit win-inferno pit-window pit-map${this.classic ? " pit-map--classic" : ""}`,
      onClose: () => actions.onClose?.(),
    });
    const head = element("div", "pit-window__head");
    this.progress = element("p", "pit-window__progress");
    head.append(this.progress);
    this.popup.setHead(head);

    this.map = element("div", "pit-map__map");
    this.setDepth(1);
    // A tap on the map itself, off any badge or card, puts the card away.
    this.map.addEventListener("click", (event) => {
      if (event.target === this.map || event.target instanceof HTMLImageElement) this.closeCard();
    });
    this.status = element("p", "pit-window__status", "Loading Moloch's Pit…");
    this.popup.setContent(this.status, this.map);
    this.popup.mount(host);
  }

  /** Lays the painting `maps` times under each other: one for every ten floors. */
  private setDepth(maps: number): void {
    if (this.maps === maps) return;
    this.maps = maps;
    this.map.style.aspectRatio = `${PIT_MAP_SIZE.width} / ${PIT_MAP_SIZE.height * maps}`;
    for (const old of this.map.querySelectorAll(".pit-map__art")) old.remove();
    for (let i = 0; i < maps; i++) {
      const art = element("img", "pit-map__art");
      art.src = pitMapArt(this.classic);
      art.alt = "";
      art.decoding = "async";
      art.style.height = `${100 / maps}%`;
      this.map.append(art);
    }
  }

  /** A spot on painting `map` (0 first), as CSS percentages of the whole map. */
  private place(spot: { x: number; y: number }, map: number): { left: string; top: string } {
    return { left: pitSpotPercent(spot).left, top: `${+(((spot.y + map * PIT_MAP_SIZE.height) / (PIT_MAP_SIZE.height * this.maps)) * 100).toFixed(3)}%` };
  }

  /** Shows a failure in place of the floors, or clears it. */
  setStatus(text: string | null): void {
    this.status.textContent = text ?? "";
    this.status.hidden = text === null;
  }

  setData(pit: PitView): void {
    this.setStatus(null);
    this.floors = pit.floors;
    this.next = pit.next;
    this.playtest = pit.playtest === true;
    this.busy = false;
    const cleared = pit.floors.filter((floor) => floor.cleared).length;
    this.progress.replaceChildren(
      element("span", "pit-window__count", pit.next === null && pit.floors.length > 0 ? PIT_DONE : `Floors cleared: ${cleared} of ${pit.floors.length}`),
      this.pips(),
    );
    this.closeCard();
    for (const old of this.map.querySelectorAll(".pit-floor, .pit-map__caged")) old.remove();
    this.setDepth(Math.max(1, Math.ceil(pit.floors.length / FLOORS_A_MAP)));
    pit.floors.forEach((floor, index) => {
      const map = Math.floor(index / FLOORS_A_MAP);
      this.map.append(this.badge(floor, this.place(PIT_FLOOR_SPOTS[index % FLOORS_A_MAP]!, map)));
      if (floor.milestone?.monster && !floor.cleared) this.map.append(this.caged(map));
    });

    // The next floor's card opens by itself, and the map scrolls to it.
    const nextIndex = pit.next === null ? -1 : pit.floors.findIndex((floor) => floor.floor === pit.next);
    if (nextIndex >= 0) this.openCard(pit.floors[nextIndex]!);
    const map = nextIndex >= 0 ? Math.floor(nextIndex / FLOORS_A_MAP) : this.maps - 1;
    this.scrollTo((nextIndex >= 0 ? PIT_FLOOR_SPOTS[nextIndex % FLOORS_A_MAP]! : PIT_LAIR_SPOT).y + map * PIT_MAP_SIZE.height);
  }

  /** Lets Attack be pressed again after a start that went nowhere. */
  enableAttack(): void {
    this.busy = false;
    for (const go of this.popup.body.querySelectorAll<HTMLButtonElement>(".pit-floor__attack")) go.disabled = false;
  }

  close(): void {
    this.popup.close();
  }

  /** In a playtest every floor can be attacked, cleared or not. */
  private stateOf(floor: PitFloorView): PitFloorState {
    return this.playtest ? "next" : pitFloorState(floor, this.next);
  }

  /** Ten pips beside the count, for the painting the player is on: one lit per cleared floor. */
  private pips(): HTMLElement {
    const row = element("span", "pit-window__pips");
    row.setAttribute("aria-hidden", "true");
    const at = this.next === null ? this.floors.length - 1 : this.floors.findIndex((floor) => floor.floor === this.next);
    const first = Math.floor(Math.max(0, at) / FLOORS_A_MAP) * FLOORS_A_MAP;
    for (const floor of this.floors.slice(first, first + FLOORS_A_MAP)) {
      row.append(element("span", `pit-window__pip pit-window__pip--${this.stateOf(floor)}`));
    }
    return row;
  }

  private badge(floor: PitFloorView, at: { left: string; top: string }): HTMLButtonElement {
    const state = floor.cleared ? "cleared" : this.stateOf(floor);
    const badge = element("button", `pit-floor pit-floor--${state}`);
    badge.type = "button";
    badge.style.left = at.left;
    badge.style.top = at.top;
    badge.style.backgroundImage = `url("${pitBadgeArt(state, this.classic)}")`;
    badge.dataset["floor"] = String(floor.floor);
    badge.setAttribute("aria-label", `Floor ${floor.floor}: ${STATE_WORD[state]}`);
    badge.append(element("span", "pit-floor__number", String(floor.floor)));
    badge.addEventListener("click", () => {
      if (this.card?.dataset["floor"] === String(floor.floor)) this.closeCard();
      else this.openCard(floor);
    });
    return badge;
  }

  /** The shape of the monster that waits in painting `map`'s cage, unnamed (owner, 30 Dec 2026). */
  private caged(map: number): HTMLImageElement {
    const shape = element("img", "pit-map__caged");
    shape.src = pitCageArt(this.classic);
    shape.alt = "Something waits in the cage";
    shape.decoding = "async";
    const { left, top } = this.place(PIT_CAGE_BOX, map);
    shape.style.left = left;
    shape.style.top = top;
    shape.style.width = `${(PIT_CAGE_BOX.width / PIT_MAP_SIZE.width) * 100}%`;
    return shape;
  }

  private closeCard(): void {
    this.card?.remove();
    this.card = null;
    for (const open of this.map.querySelectorAll(".pit-floor--open")) open.classList.remove("pit-floor--open");
  }

  private openCard(floor: PitFloorView): void {
    this.closeCard();
    const state = this.stateOf(floor);
    const card = element("div", `pit-card pit-card--${state}`);
    card.dataset["floor"] = String(floor.floor);
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", `Floor ${floor.floor}`);

    const head = element("div", "pit-card__head");
    head.append(element("h3", "pit-card__name", `Floor ${floor.floor}`), element("span", `pit-card__state pit-card__state--${state}`, STATE_WORD[state]));
    const close = element("button", "pit-card__close", "×");
    close.type = "button";
    close.setAttribute("aria-label", "Put the floor's card away");
    close.addEventListener("click", () => this.closeCard());
    head.append(close);
    card.append(head, element("p", "pit-card__line", floorLine(floor, state)));

    // The best attack so far on a 0-100% bar, the 90% that clears it marked.
    if (state === "next" && floor.best > 0) {
      const damage = element("div", "pit-card__damage");
      const bar = element("span", "pit-card__bar");
      bar.setAttribute("aria-hidden", "true");
      const fill = element("span", "pit-card__fill");
      fill.style.width = `${Math.min(100, floor.best)}%`;
      bar.append(fill, element("span", "pit-card__target"));
      damage.append(element("span", "pit-card__best", bestDamageText(floor.best)), bar);
      card.append(damage);
    }

    // A cleared floor has paid out: its card stays short.
    if (state !== "cleared") {
      const loot = element("div", "pit-card__loot");
      loot.setAttribute("aria-label", `Loot: ${shortAmount(floor.loot)} of each resource`);
      loot.append(element("span", "pit-card__label", "Loot"));
      for (const key of RESOURCE_KEYS) {
        const item = element("span", "pit-card__amount");
        item.append(resourceIcon(key, { realm: "inferno", decorative: true }), element("span", "", shortAmount(floor.loot)));
        loot.append(item);
      }
      card.append(loot);
      if (floor.milestone) {
        const reward = element("div", "pit-card__reward");
        const shiny = element("span", "pit-card__amount");
        shiny.append(resourceIcon("shiny", { decorative: true }), element("span", "", `${floor.milestone.shiny} Shiny`));
        reward.append(element("span", "pit-card__label", "Reward"), shiny);
        // A monster is a surprise: only its shape in the cage says so.
        const name = floor.milestone.monster ? null : milestoneName(floor.milestone);
        if (name) reward.append(element("span", "pit-card__reward-name", `+ ${name}`));
        card.append(reward);
      }
    }

    if (state === "next") {
      const go = element("button", "btn btn--primary pit-floor__attack", "Attack");
      go.type = "button";
      go.setAttribute("aria-label", `Attack floor ${floor.floor}`);
      go.disabled = this.busy;
      go.addEventListener("click", () => {
        if (this.busy) return;
        this.busy = true;
        go.disabled = true;
        void this.actions.attack(floor);
      });
      card.append(go);
    }

    // Docked at the foot of the window (sticky in the scrolling body), so the
    // map stays in sight round the badge: a card beside the badge, as the
    // Descent's, covered the other column of landings in a 34rem window.
    this.popup.body.append(card);
    this.card = card;
    const badge = this.map.querySelector<HTMLElement>(`.pit-floor[data-floor="${floor.floor}"]`);
    badge?.classList.add("pit-floor--open");
    // The last floor's card: down to the bottom, the cage in sight above the card.
    if (floor === this.floors[this.floors.length - 1]) {
      this.popup.body.scrollTop = this.popup.body.scrollHeight;
    } else if (badge) {
      // A badge the card now covers comes up above it.
      const hidden = badge.getBoundingClientRect().bottom - card.getBoundingClientRect().top;
      if (hidden > 0) this.popup.body.scrollTop += hidden + 16;
    }
  }

  /** Scrolls the map so a spot (painting pixels down) sits in the middle of the view. */
  private scrollTo(y: number): void {
    const body = this.popup.body;
    const place = (): void => {
      const height = this.map.getBoundingClientRect().height;
      body.scrollTop = Math.max(0, (y / (PIT_MAP_SIZE.height * this.maps)) * height + this.map.offsetTop - body.clientHeight / 2);
    };
    place();
    requestAnimationFrame(place);
  }
}
