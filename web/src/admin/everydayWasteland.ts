import { adminGet, adminPost, type Envelope } from "./api";
import { h, replace } from "./dom";
import { dateTime } from "./format";
import { errorWords } from "./shiny";

/**
 * The everyday Frozen Wasteland's On/Off switch, last on the Events page
 * (owner, 27 Dec 2026; `docs/design/everyday-wasteland.md`). Off until the
 * owner turns it on. While a Frostmaw event runs, the event goes first
 * whatever this says.
 *
 *   GET  /api/:apiVersion/admin/everydaywasteland
 *   POST /api/:apiVersion/admin/everydaywasteland   { on }
 *
 * (server: `controllers/admin/everydayWasteland.ts`).
 */

const PATH = "/api/:apiVersion/admin/everydaywasteland";

export interface EverydayPanel {
  on: boolean;
  updatedAt: string | null;
  updatedBy: number | null;
}

export const everydayCalls = {
  fetch: (): Promise<Envelope<EverydayPanel>> => adminGet(PATH),
  change: (on: boolean): Promise<Envelope<EverydayPanel>> => adminPost(PATH, { on }),
};

export interface EverydayWastelandOptions {
  readonly say: (message: string) => void;
  readonly calls?: typeof everydayCalls;
}

export class EverydayWastelandView {
  readonly element = h("section", { class: "panel botcheck-switches", attrs: { "aria-labelledby": "everyday-wasteland-title" } });
  private panel: EverydayPanel | null = null;
  private loadError: string | null = null;
  private busy = false;
  private readonly calls: typeof everydayCalls;

  constructor(private readonly options: EverydayWastelandOptions) {
    this.calls = options.calls ?? everydayCalls;
    this.render();
  }

  async refresh(): Promise<void> {
    try {
      this.panel = await this.calls.fetch();
      this.loadError = null;
    } catch (err) {
      this.loadError = `Could not load the everyday Frozen Wasteland's switch: ${errorWords(err)}`;
    }
    this.render();
  }

  private async set(on: boolean): Promise<void> {
    if (this.busy || !this.panel || this.panel.on === on) return;
    this.busy = true;
    this.render();
    try {
      this.panel = await this.calls.change(on);
      this.options.say(`Everyday Frozen Wasteland turned ${on ? "on" : "off"}. The game follows within a minute.`);
    } catch (err) {
      this.options.say(`Everyday Frozen Wasteland not changed: ${errorWords(err)}`);
    }
    this.busy = false;
    this.render();
  }

  private render(): void {
    const title = h("h2", { class: "section-title", attrs: { id: "everyday-wasteland-title" } }, "Everyday Frozen Wasteland");
    const panel = this.panel;
    if (!panel) {
      replace(this.element, title, this.loadError ? h("p", { class: "form-error" }, this.loadError) : h("div", { class: "skeleton" }));
      return;
    }
    const state = panel.on
      ? "On. Each player at Town Hall 7 or more who has not cleared the Ice Throne starts on their next visit."
      : "Off. Nothing of it shows or starts. Players' progress is kept.";
    replace(
      this.element,
      title,
      h(
        "ul",
        { class: "botcheck-switch-list" },
        h(
          "li",
          { class: "botcheck-switch", attrs: { "data-switch": "everydayWasteland" } },
          h(
            "div",
            { class: "botcheck-switch-text" },
            h("strong", { attrs: { id: "everyday-wasteland-switch" } }, "Open at Town Hall 7, solo"),
            h("p", { class: "hint", attrs: { "data-state": "" } }, state),
          ),
          h(
            "div",
            { class: "segmented", attrs: { role: "group", "aria-labelledby": "everyday-wasteland-switch" } },
            ...[true, false].map((value) =>
              h(
                "button",
                {
                  class: "seg",
                  attrs: {
                    type: "button",
                    "aria-pressed": String(panel.on === value),
                    "data-value": value ? "on" : "off",
                    ...(this.busy ? { disabled: "" } : {}),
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
