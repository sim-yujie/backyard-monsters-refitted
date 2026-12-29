import { giveShiny, MAX_AWARD_REASON, MAX_MODERATION_REASON, type BugReportDetail } from "../admin/api";
import { h, type Child } from "../admin/dom";
import { count } from "../admin/format";
import { amountProblem, errorWords, newRequestId } from "../admin/shiny";
import { draftField, type Desk } from "./frame";
import { btn, doneBox, Region } from "./parts";

/** The two forms that change something for a player. Each says what will happen and asks once more. */

let forms = 0;

/** Give Shiny: what will change, a reason, and "are you sure?" every time. */
export class ShinyForm {
  readonly element: HTMLFormElement;
  private readonly amount: HTMLInputElement;
  private readonly reason: HTMLInputElement;
  private readonly change = new Region(h("div", { attrs: { "aria-live": "polite" } }));
  private readonly foot = new Region(h("div", {}));
  private readonly result = h("div", { attrs: { role: "status" } });
  private problem: string | null = null;
  private stage: "edit" | "confirm" | "busy" = "edit";
  /** Kept over a retry, so one press gives once. */
  private requestId = newRequestId();
  private balance: number | null = null;

  constructor(
    private readonly desk: Desk,
    private readonly player: { userid: number; username: string },
    private readonly options: { readonly bugReportId?: number; readonly onGiven: (report: BugReportDetail | undefined) => void },
  ) {
    const n = ++forms;
    const key = `${options.bugReportId ? `report-${options.bugReportId}` : `player-${player.userid}`}:shiny`;
    const field = (name: string, attrs: Record<string, string>): HTMLInputElement =>
      draftField(desk, `${key}:${name}`, h("input", { attrs: { id: `shiny-${name}-${n}`, type: "text", autocomplete: "off", ...attrs } }), "", () => this.typed());
    this.amount = field("amount", { inputmode: "numeric" });
    this.reason = field("reason", { maxlength: String(MAX_AWARD_REASON), placeholder: "For example: sorry for the lost troops" });
    this.element = h(
      "form",
      { class: "repair", attrs: { novalidate: "", "aria-label": `Give Shiny to ${player.username}` } },
      this.result,
      h(
        "div",
        { class: "two" },
        h("label", { class: "field", attrs: { for: this.amount.id } }, "How much Shiny", this.amount),
        h("label", { class: "field", attrs: { for: this.reason.id } }, h("span", {}, "Reason, ", h("small", {}, "the player sees this")), this.reason),
      ),
      this.change.element,
      this.foot.element,
    );
    this.element.addEventListener("submit", (event) => {
      event.preventDefault();
      if (this.stage === "edit") this.ask();
    });
    this.draw();
  }

  /** The player's Shiny now, as last saved. */
  setBalance(balance: number | null): void {
    this.balance = balance;
    this.draw();
  }

  private typed(): void {
    this.problem = null;
    if (this.stage === "confirm") this.stage = "edit";
    this.requestId = newRequestId();
    this.draw();
  }

  private ask(): void {
    this.problem = amountProblem(this.amount.value) ?? (this.reason.value.trim() ? null : "Say why: the player sees it in the mail.");
    if (this.problem === null) this.stage = "confirm";
    this.draw();
    (this.problem === null ? this.element.querySelector<HTMLElement>('[data-key="shiny-yes"]') : amountProblem(this.amount.value) ? this.amount : this.reason)?.focus();
  }

  private async give(): Promise<void> {
    const amount = Number(this.amount.value.trim());
    this.stage = "busy";
    this.draw();
    try {
      const { report, already } = await giveShiny({
        userid: this.player.userid,
        amount,
        reason: this.reason.value.trim(),
        requestId: this.requestId,
        ...(this.options.bugReportId ? { bugReportId: this.options.bugReportId } : {}),
      });
      this.requestId = newRequestId();
      for (const field of [this.amount, this.reason]) {
        field.value = "";
        field.dispatchEvent(new Event("input"));
      }
      this.stage = "edit";
      this.result.replaceChildren(doneBox(h("strong", {}, `${count(amount)} Shiny ${already ? "was already given" : "given"} to ${this.player.username}`), h("br"), "They get a mail with the reason."));
      this.desk.say(`${count(amount)} Shiny given to ${this.player.username}`);
      this.options.onGiven(report);
    } catch (err) {
      this.stage = "edit";
      this.problem = `Not given: ${errorWords(err)}`;
    }
    this.draw();
  }

