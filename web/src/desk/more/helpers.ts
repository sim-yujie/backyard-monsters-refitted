import { adminGet, adminPost, type Envelope } from "../../admin/api";
import { changeBotCheckSwitches, fetchBotCheckSwitches, type BotCheckSwitchPanel, type BotCheckSwitches } from "../../admin/botCheckApi";
import { botWords, type DiscordBotPanel } from "../../admin/discordBot";
import { linkCalls, putUpPost, type DiscordLinkPanel } from "../../admin/discordLink";
import { h, type Child } from "../../admin/dom";
import { count, plural } from "../../admin/format";
import { pausedWords, troubles, type ServiceMode, type ServicePage } from "../../admin/serviceAccount";
import { errorWords } from "../../admin/shiny";
import { bridgeState, changeTelegramBridge, fetchTelegramBridge, type TelegramBridgePanel } from "../../admin/telegramBridge";
import { fetchWatches, setMouseCheck, type MouseCheckState } from "../../admin/watch";
import { fetchBot, type HelperKey } from "../calls";
import { draftField, type Desk } from "../frame";
import { ic, link, quiet, Region, when } from "../parts";
import { moreHash } from "../route";
import { Asks, field, goToSetting, Page, pairs, type Question } from "./page";
import { HELPER_NAMES } from "./pages";

/** Everything that runs by itself, in one list: whether it is on, how it does, and its switch. */

const ADMIN = "/api/:apiVersion/admin";
const changeBot = (on: boolean): Promise<Envelope<{ bot: DiscordBotPanel }>> => adminPost(`${ADMIN}/discordbot`, { on });
const fetchService = (): Promise<Envelope<ServicePage>> => adminGet(`${ADMIN}/serviceaccount`);
const changeService = (mode: ServiceMode): Promise<Envelope<ServicePage>> => adminPost(`${ADMIN}/serviceaccount`, { mode });

/** Each part, or the words for why it could not be read. */
interface Reading {
  readonly bot: DiscordBotPanel | string;
  readonly link: DiscordLinkPanel | string;
  readonly service: ServicePage | string;
  readonly bridge: TelegramBridgePanel | string;
  readonly checks: BotCheckSwitchPanel | string;
  readonly mouse: MouseCheckState | string;
}

const dollars = (value: number): string => `$${value.toFixed(2)}`;
const spentWords = (used: number, limit: number): string => `${dollars(used)} of $${limit} this month${used >= limit ? ", used up" : ""}`;

const MODE_WORDS: Readonly<Record<ServiceMode, { name: string; means: string }>> = {
  off: { name: "Off", means: "Nothing is read or suggested. A release cannot start the maintenance countdown by itself." },
  suggest: { name: "Only suggests", means: "Reads new bug reports and suggests a cause, a repair and a reply. Changes nothing." },
  on: { name: "On", means: "Suggests as well, and Claude Code may write what it found on a case, change its status and send a standard reply you approved." },
};

const CHECKS: readonly { key: keyof BotCheckSwitches; means: string; off: string; on: string }[] = [
  {
    key: "scriptFlagBlock",
    means: "A browser that says a script controls it cannot sign in. The player only sees a plain error.",
    off: "Browsers run by a script can sign in again.",
    on: "Browsers run by a script are turned away at sign-in, with a plain error.",
  },
  {
    key: "longDayChecks",
    means: "A picture check after 12 hours of play in one day, then after every 2 hours more.",
    off: "Players who play all day are not asked anything.",
    on: "Players over 12 hours in a day get a picture check in the game.",
  },
  {
    key: "turnstile",
    means: "An unseen check by Cloudflare when the game opens and every 30 minutes. It only writes down the result for Suspicious play; it never stops anybody.",
    off: "Cloudflare's script is not loaded any more. Players notice nothing.",
    on: "Cloudflare's script loads with the game. Players notice nothing.",
  },
];

