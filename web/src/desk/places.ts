import { h, type Child } from "../admin/dom";
import { plural } from "../admin/format";
import { errorWords } from "../admin/shiny";
import type { SuggestionFilter } from "../admin/suggestions";
import { PAGES, pageViews, viewHash, viewLabel, type ViewId } from "../admin/views";
import { REASON_WORDS, type CaseMark, type CriticalTicket, type ReleaseCheck } from "./calls";
import {
  chatFeed,
  closedChatFeed,
  countWords,
  ideaFeed,
  KIND_LABEL,
  photoFeed,
  reportFeed,
  sortRows,
  ticketFeed,
  type CaseRow,
  type Feed,
  type RowKind,
} from "./feeds";
import type { Desk, Screen, Topics } from "./frame";
import { btn, critMark, errorBox, face, ic, link, quiet, Region, skeleton, when } from "./parts";
import { caseHash, casesHash, playerHash } from "./route";
import { PlayerSearch } from "./search";

/** The four places of the menu: Now, Cases, Players and More. */

const sentence = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);
const NUMBER = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
const ICONS: Readonly<Record<RowKind, Parameters<typeof ic>[0]>> = { game: "cases", discord: "cases", chat: "cases", photo: "photo", idea: "idea" };

const HAND_WORDS = { with: "With Claude", back: "Back from Claude" } as const;

const rowItem = (row: CaseRow, kind: boolean, mark?: CaseMark): HTMLElement =>
  h(
    "li",
    {},
    h(
      "a",
      { attrs: { href: caseHash(row.key), "data-key": row.key } },
      face(row.who, ICONS[row.kind], row.critical ? "crit" : ""),
      h("span", {}, h("strong", {}, row.title), h("small", {}, kind ? `${KIND_LABEL[row.kind]}. ` : "", row.words)),
      h("span", { class: "end" }, row.critical ? critMark() : row.news ? h("span", { class: "mark high" }, row.news) : null, mark?.hand ? h("span", { class: `mark ${mark.hand}` }, HAND_WORDS[mark.hand]) : null, mark && mark.players > 1 ? h("small", {}, `${mark.players} players`) : null, h("small", {}, row.status), h("small", {}, when(row.at))),
      ic("chev", 18),
    ),
  );

/** Whether a release may go: the server's own answer, with "cannot tell" as its own state. */
export const gate = (check: ReleaseCheck | null, error: string | null): HTMLElement => {
  const box = (look: string, icon: Parameters<typeof ic>[0], title: string, ...words: Child[]): HTMLElement =>
    h("div", { class: `gate ${look}` }, ic(icon, 20), h("div", {}, h("p", {}, h("strong", {}, title), " ", ...words)));
  if (!check) return error ? box("unsure", "ask", "Cannot tell if a release is safe.", `The check could not be read: ${error}`) : box("unsure", "ask", "Checking if a release is safe…");
  const doubts = check.doubts.length ? h("ul", {}, ...check.doubts.map((doubt) => h("li", {}, doubt))) : null;
  let element: HTMLElement;
  if (check.verdict === "blocked") {
    const n = check.critical.length;
    element = box("shut", "lock", "The next release is blocked.", `${plural(n, "critical case is", "critical cases are")} open. Open each one and set it to solved, or to not critical, to lift the block. You can still decide to release anyway.`);
  } else if (check.verdict === "clear") element = box("free", "ok", "Nothing blocks a release.", "No critical case is open.");
  else element = box("unsure", "ask", "Cannot tell if a release is safe.", "No critical case is known, but some may have been missed:");
  if (doubts) element.lastElementChild!.append(check.verdict === "blocked" ? h("p", {}, "There may be more:") : "", doubts, h("p", {}, h("a", { class: "link", attrs: { href: "/admin#discordbot", "data-key": "bot" } }, "Look at the Discord bot")));
  return element;
};

export class NowScreen implements Screen {
  readonly title = "Now";
  readonly element: HTMLElement;
  private readonly region = new Region(h("div", {}));

  constructor(private readonly desk: Desk) {
    this.element = h("main", { class: "col brief" }, this.region.element);
    this.casesChanged();
  }

