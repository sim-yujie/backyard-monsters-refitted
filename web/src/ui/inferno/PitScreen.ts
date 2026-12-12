import type { PitFloorView, PitView } from "@/api/inferno";
import {
  PIT_DONE,
  PIT_INTRO,
  PIT_TITLE,
  floorLine,
  milestoneText,
  pitFloorState,
  shortAmount,
} from "@/game/inferno/pitText";
import { Popup } from "@/ui/Popup";
import "@/ui/styles/inferno.css";

/**
 * Moloch's Pit's window (beta 12): the open floors in order, each cleared,
 * next or locked, with its loot and its milestone, and Attack on the next
 * one. The list scrolls; the title, the line over it and the close button
 * stay (layout rules).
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

export class PitScreen {
  private readonly popup: Popup;
  private readonly progress: HTMLElement;
  private readonly rows: HTMLElement;
  private readonly status: HTMLElement;
  private busy = false;

  constructor(
    host: HTMLElement,
    private readonly actions: PitScreenActions,
  ) {
    this.popup = new Popup({ title: PIT_TITLE, className: "inferno-popup pit-window", onClose: () => actions.onClose?.() });
    const head = element("div", "pit-window__head");
    head.append(element("p", "pit-window__intro", PIT_INTRO));
    this.progress = element("p", "pit-window__progress");
    head.append(this.progress);
    this.popup.setHead(head);
    this.rows = element("ol", "pit-window__floors");
    this.rows.setAttribute("aria-label", "Floors");
    this.status = element("p", "pit-window__status", "Loading Moloch's Pit…");
    this.popup.setContent(this.status, this.rows);
    this.popup.mount(host);
  }

  /** Shows a failure in place of the floors, or clears it. */
  setStatus(text: string | null): void {
    this.status.textContent = text ?? "";
    this.status.hidden = text === null;
  }

  setData(pit: PitView): void {
    this.setStatus(null);
    const cleared = pit.floors.filter((floor) => floor.cleared).length;
    this.progress.textContent =
      pit.next === null && pit.floors.length > 0 ? PIT_DONE : `Floors cleared: ${cleared} of ${pit.floors.length}`;
    this.rows.replaceChildren(...pit.floors.map((floor) => this.row(floor, pit.next)));
    // The next floor at the top of the list; the cleared ones above it a scroll away.
    const next = this.rows.querySelector<HTMLElement>(".pit-floor--next");
    // The body is the rows' offset parent (`position: relative`, inferno.css).
    if (next) this.popup.body.scrollTop = Math.max(0, next.offsetTop - 4);
  }

  /** Lets Attack be pressed again after a start that went nowhere. */
  enableAttack(): void {
    this.busy = false;
    for (const go of this.rows.querySelectorAll<HTMLButtonElement>(".pit-floor__attack")) go.disabled = false;
  }

  close(): void {
    this.popup.close();
  }

  private row(floor: PitFloorView, next: number | null): HTMLElement {
    const state = pitFloorState(floor, next);
    const row = element("li", `pit-floor pit-floor--${state}`);
    const badge = element("span", "pit-floor__number", String(floor.floor));
    badge.setAttribute("aria-hidden", "true");
    const text = element("div", "pit-floor__text");
    text.append(element("h3", "pit-floor__name", `Floor ${floor.floor}`), element("p", "pit-floor__line", floorLine(floor, state)));
    // A cleared floor has paid out: its row stays short.
    if (state !== "cleared") {
      text.append(element("p", "pit-floor__loot", `Loot: ${shortAmount(floor.loot)} of each resource`));
      if (floor.milestone) {
        text.append(element("p", "pit-floor__milestone", `Clear reward: ${milestoneText(floor.milestone)}`));
      }
    }
    row.append(badge, text);
    if (state === "next") {
      const go = element("button", "btn btn--primary pit-floor__attack", "Attack");
      go.type = "button";
      go.setAttribute("aria-label", `Attack floor ${floor.floor}`);
      go.addEventListener("click", () => {
        if (this.busy) return;
        this.busy = true;
        go.disabled = true;
        void this.actions.attack(floor);
      });
      row.append(go);
    } else if (state === "cleared") {
      row.append(element("span", "pit-floor__done", "✓"));
    }
    return row;
  }
}
