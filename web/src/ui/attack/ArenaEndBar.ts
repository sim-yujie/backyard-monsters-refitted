// The arena's look, loaded only by the local test game (see `ArenaView.ts`).
if (import.meta.env.DEV) void import("@/ui/styles/arena.css");

/** What the arena's end bar does. */
export interface ArenaEndOptions {
  /** The same fight again, the same picks. */
  readonly onAgain: () => void;
  /** Back to the Baiter's Arena tab, the picks kept. */
  readonly onChange: () => void;
  readonly onBack: () => void;
}

/**
 * LOCAL TEST GAME ONLY: the Champion Arena's way on once its fight is over
 * (`?arena=1`, `game/baiter/arena.ts`). Only `baiterPlugin.ts`'s dev-only
 * branch builds one, so a production build drops this file whole. The owner
 * asked for no result box ("Just watch", 30 Nov 2026), so this is only three
 * buttons at the top of the dock, over the army: the same fight again, other
 * picks, or the yard.
 */
export class ArenaEndBar {
  readonly element: HTMLElement;

  constructor(options: ArenaEndOptions) {
    this.element = document.createElement("section");
    this.element.className = "arena-end";
    this.element.setAttribute("aria-label", "Arena fight over");
    const again = endButton("Fight again", "btn btn--primary arena-end__again", options.onAgain);
    again.title = "The same two champions again";
    const change = endButton("Change fighters", "btn btn--outline arena-end__change", options.onChange);
    change.title = "Back to the Arena picks";
    const back = endButton("Back to yard", "btn btn--outline arena-end__back", options.onBack);
    this.element.append(again, change, back);
  }

  /** Goes first in the attack dock, above the army panel, on every screen. */
  mount(container: HTMLElement): this {
    container.prepend(this.element);
    this.element.querySelector<HTMLButtonElement>(".arena-end__again")?.focus({ preventScroll: true });
    return this;
  }

  destroy(): void {
    this.element.remove();
  }
}

const endButton = (label: string, className: string, onClick: () => void): HTMLButtonElement => {
  const element = document.createElement("button");
  element.type = "button";
  element.className = className;
  element.textContent = label;
  element.addEventListener("click", onClick);
  return element;
};
