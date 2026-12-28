import {
  changeServerFund,
  fetchServerFundPanel,
  type ServerFundChange,
  type ServerFundConverted,
  type ServerFundPanelView,
  type ServerFundSkipped,
  type ServerFundSource,
} from "./api";
import { h, replace } from "./dom";

/**
 * The server fund (owner, 15 Dec 2026), a tab of Announcements: the two
 * numbers the game's Notice Board shows on its News tab ("$18 of $30 this
 * month — $12 short").
 *
 * - Monthly server cost: carries over from month to month; 0 hides the card.
 * - Donations this month: saved for this month (Philippine time). On the 1st
 *   the game shows $0 until a new number is saved here.
 * - With Patreon or Stripe keys on the server (25 Dec 2026) the donations fill
 *   themselves in instead: the tab shows each source's total, last read and
 *   any problem, takes an amount to add by hand, and can go back to typing.
 */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "December 2026" for "2026-12". */
export const monthWords = (month: string): string => `${MONTHS[Number(month.slice(5, 7)) - 1] ?? ""} ${month.slice(0, 4)}`;

const money = (value: number): string => `$${Number.isInteger(value) ? value : value.toFixed(2)}`;

/** The one line saying what players see now. */
export const fundSentence = (panel: ServerFundPanelView): string => {
  const fund = panel.fund;
  if (!fund && panel.auto && panel.stored.goal > 0) return "Hidden: this month's donations have not been read yet.";
  if (!fund) return "Hidden: set a monthly cost to show the card on the News tab.";
  if (fund.donated >= fund.goal) {
    const extra = fund.donated - fund.goal;
    return `Players see: paid for (${money(fund.donated)} of ${money(fund.goal)})${extra >= 0.01 ? `, +${money(extra)} toward next month` : ""}.`;
  }
  return `Players see: ${money(fund.donated)} of ${money(fund.goal)} this month — ${money(fund.goal - fund.donated)} short.`;
};

const SOURCE_NAMES = { patreon: "Patreon", stripe: "Ko-fi (Stripe)" } as const;

/** What a source gave this month, or why there is no figure. */
export const sourceLine = (source: ServerFundSource, keepShare: number): string => {
  if (source.state === "off") return "Not set up on this server.";
  if (!source.total) return "Not read yet this month.";
  const { gross, payments } = source.total;
  const count = `${payments} payment${payments === 1 ? "" : "s"}, ${money(gross)} before fees`;
  return source.id === "patreon" ? `${count}. Estimate: ${Math.round(keepShare * 1000) / 10}% is kept.` : `${count}.`;
};

const SKIPPED_WHY: Record<ServerFundSkipped["why"], string> = {
  currency: "not in US dollars",
  partRefund: "partly refunded",
  refundPending: "refund under way",
  upgrade: "a change of tier",
  noRate: "no exchange rate",
  noCents: "",
};

/** "Includes EUR 13.50, about $14.44." */
export const convertedLine = ({ currency, cents, dollars }: ServerFundConverted): string =>
  `Includes ${currency} ${(cents / 100).toFixed(2)}, about $${dollars.toFixed(2)}.`;

/** "Not counted: 2 payments, EUR 8.00 (no exchange rate)." */
export const skippedLine = (skipped: ServerFundSkipped): string =>
  // Patreon does not say what an amount without cents means, so no amount is shown.
  skipped.why === "noCents"
    ? `Not counted: ${skipped.count} payment${skipped.count === 1 ? "" : "s"} in ${skipped.currency} (Patreon's amounts are unclear for a currency without cents).`
    : `Not counted: ${skipped.count} payment${skipped.count === 1 ? "" : "s"}, ${skipped.currency} ${(skipped.cents / 100).toFixed(2)} (${SKIPPED_WHY[skipped.why]}).`;

const time = (iso: string): string => new Date(iso).toLocaleString();

export interface ServerFundViewOptions {
  readonly say: (message: string) => void;
}

export class ServerFundView {
  readonly element = h("section", { class: "group fund-admin", attrs: { "aria-labelledby": "fund-admin-title" } });
  private panel: ServerFundPanelView | null = null;
  private loadError: string | null = null;
  private busy = false;

  constructor(private readonly options: ServerFundViewOptions) {
    this.render();
  }

  async refresh(): Promise<void> {
    try {
      this.panel = await fetchServerFundPanel();
      this.loadError = null;
    } catch (err) {
      this.loadError = err instanceof Error ? err.message : String(err);
    }
    this.render();
  }

