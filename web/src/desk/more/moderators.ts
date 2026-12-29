import { addModerator, fetchModerators, fetchModSteps, moderatePlayer, removeModerator, type ModeratorView, type ModStepState, type ModStepView } from "../../admin/api";
import { h, type Child } from "../../admin/dom";
import { stepWords } from "../../admin/modSteps";
import { errorWords } from "../../admin/shiny";
import { touches, type Desk, type Topics } from "../frame";
import { btn, link, quiet, Reader, Region, when } from "../parts";
import { moreHash, playerHash } from "../route";
import { Asks, card, Page } from "./page";

/** Who has the Mod badge, and every ban and chat pause they gave, with a way to undo it. */

const STATE_WORDS: Readonly<Record<ModStepState, string>> = { on: "Still on", ended: "Ran out", undone: "Lifted", permanent: "Made for good", replaced: "Replaced by a later one" };
const nameOf = (step: ModStepView): string => step.username ?? `Number ${step.userid}`;

export class ModeratorsPage extends Page<readonly ModeratorView[]> {
  private readonly list = new Region(h("div", {}));
  private readonly stepList = new Region(h("div", {}));
  private readonly asks = new Asks();
  private readonly input = h("input", { attrs: { id: "new-mod", type: "text", autocomplete: "off", autocapitalize: "off", spellcheck: "false", maxlength: "40" } });
  private readonly problem = h("p", { class: "need", attrs: { role: "alert", hidden: "" } });
  private steps: ModStepView[] = [];
  private next: number | null = null;
  private pages = 1;
  private stepsError: string | null = null;
  private readonly stepReader = new Reader(() => this.readSteps());

  constructor(desk: Desk) {
    super(desk, { id: "moderators", topics: ["moderators"], lede: "A moderator's lines in chat have a blue badge. They can ban for up to 7 days and pause chat for up to 7 days." });
    void this.stepReader.ask();
  }

  override async refresh(topics: Topics): Promise<void> {
    await Promise.all([super.refresh(topics), touches(topics, "moderation", "moderators") ? this.stepReader.ask() : undefined]);
  }

  protected fetch(): Promise<readonly ModeratorView[]> {
    return fetchModerators().then((answer) => answer.moderators);
  }

