import { changeServerFund, fetchServerFundPanel, type ServerFundPanelView, type ServerFundSource } from "../../admin/api";
import { h, type Child } from "../../admin/dom";
import { convertedLine, fundSentence, monthWords, skippedLine, sourceLine } from "../../admin/serverFund";
import { errorWords } from "../../admin/shiny";
import { draftField, type Desk } from "../frame";
import { btn, quiet, Region, when } from "../parts";
import { card, field, Page, segments, state } from "./page";

/** The donations card every player sees on the News tab: what it says now, and the two numbers behind it. */

const NAMES = { patreon: "Patreon", stripe: "Ko-fi (Stripe)" } as const;
const money = (value: number): string => `$${Number.isInteger(value) ? value : value.toFixed(2)}`;
const amount = (): HTMLInputElement => h("input", { attrs: { type: "text", inputmode: "decimal", autocomplete: "off" } });
const KEYS = ["fund:goal", "fund:donated", "fund:extra"] as const;

/** "12", "12.50" or "12,50"; null when it is no amount. */
export const amountOf = (typed: string, most: number): number | null => {
  const text = typed.trim().replace(/^\$/, "").replace(",", ".");
  const value = text === "" ? 0 : Number(text);
  return /^\d*\.?\d{0,2}$/.test(text) && Number.isFinite(value) && value <= most ? value : null;
};

const source = (one: ServerFundSource, keep: number): HTMLElement => {
  const on = one.state !== "off";
  return state(
    one.problem ? "warn" : "ok",
    NAMES[one.id],
    on && one.total ? money(one.total.amount) : on ? "Nothing yet" : "Not set up",
    h("small", {}, sourceLine(one, keep), one.readAt ? ` Read ${when(one.readAt)}.` : ""),
    ...(on ? (one.total?.converted ?? []) : []).map((line) => h("small", {}, convertedLine(line))),
    ...(on ? (one.total?.skipped ?? []) : []).map((line) => h("p", { class: "need" }, skippedLine(line))),
    one.problem ? h("p", { class: "need" }, `${one.problem}${one.problemAt ? ` Tried ${when(one.problemAt)}.` : ""}${one.total ? " The last good figure stays." : ""}`) : null,
  );
};

export class FundPage extends Page<ServerFundPanelView> {
  private readonly now = new Region(h("div", {}));
  private readonly sources = new Region(h("div", {}));
  private readonly how = new Region(h("div", {}));
  private readonly foot = new Region(h("div", {}));
  private readonly goal = amount();
  private readonly donated = amount();
  private readonly extra = amount();
  private readonly donatedLabel = h("span", {});
  private readonly donatedBox = h("label", { class: "field" }, this.donatedLabel, this.donated);
  private readonly extraBox = field("Added by hand, US$", this.extra, "For a gift neither place sees. Starts again at 0 on the 1st.");
  private mode: "auto" | "typed" | null = null;
  private problem: string | null = null;
  private busy = false;

  constructor(desk: Desk) {
    super(desk, { id: "fund", topics: ["settings"], onReturn: true, lede: "The card about donations on the News tab of the game." });
  }

  protected fetch(): Promise<ServerFundPanelView> {
    return fetchServerFundPanel();
  }

  protected parts(): Child[] {
    const { stored, month } = this.value!;
    const start = { "fund:goal": stored.goal, "fund:donated": stored.month === month ? stored.donated : 0, "fund:extra": stored.extraMonth === month ? (stored.extra ?? 0) : 0 };
    [this.goal, this.donated, this.extra].forEach((input, i) => {
      const key = KEYS[i]!;
      draftField(this.desk, key, input, String(start[key]));
    });
    const form = h("form", { class: "form", attrs: { novalidate: "" } }, this.how.element, h("div", { class: "amounts" }, field("Cost of the server each month, US$", this.goal, "0 hides the card."), this.donatedBox, this.extraBox), this.foot.element);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void this.save();
    });
    return [card("What players see", this.now.element), this.sources.element, card("Change it", form)];
  }

  protected draw(panel: ServerFundPanelView): void {
    const { auto, stored, month } = panel;
    this.mode ??= auto && stored.mode !== "typed" ? "auto" : "typed";
    if (!auto) this.mode = "typed";
    const older = !auto && stored.month && stored.month !== month && stored.donated > 0 ? `Last typed for ${monthWords(stored.month)}: ${money(stored.donated)}. A new month starts at $0.` : null;
    const share = panel.fund ? Math.min(100, (panel.fund.donated / panel.fund.goal) * 100) : 0;
    this.now.show([panel], () => [
      h("p", { class: "big" }, fundSentence(panel).replace(" — ", ", ")),
      panel.fund ? h("div", { class: "bar100", attrs: { role: "img", "aria-label": `${Math.round(share)}% of the cost` } }, this.fill(share)) : null,
      older ? quiet(older) : null,
      quiet(auto ? "Donations are read about once an hour, after fees. They start again at 0 on the 1st, Philippine time." : "The donations are for this month only: on the 1st, Philippine time, the card starts again at $0 until you type the new month's."),
      panel.updatedAt ? h("small", {}, `Last changed ${when(panel.updatedAt)}`) : null,
    ]);
    this.sources.show([auto], () => (auto ? [card(`Read by itself, ${monthWords(month)}`, h("ul", { class: "states" }, ...auto.sources.map((one) => source(one, auto.keepShare))))] : []));
    this.how.show([auto !== null, this.mode], () =>
      auto
        ? [
            h("fieldset", {}, h("legend", {}, "Donations are"), segments("Donations are", "fund-mode", [["auto", "Read by itself"], ["typed", "Typed by me"]], this.mode!, (value) => {
              this.mode = value;
              this.draw(panel);
            })),
          ]
        : [],
    );
    this.donatedLabel.textContent = `Donations in ${monthWords(month)}, US$`;
    this.donatedBox.hidden = this.mode !== "typed";
    this.extraBox.hidden = this.mode !== "auto";
    this.foot.show([this.problem, this.busy], () => [
      this.problem ? h("p", { class: "need", attrs: { role: "alert" } }, this.problem) : null,
      h("div", { class: "row" }, btn(this.busy ? "Saving…" : "Save", null, { submit: true, look: "primary", key: "save", off: this.busy }), h("small", {}, "Players see it within a minute.")),
    ]);
  }

  private async save(): Promise<void> {
    const panel = this.value!;
    const goal = amountOf(this.goal.value, panel.max);
    const other = amountOf((this.mode === "auto" ? this.extra : this.donated).value, panel.max);
    if (goal === null || other === null) {
      this.problem = `Type an amount from 0 to ${panel.max}, like 30 or 12.50.`;
      return this.draw(panel);
    }
    this.problem = null;
    this.busy = true;
    this.draw(panel);
    try {
      const saved = await changeServerFund(!panel.auto ? { goal, donated: other } : this.mode === "auto" ? { goal, mode: "auto", extra: other } : { goal, mode: "typed", donated: other });
      for (const key of KEYS) this.desk.drafts.delete(key);
      this.value = saved;
      this.desk.say("Saved.");
    } catch (err) {
      this.problem = `Not saved: ${errorWords(err)}`;
    }
    this.busy = false;
    this.draw(this.value!);
  }

  private fill(share: number): HTMLElement {
    const bar = h("i", {});
    bar.style.width = `${share}%`;
    return bar;
  }
}
