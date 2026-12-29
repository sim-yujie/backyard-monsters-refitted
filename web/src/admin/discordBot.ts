import "./discordBot.css";
import { adminGet, adminPost, type Envelope } from "./api";
import { discordLink, KIND_WORDS, type OtherKind } from "./discordWords";
import { h, replace } from "./dom";
import { ago, count, dateTime, plural } from "./format";
import { figure } from "./sections";
import { errorWords } from "./shiny";

/**
 * The Discord bot's page (owner, 26 Dec 2026), a tab of Player support: the
 * off switch, whether it is connected, what it costs, and the Discord tickets
 * that are no bug reports. Bugs from tickets are in Bug reports; suggestions
 * have their own page (`suggestions.ts`).
 *
 * Server: `controllers/admin/discordBot.ts`, docs/design/discord-bot.md.
 */

export { discordLink, KIND_WORDS, type OtherKind };

const ADDRESS = "/api/:apiVersion/admin/discordbot";

export interface DiscordBotPanel {
  on: boolean;
  /** Why it cannot run on the game server; null when its settings are there. */
  notSetUp: string | null;
  live: {
    state: "connecting" | "connected" | "down" | "refused";
    reason: string | null;
    problems: string[];
    lastEventAt: string | null;
    lastReadAt: string | null;
    listing: boolean;
    halt: "limit" | "setup" | "busy" | "discord" | null;
  } | null;
  waiting: { suggestions: number; tickets: number };
  spent: {
    /** Tickets and suggestions. */
    bot: number;
    all: number;
    limit: number;
    /** Reports and suggestions together, and the most they may use. */
    others: number;
    othersLimit: number;
    /** `share`: suggestions wait and tickets are still read; `limit`: neither is read. */
    usedUp: "share" | "limit" | null;
  };
}

/** A ticket that blocks a release while it is open; null when it is not critical. */
export type CriticalMark = "open" | "solved" | null;


export interface OtherTicket {
  channelId: string;
  url: string;
  kind: OtherKind | null;
  title: string;
  summary: string;
  sure: boolean;
  failed: boolean;
  openedAt: string;
  changedAt: string | null;
  closedAt: string | null;
  critical: CriticalMark;
  finding: string;
}

export interface TicketPage {
  tickets: OtherTicket[];
  more: boolean;
}

export interface DiscordBotCalls {
  panel(): Promise<Envelope<{ bot: DiscordBotPanel }>>;
  change(on: boolean): Promise<Envelope<{ bot: DiscordBotPanel }>>;
  tickets(offset: number): Promise<Envelope<TicketPage>>;
}

export const fetchDiscordBot = (): Promise<Envelope<{ bot: DiscordBotPanel }>> => adminGet(ADDRESS);

const realCalls: DiscordBotCalls = {
  panel: fetchDiscordBot,
  change: (on) => adminPost(ADDRESS, { on }),
  tickets: (offset) => adminGet(`${ADDRESS}/tickets`, { offset }),
};



export const criticalChip = (critical: CriticalMark): HTMLElement | null =>
  critical === "open"
    ? h("span", { class: "chip chip-bad", attrs: { title: "Blocks the next release until it is solved" } }, "Critical")
    : critical === "solved"
      ? h("span", { class: "chip chip-quiet" }, "Critical, solved")
      : null;

/** What was found out about a ticket and the proposed fix: plain text, never markup. */
export const findingBlock = (finding: string): HTMLElement | null =>
  finding ? h("div", { class: "discord-finding" }, h("strong", {}, "Finding"), h("p", {}, finding)) : null;

const dollars = (value: number): string => `$${value.toFixed(2)}`;