  refresh(): Promise<void> {
    return Promise.resolve();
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
      gate(release, releaseError),
      criticals.length ? h("ol", { class: "crits" }, ...criticals.map((ticket, i) => this.critical(ticket, i === 0))) : null,
      back.length ? h("h2", {}, "Back from Claude") : null,
      back.length ? h("ul", { class: "wait" }, ...back.map((row) => rowItem(row, true, open.marks.get(row.key)))) : null,
      rest.length ? h("h2", {}, more ? `${rest.length}+ can wait` : `${rest.length} can wait`) : null,
      rest.length ? h("ul", { class: "wait" }, ...rest.slice(0, 12).map((row) => rowItem(row, true, open.marks.get(row.key)))) : null,
      rest.length > 12 || more ? h("p", { class: "pad" }, link("#/cases", `See all cases (${total})`)) : null,
      away.length ? h("h2", {}, "With Claude") : null,
      away.length ? h("ul", { class: "wait" }, ...away.slice(0, 6).map((row) => rowItem(row, true, open.marks.get(row.key)))) : null,
      away.length > 6 ? h("p", { class: "pad" }, link(casesHash("claude"), `See all ${away.length}`)) : null,
      suggestions > 0 ? h("p", { class: "today" }, link(casesHash("ideas"), `${plural(suggestions, "suggestion")} from Discord ${suggestions === 1 ? "has" : "have"} no tag yet`)) : null,
      h("p", { class: "today" }, "Server health, cheat checks and the service account's questions are not here yet: ", h("a", { attrs: { href: "/admin", "data-key": "old" } }, "the old dashboard"), " has them."),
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
      face(ticket.player?.username ?? null, "warn", "big"),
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
  ["claude", "With Claude"],
  ["ideas", "Suggestions"],
  ["closed", "Closed"],
] as const;
type Show = (typeof SHOWS)[number][0];

const IDEA_FILTERS: readonly (readonly [SuggestionFilter, string])[] = [
  ["open", "To decide"],
  ["under_review", "Under review"],
  ["planned", "Planned"],
  ["not_doing", "Not doing"],
  ["already_exists", "Already exists"],
  ["all", "All"],
];

const SEARCH_MS = 300;

export class CasesScreen implements Screen {
  readonly title = "Cases";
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
    this.show = SHOWS.find(([id]) => id === name)?.[0] ?? "open";
    this.ideas = IDEA_FILTERS.find(([id]) => id === idea)?.[0] ?? "open";
    this.q = q;
    this.input = h("input", { attrs: { id: "case-search", type: "search", autocomplete: "off", placeholder: "Search these cases", "aria-label": "Search in the cases" } });
    this.input.value = q;
    this.input.addEventListener("input", () => {
      window.clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.search(), SEARCH_MS);
    });
    this.element = h(
      "main",
      { class: "col" },
      h("header", { class: "pagehead" }, h("h1", {}, "Cases"), h("div", { class: "search" }, h("label", {}, ic("search", 18), this.input))),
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
      this.own = q !== undefined;
      const sets: Record<Exclude<Show, "closed" | "ideas">, Feed[]> = { open: [game, ...discord, chat, photos], critical: [game, ...discord], claude: [], game: [game], discord, chat: [chat], photos: [photos] };
      feeds = sets[this.show];
    }
    this.feeds = feeds;
    if (this.own) for (const feed of feeds) void feed.refresh();
    this.draw();
  }

  private rows(): CaseRow[] {
    const { open } = this.desk;
    const q = this.q.toLowerCase();
    // Chat and photo reports have no search on the server: what is loaded is searched here.
    const found = (row: CaseRow): boolean => !q || (row.kind !== "chat" && row.kind !== "photo") || `${row.title} ${row.words} ${row.who ?? ""}`.toLowerCase().includes(q);
    const rows = this.feeds.flatMap((feed) => feed.rows).filter(found);
    if (this.show === "ideas") return rows;
    if (this.show === "critical") return open.criticals().filter((row) => !q || `${row.title} ${row.words} ${row.who ?? ""}`.toLowerCase().includes(q));
    if (this.show === "claude") return open.handed().filter((row) => !q || `${row.title} ${row.words}`.toLowerCase().includes(q));
    if (this.show === "open" && !q) return open.rows();
    return sortRows(rows);
  }

  private draw(): void {
    const ideas = this.desk.open.ideas.total ?? this.desk.open.ideas.rows.length;
    this.filters.show([this.show, this.ideas, this.q, ideas], () => [
      h("nav", { class: "filters", attrs: { "aria-label": "Which cases" } }, ...SHOWS.map(([id, words]) => h("a", { attrs: { href: casesHash(id, this.q), "data-key": `show-${id}`, ...(id === this.show ? { "aria-current": "true" } : {}) } }, words, id === "ideas" && ideas ? h("b", {}, String(ideas)) : null))),
      this.show === "ideas"
        ? h("nav", { class: "filters sub", attrs: { "aria-label": "Which suggestions" } }, ...IDEA_FILTERS.map(([id, words]) => h("a", { attrs: { href: casesHash(id === "open" ? "ideas" : `ideas.${id}`, this.q), "data-key": `idea-${id}`, ...(id === this.ideas ? { "aria-current": "true" } : {}) } }, words)))
        : null,
    ]);
    const critical = this.show === "critical";
    const loading = critical ? this.desk.open.release === null && this.desk.open.releaseError === null : this.feeds.some((feed) => feed.state === "new");
    const failed = critical ? (this.desk.open.releaseError ? [this.desk.open.releaseError] : []) : this.feeds.filter((feed) => feed.state === "failed").map((feed) => feed.error);
    const rows = this.rows();
    const more = !critical && this.feeds.some((feed) => feed.more);
    const partly = this.q !== "" && this.feeds.some((feed) => feed.more && feed.rows.some((row) => row.kind === "chat" || row.kind === "photo"));
    const { marks } = this.desk.open;
    this.list.show([rows, [...marks.values()], loading, failed.length, more, partly, new Date().toDateString()], () => [
      failed.length ? errorBox(`${failed.length === 1 ? "A list" : `${failed.length} lists`} could not be read: ${errorWords(failed[0])}`, () => void (this.own ? this.refresh("all") : this.desk.open.refresh("all"))) : null,
      rows.length ? h("ul", { class: "wait" }, ...rows.map((row) => rowItem(row, this.show === "open" || this.show === "closed" || this.show === "discord" || this.show === "claude", marks.get(row.key)))) : null,
      loading ? skeleton() : rows.length === 0 && !failed.length ? h("p", { class: "quiet pad" }, this.q ? `Nothing here has “${this.q}”.` : critical ? "No critical case is open." : this.show === "claude" ? "No case is with Claude." : "Nothing here.") : null,
      partly ? quiet("Chat and photo reports are searched only among those loaded so far.") : null,
      more ? h("p", { class: "pad" }, btn("Show more", () => void Promise.all(this.feeds.filter((feed) => feed.more).map((feed) => feed.showMore())), { key: "more" })) : null,
    ]);
  }
}