  private async save(change: ServerFundChange): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.render();
    try {
      this.panel = await changeServerFund(change);
      this.options.say("Server fund saved");
    } catch (err) {
      this.options.say(err instanceof Error ? err.message : String(err));
    }
    this.busy = false;
    this.render();
  }

  private sourceRow(source: ServerFundSource, keepShare: number): HTMLElement {
    const { total, problem, problemAt, readAt } = source;
    return h(
      "li",
      { class: "fund-admin__source" },
      h(
        "div",
        { class: "fund-admin__source-head" },
        h("strong", {}, SOURCE_NAMES[source.id]),
        total && source.state !== "off" ? h("strong", {}, money(total.amount)) : null,
      ),
      h("p", { class: "hint" }, sourceLine(source, keepShare), readAt ? ` Last read ${time(readAt)}.` : null),
      ...(source.state === "off" ? [] : (total?.converted ?? [])).map((line) => h("p", { class: "hint" }, convertedLine(line))),
      ...(source.state === "off" ? [] : (total?.skipped ?? [])).map((line) => h("p", { class: "fund-admin__skipped" }, skippedLine(line))),
      problem
        ? h(
            "p",
            { class: "form-error", attrs: { role: "alert" } },
            problem,
            problemAt ? ` Last tried ${time(problemAt)}.` : null,
            total ? " The last good figure stays." : null,
          )
        : null,
    );
  }

  private render(): void {
    const title = h("h3", { attrs: { id: "fund-admin-title" } }, "Server fund");
    const panel = this.panel;
    if (!panel) {
      replace(this.element, title, this.loadError ? h("p", { class: "form-error" }, this.loadError) : h("div", { class: "skeleton" }));
      return;
    }
    const { auto, stored } = panel;
    const thisMonth = monthWords(panel.month);
    const donatedNow = stored.month === panel.month ? stored.donated : 0;
    const extraNow = stored.extraMonth === panel.month ? (stored.extra ?? 0) : 0;
    const field = (id: string, label: string, value: number, hint?: string) => {
      const input = h("input", {
        class: "field-input",
        attrs: {
          id,
          type: "number",
          min: "0",
          max: String(panel.max),
          step: "0.01",
          inputmode: "decimal",
          autocomplete: "off",
          ...(hint ? { "aria-describedby": `${id}-hint` } : {}),
        },
      });
      input.value = String(value);
      return {
        input,
        box: h(
          "div",
          { class: "field" },
          h("label", { attrs: { for: id } }, label),
          input,
          hint ? h("p", { class: "hint", attrs: { id: `${id}-hint` } }, hint) : null,
        ),
      };
    };
    const goal = field("fund-goal", "Monthly server cost (US$)", stored.goal);
    const donated = field("fund-donated", `Donations in ${thisMonth} (US$)`, donatedNow);
    const extra = field(
      "fund-extra",
      "Added by hand (US$)",
      extraNow,
      "For donations neither place sees, such as a PayPal tip. Starts again at $0 on the 1st.",
    );

    // Which way the donations are set. Chosen here, kept on Save.
    let mode: "auto" | "typed" = auto && stored.mode !== "typed" ? "auto" : "typed";
    const choice = (value: "auto" | "typed", words: string) =>
      h("button", { class: "seg", attrs: { type: "button" }, onClick: () => choose(value) }, words);
    const choices = { auto: choice("auto", "Automatic"), typed: choice("typed", "Typed by hand") };
    const choose = (value: "auto" | "typed"): void => {
      mode = value;
      for (const key of ["auto", "typed"] as const) choices[key].setAttribute("aria-pressed", String(key === value));
      extra.box.hidden = value !== "auto";
      donated.box.hidden = value !== "typed";
    };
    choose(mode);

    const error = h("p", { class: "form-error", attrs: { role: "alert", hidden: "" } });
    const save = h(
      "button",
      {
        class: "button primary",
        attrs: { type: "button" },
        onClick: () => {
          const g = Number(goal.input.value || 0);
          const d = Number((mode === "auto" ? extra : donated).input.value || 0);
          if (!Number.isFinite(g) || !Number.isFinite(d) || g < 0 || d < 0 || g > panel.max || d > panel.max) {
            error.textContent = `Type amounts from 0 to ${panel.max}.`;
            error.hidden = false;
            return;
          }
          error.hidden = true;
          if (!auto) void this.save({ goal: g, donated: d });
          else void this.save(mode === "auto" ? { goal: g, mode, extra: d } : { goal: g, mode, donated: d });
        },
      },
      "Save",
    );
    save.disabled = this.busy;
    const older =
      !auto && stored.month && stored.month !== panel.month && stored.donated > 0
        ? h("p", { class: "hint" }, `Last saved for ${monthWords(stored.month)}: ${money(stored.donated)}. A new month starts at $0.`)
        : null;
    replace(
      this.element,
      title,
      h("p", { class: "fund-admin__sentence", attrs: { role: "status" } }, fundSentence(panel)),
      h(
        "p",
        { class: "hint" },
        auto
          ? "Shown to every player on the Notice Board's News tab, with a button to the Support panel. The donations are read about once an hour, after fees, and start again on the 1st (Philippine time). The monthly cost stays."
          : "Shown to every player on the Notice Board's News tab, with a button to the Support panel. Donations count for this month only: on the 1st (Philippine time) the card starts again at $0 until you save the new month's number. The monthly cost stays.",
      ),
      older,
      auto
        ? h(
            "div",
            { class: "field" },
            h("span", { class: "fund-admin__label", attrs: { id: "fund-mode" } }, `Donations in ${thisMonth}`),
            h("div", { class: "segmented fund-admin__modes", attrs: { role: "group", "aria-labelledby": "fund-mode" } }, choices.auto, choices.typed),
          )
        : null,
      auto ? h("ul", { class: "fund-admin__sources" }, ...auto.sources.map((source) => this.sourceRow(source, auto.keepShare))) : null,
      h("div", { class: "fund-admin__fields" }, goal.box, extra.box, donated.box),
      error,
      h("div", { class: "actions" }, save),
      panel.updatedAt ? h("p", { class: "hint" }, `Last saved ${time(panel.updatedAt)}.`) : null,
    );
  }
}