/** How the bot is, in one title and one sentence. `level` colours the switch. */
export const botWords = (bot: DiscordBotPanel): { level: "off" | "on" | "paused"; title: string; means: string } => {
  if (bot.notSetUp !== null) {
    return {
      level: "off",
      title: "The Discord bot is not set up",
      means: `It cannot run yet: ${bot.notSetUp}. The steps are in docs/discord-bot-setup.md.`,
    };
  }
  if (!bot.on) return { level: "off", title: "The Discord bot is off", means: "It reads nothing. What it found before stays here." };
  const live = bot.live;
  if (!live) return { level: "paused", title: "The Discord bot is starting", means: "No game server is connected to Discord yet. This takes a few seconds." };
  if (live.state === "refused") {
    return { level: "paused", title: "The Discord bot has stopped", means: `${live.reason ?? "Discord refused it."} Then switch it off and on again.` };
  }
  if (bot.spent.usedUp === "limit") {
    return {
      level: "paused",
      title: "The Discord bot is waiting for next month",
      means: `This month's $${bot.spent.limit} for Claude is used up. New suggestions and tickets are kept and read when the month starts.`,
    };
  }
  if (live.halt === "setup") {
    return { level: "paused", title: "Claude refuses the bot", means: "Check the key and the credit in the Claude Console. What comes in waits; it tries again every hour." };
  }
  if (live.state === "down") return { level: "paused", title: "The Discord bot is connecting again", means: `${live.reason ?? "The line dropped."} Nothing is lost: it catches up by itself.` };
  if (live.halt) return { level: "paused", title: "The Discord bot is waiting", means: `${live.halt === "discord" ? "Discord" : "Claude"} does not answer right now. It tries again by itself.` };
  if (bot.spent.usedUp === "share") {
    return {
      level: "paused",
      title: "The Discord bot reads only tickets until next month",
      means: `This month's $${bot.spent.othersLimit} for reports and suggestions is used up. Tickets are still read. New suggestions are kept and read when the month starts.`,
    };
  }
  return {
    level: "on",
    title: "The Discord bot is on",
    means: "It reads suggestions and tickets as they come. It never writes to players; you answer on Discord.",
  };
};

export interface DiscordBotOptions {
  readonly say: (message: string) => void;
  readonly calls?: DiscordBotCalls;
  readonly now?: () => number;
  /** The switch moved: other pages that show it read again. */
  readonly onSwitch?: () => void;
}

export class DiscordBotView {
  readonly element = h("div", { class: "service discord" });
  private bot: DiscordBotPanel | null = null;
  private tickets: OtherTicket[] = [];
  private moreTickets = false;
  private loadError: string | null = null;
  private busy = false;
  private readonly calls: DiscordBotCalls;
  private readonly now: () => number;

  constructor(private readonly options: DiscordBotOptions) {
    this.calls = options.calls ?? realCalls;
    this.now = options.now ?? (() => Date.now());
    this.render();
  }

  async refresh(): Promise<void> {
    if (this.busy) return;
    try {
      const [panel, page] = await Promise.all([this.calls.panel(), this.calls.tickets(0)]);
      this.bot = panel.bot;
      this.tickets = page.tickets;
      this.moreTickets = page.more;
      this.loadError = null;
    } catch (err) {
      this.loadError = `Could not load the Discord bot: ${errorWords(err)}`;
    }
    this.render();
  }

  private async set(on: boolean): Promise<void> {
    if (this.busy || !this.bot || this.bot.on === on) return;
    this.busy = true;
    this.render();
    try {
      this.bot = (await this.calls.change(on)).bot;
      this.options.say(on ? "Discord bot is on" : "Discord bot is off");
      this.options.onSwitch?.();
    } catch (err) {
      this.options.say(`Not changed: ${errorWords(err)}`);
    }
    this.busy = false;
    this.render();
  }