interface Helper {
  readonly key: HelperKey;
  readonly state: "on" | "off" | "care" | "unknown";
  readonly word: string;
  readonly means: Child;
  readonly more?: readonly Child[];
  readonly questions: readonly [key: string, question: Question][];
}

export class HelpersPage extends Page<Reading> {
  private readonly list = new Region(h("div", {}));
  private readonly asks = new Asks();
  /** The Discord channel for the bot's post. Made once: the list is not drawn again while nothing changed, and would lose a field made anew. */
  private readonly channel: HTMLInputElement;
  private readonly channelHint = h("span", {});
  private readonly channelField: HTMLElement;
  /** What runs comes first, as it was on opening: a card does not jump away when its switch is pressed. */
  private order: readonly HelperKey[] | null = null;

  constructor(
    desk: Desk,
    private at: string | null,
  ) {
    super(desk, { id: "helpers", topics: ["settings", "service", "tickets"], onReturn: true, lede: "Each of these runs by itself. A switch counts at once, on every server." });
    this.channel = draftField(desk, "discord-code-channel", h("input", { attrs: { type: "text", inputmode: "numeric", autocomplete: "off", "data-key": "code-channel", placeholder: "For example: 1290000000000000000" } }));
    this.channelField = field("Channel ID for the post", this.channel, this.channelHint);
  }

  protected async fetch(): Promise<Reading> {
    const own = <T>(read: Promise<T>): Promise<T | string> => read.catch((err: unknown) => errorWords(err));
    const [bot, link, service, bridge, checks, mouse] = await Promise.all([
      own(fetchBot().then((answer) => answer.bot)),
      own(linkCalls.fetch().then((answer) => answer.link)),
      own(fetchService()),
      own(fetchTelegramBridge()),
      own(fetchBotCheckSwitches()),
      own(fetchWatches().then((answer) => answer.mouseCheck)),
    ]);
    return { bot, link, service, bridge, checks, mouse };
  }

  protected parts(): Child[] {
    return [this.list.element];
  }

  /** The switch's question, both ways. */
  private flip(key: HelperKey, on: boolean, turned: { off: readonly string[]; on: readonly string[] }, set: (on: boolean) => Promise<unknown>): [string, Question] {
    const name = HELPER_NAMES[key];
    return [
      key,
      {
        label: on ? "Turn off" : "Turn on",
        question: `Turn ${name} ${on ? "off" : "on"}?`,
        lines: on ? turned.off : turned.on,
        yes: on ? "Yes, turn off" : "Yes, turn on",
        look: "",
        run: async () => {
          await set(!on);
          this.desk.say(`${name} is ${on ? "off" : "on"}.`);
          await this.again();
        },
      },
    ];
  }

  private helpers(reading: Reading): Helper[] {
    const unknown = (key: HelperKey, why: string): Helper => ({ key, state: "unknown", word: "Not read", means: `This could not be read: ${why}`, questions: [] });
    return [this.bot(reading.bot, unknown), this.connect(reading.link, unknown), this.service(reading.service, unknown), this.bridge(reading.bridge, unknown), ...CHECKS.map((check) => this.check(check, reading.checks, unknown)), this.mouse(reading.mouse, unknown)];
  }

