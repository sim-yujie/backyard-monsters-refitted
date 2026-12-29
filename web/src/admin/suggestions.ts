import "./discordBot.css";
import { adminGet, adminPost, type Envelope } from "./api";
import { discordLink, fetchDiscordBot, type DiscordBotPanel } from "./discordBot";
import { h, replace } from "./dom";
import { ago, count, dateTime, plural } from "./format";
import { icon } from "./icons";
import { errorWords } from "./shiny";

/**
 * The Suggestions page (owner, 26 Dec 2026), a tab of Player support: every
 * post in Discord's #suggestions, the same idea from several players on one
 * line with how many asked. The owner's tags on Discord are the truth. A post
 * without a status tag shows what the bot suggests and why, and one press
 * puts the tag on the post on Discord. A post that is not the same idea can
 * be taken off its line.
 *
 * Server: `controllers/admin/discordBot.ts`, docs/design/discord-bot.md.
 */

const ADDRESS = "/api/:apiVersion/admin/discordbot/suggestions";

export const STATUSES = ["under_review", "planned", "not_doing", "already_exists"] as const;
export type SuggestionStatus = (typeof STATUSES)[number];
export type SuggestionFilter = "open" | "all" | SuggestionStatus;
export type SuggestionSort = "wanted" | "newest";

/** The tags as the owner named them on Discord. */
export const STATUS_WORDS: Readonly<Record<SuggestionStatus, string>> = {
  under_review: "Under review",
  planned: "Planned",
  not_doing: "Not doing",
  already_exists: "Already exists",
};

const FILTERS: readonly (readonly [SuggestionFilter, string])[] = [
  ["open", "To decide"],
  ...STATUSES.map((status) => [status, STATUS_WORDS[status]] as const),
  ["all", "All"],
];

const isFilter = (raw: string | undefined): raw is SuggestionFilter => FILTERS.some(([id]) => id === raw);

export interface SuggestionPost {
  threadId: string;
  title: string;
  url: string;
  postedAt: string;
  category: string;
  status: SuggestionStatus | null;
  /** It has a tag like "Done" on Discord. */
  done: boolean;
  archived: boolean;
  reactions: number;
  state: "waiting" | "read" | "failed";
  suggested: { status: SuggestionStatus | null; reason: string; version: string | null } | null;
}

export interface SuggestionLine {
  key: string;
  title: string;
  players: number;
  reactions: number;
  /** The version that has it; `asked`: built after a player asked. */
  inGame: { version: string; asked: boolean } | null;
  posts: SuggestionPost[];
}

export interface SuggestionPage {
  lines: SuggestionLine[];
  counts: Record<SuggestionFilter, number>;
  more: boolean;
}

export interface SuggestionCalls {
  list(filter: SuggestionFilter, sort: SuggestionSort, offset: number): Promise<Envelope<SuggestionPage>>;
  tag(threadId: string, status: SuggestionStatus): Promise<unknown>;
  apart(threadId: string): Promise<unknown>;
  bot(): Promise<Envelope<{ bot: DiscordBotPanel }>>;
}

const realCalls: SuggestionCalls = {
  list: (filter, sort, offset) => adminGet(ADDRESS, { filter, sort, offset }),
  tag: (threadId, status) => adminPost(`${ADDRESS}/${threadId}/tag`, { status }),
  apart: (threadId) => adminPost(`${ADDRESS}/${threadId}/apart`, {}),
  bot: fetchDiscordBot,
};

export interface SuggestionsOptions {
  readonly say: (message: string) => void;
  /** Puts the filter in the address. */
  readonly onFilter?: (filter: SuggestionFilter) => void;
  readonly calls?: SuggestionCalls;
  readonly now?: () => number;
}

const statusPill = (status: SuggestionStatus): HTMLElement =>
  h("span", { class: `pill idea-${status}` }, h("span", { class: "pill-dot" }), STATUS_WORDS[status]);

const donePill = (): HTMLElement => h("span", { class: "pill idea-already_exists" }, h("span", { class: "pill-dot" }), "Done");

/** Every different value once, in order. */
const once = <T>(values: readonly T[]): T[] => [...new Set(values)];

