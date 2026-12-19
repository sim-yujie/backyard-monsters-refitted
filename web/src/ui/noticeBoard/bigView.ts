import { el } from "@/ui/dom";
import { isPopupOver } from "@/ui/Popup";
import type { BoardContext } from "./contract";
import { posterPicture } from "./poster";
import "./posters.css";

/**
 * A poster opened big (beta 12; owner: look A plus look C's big view): it
 * lies over the board's cork inside the board's frame, the painted picture
 * large on one side (on top on a phone) and the poster's whole story on the
 * other, with every button it had on the Events page or in the pop-up it
 * replaces. The board's tabs stay in view; the close button and Escape bring
 * the board back, and focus goes back to the button that opened it. A pop-up
 * opened from the big view takes Escape first.
 *
 * One at a time. {@link BigView.refresh} draws its content again when the
 * data under it moved (a claim, a fresh read), keeping its scroll.
 */

export interface BigViewOptions {
  readonly ctx: BoardContext;
  /** Its kind, as the poster's (`nb-big--<kind>`). */
  readonly kind: string;
  /** The words a screen reader hears. */
  readonly title: string;
  /** The painted picture (or a template band), or null for a paper sheet only. */
  readonly art?: string | HTMLElement | null;
  /** The lettering over the picture (the poster's title), or null. */
  readonly lettering?: HTMLElement | null;
  /** The sheet's content, built again on each {@link BigView.refresh}. */
  content(): HTMLElement;
  /** After it closes. */
  readonly onClose?: () => void;
}

let current: BigView | null = null;

/** The big view open now, if any. */
export const openBig = (): BigView | null => current;

export class BigView {
  readonly element: HTMLElement;
  private readonly options: BigViewOptions;
  private readonly sheet: HTMLElement;
  private readonly hidden: HTMLElement[] = [];
  private closed = false;
  /** The control that opened it: focus goes back there on close. */
  private readonly opener: Element | null;
  private readonly onKey = (event: KeyboardEvent): void => {
    if (event.key !== "Escape") return;
    // A pop-up opened from the big view (the weekend's, the clear pick) closes first.
    if (isPopupOver(this.element)) return;
    // Before the board's own Escape (on the document): only the big view goes.
    event.stopPropagation();
    event.preventDefault();
    this.close();
  };

  constructor(host: HTMLElement, options: BigViewOptions) {
    this.options = options;
    this.opener = document.activeElement;
    // `win-bigposter`: its own root class (window roll-out batch 7, owner 18 Dec 2026; posters.css).
    const root = el("div", `nb-big win-bigposter nb-big--${options.kind}${options.art ? " nb-big--art" : ""}`);
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-label", options.title);
    root.dataset["big"] = options.kind;
    const scrim = el("div", "nb-big__scrim");
    scrim.addEventListener("click", () => this.close());
    const frame = el("div", "nb-big__frame");
    if (options.art) {
      const art = el("div", "nb-big__art");
      // The picture whole (owner, 15 Dec 2026), over a blurred, bigger copy of itself that fills the rest.
      const whole = typeof options.art === "string" ? options.art : options.art.querySelector(".nb-ev__band-img")?.getAttribute("src");
      if (whole) art.append(posterPicture(whole, "nb-big__smear"));
      art.append(typeof options.art === "string" ? posterPicture(options.art, "nb-big__img") : options.art);
      if (typeof options.art !== "string") art.classList.add("nb-big__art--template");
      if (options.lettering) art.append(options.lettering);
      frame.append(art);
    }
    this.sheet = el("div", "nb-big__sheet");
    this.sheet.append(options.content());
    const close = el("button", "nb-big__close");
    close.type = "button";
    // The game's painted close disc (`--skin-close`, Modern and Classic), as the board's own (owner, 15 Dec 2026).
    close.setAttribute("aria-label", "Close the big poster");
    close.title = "Close";
    close.addEventListener("click", () => this.close());
    frame.append(this.sheet, close);
    root.append(scrim, frame);
    this.element = root;
    // The board behind it is out of reach while it is open (focus, screen readers).
    for (const child of [...host.children]) {
      if (child instanceof HTMLElement && !child.inert && !child.classList.contains("nb__close")) {
        child.inert = true;
        this.hidden.push(child);
      }
    }
    host.append(root);
    window.addEventListener("keydown", this.onKey, true);
    close.focus({ preventScroll: true });
  }

  /** Draws the content again (the data under it moved), where it was scrolled. */
  refresh(): void {
    if (this.closed) return;
    const top = this.sheet.scrollTop;
    this.sheet.replaceChildren(this.options.content());
    this.sheet.scrollTop = top;
  }

  /** The sheet, for a caller that scrolls a part of it into view. */
  get content(): HTMLElement {
    return this.sheet;
  }

  get isOpen(): boolean {
    return !this.closed;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    window.removeEventListener("keydown", this.onKey, true);
    for (const child of this.hidden) child.inert = false;
    this.element.remove();
    if (current === this) current = null;
    // Back to the poster's button; when the poster was drawn again, the board finds it (NoticeBoard keepFocus).
    if (this.opener instanceof HTMLElement && this.opener.isConnected) this.opener.focus({ preventScroll: true });
    this.options.onClose?.();
  }
}

/** Opens a poster big over the open board; null when no board is open. */
export const openBigView = (options: BigViewOptions): BigView | null => {
  const host = options.ctx.mounts.overlay.modal.querySelector<HTMLElement>(".nb .nb__board");
  if (!host) return null;
  current?.close();
  current = new BigView(host, options);
  return current;
};

/** Closes the big view, if one is open. */
export const closeBigView = (): void => current?.close();
