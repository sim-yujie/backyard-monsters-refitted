import { adminGet, adminPost, type Envelope } from "./api";
import { h, replace } from "./dom";
import { ago, dateTime } from "./format";
import { errorWords } from "./shiny";

/**
 * The global chat's Telegram bridge on the Chat page (owner, 12 Dec 2026):
 * an On/Off switch like the bot checks' (`botCheckSwitches.ts`) and a line
 * saying how it is doing.
 *
 *   GET  /api/:apiVersion/admin/telegrambridge
 *   POST /api/:apiVersion/admin/telegrambridge   { on }
 *
 * (server: `controllers/admin/telegramBridge.ts`).
 */

const ADMIN = "/api/:apiVersion/admin";

export interface TelegramBridgePanel {
  on: boolean;
  updatedAt: string | null;
  updatedBy: number | null;
  /** This server has the bridge's Telegram settings. */
  configured: boolean;
  /** Why it is not configured. */
  off: string | null;
  /** This server runs the bridge now. */
  running: boolean;
  lastPollOkAt: string | null;
  lastSentAt: string | null;
  lastError: { at: string | null; reason: string } | null;
  linesForwarded: number;
  repliesPosted: number;
}

export const fetchTelegramBridge = (): Promise<Envelope<TelegramBridgePanel>> => adminGet(`${ADMIN}/telegrambridge`);

export const changeTelegramBridge = (on: boolean): Promise<Envelope<TelegramBridgePanel>> =>
  adminPost(`${ADMIN}/telegrambridge`, { on });

/** One line on how the bridge is doing, in plain words. */
export const bridgeState = (panel: TelegramBridgePanel, now: number = Date.now()): string => {
  if (!panel.configured) return `Not set up on this server: ${panel.off ?? "its Telegram settings are missing"}.`;
  if (!panel.on) return "Switched off: no chat lines go to Telegram and your Telegram messages are not posted.";
  if (!panel.running) return "Set up, but another server is running it (or it is starting).";
  const heard = panel.lastPollOkAt ? `Telegram last answered ${ago(panel.lastPollOkAt, now)}` : "Waiting for Telegram's first answer";
  return `${heard}. Since the server started: ${panel.linesForwarded} chat line${panel.linesForwarded === 1 ? "" : "s"} sent, ${panel.repliesPosted} repl${panel.repliesPosted === 1 ? "y" : "ies"} posted.`;
};

export interface TelegramBridgeOptions {
  readonly say: (message: string) => void;
  readonly calls?: { fetch: typeof fetchTelegramBridge; change: typeof changeTelegramBridge };
}

export class TelegramBridgeView {
  readonly element = h("section", { class: "panel botcheck-switches telegram-bridge", attrs: { "aria-labelledby": "telegram-bridge-title" } });
  private panel: TelegramBridgePanel | null = null;
  private loadError: string | null = null;
  private busy = false;
  private readonly calls: { fetch: typeof fetchTelegramBridge; change: typeof changeTelegramBridge };

  constructor(private readonly options: TelegramBridgeOptions) {
    this.calls = options.calls ?? { fetch: fetchTelegramBridge, change: changeTelegramBridge };
    this.render();
  }

  async refresh(): Promise<void> {
    try {
      this.panel = await this.calls.fetch();
      this.loadError = null;
    } catch (err) {
      this.loadError = `Could not load the Telegram bridge: ${errorWords(err)}`;
    }
    this.render();
  }

  private async set(on: boolean): Promise<void> {
    if (this.busy || !this.panel || this.panel.on === on) return;
    this.busy = true;
    this.render();
    try {
      this.panel = await this.calls.change(on);
      this.options.say(`Telegram bridge turned ${on ? "on" : "off"}.`);
    } catch (err) {
      this.options.say(`Telegram bridge not changed: ${errorWords(err)}`);
    }
    this.busy = false;
    this.render();
  }

  private render(): void {
    const title = h("h2", { class: "section-title", attrs: { id: "telegram-bridge-title" } }, "Telegram bridge");
    const panel = this.panel;
    if (!panel) {
      replace(this.element, title, this.loadError ? h("p", { class: "form-error" }, this.loadError) : h("div", { class: "skeleton" }));
      return;
    }
    const problem = panel.on && panel.configured && panel.lastError ? panel.lastError : null;
    replace(
      this.element,
      title,
      h(
        "ul",
        { class: "botcheck-switch-list" },
        h(
          "li",
          { class: "botcheck-switch", attrs: { "data-switch": "telegramBridge" } },
          h(
            "div",
            { class: "botcheck-switch-text" },
            h("strong", { attrs: { id: "telegram-bridge-switch" } }, "Global chat on Telegram"),
            h(
              "p",
              { class: "hint" },
              "Every global chat line goes to your Telegram bot. What you send the bot is posted in global chat as your GM account.",
            ),
            h("p", { class: "hint", attrs: { "data-state": "" } }, bridgeState(panel)),
            problem
              ? h("p", { class: "form-error" }, `Last problem ${problem.at ? ago(problem.at) : ""}: ${problem.reason}`)
              : null,
          ),
          h(
            "div",
            { class: "segmented", attrs: { role: "group", "aria-labelledby": "telegram-bridge-switch" } },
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
