import { el } from "@/ui/dom";
import { claimAllButton } from "./claimAll";
import { gameIcon } from "@/ui/gameIcon";
import { isPhoneLayout } from "@/ui/phoneLayout";
import { isPopupOver } from "@/ui/Popup";
import { boardTab, boardTabs, tabCount, type BoardContext, type BoardTabId, type PosterSpec } from "./contract";
import { boardArt, posterCard } from "./poster";
import "./noticeBoard.css";

/**
 * The Notice Board (beta 12, look A "cork board", owner pick 14 Dec 2026):
 * a framed cork board over the yard, wooden tab signs (Today, Events, News)
 * each with its NEW number, and the tab's paper posters pinned on it.
 *
 * - **Desktop and iPad:** every poster of the tab at once, in a 3 x 2 grid
 *   (wide posters span two columns, tall ones two rows); more scroll.
 * - **Phones** (`ui/phoneLayout.ts`): full screen, one poster at a time,
 *   swiped left and right with the next one peeking in and page dots under
 *   the cork; on a phone on its side two show.
 *
 * Escape, the close disc and a tap on the dimmed yard close it; Tab keeps focus inside
 * while it is open, and focus goes back where it was on close. A pop-up or a
 * big poster opened from a poster sits over the board: it takes the keys
 * (Escape closes it first, not the board), and when it closes focus goes back
 * to the poster it came from. World chat beside the board fades out while it
 * is open (`nb-open` on the page). Showing a tab
 * marks its posters' NEW keys seen (`ctx.markSeen`); their rosettes stay up
 * until the board closes (`ctx.isNew` answers as at opening).
 */

export interface NoticeBoardOptions {
  readonly container: HTMLElement;
  readonly ctx: BoardContext;
  readonly tab?: BoardTabId;
  readonly onClose?: () => void;
}

export class NoticeBoard {
  readonly element: HTMLElement;
  private readonly ctx: BoardContext;
  private readonly onClose: (() => void) | undefined;
  private readonly board: HTMLElement;
  private readonly tabsRow: HTMLElement;
  private readonly track: HTMLElement;
  private readonly dots: HTMLElement;
  /** The tab's Claim All ({@link BoardTab.claimAll}) and its small line ({@link BoardTab.strip}). */
  private readonly strip: HTMLElement;
  private readonly tabButtons = new Map<BoardTabId, HTMLButtonElement>();
  private readonly previousFocus: Element | null;
  private posters: readonly PosterSpec[] = [];
  private current: BoardTabId;
  private closed = false;
  private readonly onKey = (event: KeyboardEvent): void => this.key(event);
  private readonly onResize = (): void => this.markDot();
  /** The poster control that last had focus: where focus goes back after a pop-up or a big poster. */
  private lastFocus: { readonly element: HTMLElement; readonly poster: string | null; readonly at: number } | null = null;
  private readonly watcher: MutationObserver;