export class SuggestionsView {
  readonly element = h("div", { class: "ideas" });
  private filter: SuggestionFilter = "open";
  private sort: SuggestionSort = "wanted";
  private page: SuggestionPage | null = null;
  private bot: DiscordBotPanel | null = null;
  private loadError: string | null = null;
  /** Lines whose posts are on show, and posts whose other tags are. */
  private readonly opened = new Set<string>();
  private busy: string | null = null;
  private reads = 0;
  private readonly calls: SuggestionCalls;
  private readonly now: () => number;

  constructor(private readonly options: SuggestionsOptions) {
    this.calls = options.calls ?? realCalls;
    this.now = options.now ?? (() => Date.now());
    this.render();
  }

  async show(params: Readonly<Record<string, string>> = {}): Promise<void> {
    if (isFilter(params["show"])) this.filter = params["show"];
    await this.refresh();
  }

  async refresh(): Promise<void> {
    await this.load(this.page?.lines.length ?? 0);
  }

  /** Reads the list again, as far as it was on show. */
  private async load(atLeast = 0): Promise<void> {
    const read = ++this.reads;
    try {
      const [first, bot] = await Promise.all([this.calls.list(this.filter, this.sort, 0), this.calls.bot()]);
      let page: SuggestionPage = first;
      while (page.more && page.lines.length < atLeast) page = this.join(page, await this.calls.list(this.filter, this.sort, page.lines.length));
      if (read !== this.reads) return;
      this.page = page;
      this.bot = bot.bot;
      this.loadError = null;
    } catch (err) {
      if (read !== this.reads) return;
      this.loadError = `Could not load the suggestions: ${errorWords(err)}`;
    }
    this.render();
  }

  private join(page: SuggestionPage, next: SuggestionPage): SuggestionPage {
    const known = new Set(page.lines.map((line) => line.key));
    const fresh = next.lines.filter((line) => !known.has(line.key));
    return { lines: [...page.lines, ...fresh], counts: next.counts, more: next.more && fresh.length > 0 };
  }

  private async older(): Promise<void> {
    if (this.busy || !this.page) return;
    await this.load(this.page.lines.length + 1);
  }

  private pick(change: { filter?: SuggestionFilter; sort?: SuggestionSort }): void {
    this.filter = change.filter ?? this.filter;
    this.sort = change.sort ?? this.sort;
    this.page = this.page && { ...this.page, lines: [], more: false };
    if (change.filter) this.options.onFilter?.(change.filter);
    void this.load();
  }

  /** Puts a tag on each of these posts on Discord, one after another. */
  private async tag(line: SuggestionLine, posts: readonly SuggestionPost[], status: SuggestionStatus): Promise<void> {
    if (this.busy) return;
    this.busy = line.key;
    this.render();
    let done = 0;
    let failure: string | null = null;
    for (const post of posts) {
      try {
        await this.calls.tag(post.threadId, status);
        done += 1;
      } catch (err) {
        failure = errorWords(err);
        break;
      }
    }
    this.busy = null;
    this.options.say(
      failure
        ? `${done ? `${plural(done, "post")} tagged, then it stopped` : "Not tagged"}: ${failure}`
        : posts.length > 1 ? `${posts.length} posts tagged “${STATUS_WORDS[status]}” on Discord` : `Tagged “${STATUS_WORDS[status]}” on Discord`,
    );
    await this.refresh();
  }

  private async apart(line: SuggestionLine, post: SuggestionPost): Promise<void> {
    if (this.busy) return;
    this.busy = line.key;
    this.render();
    try {
      await this.calls.apart(post.threadId);
      this.options.say("It has its own line now");
    } catch (err) {
      this.options.say(`Not changed: ${errorWords(err)}`);
    }
    this.busy = null;
    await this.refresh();
  }

  private toggle(key: string): void {
    if (!this.opened.delete(key)) this.opened.add(key);
    this.render();
  }

