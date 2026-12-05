/**
 * Yard view's "Back to game" bar (owner, 5 Dec 2026; `game/yard/ambient/yardView.ts`).
 *
 * Yard view shows only the living yard: no HUD. A tap or click anywhere (or
 * any key) brings up this small bar at the bottom for a few seconds; its
 * button reloads the game, as the Away screen's Reconnect does, since Yard
 * view went offline. It lives on the game's host, outside the overlay the
 * HUD is hidden with, and lets every pointer through except on itself, so
 * the player can still pan and zoom the yard.
 */

export const YARD_VIEW_TEXT = {
  title: "Yard view",
  line: "You are offline. Tap to bring this back.",
  back: "Back to game",
} as const;

/** How long the bar stays after the last tap, in milliseconds. */
export const BAR_SHOW_MS = 5_000;

export class YardViewBar {
  readonly element: HTMLElement;
  private readonly button: HTMLButtonElement;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly stops: (() => void)[] = [];

  constructor(
    private readonly host: HTMLElement,
    private readonly reload: () => void = () => window.location.reload(),
  ) {
    this.element = document.createElement("div");
    this.element.className = "yard-view-bar";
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
    this.button = document.createElement("button");
    this.button.type = "button";
    this.button.className = "btn btn--primary yard-view-bar__back";
    this.button.textContent = YARD_VIEW_TEXT.back;
    this.button.addEventListener("click", () => {
      this.button.disabled = true;
      this.reload();
    });
    this.element.append(words, this.button);
  }

  get shown(): boolean {
    return this.element.isConnected && !this.element.classList.contains("is-hidden");
  }

  /** Puts the bar on the host, shown for a moment, and listens for taps and keys to show it again. */
  mount(): void {
    if (!this.element.isConnected) this.host.append(this.element);
    const poke = (): void => this.show();
    // On the window, capture: a tap on the canvas starts a pan there too.
    for (const type of ["pointerdown", "keydown"] as const) {
      window.addEventListener(type, poke, { capture: true, passive: true });
      this.stops.push(() => window.removeEventListener(type, poke, { capture: true }));
    }
    this.show();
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
