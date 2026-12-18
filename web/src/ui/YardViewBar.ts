import { artUrl } from "@/artUrl";

/**
 * Daydream's "Back to game" bar (owner, 5 Dec 2026; `game/yard/ambient/yardView.ts`).
 *
 * Daydream shows only the living yard: no HUD, and nothing else either, not
 * even this bar, until the player taps (owner, 5 Dec 2026: "like a
 * screensaver"). A tap or click anywhere (or
 * any key) brings up this small bar at the bottom for a few seconds; its
 * button reloads the game, as the Away screen's Reconnect does, since Yard
 * view went offline. It lives on the game's host, outside the overlay the
 * HUD is hidden with, and lets every pointer through except on itself, so
 * the player can still pan and zoom the yard.
 *
 * Opened for the player when their "Stay protected?" minute or the idle
 * "Still there?" countdown ran out (`wakeOnTap`, owner, 18 Dec 2026), any tap, click or key wakes them at
 * once: the bar shows "Waking up…" while the game reloads.
 */

export const YARD_VIEW_TEXT = {
  title: "Daydream",
  // A grey lamp and one word (window roll-out batch 9): the tap that shows the bar needs no telling.
  line: "Offline",
  back: "Back to game",
  waking: "Waking up…",
} as const;

export interface YardViewBarOptions {
  /** Any tap, click or key reloads at once (Daydream opened for the player, `yardView.ts` `dreamOnDisconnect`). */
  readonly wakeOnTap?: boolean;
}

/** The dreaming monster on the bar's left end (Daydream's own art, `public/ui/daydream/`). */
const DREAMER_URL = artUrl(`${import.meta.env.BASE_URL}ui/daydream/daydream-dreamer-96.webp`);

/** How long the bar stays after the last tap, in milliseconds. */
export const BAR_SHOW_MS = 5_000;

export class YardViewBar {
  readonly element: HTMLElement;
  private readonly button: HTMLButtonElement;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly stops: (() => void)[] = [];
  private readonly wakeOnTap: boolean;
  private woken = false;

  constructor(
    private readonly host: HTMLElement,
    private readonly reload: () => void = () => window.location.reload(),
    options: YardViewBarOptions = {},
  ) {
    this.wakeOnTap = options.wakeOnTap ?? false;
    this.element = document.createElement("div");
    // A small plate of the junkyard kit (kit-doors.css), not a window.
    this.element.className = "yard-view-bar win-daydream";
    this.element.setAttribute("role", "region");
    this.element.setAttribute("aria-label", YARD_VIEW_TEXT.title);
    const words = document.createElement("div");
    words.className = "yard-view-bar__words";
    const title = document.createElement("strong");
    title.className = "yard-view-bar__title";
    title.textContent = YARD_VIEW_TEXT.title;
    const line = document.createElement("span");
    line.className = "yard-view-bar__line";
    line.textContent = YARD_VIEW_TEXT.line;
    words.append(title, line);
    const dreamer = document.createElement("img");
    dreamer.className = "yard-view-bar__dreamer";
    dreamer.src = DREAMER_URL;
    dreamer.alt = "";
    dreamer.decoding = "async";
    dreamer.draggable = false;
    dreamer.addEventListener("error", () => dreamer.remove(), { once: true });
    this.button = document.createElement("button");
    this.button.type = "button";
    this.button.className = "btn btn--primary yard-view-bar__back";
    this.button.textContent = YARD_VIEW_TEXT.back;
    this.button.addEventListener("click", () => this.wake());
    this.element.append(dreamer, words, this.button);
  }

  get shown(): boolean {
    return this.element.isConnected && !this.element.classList.contains("is-hidden");
  }

  /** Puts the bar on the host, hidden, and listens for taps and keys to show it. */
  mount(): void {
    this.element.classList.add("is-hidden");
    if (!this.element.isConnected) this.host.append(this.element);
    const poke = (): void => (this.wakeOnTap ? this.wake() : this.show());
    // On the window, capture: a tap on the canvas starts a pan there too.
    for (const type of ["pointerdown", "keydown"] as const) {
      window.addEventListener(type, poke, { capture: true, passive: true });
      this.stops.push(() => window.removeEventListener(type, poke, { capture: true }));
    }
  }

  /** Back to the game: reloads, once. */
  wake(): void {
    if (this.woken) return;
    this.woken = true;
    this.button.disabled = true;
    if (this.wakeOnTap) {
      this.button.textContent = YARD_VIEW_TEXT.waking;
      this.element.classList.remove("is-hidden");
    }
    this.reload();
  }

  show(): void {
    this.element.classList.remove("is-hidden");
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.hide(), BAR_SHOW_MS);
  }

  hide(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    // Keep focus off a hidden button.
    if (document.activeElement === this.button) this.button.blur();
    this.element.classList.add("is-hidden");
  }

  destroy(): void {
    for (const stop of this.stops.splice(0)) stop();
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.element.remove();
  }
}
