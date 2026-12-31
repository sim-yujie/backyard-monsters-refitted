import { h, type Child } from "../../admin/dom";
import { everydayCalls, type EverydayPanel } from "../../admin/everydayWasteland";
import type { Desk } from "../frame";
import { quiet, Region, when } from "../parts";
import { Ask, Page } from "./page";

/** The everyday Frozen Wasteland: one switch (`docs/design/everyday-wasteland.md`). */
export class WastelandPage extends Page<EverydayPanel> {
  private readonly now = new Region(h("div", {}));
  private readonly ask = new Ask("wasteland", { label: "Turn on", question: "", yes: "", run: () => Promise.resolve() });

  constructor(desk: Desk) {
    super(desk, { id: "wasteland", topics: ["settings"], onReturn: true, lede: "The Frozen Wasteland after Christmas, for each player alone and at any time of the year." });
  }

  protected fetch(): Promise<EverydayPanel> {
    return everydayCalls.fetch();
  }

  protected parts(): Child[] {
    return [h("section", { class: "step card" }, this.now.element, this.ask.element)];
  }

  protected draw({ on, updatedAt }: EverydayPanel): void {
    this.now.show([on, updatedAt, new Date().toDateString()], () => [
      h("p", { class: "big" }, on ? "On. Players can play it." : "Off. Players see nothing of it."),
      h(
        "ul",
        { class: "bits" },
        h("li", {}, "For players with Town Hall 7 or more who have not cleared the Ice Throne."),
        h("li", {}, "Each player plays it alone: no help from friends."),
        h("li", {}, "While a Frostmaw event runs, the event goes first."),
      ),
      updatedAt ? quiet(`Last changed ${when(updatedAt)}.`) : null,
    ]);
    this.ask.with({
      label: on ? "Turn off" : "Turn on",
      look: on ? "" : "primary",
      question: `Turn the everyday Frozen Wasteland ${on ? "off" : "on"} for everybody?`,
      lines: on
        ? ["Nothing of it shows or starts any more.", "Players' progress is kept for when it is on again.", "The game follows within a minute."]
        : ["Every player it is for starts on their next visit to their yard.", "Players who began it before go on where they were.", "The game follows within a minute."],
      yes: on ? "Yes, turn off" : "Yes, turn on",
      run: async () => {
        await everydayCalls.change(!on);
        this.desk.say(`The everyday Frozen Wasteland is ${on ? "off" : "on"}.`);
        await this.again();
      },
    });
  }
}
