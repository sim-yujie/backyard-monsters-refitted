import { changeServerFund, fetchServerFundPanel, type ServerFundPanelView } from "./api";
import { h, replace } from "./dom";

/**
 * The server fund (owner, 15 Dec 2026), a tab of Announcements: the two
 * numbers the game's Notice Board shows on its News tab ("$18 of $30 this
 * month — $12 short"). No Patreon or Ko-fi link: the owner types them.
 *
 * - Monthly server cost: carries over from month to month; 0 hides the card.
 * - Donations this month: saved for this month (Philippine time). On the 1st
 *   the game shows $0 until a new number is saved here.
 */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "December 2026" for "2026-12". */
export const monthWords = (month: string): string => `${MONTHS[Number(month.slice(5, 7)) - 1] ?? ""} ${month.slice(0, 4)}`;

const money = (value: number): string => `$${Number.isInteger(value) ? value : value.toFixed(2)}`;

/** The one line saying what players see now. */
export const fundSentence = (panel: ServerFundPanelView): string => {
  const fund = panel.fund;
  if (!fund) return "Hidden: set a monthly cost to show the card on the News tab.";
  if (fund.donated >= fund.goal) {
    const extra = fund.donated - fund.goal;
    return `Players see: paid for (${money(fund.donated)} of ${money(fund.goal)})${extra >= 0.01 ? `, +${money(extra)} toward next month` : ""}.`;
  }
  return `Players see: ${money(fund.donated)} of ${money(fund.goal)} this month — ${money(fund.goal - fund.donated)} short.`;
};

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

  private async save(goal: number, donated: number): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.render();
    try {
      this.panel = await changeServerFund({ goal, donated });
      this.options.say("Server fund saved");
    } catch (err) {
      this.options.say(err instanceof Error ? err.message : String(err));
    }
    this.busy = false;
    this.render();
  }

  private render(): void {
    const title = h("h3", { attrs: { id: "fund-admin-title" } }, "Server fund");
    const panel = this.panel;
    if (!panel) {
      replace(this.element, title, this.loadError ? h("p", { class: "form-error" }, this.loadError) : h("div", { class: "skeleton" }));
      return;
    }
    const thisMonth = monthWords(panel.month);
    const donatedNow = panel.stored.month === panel.month ? panel.stored.donated : 0;
    const field = (id: string, label: string, value: number) => {
      const input = h("input", {
        class: "field-input",
        attrs: { id, type: "number", min: "0", max: String(panel.max), step: "0.01", inputmode: "decimal", autocomplete: "off" },
      });
      input.value = String(value);
      return { input, box: h("div", { class: "field" }, h("label", { attrs: { for: id } }, label), input) };
    };
    const goal = field("fund-goal", "Monthly server cost (US$)", panel.stored.goal);
    const donated = field("fund-donated", `Donations in ${thisMonth} (US$)`, donatedNow);
    const error = h("p", { class: "form-error", attrs: { role: "alert", hidden: "" } });
    const save = h(
      "button",
      {
        class: "button primary",
        attrs: { type: "button" },
        onClick: () => {
          const g = Number(goal.input.value || 0);
          const d = Number(donated.input.value || 0);
          if (!Number.isFinite(g) || !Number.isFinite(d) || g < 0 || d < 0 || g > panel.max || d > panel.max) {
            error.textContent = `Type amounts from 0 to ${panel.max}.`;
            error.hidden = false;
            return;
          }
          error.hidden = true;
          void this.save(g, d);
        },
      },
      "Save",
    );
    save.disabled = this.busy;
    const older =
      panel.stored.month && panel.stored.month !== panel.month && panel.stored.donated > 0
        ? h("p", { class: "hint" }, `Last saved for ${monthWords(panel.stored.month)}: ${money(panel.stored.donated)}. A new month starts at $0.`)
        : null;
    replace(
      this.element,
      title,
      h("p", { class: "fund-admin__sentence", attrs: { role: "status" } }, fundSentence(panel)),
      h(
        "p",
        { class: "hint" },
        "Shown to every player on the Notice Board's News tab, with a button to the Support panel. Donations count for this month only: on the 1st (Philippine time) the card starts again at $0 until you save the new month's number. The monthly cost stays.",
      ),
      older,
      h("div", { class: "fund-admin__fields" }, goal.box, donated.box),
      error,
      h("div", { class: "actions" }, save),
      panel.updatedAt ? h("p", { class: "hint" }, `Last saved ${new Date(panel.updatedAt).toLocaleString()}.`) : null,
    );
  }
}
