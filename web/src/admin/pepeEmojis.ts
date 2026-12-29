import { adminGet, adminPost, type Envelope } from "./api";
import { h, replace } from "./dom";
import { dateTime } from "./format";
import { errorWords } from "./shiny";

/**
 * The Pepe emojis' On/Off switch on the Chat page (owner, beta 13). Off, their
 * tab is gone from the game's picker and a code already in a line shows as its
 * plain text. With no pictures in the game yet there is nothing to turn on.
 *
 *   GET  /api/:apiVersion/admin/pepeemojis
 *   POST /api/:apiVersion/admin/pepeemojis   { on }
 *
 * (server: `controllers/admin/pepeEmojis.ts`).
 */

const PATH = "/api/:apiVersion/admin/pepeemojis";

export interface PepePanel {
  on: boolean;
  /** How many the game has. */
  count: number;
  updatedAt: string | null;
  updatedBy: number | null;
}

export const pepeCalls = {
  fetch: (): Promise<Envelope<PepePanel>> => adminGet(PATH),
  change: (on: boolean): Promise<Envelope<PepePanel>> => adminPost(PATH, { on }),
};

export interface PepeEmojisOptions {
  readonly say: (message: string) => void;
  readonly calls?: typeof pepeCalls;
}

export class PepeEmojisView {
  readonly element = h("section", { class: "panel botcheck-switches", attrs: { "aria-labelledby": "pepe-emojis-title" } });
  private panel: PepePanel | null = null;
  private loadError: string | null = null;
  private busy = false;
  private readonly calls: typeof pepeCalls;

  constructor(private readonly options: PepeEmojisOptions) {
    this.calls = options.calls ?? pepeCalls;
    this.render();
  }

  async refresh(): Promise<void> {
    try {
      this.panel = await this.calls.fetch();
      this.loadError = null;
    } catch (err) {
      this.loadError = `Could not load the Pepe emojis' switch: ${errorWords(err)}`;
    }
    this.render();
  }

  private async set(on: boolean): Promise<void> {
    if (this.busy || !this.panel || this.panel.on === on) return;
    this.busy = true;
    this.render();
    try {
      this.panel = await this.calls.change(on);
      this.options.say(`Pepe emojis turned ${on ? "on" : "off"}. Games follow within a few minutes.`);
    } catch (err) {
      this.options.say(`Pepe emojis not changed: ${errorWords(err)}`);
    }
    this.busy = false;
    this.render();
  }

  private render(): void {
    const title = h("h2", { class: "section-title", attrs: { id: "pepe-emojis-title" } }, "Pepe emojis");
    const panel = this.panel;
    if (!panel) {
      replace(this.element, title, this.loadError ? h("p", { class: "form-error" }, this.loadError) : h("div", { class: "skeleton" }));
      return;
    }
    const state =
      panel.count === 0
        ? "No Pepe pictures are in the game yet, so there is nothing to switch on."
        : `${panel.count} pictures. Off: their tab is gone and their codes show as plain text.`;
    replace(
      this.element,
      title,
      h(
        "ul",
        { class: "botcheck-switch-list" },
        h(
          "li",
          { class: "botcheck-switch", attrs: { "data-switch": "pepeEmojis" } },
          h(
            "div",
            { class: "botcheck-switch-text" },
            h("strong", { attrs: { id: "pepe-emojis-switch" } }, "Pepe in chat and messages"),
            h("p", { class: "hint", attrs: { "data-state": "" } }, state),
          ),
          h(
            "div",
            { class: "segmented", attrs: { role: "group", "aria-labelledby": "pepe-emojis-switch" } },
            ...[true, false].map((value) =>
              h(
                "button",
                {
                  class: "seg",
                  attrs: {
                    type: "button",
                    "aria-pressed": String(panel.on === value),
                    "data-value": value ? "on" : "off",
                    ...(this.busy || (value && panel.count === 0) ? { disabled: "" } : {}),
                  },
                  onClick: () => void this.set(value),
                },
                value ? "On" : "Off",
              ),
            ),
          ),
        ),
      ),
      panel.updatedAt ? h("p", { class: "hint" }, `Last changed ${dateTime(panel.updatedAt)}.`) : null,
    );
  }
}