  private render(): void {
    // Drawn again under the keyboard, the same button keeps the focus.
    const active = document.activeElement;
    const focused = active instanceof HTMLElement && this.element.contains(active) ? active.dataset["key"] : undefined;
    const error = this.loadError ? h("p", { class: "form-error", attrs: { role: "alert" } }, this.loadError) : null;
    if (!this.page) {
      replace(this.element, error ?? h("div", { class: "skeleton" }));
      return;
    }
    const { lines, more } = this.page;
    replace(
      this.element,
      error,
      this.notice(),
      this.filters(this.page),
      lines.length ? h("ul", { class: "idea-lines" }, ...lines.map((line) => this.line(line))) : this.empty(),
      more
        ? h("button", { class: "button wide quiet", attrs: { type: "button", "data-key": "more" }, onClick: () => void this.older() }, "Show more")
        : null,
    );
    if (focused) this.element.querySelector<HTMLElement>(`[data-key="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
  }

  /** One line when the bot is not reading, with where to look. */
  private notice(): HTMLElement | null {
    const { bot } = this;
    if (!bot) return null;
    const words =
      bot.notSetUp !== null
        ? "The Discord bot is not set up yet, so nothing is read."
        : !bot.on
          ? "The Discord bot is off, so new suggestions are not read and tags cannot be set."
          : bot.live?.halt === "limit"
            ? "This month's money for Claude is used up. New suggestions are read next month."
            : bot.live?.state === "refused"
              ? "The Discord bot has stopped."
              : null;
    if (!words) {
      return bot.waiting.suggestions ? h("p", { class: "hint", attrs: { role: "status" } }, `${plural(bot.waiting.suggestions, "suggestion")} still to be read.`) : null;
    }
    return h("p", { class: "idea-notice", attrs: { role: "status" } }, words, " ", h("a", { attrs: { href: "#discord" } }, "Open Discord bot"));
  }

  private filters(page: SuggestionPage): HTMLElement {
    const sortBox = h(
      "select",
      { class: "idea-sort", attrs: { "aria-label": "Sort by", "data-key": "sort" } },
      ...(
        [
          ["wanted", "Most wanted first"],
          ["newest", "Newest first"],
        ] as const
      ).map(([value, words]) => h("option", { attrs: { value, ...(value === this.sort ? { selected: "" } : {}) } }, words)),
    );
    sortBox.addEventListener("change", () => this.pick({ sort: sortBox.value === "newest" ? "newest" : "wanted" }));
    return h(
      "div",
      { class: "idea-bar" },
      h(
        "div",
        { class: "idea-filters", attrs: { role: "group", "aria-label": "Which suggestions" } },
        ...FILTERS.map(([filter, words]) =>
          h(
            "button",
            {
              class: "idea-filter",
              attrs: { type: "button", "aria-pressed": String(filter === this.filter), "data-key": `filter-${filter}` },
              onClick: () => this.pick({ filter }),
            },
            words,
            h("span", { class: "idea-filter-count" }, count(page.counts[filter])),
          ),
        ),
      ),
      sortBox,
    );
  }

  private empty(): HTMLElement {
    const nothing = this.page!.counts.all === 0;
    return h(
      "div",
      { class: "empty" },
      h("span", { class: "needs-icon" }, icon("ok", 20)),
      h("strong", {}, nothing ? "No suggestions yet" : this.filter === "open" ? "Every suggestion has a status" : "None with this status"),
      h("p", {}, nothing ? "They come here as soon as the bot has read #suggestions." : this.filter === "open" ? "New ones come here by themselves." : "Pick another status above."),
    );
  }

  private line(line: SuggestionLine): HTMLElement {
    const open = this.opened.has(line.key);
    const several = line.posts.length > 1;
    const newest = line.posts[0]!;
    const untagged = line.posts.filter((post) => post.status === null && !post.done);
    const statuses = once(line.posts.map((post) => post.status).filter((status) => status !== null));
    const listId = `idea-posts-${line.key}`;
    const votes = line.players + line.reactions;
    return h(
      "li",
      { class: `idea${this.busy === line.key ? " is-busy" : ""}`, attrs: { "data-line": line.key } },
      h(
        "div",
        { class: "idea-asked", attrs: { title: `${plural(line.players, "player")} who asked, and ${plural(line.reactions, "reaction")}` } },
        h("strong", {}, count(votes)),
        h("span", {}, votes === 1 ? "vote" : "votes"),
      ),
      h(
        "div",
        { class: "idea-main" },
        h("h2", { class: "idea-title" }, several ? line.title : discordLink(newest.url, line.title, "idea-link")),
        h(
          "p",
          { class: "idea-meta" },
          ...statuses.map(statusPill),
          line.posts.some((post) => post.done) ? donePill() : null,
          h(
            "span",
            {},
            [
              line.inGame ? `${line.inGame.asked ? "Built in" : "In the game since"} beta ${line.inGame.version}` : null,
              once(line.posts.flatMap((post) => post.category.split(", ")).filter(Boolean)).join(", "),
              `${plural(line.players, "player")} asked`,
              line.reactions ? plural(line.reactions, "reaction") : null,
              `${several ? "newest " : ""}${ago(newest.postedAt, this.now())}`,
            ]
              .filter(Boolean)
              .join(" · "),
          ),
        ),
        untagged.length ? this.decide(line, untagged) : null,
        several
          ? h(
              "button",
              {
                class: "button link idea-toggle",
                attrs: { type: "button", "aria-expanded": String(open), "aria-controls": listId, "data-key": `posts-${line.key}` },
                onClick: () => this.toggle(line.key),
              },
              open ? "Hide the posts" : `Show the ${line.posts.length} posts`,
            )
          : null,
        several && open ? h("ul", { class: "idea-posts", attrs: { id: listId } }, ...line.posts.map((post) => this.post(line, post))) : null,
      ),
    );
  }

  /** What the bot suggests for the posts without a status, and the owner's buttons. */
  private decide(line: SuggestionLine, untagged: readonly SuggestionPost[]): HTMLElement {
    const suggested = untagged.find((post) => post.suggested !== null)?.suggested ?? null;
    const status = suggested?.status ?? null;
    const failed = untagged.every((post) => post.state === "failed");
    const otherKey = `other-${line.key}`;
    const others = this.opened.has(otherKey) || !status;
    const blocked = this.busy !== null || !this.bot || !this.bot.on || this.bot.notSetUp !== null;
    const press = (to: SuggestionStatus, primary: boolean, words: string) =>
      h(
        "button",
        {
          class: `button ${primary ? "primary" : "quiet"} idea-tag`,
          attrs: { type: "button", "data-key": `${to}-${line.key}`, "data-tag": to, ...(blocked ? { disabled: "" } : {}) },
          onClick: () => void this.tag(line, untagged, to),
        },
        words,
      );
    const how = untagged.length > 1 ? ` (${untagged.length} posts)` : line.posts.length > 1 ? " (1 post)" : "";
    return h(
      "div",
      { class: "idea-decide" },
      h(
        "p",
        { class: "idea-why" },
        ...(suggested
          ? [
              h("strong", {}, status ? `${STATUS_WORDS[status]}${suggested.version ? ` since beta ${suggested.version}` : ""}?` : "Not sure."),
              " ",
              suggested.reason,
            ]
          : [failed ? "The bot could not read this one." : "Not read yet."]),
      ),
      h(
        "div",
        { class: "idea-buttons", attrs: { role: "group", "aria-label": "Set the tag on Discord" } },
        status ? press(status, true, `${STATUS_WORDS[status]}${how}`) : null,
        ...(others ? STATUSES.filter((other) => other !== status).map((other) => press(other, false, STATUS_WORDS[other])) : []),
        status
          ? h(
              "button",
              {
                class: "button link",
                attrs: { type: "button", "aria-expanded": String(others), "data-key": otherKey },
                onClick: () => this.toggle(otherKey),
              },
              others ? "Fewer tags" : "Other tag",
            )
          : null,
      ),
    );
  }

  private post(line: SuggestionLine, post: SuggestionPost): HTMLElement {
    return h(
      "li",
      { attrs: { "data-post": post.threadId } },
      h(
        "div",
        {},
        discordLink(post.url, post.title, "idea-link"),
        h(
          "p",
          { class: "idea-meta" },
          post.status ? statusPill(post.status) : null,
          post.done ? donePill() : null,
          h("span", { attrs: { title: dateTime(post.postedAt) } }, [post.category, post.reactions ? plural(post.reactions, "reaction") : null, ago(post.postedAt, this.now())].filter(Boolean).join(" · ")),
        ),
      ),
      h(
        "button",
        {
          class: "button link",
          attrs: { type: "button", "data-key": `apart-${post.threadId}`, ...(this.busy ? { disabled: "" } : {}) },
          onClick: () => void this.apart(line, post),
        },
        "Not the same idea",
      ),
    );
  }
}