  private async older(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const page = await this.calls.tickets(this.tickets.length);
      const known = new Set(this.tickets.map((ticket) => ticket.channelId));
      this.tickets = [...this.tickets, ...page.tickets.filter((ticket) => !known.has(ticket.channelId))];
      this.moreTickets = page.more;
    } catch (err) {
      this.options.say(`Could not load more: ${errorWords(err)}`);
    }
    this.busy = false;
    this.render();
  }

  private render(): void {
    const error = this.loadError ? h("p", { class: "form-error", attrs: { role: "alert" } }, this.loadError) : null;
    if (!this.bot) {
      replace(this.element, error ?? h("div", { class: "skeleton" }));
      return;
    }
    replace(this.element, error, this.switchPanel(this.bot), this.bot.notSetUp === null ? this.status(this.bot) : null, this.ticketPanel(this.bot));
  }

  private switchPanel(bot: DiscordBotPanel): HTMLElement {
    const { level, title, means } = botWords(bot);
    const problems = bot.on ? (bot.live?.problems ?? []) : [];
    return h(
      "section",
      { class: `panel service-switch is-${level}`, attrs: { "aria-labelledby": "discord-switch-title" } },
      h("h2", { class: "section-title", attrs: { id: "discord-switch-title" } }, title),
      h(
        "div",
        { class: "segmented", attrs: { role: "group", "aria-label": "Discord bot" } },
        ...([false, true] as const).map((on) =>
          h(
            "button",
            {
              class: "seg",
              attrs: { type: "button", "aria-pressed": String(bot.on === on), "data-on": String(on), ...(this.busy ? { disabled: "" } : {}) },
              onClick: () => void this.set(on),
            },
            on ? "On" : "Off",
          ),
        ),
      ),
      h("p", { class: "service-means", attrs: { role: "status" } }, means),
      problems.length ? h("ul", { class: "service-troubles" }, ...problems.map((words) => h("li", {}, words))) : null,
    );
  }

  private status(bot: DiscordBotPanel): HTMLElement {
    const share = Math.min(100, (bot.spent.all / bot.spent.limit) * 100);
    const fill = h("span", { class: `meter-fill meter-${share >= 100 || bot.spent.usedUp === "limit" ? "bad" : share >= 80 ? "warn" : "ok"}` });
    fill.style.width = `${share}%`;
    const other = bot.spent.all - bot.spent.bot;
    const waiting = [
      bot.waiting.tickets ? plural(bot.waiting.tickets, "ticket") : null,
      bot.waiting.suggestions ? plural(bot.waiting.suggestions, "suggestion") : null,
    ].filter(Boolean);
    const line = bot.on ? bot.live : null;
    return h(
      "section",
      { class: "panel", attrs: { "aria-labelledby": "discord-status-title" } },
      h("h2", { class: "section-title", attrs: { id: "discord-status-title" } }, "How it is doing"),
      h(
        "div",
        { class: "figures" },
        figure(
          "Claude this month",
          `${dollars(bot.spent.all)} of $${bot.spent.limit}`,
          h(
            "span",
            {},
            h("span", { class: "meter", attrs: { "aria-hidden": "true" } }, fill),
            other >= 0.005 ? `${dollars(bot.spent.bot)} this bot, ${dollars(other)} service account` : "All of it by this bot",
            `. Reports and suggestions ${dollars(bot.spent.others)} of $${bot.spent.othersLimit}`,
          ),
        ),
        figure(
          "Discord",
          !line ? "Not connected" : { connected: "Connected", connecting: "Connecting", down: "Connecting again", refused: "Refused" }[line.state],
          line?.lastEventAt ? `Last activity ${ago(line.lastEventAt, this.now())}` : undefined,
        ),
        figure("Still to read", waiting.length ? waiting.join(", ") : "Nothing", line?.listing ? "Going through the whole list now" : undefined),
        figure("Last read", line?.lastReadAt ? ago(line.lastReadAt, this.now()) : "Not since it started"),
      ),
    );
  }

  private ticketPanel(bot: DiscordBotPanel): HTMLElement {
    const open = this.tickets.filter((ticket) => ticket.closedAt === null).length;
    return h(
      "section",
      { class: "panel", attrs: { "aria-labelledby": "discord-tickets-title" } },
      h(
        "h2",
        { class: "section-title", attrs: { id: "discord-tickets-title" } },
        "Other tickets",
        open ? h("span", { class: "badge blue" }, `${count(open)}${this.moreTickets ? "+" : ""} open`) : null,
      ),
      h("p", { class: "hint" }, "Discord tickets that are not bugs. Bugs are in ", h("a", { attrs: { href: "#bugs" } }, "Bug reports"), "."),
      this.tickets.length
        ? h("ul", { class: "discord-tickets" }, ...this.tickets.map((ticket) => this.ticket(ticket)))
        : h("p", { class: "note" }, bot.on ? "No other tickets." : "Nothing here yet."),
      this.moreTickets
        ? h("button", { class: "button quiet", attrs: { type: "button", "data-more": "" }, onClick: () => void this.older() }, "Show older")
        : null,
    );
  }

  private ticket(ticket: OtherTicket): HTMLElement {
    const at = ticket.changedAt ?? ticket.openedAt;
    return h(
      "li",
      { class: ticket.closedAt ? "is-closed" : "", attrs: { "data-ticket": ticket.channelId } },
      h(
        "div",
        { class: "discord-ticket-head" },
        criticalChip(ticket.critical),
        h("span", { class: "chip discord-kind" }, ticket.kind ? KIND_WORDS[ticket.kind] : "Not read"),
        ticket.closedAt ? h("span", { class: "note" }, "Closed") : null,
        !ticket.sure && !ticket.failed ? h("span", { class: "chip chip-warn" }, "Not sure") : null,
        h("time", { class: "row-when", attrs: { datetime: at, title: dateTime(at) } }, ago(at, this.now())),
      ),
      discordLink(ticket.url, ticket.title || "A ticket the bot could not read", "discord-ticket-title"),
      ticket.failed
        ? h("p", { class: "note" }, "Claude gave no usable answer for its newest messages. Open it on Discord.")
        : h("p", { class: "note" }, ticket.summary),
      findingBlock(ticket.finding),
    );
  }
}