  private bot(bot: Reading["bot"], unknown: (key: HelperKey, why: string) => Helper): Helper {
    if (typeof bot === "string") return unknown("discordBot", bot);
    const { level, title, means } = botWords(bot);
    const problems = bot.on ? (bot.live?.problems ?? []) : [];
    const waiting = [bot.waiting.tickets ? plural(bot.waiting.tickets, "ticket") : null, bot.waiting.suggestions ? plural(bot.waiting.suggestions, "suggestion") : null].filter(Boolean);
    return {
      key: "discordBot",
      state: bot.notSetUp !== null ? "care" : !bot.on ? "off" : level === "on" && !problems.length ? "on" : "care",
      word: bot.notSetUp !== null ? "Not set up" : !bot.on ? "Off" : level === "on" ? "On" : title.replace(/^The Discord bot (is |has )?/, "").replace(/^./, (first) => first.toUpperCase()),
      means,
      more: [
        problems.length ? h("ul", { class: "effects need" }, ...problems.map((words) => h("li", {}, words))) : null,
        pairs(
          ["Claude, everything", spentWords(bot.spent.all, bot.spent.limit)],
          ["Reports and suggestions", spentWords(bot.spent.others, bot.spent.othersLimit)],
          ["Discord tickets", `${dollars(bot.spent.all - bot.spent.others)}, and $${bot.spent.limit - bot.spent.othersLimit} a month is kept for them`],
          ["Of it all, this bot", dollars(bot.spent.bot)],
          ["Still to read", waiting.length ? waiting.join(", ") : "Nothing"],
          ["Last heard Discord", bot.live?.lastEventAt ? when(bot.live.lastEventAt) : "Not since it started"],
          ["Last read something", bot.live?.lastReadAt ? when(bot.live.lastReadAt) : "Not since it started"],
        ),
      ],
      questions: [
        this.flip(
          "discordBot",
          bot.on,
          {
            off: ["New Discord tickets and suggestions are not read any more.", "A new critical ticket is not noticed, so a release cannot be called safe.", "What it found before stays."],
            on: ["It reads the tickets and suggestions that came in meanwhile, which uses the monthly amount for Claude.", "It never writes to players."],
          },
          changeBot,
        ),
      ],
    };
  }

  private connect(panel: Reading["link"], unknown: (key: HelperKey, why: string) => Helper): Helper {
    if (typeof panel === "string") return unknown("discordLink", panel);
    const { on, notSetUp, problem } = panel;
    this.channelHint.textContent = panel.code.channel ? `Now in ${panel.code.channel}. Leave this empty to update the post there.` : "In Discord, right-click the channel and press Copy Channel ID.";
    return {
      key: "discordLink",
      state: notSetUp !== null ? "care" : !on ? "off" : problem ? "care" : "on",
      word: notSetUp !== null ? "Not set up" : on ? "On" : "Off",
      means: `A button in the game. Players connect their Discord account, join your Discord server and collect ${count(panel.each)} Shiny once, in Goals.`,
      more: [
        notSetUp === null ? null : h("p", { class: "need" }, `${notSetUp}. Players see no button until that is right on the server. The steps are in docs/discord-link-setup.md.`),
        problem ? h("p", { class: "need" }, `Last problem, ${when(problem.at)}: ${problem.words}`) : null,
        pairs(
          ["Connected now", plural(panel.linked, "player")],
          ["Shiny given", panel.paid ? `${count(panel.shiny)}, to ${plural(panel.paid, "player")}` : "None yet"],
          panel.redirectUrl ? ["Return address for Discord", h("code", { class: "address" }, panel.redirectUrl)] : null,
          panel.updatedAt ? ["Last changed", when(panel.updatedAt)] : null,
          ["Connect with a code", panel.code.link ? h("a", { class: "link", attrs: { href: panel.code.link, target: "_blank", rel: "noopener noreferrer" } }, "The post is up. Open its channel") : "Not set up, so players see no code"],
        ),
        quiet("For players whose phone does not come back from Discord: the game shows a code, and they enter it at our bot's post in your Discord server. Make a channel for the post first. The steps are in docs/discord-link-setup.md."),
        this.channelField,
      ],
      questions: [
        this.flip(
          "discordLink",
          on,
          {
            off: ["Players see only the plain invite to your Discord server.", "Players who connected stay connected and keep their Shiny."],
            on: [notSetUp === null ? "Players see the button in the game." : "Nothing changes for players until it is set up. Then they see the button.", `Each player who connects gets ${count(panel.each)} Shiny, once.`],
          },
          linkCalls.change,
        ),
        [
          "discordLink-post",
          {
            label: panel.code.channel ? "Update the post" : "Put up the post",
            question: panel.code.channel ? "Update the post for codes?" : "Put up the post for codes?",
            lines: ["Our bot writes one post with the button “Connect my game” in that channel. In another channel than before, the old post is removed.", "Discord is told the address of the game server for these codes.", on ? "Players then see “Connect with a code” the next time their yard opens." : "Players see “Connect with a code” once Connect Discord is on."],
            yes: panel.code.channel ? "Yes, update it" : "Yes, put it up",
            look: "",
            check: () => (this.channel.value.trim() || panel.code.channel ? null : "Paste the channel ID first."),
            run: async () => {
              await putUpPost(this.channel.value.trim() || (panel.code.channel ?? ""));
              this.channel.value = "";
              this.channel.dispatchEvent(new Event("input"));
              this.desk.say("The post for codes is up.");
              await this.again();
            },
          },
        ],
      ],
    };
  }

