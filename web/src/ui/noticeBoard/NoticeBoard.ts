import { classicLook } from "@/game/classicLook";
import { el } from "@/ui/dom";
import { gameIcon } from "@/ui/gameIcon";
import { isPhoneLayout } from "@/ui/phoneLayout";
import { boardTab, boardTabs, newCount, type BoardContext, type BoardTabId, type PosterSpec } from "./contract";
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
 * Escape, the ✕ and a tap on the dimmed yard close it; Tab keeps focus inside
 * while it is open, and focus goes back where it was on close. Showing a tab
 * marks its posters' NEW keys seen (`ctx.markSeen`); their rosettes stay up
 * until the board closes (`ctx.isNew` answers as at opening).
 */

export interface NoticeBoardOptions {
  readonly container: HTMLElement;
  readonly ctx: BoardContext;
  readonly tab?: BoardTabId;
  readonly onClose?: () => void;
}

const lookName = (): "classic" | "modern" => (classicLook() ? "classic" : "modern");

export class NoticeBoard {
  readonly element: HTMLElement;
  private readonly ctx: BoardContext;
  private readonly onClose: (() => void) | undefined;
  private readonly board: HTMLElement;
  private readonly tabsRow: HTMLElement;
  private readonly track: HTMLElement;
  private readonly dots: HTMLElement;
  private readonly tabButtons = new Map<BoardTabId, HTMLButtonElement>();
  private readonly previousFocus: Element | null;
  private posters: readonly PosterSpec[] = [];
  private current: BoardTabId;
  private closed = false;
  private readonly onKey = (event: KeyboardEvent): void => this.key(event);

  constructor(options: NoticeBoardOptions) {
    this.ctx = options.ctx;
    this.onClose = options.onClose;
    this.previousFocus = document.activeElement;
    const look = lookName();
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

    const close = el("button", "nb__close");
    close.type = "button";
    close.setAttribute("aria-label", "Close the Notice Board");
    close.textContent = "✕";
    close.addEventListener("click", () => this.close());

    const surface = el("div", "nb__surface");
    this.track = el("div", "nb__track");
    this.track.setAttribute("role", "tabpanel");
    this.track.addEventListener("scroll", () => this.markDot(), { passive: true });
    surface.append(this.track);
    this.dots = el("div", "nb__dots");
    this.dots.setAttribute("aria-hidden", "true");

    board.append(title, this.tabsRow, close, surface, this.dots);
    root.append(scrim, board);

    const first = boardTabs()[0]?.id ?? "today";
    this.current = options.tab && boardTab(options.tab) ? options.tab : first;
    this.drawTabs();
    this.show(this.current);
    options.container.append(root);
    document.addEventListener("keydown", this.onKey, true);
    requestAnimationFrame(() => root.classList.add("nb--in"));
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
        const count = newCount(tab, this.ctx);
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
    this.dots.replaceChildren(...this.posters.map(() => el("span", "nb__dot")));
  }

  /** Which poster the phone's track rests on. */
  private index(): number {
    const slot = this.track.firstElementChild as HTMLElement | null;
    if (!slot) return 0;
    const gap = parseFloat(getComputedStyle(this.track).columnGap || "0") || 0;
    const step = slot.offsetWidth + gap;
    return step > 0 ? Math.round(this.track.scrollLeft / step) : 0;
  }

  private markDot(): void {
    const at = this.index();
    [...this.dots.children].forEach((dot, i) => dot.classList.toggle("nb__dot--on", i === at));
    [...this.track.children].forEach((slot, i) => slot.classList.toggle("nb__slot--on", i === at));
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
    ].filter((item) => item.offsetParent !== null || item === document.activeElement);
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
    document.removeEventListener("keydown", this.onKey, true);
    this.element.remove();
    if (this.previousFocus instanceof HTMLElement && this.previousFocus.isConnected) {
      this.previousFocus.focus({ preventScroll: true });
    }
    this.onClose?.();
  }
}
