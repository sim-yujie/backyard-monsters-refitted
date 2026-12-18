import { gameIcon } from "./gameIcon";
import { Panel } from "./Panel";

/** "1:05", "0:09": the countdown's time left, rounded up to the second. */
export const countdownText = (msLeft: number): string => {
  const seconds = Math.max(0, Math.ceil(msLeft / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

/**
 * The "Still there?" countdown before the idle disconnect (#271,
 * `game/presence/idleWatch.ts`).
 *
 * It dims the game but lets every pointer through: any input already cancels
 * it, so the move or tap that does lands where the player meant it rather than
 * on a scrim. The button is there for a keyboard or a screen reader; pressing
 * it is input like any other. It lives on the game's host, outside the
 * overlay's layers, so a screen change does not take it down.
 *
 * When the "Stay protected?" prompt (#275) is due as well, this countdown is
 * the one shown, and pressing its button also keeps the player protected
 * (`onStillHere`): one prompt, one answer. It answers on the press itself
 * (pointer down, Enter or Space), not on the click: the press is input,
 * which takes the countdown down before a click could land on it.
 */
export class IdleWarning {
  private readonly element: HTMLElement;
  private readonly time: HTMLElement;
  private timer: ReturnType<typeof setInterval> | null = null;
  private disconnectAt = 0;
  /** The button answered since the countdown last showed. */
  private answered = false;

  /** "Switch to Daydream", shown while Daydream can open. */
  private readonly yardViewButton: HTMLButtonElement | null = null;

  constructor(
    private readonly host: HTMLElement,
    private readonly now: () => number = Date.now,
    onStillHere?: () => void,
    private readonly yardView?: { readonly available: () => boolean; readonly enter: () => void },
  ) {
    const panel = new Panel({
      title: "Still there?",
      closable: false,
      className: "idle-warning__panel kit win-popup",
    });
    this.time = document.createElement("strong");
    this.time.className = "idle-warning__time";
    // The hourglass and the time left, big (owner, 18 Dec 2026: "replace text
    // with graphic where possible"); the sentence stays for a screen reader.
    const words = document.createElement("span");
    words.className = "idle-warning__words";
    words.append("You will be disconnected in ");
    const after = document.createElement("span");
    after.className = "idle-warning__words";
    after.textContent = " unless you move the mouse, tap or press a key.";
    const text = document.createElement("p");
    text.className = "idle-warning__clock";
    text.append(gameIcon("time", { size: 32, decorative: true }), words, this.time, after);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn--primary";
    button.textContent = "I'm still here";
    if (onStillHere) {
      const answer = (): void => {
        if (this.answered) return;
        this.answered = true;
        onStillHere();
      };
      button.addEventListener("pointerdown", answer);
      button.addEventListener("click", answer);
      button.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") answer();
      });
    }
    const actions = document.createElement("div");
    actions.className = "idle-warning__actions";
    if (yardView) {
      // Like the other button, it answers on the press (the press is input, which takes the countdown down).
      const switchTo = document.createElement("button");
      switchTo.type = "button";
      switchTo.className = "btn btn--outline idle-warning__yard-view";
      switchTo.textContent = "Switch to Daydream";
      switchTo.title = "Daydream: your yard stays on screen, alive and offline";
      let pressed = false;
      const go = (): void => {
        if (pressed) return;
        pressed = true;
        yardView.enter();
      };
      switchTo.addEventListener("pointerdown", go);
      switchTo.addEventListener("click", go);
      switchTo.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") go();
      });
      this.yardViewButton = switchTo;
      actions.append(switchTo);
    }
    actions.append(button);
    panel.setContent(text, actions);
    panel.element.setAttribute("role", "alertdialog");

    this.element = document.createElement("div");
    this.element.className = "idle-warning";
    this.element.append(panel.element);
  }

  get shown(): boolean {
    return this.element.isConnected;
  }

  show(disconnectAt: number): void {
    if (!this.shown) this.answered = false;
    if (this.yardViewButton) this.yardViewButton.hidden = !(this.yardView?.available() ?? false);
    this.disconnectAt = disconnectAt;
    this.render();
    if (!this.shown) this.host.append(this.element);
    this.timer ??= setInterval(() => this.render(), 250);
  }

  hide(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.element.remove();
  }

  private render(): void {
    this.time.textContent = countdownText(this.disconnectAt - this.now());
  }
}