  private draw(): void {
    const raw = this.amount.value.trim();
    const amount = amountProblem(raw) === null ? Number(raw) : null;
    for (const field of [this.amount, this.reason]) field.readOnly = this.stage === "busy";
    this.change.show([amount, this.balance], () =>
      amount === null
        ? []
        : [
            h("h3", { class: "h3" }, "What will change"),
            h(
              "ul",
              { class: "ba" },
              h(
                "li",
                {},
                h("span", { class: "n" }, "Shiny"),
                h("span", { class: "b" }, h("small", {}, "Now"), this.balance === null ? "Not known" : count(this.balance)),
                h("span", { attrs: { "aria-hidden": "true" } }, "→"),
                h("span", { class: "a" }, h("small", {}, "After"), this.balance === null ? `${count(amount)} more` : count(this.balance + amount)),
              ),
            ),
            h("p", { class: "stay" }, "Stays the same: everything else. The player gets a mail with the reason."),
          ],
    );
    this.foot.show([this.stage, this.problem, amount], (): Child[] => [
      this.problem ? h("p", { class: "need", attrs: { role: "alert" } }, this.problem) : null,
      this.stage === "edit"
        ? h("div", { class: "row" }, btn(`Give Shiny to ${this.player.username}`, null, { submit: true, key: "shiny-ask" }))
        : h(
            "div",
            { class: "confirm", attrs: { role: "group", "aria-label": "Confirm" } },
            h("p", {}, h("strong", {}, `Give ${count(amount)} Shiny to ${this.player.username}?`), " It cannot be taken back here."),
            h(
              "div",
              { class: "row" },
              btn(this.stage === "busy" ? "Giving…" : `Yes, give ${count(amount)} Shiny`, () => void this.give(), { look: "primary", key: "shiny-yes", off: this.stage === "busy" }),
              btn("Go back", () => { this.stage = "edit"; this.draw(); }, { key: "shiny-back", off: this.stage === "busy" }),
            ),
          ),
    ]);
  }
}

export interface Choice {
  readonly id: string;
  readonly label: string;
  /** What it does to the player. */
  readonly means: string;
  readonly danger?: boolean;
  readonly lengths?: readonly (readonly [number | null, string])[];
  /** The length picked at the start; none: the owner has to pick. */
  readonly length?: number;
  /** `player`: they read it, so it is needed; `note`: only the owner; null: none is kept. */
  readonly reason: "player" | "note" | null;
  /** The words the reason starts with. */
  readonly start?: string;
  /** "Ban Bob for 7 days?" */
  readonly question: (length: string | null) => string;
  readonly yes: string;
}

export interface Decision {
  readonly choice: string;
  readonly length: number | null;
  readonly reason: string;
}

/** Pick what should happen, for how long and why, then confirm. */
export class DecisionForm {
  readonly element: HTMLFormElement;
  private readonly foot = new Region(h("div", {}));
  private readonly detail = h("div", { class: "form" });
  private readonly reason: HTMLTextAreaElement;
  private readonly reasonBox: HTMLElement;
  private readonly reasonLabel = h("small", {});
  private readonly means = h("p", { class: "quiet" });
  private readonly lengthBox = h("div", {});
  private picked: Choice | null = null;
  private length: number | null | undefined;
  private stage: "edit" | "confirm" | "busy" = "edit";
  private problem: string | null = null;
  private readonly n = ++forms;

  constructor(
    desk: Desk,
    key: string,
    legend: string,
    choices: readonly Choice[],
    private readonly run: (decision: Decision) => Promise<void>,
  ) {
    this.reason = draftField(desk, `${key}:reason`, h("textarea", { attrs: { id: `why-${this.n}`, rows: "2", maxlength: String(MAX_MODERATION_REASON) } }), "", () => this.back());
    this.reasonBox = h("label", { class: "field", attrs: { for: this.reason.id } }, h("span", {}, "Reason, ", this.reasonLabel), this.reason);
    this.detail.append(this.means, this.lengthBox, this.reasonBox);
    this.detail.hidden = true;
    this.element = h(
      "form",
      { class: "decide", attrs: { novalidate: "" } },
      h(
        "fieldset",
        { class: "opts" },
        h("legend", {}, legend),
        ...choices.map((choice) => {
          const radio = h("input", { attrs: { type: "radio", name: `choice-${this.n}`, value: choice.id } });
          radio.addEventListener("change", () => this.pick(choice));
          return h("label", {}, radio, h("span", {}, h("strong", {}, choice.label), h("small", {}, choice.means)));
        }),
      ),
      this.detail,
      this.foot.element,
    );
    this.element.addEventListener("submit", (event) => {
      event.preventDefault();
      this.ask();
    });
    this.draw();
  }