  constructor(options: NoticeBoardOptions) {
    this.ctx = options.ctx;
    this.onClose = options.onClose;
    this.previousFocus = document.activeElement;
    // One board for everyone (owner, 17 Dec 2026): the Classic switch changes the yard art, not the windows.
    const look = "modern";
    const root = el("div", `nb nb--a nb--${look}${isPhoneLayout() ? " nb--phone" : ""}`);
    root.style.setProperty("--nb-cork", `url("${boardArt(`cork-${look}.webp`)}")`);
    root.style.setProperty("--nb-frame", `url("${boardArt(`frame-${look}.webp`)}")`);
    root.style.setProperty("--nb-paper", `url("${boardArt(`paper-${look}.webp`)}")`);
    this.element = root;

    const scrim = el("div", "nb__scrim");
    scrim.addEventListener("click", () => this.close());

    const board = el("div", "nb__board");
    board.setAttribute("role", "dialog");
    board.setAttribute("aria-modal", "true");
    board.setAttribute("aria-label", "Notice Board");
    this.board = board;

    const title = el("div", "nb__title");
    title.append(el("span", "nb__title-word", "Notice Board"));

    this.tabsRow = el("div", "nb__tabs");
    this.tabsRow.setAttribute("role", "tablist");
    this.tabsRow.setAttribute("aria-label", "Notice Board tabs");

    // The game's painted close disc, as on every window (`--skin-close`, Modern and Classic; owner, 15 Dec 2026).
    const close = el("button", "nb__close");
    close.type = "button";
    close.setAttribute("aria-label", "Close the Notice Board");
    close.title = "Close";
    close.addEventListener("click", () => this.close());

    const surface = el("div", "nb__surface");
    this.track = el("div", "nb__track");
    this.track.setAttribute("role", "tabpanel");
    this.track.addEventListener("scroll", () => this.markDot(), { passive: true });
    surface.append(this.track);
    this.track.addEventListener("focusin", (event) => this.noteFocus(event.target));
    this.track.addEventListener("click", (event) => this.peekTap(event), true);
    this.dots = el("div", "nb__dots");
    this.strip = el("div", "nb__strip");
    this.strip.hidden = true;

    board.append(title, this.tabsRow, close, surface, this.strip, this.dots);
    root.append(scrim, board);

    const first = boardTabs()[0]?.id ?? "today";
    this.current = options.tab && boardTab(options.tab) ? options.tab : first;
    this.drawTabs();
    this.show(this.current);
    options.container.append(root);
    document.addEventListener("keydown", this.onKey, true);
    window.addEventListener("resize", this.onResize);
    document.documentElement.classList.add("nb-open");
    // A pop-up (on the modal layer), a big poster (on the board) or a redraw
    // (the track) that took the focused control away: focus back to the poster.
    this.watcher = new MutationObserver(() => this.keepFocus());
    this.watcher.observe(options.container, { childList: true });
    this.watcher.observe(board, { childList: true });
    this.watcher.observe(this.track, { childList: true });
    this.tabButtons.get(this.current)?.focus({ preventScroll: true });
  }

  /** The tab shown. */
  get tab(): BoardTabId {
    return this.current;
  }

  /** Shows a tab from its first poster, and marks its posters seen. */
  show(id: BoardTabId): void {
    const tab = boardTab(id);
    if (!tab || this.closed) return;
    this.current = id;
    this.element.dataset["tab"] = id;
    this.draw();
    this.track.scrollLeft = 0;
    this.track.scrollTop = 0;
    this.markDot();
    const keys = this.posters.map((poster) => poster.newKey).filter((key): key is string => typeof key === "string");
    if (keys.length > 0) this.ctx.markSeen(keys);
  }

  /** Draws the shown tab again (after a claim or a fresh read), where it was scrolled. */
  update(): void {
    if (this.closed) return;
    const left = this.track.scrollLeft;
    const top = this.track.scrollTop;
    this.drawTabs();
    this.draw();
    this.track.scrollLeft = left;
    this.track.scrollTop = top;
    this.markDot();
  }

  private drawTabs(): void {
    const focused = document.activeElement;
    const keep = [...this.tabButtons.entries()].find(([, button]) => button === focused)?.[0];
    this.tabButtons.clear();
    this.tabsRow.replaceChildren(
      ...boardTabs().map((tab) => {
        const button = el("button", "nb__tab");
        button.type = "button";
        button.setAttribute("role", "tab");
        button.dataset["tab"] = tab.id;
        button.append(gameIcon(tab.icon, { size: 24, decorative: true, className: "nb__tab-icon" }), el("span", "nb__tab-word", tab.label));
        const count = tabCount(tab, this.ctx);
        if (count > 0) button.append(el("span", "nb__tab-new", count > 9 ? "9+" : String(count)));
        button.setAttribute("aria-label", count > 0 ? `${tab.label}, ${count} new` : tab.label);
        const on = tab.id === this.current;
        button.setAttribute("aria-selected", String(on));
        button.tabIndex = on ? 0 : -1;
        button.classList.toggle("nb__tab--on", on);
        button.addEventListener("click", () => this.show(tab.id));
        this.tabButtons.set(tab.id, button);
        return button;
      }),
    );
    if (keep) this.tabButtons.get(keep)?.focus({ preventScroll: true });
  }

