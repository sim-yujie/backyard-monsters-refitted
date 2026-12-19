/**
 * The own yard while one of Frostmaw's scenes plays (owner, 10 Dec 2026, desk
 * frostmaw-scenes-r2; `game/raid/frostChain.ts`): a banner at the top, "Weather
 * anomaly detected. Stay indoors!", and every button of the yard's screen
 * greyed out and refusing (Map, Build, Monsters, Friends, More, Collect all,
 * the top bar, chat), the yard itself still in view. The zoom rail stays: the
 * camera may pan and zoom. The scene takes it down when its watchers have
 * gone; taps on the yard are refused by the scene itself (`YardScene.tap`).
 *
 * The banner does not stand among the greyed buttons (storm-banner-mobile,
 * 10 Dec 2026: on the owner's iPhone, iOS 26 Safari, the yard locked but no
 * banner showed, while headless WebKit and Chromium drew it). It goes where
 * the maintenance banner goes, on the game's root above the overlay, as a
 * plain card: no fade in, nothing else in its layer turning grey with it.
 * It stands in the middle of the screen with a close X on its corner (owner,
 * 10 Dec 2026): the X takes the banner away for the rest of the scene, the
 * buttons stay locked until the watchers have gone.
 *
 * The X is built so that a finger always reaches it (banner-tap, 10 Dec 2026:
 * on the owner's iPhone the X was "completely dead" — the sign did not even
 * flinch — while a mouse click and a Playwright touch tap both worked in
 * headless WebKit and Chromium). Three things that only a real phone would
 * trip over were taken out of its way:
 *
 * 1. The X is no longer a child of the card. The card is painted art in both
 *    looks (`skin.css`: a `border-image` frame and `filter: drop-shadow`), so
 *    a browser draws it in a layer of its own, and the X hangs 12 px above and
 *    8 px past the card's edge — outside that layer's box. It now hangs off a
 *    plain wrapper (`.weather-lock__box`) that has no art, no filter and no
 *    blur, so nothing has to hit-test a button that sticks out of a composited
 *    layer.
 * 2. Its parent takes taps. Before, the X was the one `pointer-events: auto`
 *    thing inside a screen-wide `pointer-events: none` sheet; now the wrapper
 *    around the sign takes taps too, so the X is an ordinary button inside an
 *    ordinary parent, as every other button of the game is. The card itself
 *    still lets taps through, so the yard can be panned over the sign.
 * 3. It does not wait for the `click` a tap may never send. A phone only
 *    sends `click` after a touch it decided was a plain tap; a double tap, or
 *    the smallest slide, sends none. The X closes on the finger's lift
 *    (`touchend`/`pointerup`) as well, the way the game's steppers and held
 *    buttons already do (`ui/QuantityStepper.ts`, `ui/holdPress.ts`).
 */
import "@/ui/styles/kit-notices.css";

/** The banner's close X: its name for screen readers and the layout check (starts "Close"). */
export const WEATHER_LOCK_CLOSE_LABEL = "Close the weather warning";

/** The banner's two lines. */
export const WEATHER_LOCK_KICKER = "Weather anomaly detected";
export const WEATHER_LOCK_TITLE = "Stay indoors!";

/** What stays usable under the lock: the banner and the planner's view tools (pan and zoom are allowed). */
const KEPT = ".weather-lock, .yard-viewtools";

/** The class on the screen's content layer while the lock is on: greys what it made inert. */
export const WEATHER_LOCKED_CLASS = "weather-locked";

export class WeatherLock {
  readonly element: HTMLElement;
  /** The layer whose doors are locked. */
  private host: HTMLElement | null = null;
  private readonly locked = new Set<HTMLElement>();
  private watcher: MutationObserver | null = null;

  constructor() {
    this.element = document.createElement("div");
    this.element.className = "weather-lock";
    // The sign and its X together, on a plain wrapper: see (1) and (2) above.
    const box = document.createElement("div");
    box.className = "weather-lock__box";
    const card = document.createElement("section");
    // `kit`: the junkyard kit's patchwork in the card's frame (kit-notices.css;
    // window roll-out batch 10). On the card only: the box stays plain, see (1).
    card.className = "weather-lock__card kit";
    card.setAttribute("role", "status");
    card.setAttribute("aria-live", "assertive");
    const kicker = document.createElement("p");
    kicker.className = "weather-lock__kicker";
    kicker.textContent = WEATHER_LOCK_KICKER;
    const title = document.createElement("p");
    title.className = "weather-lock__title";
    title.textContent = WEATHER_LOCK_TITLE;
    const close = document.createElement("button");
    close.type = "button";
    close.className = "btn btn--ghost btn--icon weather-lock__close";
    close.setAttribute("aria-label", WEATHER_LOCK_CLOSE_LABEL);
    close.textContent = "×";
    // A finger's lift closes it, not only the `click` a phone may never send
    // (see (3) above). Cancelling the touch's end stops the late click that
    // would otherwise follow it into whatever is under the finger by then,
    // as `game/TapClickGuard.ts` does for the yard's own taps. A mouse and
    // the keyboard still arrive as `click`; `dismiss` is safe to call twice.
    close.addEventListener("touchend", (event) => {
      if (event.cancelable) event.preventDefault();
      this.dismiss();
    });
    close.addEventListener("pointerup", (event) => {
      // Only the main button: the right and middle ones belong to context menus.
      if (typeof event.button === "number" && event.button > 0) return;
      this.dismiss();
    });
    close.addEventListener("click", () => this.dismiss());
    card.append(kicker, title);
    box.append(card, close);
    this.element.append(box);
  }

  /** Whether the lock is on (the banner may have been closed with its X). */
  get shown(): boolean {
    return this.host !== null;
  }

  /** Whether the banner is on the screen: the lock on and its X not pressed. */
  get bannerShown(): boolean {
    return this.element.isConnected;
  }

  /**
   * The X: the banner goes for the rest of this lock (showing it on the same
   * layer again does nothing); every button stays locked.
   */
  dismiss(): void {
    this.element.remove();
  }

  /**
   * Locks everything on `host` (the screen's content layer) and shows the
   * banner on `bannerHost` (the game's root, where the maintenance banner
   * stands; `host` itself when not given).
   */
  show(host: HTMLElement, bannerHost: HTMLElement = host): void {
    if (this.host === host) return;
    this.hide();
    this.host = host;
    bannerHost.append(this.element);
    host.classList.add(WEATHER_LOCKED_CLASS);
    for (const child of host.children) this.lock(child);
    // A door or bar added while it plays (a notice, the chat) is locked too.
    if (typeof MutationObserver !== "undefined") {
      this.watcher = new MutationObserver((changes) => {
        for (const change of changes) for (const node of change.addedNodes) this.lock(node);
      });
      this.watcher.observe(host, { childList: true });
    }
  }

  /** Takes the banner down and gives every button back. */
  hide(): void {
    this.watcher?.disconnect();
    this.watcher = null;
    for (const element of this.locked) element.removeAttribute("inert");
    this.locked.clear();
    this.host?.classList.remove(WEATHER_LOCKED_CLASS);
    this.element.remove();
    this.host = null;
  }

  private lock(node: Node): void {
    // The attribute, not the property: the greying CSS matches it, and a browser makes it inert.
    if (!(node instanceof HTMLElement) || node.matches(KEPT) || node.hasAttribute("inert")) return;
    node.setAttribute("inert", "");
    this.locked.add(node);
  }
}
