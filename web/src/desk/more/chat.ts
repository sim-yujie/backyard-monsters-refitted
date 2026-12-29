import { ChatPanel } from "../../admin/chat";
import { h, type Child } from "../../admin/dom";
import { pepeCalls, type PepePanel } from "../../admin/pepeEmojis";
import type { Desk } from "../frame";
import { link, quiet, Region } from "../parts";
import { moreHash, playerHash } from "../route";
import { Asks, goToSetting, Page } from "./page";

/** Every room of the game's chat, live, and writing in it as the game team. */
export class ChatPage extends Page<PepePanel> {
  private readonly panel: ChatPanel;
  private readonly pepe = new Region(h("div", {}));
  private readonly asks = new Asks();

  constructor(
    desk: Desk,
    private at: string | null,
  ) {
    super(desk, { id: "chat", topics: ["settings"], lede: null });
    this.panel = new ChatPanel({ openPlayer: (userid) => desk.go(playerHash(userid)), say: (words) => desk.say(words) });
    // The chat works also while the switch below cannot be read.
    this.body.before(h("section", { class: "step card" }, this.panel.element), h("p", { class: "pad" }, link(moreHash("lines"), "Search what was said before")));
  }

  protected fetch(): Promise<PepePanel> {
    return pepeCalls.fetch();
  }

  override leave(): void {
    super.leave();
    this.panel.leave();
  }

  protected parts(): Child[] {
    return [h("section", { class: "step card", attrs: { "data-at": "pepe" } }, h("h2", {}, "Pepe emojis"), this.pepe.element)];
  }

  protected draw({ on, count }: PepePanel): void {
    this.pepe.show([on, count], () => [
      h("p", {}, on ? `On: players have ${count} of them in chat.` : "Off: players do not have them in chat."),
      quiet("Lines that have one already keep it."),
      this.asks.of("pepe", {
        label: on ? "Turn off" : "Turn on",
        look: "",
        question: `Turn the Pepe emojis ${on ? "off" : "on"} for everybody?`,
        lines: ["Games follow within a few minutes."],
        yes: on ? "Yes, turn off" : "Yes, turn on",
        run: async () => {
          await pepeCalls.change(!on);
          this.desk.say(`Pepe emojis are ${on ? "off" : "on"}.`);
          await this.again();
        },
      }),
    ]);
    goToSetting(this.body, this.at);
    this.at = null;
  }
}
