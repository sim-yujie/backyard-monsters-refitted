import type { WastelandLookTarget } from "@/game/attack/attackTarget";
import { lookMode } from "@/game/wasteland/wastelandLook";
import { Panel } from "@/ui/Panel";
import "@/ui/styles/wasteland-room.css";
import "@/ui/styles/kit-modes.css";

/**
 * A Frozen Wasteland yard's View bar (owner, 12 Dec 2026; `wastelandLook.ts`):
 * the game window over the yard in place of the dock. Its title is the
 * yard's name and damage ("Drift 3 · 45% destroyed"); under it "Viewing
 * only" (with the friend's name on their yard) and why a locked
 * or waiting yard cannot be attacked yet; then Attack (own map) or Help
 * attack (a friend's called yard) on an open yard, and Back to map, which its
 * close button does as well.
 */
export interface WastelandViewBarOptions {
  readonly look: WastelandLookTarget;
  readonly onAttack: () => Promise<void> | void;
  readonly onBack: () => void;
}

export class WastelandViewBar {
  readonly panel: Panel;
  private readonly go: HTMLButtonElement | null;
  private busy = false;

  constructor(private readonly options: WastelandViewBarOptions) {
    const { look } = options;
    this.panel = new Panel({
      title: look.title,
      className: "wl-view kit win-wasteland",
      // The window's close is the way back, as Back to map is.
      onClose: () => options.onBack(),
    });
    this.panel.element.setAttribute("aria-label", `Viewing ${look.title}`);
    // Its close goes back to the map: say so (review r1).
    this.panel.titlebar.querySelector('[aria-label^="Close"]')?.setAttribute("aria-label", "Close: back to map");
    const body = document.createElement("div");
    body.className = "wl-view__body";
    // That this is only a look (review r1: "the preview state is easy to miss"), and on a friend's map whose.
    const mode = document.createElement("p");
    mode.className = "wl-view__mode";
    mode.textContent = lookMode(look.ownerName);
    body.append(mode);
    if (look.line) {
      const line = document.createElement("p");
      line.className = "wl-view__line";
      line.textContent = look.line;
      body.append(line);
    }
    const actions = document.createElement("div");
    actions.className = "wl-view__actions kit-foot";
    this.go = look.go ? this.button(look.go, "btn btn--primary wl-view__go", () => void this.attack()) : null;
    if (this.go) {
      this.go.dataset["attack"] = "";
      // Disabled until the yard is on the screen: an attack cannot start against a yard that failed to open.
      this.go.disabled = true;
    }
    const back = this.button("Back to map", "btn btn--secondary wl-view__back", () => this.back());
    actions.append(...(this.go ? [this.go] : []), back);
    body.append(actions);
    this.panel.setContent(body);
  }

  mount(container: HTMLElement): this {
    this.panel.mount(container);
    return this;
  }

  /** The yard is on the screen (or failed to load): Attack may be pressed. */
  setReady(ready: boolean): void {
    if (this.go) this.go.disabled = !ready || this.busy;
  }

  destroy(): void {
    this.panel.element.remove();
  }

  private button(label: string, className: string, onClick: () => void): HTMLButtonElement {
    const node = document.createElement("button");
    node.type = "button";
    node.className = className;
    node.textContent = label;
    node.addEventListener("click", onClick);
    return node;
  }

  private back(): void {
    if (this.busy) return;
    this.options.onBack();
  }

  private async attack(): Promise<void> {
    if (this.busy || !this.go) return;
    this.busy = true;
    this.go.disabled = true;
    try {
      await this.options.onAttack();
    } finally {
      this.busy = false;
      if (this.go.isConnected) this.go.disabled = false;
    }
  }
}
