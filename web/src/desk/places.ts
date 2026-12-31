import { h, type Child } from "../admin/dom";
import { plural } from "../admin/format";
import { errorWords } from "../admin/shiny";
import type { SuggestionFilter } from "../admin/suggestions";
import { REASON_WORDS, type CaseMark, type CriticalTicket, type PlayerPic, type ReleaseCheck } from "./calls";
import {
  allianceFeed,
  chatFeed,
  closedChatFeed,
  countWords,
  ideaFeed,
  KIND_LABEL,
  photoFeed,
  reportFeed,
  sortRows,
  ticketFeed,
  WAITING,
  type CaseRow,
  type Feed,
  type RowKind,
} from "./feeds";
import type { Desk, Screen, Topics } from "./frame";
import { Around } from "./more/around";
import { btn, critMark, errorBox, face, gameIcon, ic, link, quiet, Region, skeleton, when } from "./parts";
import { caseHash, casesHash, moreHash, playerHash } from "./route";
import { PlayerSearch } from "./search";

/** Three of the four places of the menu: Now, Cases and Players. More is `more/menu.ts`. */

const sentence = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);
const NUMBER = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
/** The game's own icon for each kind of case. */
const ICONS: Readonly<Record<RowKind, string>> = { game: "mail", discord: "chat", chat: "mute", photo: "camera", alliance: "alliance", idea: "goals" };
const kindIcon = (kind: RowKind, look = ""): HTMLElement => gameIcon(`icons/${ICONS[kind]}-64`, look);

const HAND_WORDS = { with: "With Claude", back: "Back from Claude" } as const;

/** `open`: a list of what waits, where a row that only waits need not say so. */
const rowItem = (row: CaseRow, kind: boolean, mark?: CaseMark, open = true): HTMLElement =>
  h(
    "li",
    {},
    h(
      "a",
      { attrs: { href: caseHash(row.key), "data-key": row.key } },
      kindIcon(row.kind),
      h("span", {}, h("strong", {}, row.title), h("small", {}, row.photo ? h("span", { class: "has-photo" }, ic("photo", 15), "Photo. ") : null, kind ? `${KIND_LABEL[row.kind]}. ` : "", row.words)),
      h("span", { class: "end of-case" }, row.critical ? critMark() : row.news ? h("span", { class: "mark high" }, row.news) : null, mark?.hand ? h("span", { class: `mark ${mark.hand}` }, HAND_WORDS[mark.hand]) : null, mark && mark.players > 1 ? h("small", {}, `${mark.players} players`) : null, row.status || !open ? h("small", {}, row.status ?? WAITING) : null, h("small", {}, when(row.at))),
      ic("chev", 18),
    ),
  );

/** Without the server's own names for its settings: "not set up (DISCORD_BOT_TOKEN is empty)" is "not set up". More > helpers says them whole. */
export const plainDoubt = (words: string): string => {
  const setting = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/;
  const short = words.replace(/\s*\([^()]*\)/g, (part) => (setting.test(part) ? "" : part));
  return setting.test(short) ? `${short.split(":")[0]!.replace(/\.$/, "")}: a setting on the server is missing or wrong.` : short;
};

