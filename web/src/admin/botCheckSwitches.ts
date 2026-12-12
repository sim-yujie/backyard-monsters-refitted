import { changeBotCheckSwitches, fetchBotCheckSwitches, type BotCheckSwitchPanel, type BotCheckSwitches } from "./botCheckApi";
import { h, replace } from "./dom";
import { dateTime } from "./format";
import { errorWords } from "./shiny";

/**
 * The bot checks' on/off switches (owner, 12 Dec 2026, decision 11), at the
 * top of the Suspicious play tab: one per check, each On or Off with a line
 * saying what it does. The mouse check's switch is the player-watch work's.
 * (server: `controllers/admin/botCheckSwitches.ts`)
 */

interface SwitchWords {
  readonly key: keyof BotCheckSwitches;
  readonly title: string;
  readonly what: string;
}

export const SWITCH_WORDS: readonly SwitchWords[] = [
  {
    key: "scriptFlagBlock",
    title: "Script-flag block",
    what: "A browser that says a script controls it cannot sign in. The player sees only a generic error.",
  },
  {
    key: "longDayChecks",
    title: "Long-day checks",
    what: "A picture check after 12 hours of play in a day (UTC), then every 2 more hours.",
  },
  {
    key: "turnstile",
    title: "Turnstile check (record only)",
    what: "An invisible Cloudflare check when the game loads and every 30 minutes. It only records pass, fail and missing per player for the report; it never blocks anyone. Off: no Cloudflare script loads.",
  },
];

export interface BotCheckSwitchOptions {
  readonly say: (message: string) => void;
}

export class BotCheckSwitchesView {
  readonly element = h("section", { class: "panel botcheck-switches", attrs: { "aria-labelledby": "botcheck-switches-title" } });
  private panel: BotCheckSwitchPanel | null = null;
  private loadError: string | null = null;
  private busy = false;

  constructor(private readonly options: BotCheckSwitchOptions) {
    this.render();
  }

  async refresh(): Promise<void> {
    try {
      this.panel = await fetchBotCheckSwitches();
      this.loadError = null;
    } catch (err) {
      this.loadError = `Could not load the switches: ${errorWords(err)}`;
    }
    this.render();
  }

  private async set(key: keyof BotCheckSwitches, on: boolean, title: string): Promise<void> {
    if (this.busy || !this.panel || this.panel.switches[key] === on) return;
    this.busy = true;
    this.render();
    try {
      this.panel = await changeBotCheckSwitches({ [key]: on });
      this.options.say(`${title} turned ${on ? "on" : "off"}.`);
    } catch (err) {
      this.options.say(`${title} not changed: ${errorWords(err)}`);
    }
    this.busy = false;
    this.render();
  }

  private render(): void {
    const title = h("h2", { class: "section-title", attrs: { id: "botcheck-switches-title" } }, "Bot checks");
    const panel = this.panel;
    if (!panel) {
      replace(this.element, title, this.loadError ? h("p", { class: "form-error" }, this.loadError) : h("div", { class: "skeleton" }));
      return;
    }
    replace(
      this.element,
      title,
      h(
        "ul",
        { class: "botcheck-switch-list" },
        ...SWITCH_WORDS.map(({ key, title: name, what }) => {
          const on = panel.switches[key];
          const id = `botcheck-${key}`;
          return h(
            "li",
            { class: "botcheck-switch", attrs: { "data-switch": key } },
            h(
              "div",
              { class: "botcheck-switch-text" },
              h("strong", { attrs: { id } }, name),
              h("p", { class: "hint" }, what),
              key === "scriptFlagBlock" && !panel.liveServer
                ? h("p", { class: "hint" }, "This server is not the live game, so the block never acts here (tests keep working).")
                : null,
              key === "turnstile" && panel.turnstileConfigured === false
                ? h("p", { class: "hint" }, "Not configured: this server has no TURNSTILE_INVISIBLE_SECRET_KEY, so every result counts as \"not configured\".")
                : null,
            ),
            h(
              "div",
              { class: "segmented", attrs: { role: "group", "aria-labelledby": id } },
              ...[true, false].map((value) =>
                h(
                  "button",
                  {
                    class: "seg",
                    attrs: {
                      type: "button",
                      "aria-pressed": String(on === value),
                      "data-value": value ? "on" : "off",
                      ...(this.busy ? { disabled: "" } : {}),
                    },
                    onClick: () => void this.set(key, value, name),
                  },
                  value ? "On" : "Off",
                ),
              ),
            ),
          );
        }),
      ),
      panel.updatedAt ? h("p", { class: "hint" }, `Last changed ${dateTime(panel.updatedAt)}.`) : null,
    );
  }
}
