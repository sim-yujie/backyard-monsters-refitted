import { MAX_MODERATION_REASON } from "../admin/api";
import { h, type Child } from "../admin/dom";
import { errorWords } from "../admin/shiny";
import { draftField, type Desk } from "./frame";
import { btn, Region } from "./parts";

/** The form for a decision about a player: it says what will happen and asks once more. Repairs are in `repair.ts`. */

let forms = 0;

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