/** Whether a release may go: the server's own answer, with "cannot tell" as its own state. */
export const gate = (check: ReleaseCheck | null, error: string | null): HTMLElement => {
  const box = (look: string, icon: Parameters<typeof ic>[0], title: string, ...words: Child[]): HTMLElement =>
    h("div", { class: `gate ${look}` }, ic(icon, 20), h("div", {}, h("p", {}, h("strong", {}, title), " ", ...words)));
  if (!check) return error ? box("unsure", "ask", "Cannot tell if a release is safe.", `The check could not be read: ${error}`) : box("unsure", "ask", "Checking if a release is safe…");
  const doubts = check.doubts.length ? h("ul", {}, ...check.doubts.map((doubt) => h("li", {}, plainDoubt(doubt)))) : null;
  const bot = h("p", {}, h("a", { class: "link", attrs: { href: moreHash("helpers", "", { at: "discordBot" }), "data-key": "bot" } }, "Look at the Discord bot"));
  if (check.verdict === "blocked") {
    return h(
      "details",
      { class: "gate shut", attrs: { "data-key": "gate" } },
      h("summary", {}, ic("lock", 20), h("strong", {}, `Release blocked by ${plural(check.critical.length, "critical case")}`), h("span", { class: "why" }, "Why?")),
      h("div", {}, h("p", {}, "Set each one to solved, or to not critical, to lift the block. You can still decide to release anyway."), ...(doubts ? [h("p", {}, "There may be more:"), doubts, bot] : [])),
    );
  }
  if (check.verdict === "clear") return box("free", "ok", "Nothing blocks a release.", "No critical case is open.");
  const element = box("unsure", "ask", "Cannot tell if a release is safe.", "No critical case is known, but some may have been missed:");
  if (doubts) element.lastElementChild!.append(doubts, bot);
  return element;
};

export class NowScreen implements Screen {
  readonly title = "Now";
  readonly element: HTMLElement;
  private readonly region = new Region(h("div", {}));
  private readonly around = new Around();

  constructor(private readonly desk: Desk) {
    this.element = h("main", { class: "col brief" }, this.around.alarm, this.region.element, this.around.element);
    this.casesChanged();
  }

  refresh(topics: Topics): Promise<void> {
    return this.around.refresh(topics);
  }

  seen(): void {
    this.around.seen();
  }

  casesChanged(): void {
    const { open } = this.desk;
    const { release, waiting, ideas } = open;
    const releaseError = open.releaseError === null ? null : errorWords(open.releaseError);
    if (!open.ready || (!release && !releaseError)) {
      this.region.show("loading", () => [h("h1", {}, "Reading what is new…"), skeleton()]);
      return;
    }
    const criticals = release?.critical ?? [];
    const handed = open.handed();
    const isHanded = new Set(handed.map((row) => row.key));
    const rest = open.rows().filter((row) => !row.critical && !isHanded.has(row.key));
    const [back, away] = [handed.filter((row) => open.marks.get(row.key)?.hand === "back" && !row.critical), handed.filter((row) => open.marks.get(row.key)?.hand === "with" && !row.critical)];
    const failed = [...waiting, ideas].filter((feed) => feed.state === "failed");
    const total = countWords(waiting);
    const more = waiting.some((feed) => feed.more);
    const suggestions = ideas.total ?? ideas.rows.length;
    this.region.show([release, releaseError, rest, handed, [...open.marks.values()], failed.length, total, suggestions, new Date().toDateString()], () => [
      h(
        "h1",
        {},
        criticals.length ? `${NUMBER[criticals.length] ?? criticals.length} ${criticals.length === 1 ? "thing needs" : "things need"} you now.` : failed.length ? "Some lists could not be read." : rest.length || back.length ? "Nothing is urgent." : "Nothing is waiting.",
      ),
      failed.length ? errorBox(`${plural(failed.length, "list")} could not be read, so something may be missing here.`, () => void open.refresh("all")) : null,
      criticals.length ? h("ol", { class: "crits" }, ...criticals.map((ticket, i) => this.critical(ticket, i === 0))) : null,
      gate(release, releaseError),
      back.length ? h("h2", {}, "Back from Claude") : null,
      back.length ? h("ul", { class: "wait" }, ...back.map((row) => rowItem(row, true, open.marks.get(row.key)))) : null,
      rest.length ? h("h2", {}, more ? `${rest.length}+ can wait` : `${rest.length} can wait`) : null,
      rest.length ? h("ul", { class: "wait" }, ...rest.slice(0, 12).map((row) => rowItem(row, true, open.marks.get(row.key)))) : null,
      rest.length > 12 || more ? h("p", { class: "pad" }, link("#/cases", `See all cases (${total})`)) : null,
      away.length ? h("h2", {}, "With Claude") : null,
      away.length ? h("ul", { class: "wait" }, ...away.slice(0, 6).map((row) => rowItem(row, true, open.marks.get(row.key)))) : null,
      away.length > 6 ? h("p", { class: "pad" }, link(casesHash("claude"), `See all ${away.length}`)) : null,
      suggestions > 0 ? h("p", { class: "today" }, link(casesHash("ideas"), `${plural(suggestions, "suggestion")} from Discord ${suggestions === 1 ? "waits" : "wait"} for your answer`)) : null,
    ]);
  }

