import { adminGet, adminPost, type Envelope } from "./api";
import { h, replace } from "./dom";
import { ago, count, dateTime } from "./format";
import { errorWords } from "./shiny";

/**
 * "Connect Discord" (owner, 27 Dec 2026) at the foot of the Discord bot page:
 * an On/Off switch, whether its keys are there, how many players connected
 * and what it paid, and the last set-up problem.
 *
 *   GET  /api/:apiVersion/admin/discordlink
 *   POST /api/:apiVersion/admin/discordlink   { on }
 *   POST /api/:apiVersion/admin/discordlink/post   { channel }   (only on /desk)
 *
 * (server: `controllers/admin/discordLink.ts`; the owner's steps:
 * docs/discord-link-setup.md).
 */

const ADDRESS = "/api/:apiVersion/admin/discordlink";

export interface DiscordLinkPanel {
  on: boolean;
  updatedAt: string | null;
  /** Which setting is missing on the game server; null when all are there. */
  notSetUp: string | null;
  redirectUrl: string | null;
  linked: number;
  paid: number;
  shiny: number;
  /** The Shiny one player gets. */
  each: number;
  problem: { at: string; words: string } | null;
  /** Connecting with a code: the channel with the bot's post (null: not put up, and no player sees it), and the address Discord sends the codes to. */
  code: { channel: string | null; link: string | null; address: string | null };
}

export interface DiscordLinkCalls {
  fetch(): Promise<Envelope<{ link: DiscordLinkPanel }>>;
  change(on: boolean): Promise<Envelope<{ link: DiscordLinkPanel }>>;
}

/** Puts up our bot's post for codes in this channel, or brings the one there up to date. Refused with the words for what to do. */
export const putUpPost = (channel: string): Promise<Envelope<{ link: DiscordLinkPanel }>> => adminPost(`${ADDRESS}/post`, { channel });

export const linkCalls: DiscordLinkCalls = { fetch: () => adminGet(ADDRESS), change: (on) => adminPost(ADDRESS, { on }) };

/** How it is, in one line. */
export const linkState = (panel: DiscordLinkPanel): string => {
  if (panel.notSetUp !== null) return `Not set up: ${panel.notSetUp}. Players see no button. The steps are in docs/discord-link-setup.md.`;
  const sofar = `${count(panel.linked)} connected now. ${count(panel.shiny)} Shiny given to ${count(panel.paid)} player${panel.paid === 1 ? "" : "s"}.`;
  return panel.on ? `On. ${sofar}` : `Off: players see only the plain invite. ${sofar}`;
};

export class DiscordLinkView {
  readonly element = h("section", { class: "panel botcheck-switches", attrs: { "aria-labelledby": "discord-link-title" } });
  private panel: DiscordLinkPanel | null = null;
  private loadError: string | null = null;
  private busy = false;

  constructor(private readonly options: { readonly say: (message: string) => void; readonly calls?: DiscordLinkCalls }) {
    this.render();
  }

  private get calls(): DiscordLinkCalls {
    return this.options.calls ?? linkCalls;
  }

  async refresh(): Promise<void> {
    if (this.busy) return;
    try {
      this.panel = (await this.calls.fetch()).link;
      this.loadError = null;
    } catch (err) {
      this.loadError = `Could not load Connect Discord: ${errorWords(err)}`;
    }
    this.render();
  }

  private async set(on: boolean): Promise<void> {
    if (this.busy || !this.panel || this.panel.on === on) return;
    this.busy = true;
    this.render();
    try {
      this.panel = (await this.calls.change(on)).link;
      this.options.say(`Connect Discord turned ${on ? "on" : "off"}.`);
    } catch (err) {
      this.options.say(`Connect Discord not changed: ${errorWords(err)}`);
    }
    this.busy = false;
    this.render();
  }

  private render(): void {
    const title = h("h2", { class: "section-title", attrs: { id: "discord-link-title" } }, "Connect Discord");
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
        h(
          "li",
          { class: "botcheck-switch", attrs: { "data-switch": "discordLink" } },
          h(
            "div",
            { class: "botcheck-switch-text" },
            h("strong", { attrs: { id: "discord-link-switch" } }, "Button in the game"),
            h("p", { class: "hint" }, `Players connect their Discord account, join the Discord server and collect ${panel.each} Shiny once in Goals.`),
            h("p", { class: "hint", attrs: { "data-state": "" } }, linkState(panel)),
            panel.redirectUrl ? h("p", { class: "hint" }, "Return address for Discord: ", h("code", {}, panel.redirectUrl)) : null,
            panel.problem ? h("p", { class: "form-error" }, `Last problem ${ago(panel.problem.at)}: ${panel.problem.words}`) : null,
          ),
          h(
            "div",
            { class: "segmented", attrs: { role: "group", "aria-labelledby": "discord-link-switch" } },
            ...[false, true].map((value) =>
              h(
                "button",
                {
                  class: "seg",
                  attrs: { type: "button", "aria-pressed": String(panel.on === value), "data-value": value ? "on" : "off", ...(this.busy ? { disabled: "" } : {}) },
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