  private service(page: Reading["service"], unknown: (key: HelperKey, why: string) => Helper): Helper {
    if (typeof page === "string") return unknown("serviceAccount", page);
    const { state } = page;
    const problems = troubles(state);
    const paused = state.mode !== "off" && state.spend.reached !== null;
    const to = (mode: ServiceMode): [string, Question] => [
      `serviceAccount-${mode}`,
      {
        label: mode === "off" ? "Turn off" : mode === "suggest" ? "Only suggest" : "Turn on",
        question: mode === "off" ? "Turn the service account off?" : mode === "suggest" ? "Let the service account only suggest?" : "Turn the service account on?",
        lines: [MODE_WORDS[mode].means],
        yes: mode === "off" ? "Yes, turn off" : mode === "suggest" ? "Yes, only suggest" : "Yes, turn on",
        look: "",
        run: async () => {
          await changeService(mode);
          this.desk.say(`Service account: ${MODE_WORDS[mode].name.toLowerCase()}.`);
          await this.again();
        },
      },
    ];
    const approved = state.replies.filter((reply) => reply.approved).length;
    return {
      key: "serviceAccount",
      state: state.mode === "off" ? "off" : paused || problems.length ? "care" : "on",
      word: paused ? "Waiting for next month" : MODE_WORDS[state.mode].name,
      means: paused ? pausedWords(state) : MODE_WORDS[state.mode].means,
      more: [
        problems.length ? h("ul", { class: "effects need" }, ...problems.map((words) => h("li", {}, words))) : null,
        pairs(
          ["Claude, everything", spentWords(state.spend.usedUsd, state.spend.limitUsd)],
          ["Reports and suggestions", spentWords(state.spend.othersUsd, state.spend.othersLimitUsd)],
          ["Last check", state.lastCheckAt ? `${when(state.lastCheckAt)}${state.lastCheckResult ? `: ${state.lastCheckResult}` : ""}` : "None yet"],
          ["Reports waiting for Claude", count(state.waiting)],
          ["Claude Code last used its key", state.keyLastUsedAt ? when(state.keyLastUsedAt) : "Never"],
        ),
        h("p", {}, link(moreHash("done", "", { kind: "automatic" }), "See everything it did")),
        h(
          "details",
          { attrs: { "data-key": "replies" } },
          h("summary", {}, `Standard replies, ${approved} of ${state.replies.length} approved`),
          quiet("It can send players no other words. Tell Claude in Claude Code to approve or change one; it counts from the next release."),
          h("ul", { class: "log" }, ...state.replies.map((reply) => h("li", {}, h("strong", {}, reply.name), h("small", {}, reply.approved ? "Approved" : "Not approved"), h("p", { class: "pre" }, reply.text)))),
        ),
      ],
      questions: (["on", "suggest", "off"] as const).filter((mode) => mode !== state.mode).map(to),
    };
  }