  private pick(choice: Choice): void {
    // Words written for one step are kept for the next; only untouched starting words are swapped.
    const untouched = this.reason.value === "" || this.reason.value === this.picked?.start;
    this.picked = choice;
    this.length = choice.length;
    this.stage = "edit";
    this.problem = null;
    if (untouched) this.reason.value = choice.start ?? "";
    this.means.textContent = choice.means;
    this.reasonLabel.textContent = choice.reason === "note" ? "only you see this" : "the player sees this";
    this.reasonBox.hidden = choice.reason === null;
    this.detail.hidden = choice.reason === null && !choice.lengths;
    this.lengthBox.replaceChildren(
      ...(choice.lengths
        ? [
            h(
              "fieldset",
              {},
              h("legend", {}, "For how long"),
              h(
                "div",
                { class: "seg" },
                ...choice.lengths.map(([value, words]) => {
                  const radio = h("input", { attrs: { type: "radio", name: `length-${this.n}`, value: String(value) } });
                  radio.checked = value === choice.length;
                  radio.addEventListener("change", () => {
                    this.length = value;
                    this.back();
                  });
                  return h("label", {}, radio, h("span", {}, words));
                }),
              ),
            ),
          ]
        : []),
    );
    this.draw();
  }

  /** Something changed after "are you sure?": ask again. */
  private back(): void {
    this.problem = null;
    if (this.stage === "confirm") this.stage = "edit";
    this.draw();
  }

  private ask(): void {
    if (this.stage !== "edit" || !this.picked) return;
    const choice = this.picked;
    this.problem =
      choice.lengths && this.length === undefined ? "Pick for how long." : choice.reason === "player" && !this.reason.value.trim() ? "Write a reason: the player sees it." : null;
    if (this.problem === null) this.stage = "confirm";
    this.draw();
    if (this.problem === null) this.element.querySelector<HTMLElement>('[data-key="decide-yes"]')?.focus();
  }

  private async send(): Promise<void> {
    const choice = this.picked!;
    this.stage = "busy";
    this.draw();
    try {
      await this.run({ choice: choice.id, length: this.length ?? null, reason: choice.reason === null ? "" : this.reason.value.trim() });
      this.reset();
    } catch (err) {
      this.stage = "edit";
      this.problem = `Not done: ${errorWords(err)}`;
      this.draw();
    }
  }

  private reset(): void {
    this.reason.value = "";
    this.reason.dispatchEvent(new Event("input"));
    for (const radio of this.element.querySelectorAll<HTMLInputElement>(`[name="choice-${this.n}"]`)) radio.checked = false;
    this.picked = null;
    this.detail.hidden = true;
    this.stage = "edit";
    this.draw();
  }

  private draw(): void {
    const choice = this.picked;
    const words = choice?.lengths?.find(([value]) => value === this.length)?.[1] ?? null;
    const busy = this.stage === "busy";
    this.reason.readOnly = busy;
    for (const radio of this.element.querySelectorAll<HTMLInputElement>("input[type=radio]")) radio.disabled = busy;
    this.foot.show([choice?.id, words, this.stage, this.problem], (): Child[] => [
      this.problem ? h("p", { class: "need", attrs: { role: "alert" } }, this.problem) : null,
      !choice
        ? h("div", { class: "row" }, btn("Pick one first", null, { off: true }), h("small", {}, "Nothing happens until you confirm."))
        : this.stage === "edit"
          ? h("div", { class: "row" }, btn(`${choice.label}…`, null, { submit: true, look: choice.danger ? "danger" : "primary", key: "decide-ask" }))
          : h(
              "div",
              { class: "confirm", attrs: { role: "group", "aria-label": "Confirm" } },
              h("p", {}, h("strong", {}, choice.question(words))),
              h(
                "div",
                { class: "row" },
                btn(busy ? "Working…" : choice.yes, () => void this.send(), { look: choice.danger ? "danger" : "primary", key: "decide-yes", off: busy }),
                btn("Go back", () => this.back(), { key: "decide-back", off: busy }),
              ),
            ),
    ]);
  }
}