  private draw(): void {
    const tab = boardTab(this.current);
    if (!tab) return;
    for (const [id, button] of this.tabButtons) {
      const on = id === this.current;
      button.setAttribute("aria-selected", String(on));
      button.tabIndex = on ? 0 : -1;
      button.classList.toggle("nb__tab--on", on);
    }
    this.posters = tab.posters(this.ctx);
    this.track.setAttribute("aria-label", tab.label);
    const strip = [claimAllButton(tab.claimAll?.(this.ctx) ?? null), tab.strip?.(this.ctx) ?? null].filter((one) => one !== null);
    this.strip.replaceChildren(...strip);
    this.strip.hidden = strip.length === 0;
    if (this.posters.length === 0) {
      const empty = el("div", "nb__empty");
      empty.append(el("p", "nb__empty-line", tab.emptyLine ?? "Nothing pinned up here right now."));
      this.track.replaceChildren(empty);
      this.dots.replaceChildren();
      return;
    }
    this.track.replaceChildren(
      ...this.posters.map((poster, i) => {
        const size = poster.size && poster.size !== "normal" ? ` nb__slot--${poster.size}` : "";
        const slot = el("div", `nb__slot nb__slot--${poster.id}${size}`);
        slot.append(posterCard(poster, this.ctx, i, this.ctx.isNew(poster.newKey)));
        return slot;
      }),
    );
    const count = this.posters.length;
    this.dots.replaceChildren(
      ...this.posters.map((poster, i) => {
        // A finger-sized button (44px, layout rules) around a small dot.
        const dot = el("button", "nb__dot");
        dot.type = "button";
        dot.tabIndex = -1;
        dot.setAttribute("aria-label", `${poster.title} (${i + 1} of ${count})`);
        dot.addEventListener("click", () => this.goTo(i));
        return dot;
      }),
    );
  }

  /** Which poster the phone's track rests on. */
  private index(): number {
    const slot = this.track.firstElementChild as HTMLElement | null;
    if (!slot) return 0;
    const gap = parseFloat(getComputedStyle(this.track).columnGap || "0") || 0;
    const step = slot.offsetWidth + gap;
    if (step <= 0) return 0;
    // At the end of the row (a phone on its side shows two): the last poster's dot.
    const end = this.track.scrollWidth - this.track.clientWidth;
    if (end > 0 && this.track.scrollLeft >= end - 2) return this.track.children.length - 1;
    return Math.round(this.track.scrollLeft / step);
  }

  private markDot(): void {
    const at = this.index();
    [...this.dots.children].forEach((dot, i) => {
      dot.classList.toggle("nb__dot--on", i === at);
      if (i === at) dot.setAttribute("aria-current", "true");
      else dot.removeAttribute("aria-current");
    });
    [...this.track.children].forEach((slot, i) => slot.classList.toggle("nb__slot--on", i === at));
    this.markPeeks();
  }

  /**
   * Phones: how much of each poster is in view (`--nb-show`, 0 to 1). A poster
   * peeking in at the edge shows its paper and pin but not its words, which
   * would be cut in half (the CSS fades its content by this number); a tap on
   * one mostly out of view brings it to the middle.
   */
  private markPeeks(): void {
    // The phone layout's swipe row (the CSS's phone query): a flex row, not the desktop grid.
    const phone = getComputedStyle(this.track).display === "flex";
    const view = this.track.getBoundingClientRect();
    for (const slot of [...this.track.children] as HTMLElement[]) {
      if (!phone || !slot.classList.contains("nb__slot")) {
        slot.style.removeProperty("--nb-show");
        slot.classList.remove("nb__slot--peek");
        continue;
      }
      const box = slot.getBoundingClientRect();
      const seen = box.width > 0 ? Math.max(0, Math.min(box.right, view.right) - Math.max(box.left, view.left)) / box.width : 1;
      // Fully in (allowing for the tilt) shows everything; under 60% in shows no words.
      const show = Math.max(0, Math.min(1, (seen - 0.6) / 0.37));
      slot.style.setProperty("--nb-show", show.toFixed(2));
      // Mostly out of view (its words mostly faded): a tap brings it in rather than pressing a button on it.
      slot.classList.toggle("nb__slot--peek", show < 0.5);
    }
  }

  /** A tap on a poster peeking in at the edge brings it to the middle instead of pressing what is under the finger. */
  private peekTap(event: MouseEvent): void {
    const slot = (event.target as Element | null)?.closest<HTMLElement>(".nb__slot--peek");
    if (!slot || slot.parentElement !== this.track) return;
    event.preventDefault();
    event.stopPropagation();
    this.goTo([...this.track.children].indexOf(slot));
  }