  private bridge(panel: Reading["bridge"], unknown: (key: HelperKey, why: string) => Helper): Helper {
    if (typeof panel === "string") return unknown("telegramBridge", panel);
    const problem = panel.on && panel.configured ? panel.lastError : null;
    return {
      key: "telegramBridge",
      state: !panel.configured ? "care" : !panel.on ? "off" : problem ? "care" : "on",
      word: !panel.configured ? "Not set up" : panel.on ? "On" : "Off",
      means: "Sends every line of global chat to your Telegram, and posts what you answer there as the game team.",
      more: [panel.configured ? quiet(bridgeState(panel)) : quiet(`Not set up on this server${panel.off && panel.off !== "not set up" ? `: ${panel.off}` : ""}. The switch does nothing until it is.`), problem ? h("p", { class: "need" }, `Last problem${problem.at ? `, ${when(problem.at)}` : ""}: ${problem.reason}`) : null],
      questions: [
        this.flip("telegramBridge", panel.on, { off: ["Chat lines stop coming to your Telegram.", "What you write to it there is not posted in the game."], on: ["Every line of global chat comes to your Telegram.", "What you write to it there is posted in the game as the game team."] }, changeTelegramBridge),
      ],
    };
  }

  private check({ key, means, off, on }: (typeof CHECKS)[number], panel: Reading["checks"], unknown: (key: HelperKey, why: string) => Helper): Helper {
    if (typeof panel === "string") return unknown(key, panel);
    const isOn = panel.switches[key];
    const note = key === "scriptFlagBlock" && !panel.liveServer ? "This server is not the live game, so it never stops anyone here." : key === "turnstile" && panel.turnstileConfigured === false ? "Its key is not on this server (TURNSTILE_INVISIBLE_SECRET_KEY), so every result reads as not set up." : null;
    return { key, state: isOn ? "on" : "off", word: isOn ? "On" : "Off", means, more: [note ? quiet(note) : null], questions: [this.flip(key, isOn, { off: [off], on: [on] }, (next) => changeBotCheckSwitches({ [key]: next }))] };
  }

  private mouse(check: Reading["mouse"], unknown: (key: HelperKey, why: string) => Helper): Helper {
    if (typeof check === "string") return unknown("mouseCheck", check);
    const share = Math.round(check.stillShare * 100);
    return {
      key: "mouseCheck",
      state: check.on ? "on" : "off",
      word: check.on ? "On" : "Only counts",
      means: `Watches whether the mouse moved before a click. On: a player with ${count(check.minClicks)} or more clicks in a day and ${share}% of them without a move gets a picture check.`,
      more: [quiet("Off, the clicks are still counted for Suspicious play.")],
      questions: [this.flip("mouseCheck", check.on, { off: ["Nobody gets a picture check for this any more. The clicks are still counted."], on: [`Players who pass ${count(check.minClicks)} clicks in a day, ${share}% without moving the mouse, get a picture check in the game.`] }, setMouseCheck)],
    };
  }

  protected draw(reading: Reading): void {
    const helpers = this.helpers(reading);
    // Connect Discord always stands under the Discord bot.
    this.order ??= helpers
      .filter((one) => one.key !== "discordLink")
      .sort((a, b) => Number(b.state === "on") - Number(a.state === "on"))
      .flatMap((one): HelperKey[] => (one.key === "discordBot" ? ["discordBot", "discordLink"] : [one.key]));
    const order = this.order;
    helpers.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
    this.list.show(reading, () =>
      helpers.map(({ key, state, word, means, more = [], questions }) =>
        h(
          "section",
          { class: `step card helper is-${state}`, attrs: { "data-at": key } },
          h("h2", {}, HELPER_NAMES[key], h("span", { class: "badge" }, state === "care" || state === "unknown" ? ic("warn", 14) : null, word)),
          h("p", {}, means),
          ...more,
          questions.length ? h("div", { class: "askrow" }, ...questions.map(([name, question]) => this.asks.of(name, question))) : null,
        ),
      ),
    );
    goToSetting(this.body, this.at);
    this.at = null;
  }
}
