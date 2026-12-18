import { worldChat } from "@/game/chat/chatSession";
import type { DisconnectReason } from "@/game/presence/idleWatch";
import { gameIcon } from "@/ui/gameIcon";
import { Panel } from "@/ui/Panel";
import type { Scene, SceneContext } from "../SceneManager";

/** The screen's title and line. */
export interface AwayText {
  readonly title: string;
  /** The whole sentence, for a screen reader. */
  readonly line: string;
  /** The time, shown big beside the hourglass ("10 minutes"). */
  readonly after: string;
  /** The few words under it: what the time was without. */
  readonly without: string;
}

/**
 * What the screen says, for the true reason (3 Nov: it said "without any
 * input" to players whose protection had run out while they moved the
 * mouse). `after` is the time in words: "10 minutes".
 */
export const awayText = (reason: DisconnectReason, after: string): AwayText =>
  reason === "protection"
    ? {
        title: "Protection ended",
        line: `Your protection ended after ${after} without a game action. Reconnect to load your yard again.`,
        after,
        without: "with no game action",
      }
    : {
        title: "You were away too long",
        line: `You were disconnected after ${after} without any input. Reconnect to load your yard again.`,
        after,
        without: "with no input",
      };

/**
 * The idle disconnect's screen (#271, `game/presence/idleWatch.ts`), Flash's
 * `POPUPS.Timeout`.
 *
 * Opening it closes the game screen behind it, which stops that screen's
 * timers and polls; it holds neither the presence ping nor the idle watch, so
 * nothing is sent while it is up and the player reads as offline, as the
 * owner wants. The game's frame clock stops too (Flash's `GLOBAL.Halt`), as
 * nothing is left to draw. Reconnect reloads the page: the stored session signs the player
 * back in and opens their yard (`BootScene`), with nothing left over from
 * before.
 */
export class AwayScene implements Scene {
  private panel: Panel | null = null;

  constructor(
    /** What it says ({@link awayText}). */
    private readonly text: AwayText,
    /** Stops the frame clock once the screen is up. */
    private readonly halt: () => void = () => {},
    private readonly reload: () => void = () => window.location.reload(),
  ) {}

  enter(context: SceneContext): void {
    // Offline means out of world chat too (#282); the reload starts it again.
    worldChat.stop();
    // The hourglass and the time, big; the sentence stays for a screen
    // reader (window roll-out batch 9: the button says the rest).
    const text = document.createElement("p");
    text.className = "away-screen__line";
    text.textContent = this.text.line;
    const clock = document.createElement("div");
    clock.className = "away-screen__clock";
    clock.setAttribute("aria-hidden", "true");
    const hourglass = gameIcon("time", { size: 32, decorative: true, className: "away-screen__icon" });
    hourglass.sizes = "64px";
    const time = document.createElement("strong");
    time.className = "away-screen__time";
    time.textContent = this.text.after;
    const without = document.createElement("span");
    without.className = "away-screen__without";
    without.textContent = this.text.without;
    const words = document.createElement("div");
    words.className = "away-screen__words";
    words.append(time, without);
    clock.append(hourglass, words);

    const reconnect = document.createElement("button");
    reconnect.type = "button";
    reconnect.className = "btn btn--primary";
    reconnect.textContent = "Reconnect";
    reconnect.addEventListener("click", () => {
      reconnect.disabled = true;
      this.reload();
    });
    const actions = document.createElement("div");
    actions.className = "away-screen__actions";
    actions.append(reconnect);

    this.panel = new Panel({
      title: this.text.title,
      closable: false,
      className: "away-screen kit win-away",
    });
    this.panel.setContent(clock, text, actions);
    const wrapper = document.createElement("div");
    wrapper.className = "scene-centre";
    wrapper.append(this.panel.element);
    context.overlay.content.append(wrapper);
    reconnect.focus();
    this.halt();
  }

  exit(): void {
    this.panel?.close();
    this.panel = null;
  }
}