  /** Notes the poster control that took focus, so focus can come back to it. */
  private noteFocus(target: EventTarget | null): void {
    if (!(target instanceof HTMLElement) || !this.track.contains(target)) return;
    const card = target.closest<HTMLElement>(".nb-poster");
    const poster = card?.dataset["poster"] ?? null;
    const at = card ? this.focusables(card).indexOf(target) : -1;
    this.lastFocus = { element: target, poster, at };
  }

  private focusables(root: HTMLElement): HTMLElement[] {
    return [...root.querySelectorAll<HTMLElement>("button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex='-1'])")];
  }

  /**
   * After something over the board closed (a pop-up, the big poster) or the
   * tab redrew under the focus: when focus fell to the page, it goes back to
   * the poster control that had it (the same poster's control when the
   * poster was drawn again), else to the tab's sign.
   */
  private keepFocus(): void {
    if (this.closed || !this.element.isConnected) return;
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body && active.isConnected) return;
    if (isPopupOver(this.element) || this.board.querySelector(".nb-big")) return;
    const last = this.lastFocus;
    let target: HTMLElement | null = null;
    if (last?.element.isConnected && this.track.contains(last.element)) target = last.element;
    else if (last?.poster) {
      const card = this.track.querySelector<HTMLElement>(`.nb-poster[data-poster="${CSS.escape(last.poster)}"]`);
      if (card) {
        const items = this.focusables(card);
        target = items[Math.min(Math.max(last.at, 0), items.length - 1)] ?? null;
      }
    }
    target ??= this.tabButtons.get(this.current) ?? null;
    target?.focus({ preventScroll: true });
  }

  /** Brings a poster to the middle (phones). */
  goTo(index: number, smooth = true): void {
    const slot = this.track.children[index] as HTMLElement | undefined;
    if (!slot) return;
    const left = slot.offsetLeft - this.track.offsetLeft - (this.track.clientWidth - slot.offsetWidth) / 2;
    this.track.scrollTo({ left, behavior: smooth ? "smooth" : "auto" });
  }

  /** For the pictures: the track held part way between two posters, as a finger drags it. */
  midSwipe(fraction: number): void {
    this.track.classList.add("nb__track--free");
    const slot = this.track.firstElementChild as HTMLElement | null;
    const gap = parseFloat(getComputedStyle(this.track).columnGap || "0") || 0;
    const step = slot ? slot.offsetWidth + gap : this.track.clientWidth;
    this.track.scrollLeft = step * fraction;
    this.markDot();
  }

  private key(event: KeyboardEvent): void {
    if (this.closed) return;
    // A pop-up opened from a poster is on top: its own Escape and Tab trap act, not the board's.
    if (isPopupOver(this.element)) return;
    if (event.key === "Escape") {
      event.stopPropagation();
      event.preventDefault();
      this.close();
      return;
    }
    if (event.key === "Tab") {
      this.trapTab(event);
      return;
    }
    const target = event.target as HTMLElement | null;
    if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && target?.classList.contains("nb__tab")) {
      const ids = boardTabs().map((tab) => tab.id);
      const at = ids.indexOf(this.current);
      const next = ids[(at + (event.key === "ArrowRight" ? 1 : ids.length - 1)) % ids.length];
      if (next) {
        event.preventDefault();
        this.show(next);
        this.tabButtons.get(next)?.focus();
      }
    }
  }

  /** Keeps Tab inside the board. */
  private trapTab(event: KeyboardEvent): void {
    const focusable = [
      ...this.board.querySelectorAll<HTMLElement>("button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex='-1'])"),
    ].filter((item) => (item.offsetParent !== null || item === document.activeElement) && !item.closest("[inert]"));
    if (focusable.length === 0) return;
    const first = focusable[0] as HTMLElement;
    const last = focusable[focusable.length - 1] as HTMLElement;
    const active = document.activeElement as HTMLElement | null;
    if (!active || !this.board.contains(active)) {
      event.preventDefault();
      first.focus();
    } else if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  get isOpen(): boolean {
    return !this.closed;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.watcher.disconnect();
    document.removeEventListener("keydown", this.onKey, true);
    window.removeEventListener("resize", this.onResize);
    document.documentElement.classList.remove("nb-open");
    this.element.remove();
    if (this.previousFocus instanceof HTMLElement && this.previousFocus.isConnected) {
      this.previousFocus.focus({ preventScroll: true });
    }
    this.onClose?.();
  }
}
