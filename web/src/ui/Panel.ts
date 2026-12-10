import { fitTitle, watchTitle } from "./titleFit";

/**
 * A framed box with a title bar, an optional close button and a body slot.
 *
 * Panel is the plain, non-modal primitive: it does not trap focus and does not
 * dim what is behind it. Popup builds the modal behaviour on top of it.
 */

export interface PanelOptions {
  title: string;
  /** Shows a close button in the title bar. Defaults to true. */
  closable?: boolean;
  /** Also close when Escape is pressed while focus is inside the panel. */
  closeOnEscape?: boolean;
  /** Extra class names on the panel element. */
  className?: string;
  /** Called after the panel removes itself. */
  onClose?: () => void;
}

export class Panel {
  readonly element: HTMLElement;
  /** Put your content in here. */
  readonly body: HTMLElement;
  readonly titlebar: HTMLElement;

  private readonly titleElement: HTMLElement;
  /** The fixed strip over the body ({@link setHead}); made on first use. */
  private head: HTMLElement | null = null;
  private readonly onClose: (() => void) | undefined;
  private readonly closeOnEscape: boolean;
  private closed = false;
  /** Stops fitting the title to its sign (`titleFit.ts`). */
  private readonly unwatchTitle: () => void;

  constructor(options: PanelOptions) {
    this.onClose = options.onClose;
    this.closeOnEscape = options.closeOnEscape ?? false;

    this.element = document.createElement("section");
    this.element.className = options.className ? `panel ${options.className}` : "panel";

    this.titlebar = document.createElement("header");
    this.titlebar.className = "panel__titlebar";

    this.titleElement = document.createElement("h2");
    this.titleElement.className = "panel__title";
    this.titleElement.textContent = options.title;

    // Ties the panel to its heading for assistive technology.
    const titleId = `panel-title-${Math.random().toString(36).slice(2, 9)}`;
    this.titleElement.id = titleId;
    this.element.setAttribute("aria-labelledby", titleId);

    this.titlebar.append(this.titleElement);
    // A long title steps down a size, then onto two lines, rather than being
    // cut on a narrow window (owner, 10 Dec 2026).
    this.unwatchTitle = watchTitle(this.titleElement);

    if (options.closable ?? true) {
      const close = document.createElement("button");
      close.type = "button";
      close.className = "btn btn--ghost btn--icon";
      close.setAttribute("aria-label", "Close");
      close.textContent = "×";
      close.addEventListener("click", () => this.close());
      this.titlebar.append(close);
    }

    this.body = document.createElement("div");
    this.body.className = "panel__body";

    this.element.append(this.titlebar, this.body);

    if (this.closeOnEscape) {
      this.element.addEventListener("keydown", this.handleKeydown);
    }
  }

  /** Replaces the body contents. */
  setContent(...nodes: (Node | string)[]): this {
    this.body.replaceChildren(...nodes);
    return this;
  }

  /**
   * Puts a tab row (and any line that belongs above it) between the title bar
   * and the body, replacing what was there. It stays in sight while only the
   * body scrolls: tabs are fixed at the top of every window (owner, 6 Nov
   * 2026). Hidden when everything in it is hidden (ui.css `.panel__head`).
   */
  setHead(...nodes: Node[]): this {
    if (!this.head) {
      this.head = document.createElement("div");
      this.head.className = "panel__head";
      this.body.before(this.head);
    }
    this.head.replaceChildren(...nodes);
    return this;
  }

  setTitle(title: string): this {
    this.titleElement.textContent = title;
    if (this.titleElement.isConnected) fitTitle(this.titleElement);
    return this;
  }

  /** Adds the panel to a container. */
  mount(container: HTMLElement): this {
    container.append(this.element);
    return this;
  }

  /** Removes the panel and fires `onClose` once. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.unwatchTitle();
    this.element.removeEventListener("keydown", this.handleKeydown);
    this.element.remove();
    this.onClose?.();
  }

  private readonly handleKeydown = (event: KeyboardEvent): void => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    this.close();
  };
}