export class PlayersScreen implements Screen {
  readonly title = "Players";
  readonly element: HTMLElement;

  constructor(lately: readonly { userid: number; username: string }[]) {
    this.element = h(
      "main",
      { class: "col tool" },
      h("header", { class: "pagehead" }, h("h1", {}, "Players")),
      new PlayerSearch("Name, earlier name or number", false).element,
      lately.length ? h("h2", {}, "Opened lately") : null,
      lately.length ? h("ul", { class: "plist" }, ...lately.map((player) => h("li", {}, link(playerHash(player.userid), face(player.username, "players"), h("span", {}, h("strong", {}, player.username), h("small", {}, `Number ${player.userid}`)), ic("chev"))))) : null,
    );
  }

  refresh(): Promise<void> {
    return Promise.resolve();
  }
}

/** Today's pages that already have a place here. */
const REBUILT: ReadonlySet<ViewId> = new Set<ViewId>(["home", "moderation", "photos", "find", "attacks", "bugs", "suggestions", "shiny"]);

/** Everything not rebuilt yet, on today's dashboard: its own list of pages, so none is left out. */
export class MoreScreen implements Screen {
  readonly title = "More";
  readonly element: HTMLElement;

  constructor() {
    const item = (view: ViewId): HTMLElement => h("li", {}, link(`/admin${viewHash(view)}`, h("strong", {}, viewLabel(view)), ic("chev")));
    const groups = PAGES.map(([id, label]) => [label, pageViews(id).filter((view) => !REBUILT.has(view))] as const).filter(([, views]) => views.length > 0);
    this.element = h(
      "main",
      { class: "col tool wide" },
      h("header", { class: "pagehead" }, h("h1", {}, "More")),
      h("p", { class: "lede" }, "These open on the old dashboard until they are rebuilt here."),
      h(
        "div",
        { class: "moregrid" },
        ...groups.map(([label, views]) => h("section", {}, h("h2", {}, label), h("ul", {}, ...views.map(item)))),
        h("section", {}, h("h2", {}, "As they are today"), h("p", { class: "quiet" }, "These have a place here now. The old pages still work."), h("ul", {}, ...[...REBUILT].map(item))),
      ),
    );
  }

  refresh(): Promise<void> {
    return Promise.resolve();
  }
}