  private critical(ticket: CriticalTicket, first: boolean): HTMLElement {
    const key = ticket.bugReportId === null ? `ticket-${ticket.id}` : `report-${ticket.bugReportId}`;
    const { open } = this.desk;
    const reason = ticket.critical?.reason;
    const mark = open.marks.get(key);
    return h(
      "li",
      {},
      kindIcon(ticket.id.startsWith("report-") ? "game" : "discord", "big"),
      h("div", {}, h("p", {}, h("strong", {}, open.criticals().find((row) => row.key === key)?.title ?? ticket.title)), h("small", {}, [reason ? sentence(REASON_WORDS[reason]) : null, ticket.player?.username, when(ticket.changedAt ?? ticket.openedAt), ticket.gone ? "deleted on Discord" : null, mark?.hand ? HAND_WORDS[mark.hand] : null, mark && mark.players > 1 ? `${mark.players} players` : null].filter(Boolean).join(", "))),
      ticket.gone && ticket.bugReportId === null
        ? null
        : h("a", { class: `btn${first ? " primary" : ""}`, attrs: { href: caseHash(key), "data-key": `crit-${ticket.id}`, "aria-label": `${first ? "Start here" : "Open"}: ${ticket.title}` } }, first ? "Start here" : "Open"),
    );
  }
}

const SHOWS = [
  ["open", "All open"],
  ["critical", "Critical"],
  ["game", "In-game"],
  ["discord", "Discord"],
  ["chat", "Chat"],
  ["photos", "Photos"],
  ["alliances", "Alliances"],
  ["claude", "With Claude"],
  ["closed", "Closed"],
] as const;
/** `ideas`: the Suggestions page, with filters of its own. */
type Show = (typeof SHOWS)[number][0] | "ideas";

const IDEA_FILTERS: readonly (readonly [SuggestionFilter, string])[] = [
  ["open", WAITING],
  ["under_review", "Under review"],
  ["planned", "Planned"],
  ["not_doing", "Not planned"],
  ["already_exists", "Already exists"],
  ["done", "Done"],
  ["noted", "With notes"],
  ["all", "All"],
];

const SEARCH_MS = 300;
const LOADED_ONLY: ReadonlySet<RowKind> = new Set<RowKind>(["chat", "photo", "alliance"]);

export class CasesScreen implements Screen {
  readonly title: string;
  readonly element: HTMLElement;
  private readonly show: Show;
  private readonly ideas: SuggestionFilter;
  private readonly input: HTMLInputElement;
  private q: string;
  private feeds: readonly Feed[] = [];
  /** Lists of its own, not the shared open ones. */
  private own = false;
  private readonly list = new Region(h("div", {}));
  private readonly filters = new Region(h("div", {}));
  private timer = 0;