  protected parts(): Child[] {
    const add = btn("Add", null, { submit: true, look: "primary" });
    const form = h("form", { class: "addrow", attrs: { novalidate: "" } }, h("label", { class: "field" }, h("span", {}, "Add a player, by name or number"), this.input), add, this.problem);
    this.input.addEventListener("input", () => (this.problem.hidden = true));
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void this.add(add);
    });
    return [
      card("Who they are", this.list.element, form),
      card("What they did", this.stepList.element),
      h("p", { class: "pad" }, link(moreHash("modmail"), "Read their mail with players")),
    ];
  }

  protected draw(moderators: readonly ModeratorView[]): void {
    this.list.show(moderators, () => [
      moderators.length
        ? h(
            "ul",
            { class: "rows" },
            ...moderators.map((one) =>
              h(
                "li",
                {},
                h("span", {}, link(playerHash(one.userid), one.username), h("small", {}, `Since ${when(one.addedAt)}${one.addedByName ? `, added by ${one.addedByName}` : ""}`)),
                h("p", { class: "links" }, link(moreHash("modmail", "", { moderator: one.userid }), "Mail")),
                this.asks.of(`mod-${one.userid}`, {
                  label: "Remove",
                  look: "",
                  question: `Take the badge from ${one.username}?`,
                  lines: ["Their blue badge goes and they can ban or pause nobody any more.", "What they did before stays."],
                  yes: "Yes, remove",
                  run: async () => {
                    await removeModerator(one.userid);
                    this.desk.say(`${one.username} is not a moderator any more.`);
                    await this.again();
                  },
                }),
              ),
            ),
          )
        : quiet("Nobody yet."),
    ]);
    this.drawSteps();
  }

  private async add(button: HTMLButtonElement): Promise<void> {
    const say = (words: string): void => {
      this.problem.hidden = false;
      this.problem.textContent = words;
    };
    const player = this.input.value.trim();
    if (!player) return say("Type a name or an account number first.");
    button.disabled = true;
    try {
      const { moderator } = await addModerator(player);
      this.input.value = "";
      this.desk.say(`${moderator.username} is a moderator now.`);
      await this.again();
    } catch (err) {
      say(`Not added: ${errorWords(err)}`);
    } finally {
      button.disabled = false;
    }
  }

  private async readSteps(): Promise<void> {
    try {
      const steps = new Map<number, ModStepView>();
      let next: number | null = 0;
      for (let page = 0; page < this.pages && next !== null; page++) {
        const answer: { steps: ModStepView[]; nextOffset: number | null } = await fetchModSteps(next);
        for (const step of answer.steps) steps.set(step.id, step);
        next = answer.nextOffset;
      }
      this.steps = [...steps.values()];
      this.next = next;
      this.stepsError = null;
    } catch (err) {
      this.stepsError = errorWords(err);
    }
    this.drawSteps();
  }

  private drawSteps(): void {
    this.stepList.show([this.steps, this.next, this.stepsError], () => [
      this.stepsError ? h("p", { class: "need" }, `Could not be read: ${this.stepsError}`) : null,
      this.steps.length ? h("ul", { class: "rows tall" }, ...this.steps.map((step) => this.step(step))) : this.stepsError ? null : quiet("No bans or pauses by a moderator yet."),
      this.next !== null
        ? h("p", { class: "pad" }, btn("Show older", () => {
            this.pages += 1;
            void this.stepReader.ask();
          }, { key: "older" }))
        : null,
    ]);
  }

  private step(step: ModStepView): HTMLElement {
    const name = nameOf(step);
    const what = step.kind === "ban" ? "ban" : "chat pause";
    const act = (words: string, run: () => Promise<unknown>) => async (): Promise<void> => {
      await run();
      this.desk.say(words);
      await this.stepReader.ask();
    };
    const later = step.laterAt && step.state !== "ended" ? `, ${step.laterByName ? `by ${step.laterByName}, ` : ""}${when(step.laterAt)}` : step.state === "on" && step.until ? ` until ${when(step.until)}` : "";
    return h(
      "li",
      { class: step.state === "on" ? "is-warn" : "" },
      h(
        "span",
        {},
        h("strong", {}, link(playerHash(step.userid), name), `: ${stepWords(step).replace("Chat muted", "chat paused").replace("Banned", "banned")}`),
        h("p", {}, `“${step.reason}”`),
        h("small", {}, `By ${step.moderatorName ?? `number ${step.moderatorId}`}, ${when(step.at)}. ${STATE_WORDS[step.state]}${later}.`),
      ),
      step.state === "on"
        ? h(
            "div",
            { class: "askrow" },
            this.asks.of(`lift-${step.id}`, {
              label: "Lift it",
              look: "",
              question: `Lift ${name}'s ${what} now?`,
              lines: [step.kind === "ban" ? "They can sign in and play at once." : "They can write in chat at once."],
              yes: "Yes, lift it",
              run: act(`${name}'s ${what} is lifted.`, () => moderatePlayer(step.userid, step.kind === "ban" ? "unban" : "unmute", { reason: `Undid a moderator's ${step.kind} (${step.moderatorName ?? `#${step.moderatorId}`})` })),
            }),
            step.kind === "ban"
              ? this.asks.of(`good-${step.id}`, {
                  label: "Ban for good",
                  look: "danger",
                  question: `Ban ${name} for good?`,
                  lines: [`They keep reading the same reason: “${step.reason}”`],
                  yes: "Yes, for good",
                  run: act(`${name} is banned for good.`, () => moderatePlayer(step.userid, "ban", { reason: step.reason, days: null })),
                })
              : null,
          )
        : null,
    );
  }
}
