import { Panel } from "@/ui/Panel";

/**
 * The small window between screens (window roll-out batch 9, junkyard kit):
 * the loading window (`BootScene`, `lazyScene`) and the map's door
 * (`MapGateScene`). A painted picture, a bar that runs while the game works,
 * and a few words under it; on a failure the bar stops, the words say what
 * went wrong and the buttons that help sit under them.
 *
 * Shared so the three screens look and read the same. `family` is the
 * window's `win-*` class (notes/decisions/window-layout.md; the background
 * family is mapped in kit.css).
 */
export interface BootWindowOptions {
  readonly title: string;
  readonly words: string;
  readonly family: string;
  /** A painted picture over the bar (the dock's Map disc for the map's door). */
  readonly picture?: string;
}

export interface BootWindow {
  readonly panel: Panel;
  /** The words under the bar (a test reads them). */
  readonly status: HTMLElement;
  /** The centring layer the scene puts on its overlay. */
  readonly wrapper: HTMLElement;
  /** New words; the bar runs again. */
  working(words: string): void;
  /** The bar stops, the words turn to the problem, and the buttons go under them. */
  failed(words: string, ...actions: HTMLButtonElement[]): void;
  remove(): void;
}

export const bootWindow = (options: BootWindowOptions): BootWindow => {
  const art = document.createElement("div");
  art.className = "boot-window__art";
  art.setAttribute("aria-hidden", "true");
  if (options.picture) {
    const picture = document.createElement("img");
    picture.className = "boot-window__icon";
    picture.src = options.picture;
    picture.alt = "";
    picture.decoding = "async";
    picture.draggable = false;
    picture.addEventListener("error", () => (art.hidden = true), { once: true });
    art.append(picture);
  }

  // A bar that runs while the game works: no number, since none is known.
  const bar = document.createElement("div");
  bar.className = "boot-window__bar";
  bar.setAttribute("aria-hidden", "true");
  bar.append(document.createElement("span"));

  const status = document.createElement("div");
  status.className = "boot-status";
  status.setAttribute("role", "status");
  status.textContent = options.words;

  const actions = document.createElement("div");
  actions.className = "boot-window__actions";
  actions.hidden = true;

  const body = document.createElement("div");
  body.className = "boot-window";
  body.append(art, bar, status, actions);
  if (!options.picture) art.hidden = true;

  const wrapper = document.createElement("div");
  wrapper.className = "scene-centre";
  const panel = new Panel({ title: options.title, closable: false, className: `boot-panel kit ${options.family}` });
  panel.setContent(body);
  wrapper.append(panel.element);

  return {
    panel,
    status,
    wrapper,
    working(words) {
      body.classList.remove("boot-window--failed");
      status.textContent = words;
      actions.replaceChildren();
      actions.hidden = true;
    },
    failed(words, ...buttons) {
      body.classList.add("boot-window--failed");
      status.textContent = words;
      actions.replaceChildren(...buttons);
      actions.hidden = buttons.length === 0;
      buttons[0]?.focus();
    },
    remove() {
      panel.close();
      wrapper.remove();
    },
  };
};

/** A button for a {@link BootWindow}'s failure: the first one is the orange main one. */
export const bootButton = (words: string, onClick: () => void, main = true): HTMLButtonElement => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = main ? "btn btn--primary" : "btn";
  button.textContent = words;
  button.addEventListener("click", onClick);
  return button;
};