  constructor(
    private readonly desk: Desk,
    show: string,
    q: string,
  ) {
    const [name, idea] = show.split(".");
    this.show = name === "ideas" ? name : (SHOWS.find(([id]) => id === name)?.[0] ?? "open");
    this.title = this.show === "ideas" ? "Suggestions" : "Cases";
    const what = this.title.toLowerCase();
    this.ideas = IDEA_FILTERS.find(([id]) => id === idea)?.[0] ?? "open";
    this.q = q;
    this.input = h("input", { attrs: { id: "case-search", type: "search", autocomplete: "off", placeholder: `Search these ${what}`, "aria-label": `Search in the ${what}` } });
    this.input.value = q;
    this.input.addEventListener("input", () => {
      window.clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.search(), SEARCH_MS);
    });
    this.element = h(
      "main",
      { class: "col cases" },
      h("header", { class: "pagehead" }, h("h1", {}, this.title), h("div", { class: "search" }, h("label", {}, ic("search", 18), this.input))),
      this.filters.element,
      this.list.element,
    );
    this.choose();
  }

  refresh(topics: Topics): Promise<void> {
    if (!this.own) return Promise.resolve();
    return Promise.all(this.feeds.filter((feed) => topics === "all" || feed.topics.some((topic) => topics.has(topic))).map((feed) => feed.refresh())).then(() => undefined);
  }

  casesChanged(): void {
    this.draw();
  }

  leave(): void {
    window.clearTimeout(this.timer);
  }

  private search(): void {
    const q = this.input.value.trim();
    if (q === this.q) return;
    this.q = q;
    // The address follows, so Back from a case comes back to this search.
    history.replaceState(null, "", casesHash(this.showName(), q));
    this.choose();
  }

  private showName(): string {
    return this.show === "ideas" && this.ideas !== "open" ? `ideas.${this.ideas}` : this.show;
  }

  /** Which lists this filter and search read. */
  private choose(): void {
    const { open } = this.desk;
    const changed = (): void => this.draw();
    const q = this.q || undefined;
    const words = q ? { q } : {};
    let feeds: Feed[];
    this.own = true;
    if (this.show === "closed") {
      feeds = [reportFeed({ filter: "closed", q }, changed), ticketFeed({ state: "closed", ...words }, changed), closedChatFeed(changed), photoFeed("closed", changed)];
    } else if (this.show === "ideas") {
      if (!q && this.ideas === "open") {
        this.own = false;
        feeds = [open.ideas];
      } else feeds = [ideaFeed({ filter: this.ideas, sort: "wanted", ...words }, changed)];
    } else {
      const game = q ? reportFeed({ filter: "waiting", source: "game", q }, changed) : open.game;
      const discord = q ? [reportFeed({ filter: "waiting", source: "discord", q }, changed), ticketFeed({ state: "open", q }, changed)] : [open.discord, open.tickets];
      const chat = q ? chatFeed(changed) : open.chat;
      const photos = q ? photoFeed("open", changed) : open.photos;
      const alliances = q ? allianceFeed(changed) : open.alliances;
      this.own = q !== undefined;
      const sets: Record<Exclude<Show, "closed" | "ideas">, Feed[]> = { open: [game, ...discord, chat, photos, alliances], critical: [game, ...discord], claude: [], game: [game], discord, chat: [chat], photos: [photos], alliances: [alliances] };
      feeds = sets[this.show];
    }
    this.feeds = feeds;
    if (this.own) for (const feed of feeds) void feed.refresh();
    this.draw();
  }

  private rows(): CaseRow[] {
    const { open } = this.desk;
    const q = this.q.toLowerCase();
    // Chat, photo and alliance reports have no search on the server: what is loaded is searched here.
    const found = (row: CaseRow): boolean => !q || !LOADED_ONLY.has(row.kind) || `${row.title} ${row.words} ${row.who ?? ""}`.toLowerCase().includes(q);
    const rows = this.feeds.flatMap((feed) => feed.rows).filter(found);
    if (this.show === "ideas") return rows;
    if (this.show === "critical") return open.criticals().filter((row) => !q || `${row.title} ${row.words} ${row.who ?? ""}`.toLowerCase().includes(q));
    if (this.show === "claude") return open.handed().filter((row) => !q || `${row.title} ${row.words}`.toLowerCase().includes(q));
    if (this.show === "open" && !q) return open.rows();
    return sortRows(rows);
  }

  private draw(): void {
    this.filters.show([this.show, this.ideas, this.q], () => [
      this.show === "ideas"
        ? h("nav", { class: "filters", attrs: { "aria-label": "Which suggestions" } }, ...IDEA_FILTERS.map(([id, words]) => h("a", { attrs: { href: casesHash(id === "open" ? "ideas" : `ideas.${id}`, this.q), "data-key": `idea-${id}`, ...(id === this.ideas ? { "aria-current": "true" } : {}) } }, words)))
        : h("nav", { class: "filters", attrs: { "aria-label": "Which cases" } }, ...SHOWS.map(([id, words]) => h("a", { attrs: { href: casesHash(id, this.q), "data-key": `show-${id}`, ...(id === this.show ? { "aria-current": "true" } : {}) } }, words))),
    ]);
    // On a phone the row of filters slides: the chosen one is brought into sight.
    queueMicrotask(() => {
      const chosen = this.filters.element.querySelector<HTMLElement>("nav > [aria-current]");
      if (chosen) chosen.parentElement!.scrollLeft = chosen.offsetLeft - (chosen.parentElement!.clientWidth - chosen.offsetWidth) / 2;
    });
    const critical = this.show === "critical";
    const loading = critical ? this.desk.open.release === null && this.desk.open.releaseError === null : this.feeds.some((feed) => feed.state === "new");
    const failed = critical ? (this.desk.open.releaseError ? [this.desk.open.releaseError] : []) : this.feeds.filter((feed) => feed.state === "failed").map((feed) => feed.error);
    const rows = this.rows();
    const more = !critical && this.feeds.some((feed) => feed.more);
    const partly = this.q !== "" && this.feeds.some((feed) => feed.more && feed.rows.some((row) => LOADED_ONLY.has(row.kind)));
    const { marks } = this.desk.open;
    this.list.show([rows, [...marks.values()], loading, failed.length, more, partly, new Date().toDateString()], () => [
      failed.length ? errorBox(`${failed.length === 1 ? "A list" : `${failed.length} lists`} could not be read: ${errorWords(failed[0])}`, () => void (this.own ? this.refresh("all") : this.desk.open.refresh("all"))) : null,
      rows.length ? h("ul", { class: "wait" }, ...rows.map((row) => rowItem(row, this.show === "open" || this.show === "closed" || this.show === "discord" || this.show === "claude", marks.get(row.key), this.show !== "closed" && (this.show !== "ideas" || this.ideas === "open")))) : null,
      loading ? skeleton() : rows.length === 0 && !failed.length ? h("p", { class: "quiet pad" }, this.q ? `Nothing here has “${this.q}”.` : critical ? "No critical case is open." : this.show === "claude" ? "No case is with Claude." : "Nothing here.") : null,
      partly ? quiet("Chat, photo and alliance reports are searched only among those loaded so far.") : null,
      more ? h("p", { class: "pad" }, btn("Show more", () => void Promise.all(this.feeds.filter((feed) => feed.more).map((feed) => feed.showMore())), { key: "more" })) : null,
    ]);
  }
}

/** A player opened lately in this tab. */
export interface Lately {
  readonly userid: number;
  readonly username: string;
  readonly picture?: PlayerPic;
}

export class PlayersScreen implements Screen {
  readonly title = "Players";
  readonly element: HTMLElement;

  constructor(lately: readonly Lately[]) {
    this.element = h(
      "main",
      { class: "col tool" },
      h("header", { class: "pagehead" }, h("h1", {}, "Players")),
      new PlayerSearch("Name, earlier name or number", false).element,
      lately.length ? h("h2", {}, "Opened lately") : null,
      lately.length ? h("ul", { class: "plist" }, ...lately.map((player) => h("li", {}, link(playerHash(player.userid), face(player.userid, player.picture), h("span", {}, h("strong", {}, player.username), h("small", {}, `Number ${player.userid}`)), ic("chev"))))) : null,
    );
  }

  refresh(): Promise<void> {
    return Promise.resolve();
  }
}
