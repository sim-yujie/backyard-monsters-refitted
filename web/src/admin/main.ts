import "./admin.css";
import { checkReplaysBlock } from "./checkReplay";
import { restoreStoredSession } from "@/api/auth";
import { ApiError } from "@/api/http";
import { SESSION_STORAGE_KEY } from "@/config";
import {
  adoptNewerSignIn,
  failureKind,
  fetchAnnouncements,
  fetchBugReports,
  fetchHealth,
  fetchModerators,
  fetchMe,
  fetchOverview,
  type AdminHealthReport,
  type BugReportSummary,
  type DashboardSection,
  type InboxList,
  type StatsOverview,
} from "./api";
import { AnnouncementsView } from "./announcements";
import { AttackLogSection } from "./attacks";
import { FlaggedSection } from "./flagged";
import { SuspiciousSection } from "./suspicious";
import { WatchView } from "./watch";
import { BugsView } from "./bugs";
import { ChatPanel } from "./chat";
import { EverydayWastelandView } from "./everydayWasteland";
import { PepeEmojisView } from "./pepeEmojis";
import { TelegramBridgeView } from "./telegramBridge";
import { h, replace, type Child } from "./dom";
import { ErrorsView } from "./errors";
import { ModerationView } from "./moderation";
import { ModeratorsView } from "./moderators";
import { ChatFilterView } from "./chatFilter";
import { ModStepsView } from "./modSteps";
import { ModMailSection } from "./modmail";
import { PhotosView } from "./photos";
import { homeSplitWords } from "./evidence";
import { ago, count, dateTime, plural } from "./format";
import { icon } from "./icons";
import { topItems, verdict, type TopItem } from "./problems";
import {
  mark,
  renderActivity,
  renderHealth,
  renderPlayers,
  type ErrorReading,
  type Level,
} from "./sections";
import { showNotFound } from "./notFound";
import { QueueView } from "./queue";
import { ServerFundView } from "./serverFund";
import { ShinyView } from "./shiny";
import { DominionSeasonView } from "./dominion";
import { EventsView, liveLine, type EventsCalls } from "./events";
import { fetchLive, type LiveSummary } from "./eventsApi";
import { MaintenanceView } from "./maintenance";
import { DiscordBotView } from "./discordBot";
import { DiscordLinkView } from "./discordLink";
import { ServiceAccountView } from "./serviceAccount";
import { SuggestionsView } from "./suggestions";
import { MonstersView } from "./monsters";
import { applyTheme, readTheme, themePicker } from "./theme";
import { linkedDesk } from "./toDesk";
import {
  PAGES,
  ScrollMemory,
  VIEWS,
  isView,
  pageHome,
  pageIcon,
  pageLabel,
  pageLede,
  pageOf,
  pageViews,
  MORE_VIEWS,
  PHONE_MORE_VIEWS,
  readRoute,
  viewElementId,
  viewHash,
  viewLabel,
  type PageId,
  type ViewId,
  type ViewParams,
} from "./views";

/**
 * The owner's dashboard at /admin (docs/design/admin-dashboard-api.md). It
 * uses the game's sign-in from this browser. Anyone but the owner, signed in
 * or not, sees only "Not found", the same as any unknown page: the server
 * answers them 404 and the page shows nothing more.
 *
 * Seven pages in the menu (owner, 8 Nov 2026, built on Codex astra's
 * mock-up; Events since 30 Nov 2026): Home, Moderation, Player support,
 * Announcements, Events, Game activity and Server health (`views.ts`). A page with several parts shows them as
 * tabs under its title; each part is a view the address names (`#errors`,
 * `#bugs?list=working`, `#moderation?player=12`), so the browser's Back goes
 * to the view before and a Telegram alert can link one (`#health`,
 * `#backups`, `#errors`, `#bugs`, or a report: `?bug=<id>`). A computer lists
 * the pages down the left; a phone has a Menu button that opens them in two
 * columns. Views stay in the page while hidden: a search typed, a filter
 * picked or a report opened is still there on coming back, and each view
 * keeps its scroll position. The menu carries each page's state (players
 * waiting on Moderation, new bug reports on Player support, a mark on Server
 * health when something there needs a look).
 */

/**
 * The server's problem sections, all on the one Server health page since
 * dash-v2c (8 Nov 2026): its mark is the worst of them.
 */
const HEALTH_SECTIONS = ["health", "backups", "errors"] as const;

/** Views with a list and an opened item side by side: they get a wider page. */
const WIDE_VIEWS: ReadonlySet<ViewId> = new Set<ViewId>(["moderation", "bugs", "suspicious"]);

const RANGES = [
  [30, "30 days"],
  [90, "90 days"],
  [365, "1 year"],
] as const;

/** Health is checked again this often while the page is open and showing. */
const HEALTH_REFRESH_MS = 60_000;

export { readRoute };

/**
 * DEV ONLY: `?eventsMock=1` runs the Events page, its menu badge and Home's
 * line on a pretend server (eventsDevMock.ts), for building and pictures
 * without the real one. A production build drops it (`import.meta.env.DEV`).
 */
const eventsMock = import.meta.env.DEV && /[?&]eventsMock=1/.test(location.search);
// The import sits behind the DEV check itself, so a production build leaves the file out.
const mockEvents = import.meta.env.DEV
  ? () => import("./eventsDevMock").then((m) => m.mockCalls)
  : () => Promise.reject(new Error("The pretend events server is for vite only."));
const devEventsCalls: EventsCalls | undefined = eventsMock
  ? {
      fetchSchedule: async () => (await mockEvents()).fetchSchedule(),
      fetchRun: async (ref) => (await mockEvents()).fetchRun(ref),
      checkChange: async (change) => (await mockEvents()).checkChange(change),
      saveChange: async (change, version) => (await mockEvents()).saveChange(change, version),
    }
  : undefined;

/** The worst state among a section's problems, for its link and heading. */
export const sectionLevels = (
  items: readonly TopItem[],
): Partial<Record<DashboardSection, Level>> => {
  const levels: Partial<Record<DashboardSection, Level>> = {};
  for (const item of items) {
    if (levels[item.section] !== "bad") levels[item.section] = item.level;
  }
  return levels;
};

export { showNotFound };

const skeleton = (lines = 3) =>
  h(
    "div",
    { class: "skeleton-group", attrs: { "aria-hidden": "true" } },
    ...Array.from({ length: lines }, () => h("div", { class: "skeleton" })),
  );

interface Section {
  element: HTMLElement;
  body: HTMLElement;
  state: HTMLElement;
}

type SectionId = Exclude<ViewId, "home">;

class Dashboard {
  private range: number = RANGES[0][0];
  private overview: StatsOverview | null = null;
  private readonly toast = h("div", { class: "toast", attrs: { role: "status", hidden: "" } });
  private readonly verdict = h(
    "section",
    { class: "verdict verdict-loading", attrs: { id: "problems", "aria-labelledby": "verdict-title" } },
    h("h2", { attrs: { id: "verdict-title" } }, "Checking the server…"),
    skeleton(2),
  );
  private readonly updated = h("span", { class: "updated" }, "Not checked yet");
  private readonly refreshButton: HTMLButtonElement;
  /** The last health check was refused this browser's sign-in. */
  private signedOut = false;
  private readonly bugs = new BugsView({
    onRoute: (id) => this.openBug(id),
    onList: (list) => this.openBugList(list),
    onError: (message) => this.say(message),
    onSay: (message) => this.say(message),
    onAward: () => void this.shiny.refresh(),
    onChanged: () => void this.loadHealth(),
  });
  private readonly shiny = new ShinyView({
    openReport: (id) => this.openBug(id),
    say: (message) => this.say(message),
  });
  /** Find a player: any player's whole record and every tool (the old Moderation view). */
  private readonly moderation = new ModerationView({
    say: (message) => this.say(message),
    onChanged: () => void this.queue.refresh(),
    watchButton: (player) => this.watch.button(player),
    checkReplays: (userid) => checkReplaysBlock(userid),
  });
  /** Player watch: watched players' live feeds, and the mouse check's switch (`watch.ts`). */
  private readonly watch = new WatchView({
    say: (message) => this.say(message),
    navigate: (id) => {
      location.hash = viewHash("watch", { id: id === null ? null : String(id) });
    },
    openPlayer: (userid) => this.openPlayer(userid),
  });
  private readonly moderators = new ModeratorsView({ say: (message) => this.say(message) });
  private readonly modSteps = new ModStepsView({ say: (message) => this.say(message) });
  private readonly chatFilter = new ChatFilterView({ say: (message) => this.say(message) });
  private readonly attacks = new AttackLogSection({
    say: (message) => this.say(message),
    navigate: ({ player, side, range }) => {
      location.hash = viewHash("attacks", { player, side: side === "both" ? null : side, range: range === "7d" ? null : range });
    },
    openPlayer: (userid) => this.openPlayer(userid),
  });
  /** Players the cheat checks caught (`bym.report`), newest first. */
  private readonly flagged = new FlaggedSection({
    say: (message) => this.say(message),
    onRecent: (recent) => {
      this.recentFlagged = recent;
      this.renderFlaggedState();
      this.renderHomeNeeds();
    },
    openPlayer: (userid) => this.openPlayer(userid),
    openAttacks: (userid) => {
      location.hash = viewHash("attacks", { player: userid });
    },
  });
  /** Likely bots, scripts and extra accounts, from the daily scan (`server/src/services/suspicious/`). */
  private readonly suspicious = new SuspiciousSection({
    say: (message) => this.say(message),
    openPlayer: (userid) => this.openPlayer(userid),
  });
  private readonly modMail = new ModMailSection({
    say: (message) => this.say(message),
    onViewChange: () => undefined,
  });
  /** The Moderation list: player reports and filter catches, one row per player. */
  private readonly queue = new QueueView({
    say: (message) => this.say(message),
    onCount: (counts) => {
      this.inboxCounts = counts;
      this.renderInboxState();
      this.renderHomeNeeds();
    },
    onChanged: () => void this.moderation.refresh(),
    openPlayer: (userid) => this.openPlayer(userid),
    navigate: ({ filter, player, act, tab }) => {
      location.hash = viewHash("moderation", { filter: filter === "all" ? null : filter, player, act, tab });
    },
  });
  /** Players in the Moderation list, by list, or null before they are read. */
  private inboxCounts: InboxList["counts"] | null = null;
  /** Players the cheat checks caught with a real entry this week (`flagged.ts`, `recentFlagged`), or null before read. */
  private recentFlagged: number | null = null;
  /** Photo reports (beta 7): reported profile photos, a tab of Moderation. */
  private readonly photos = new PhotosView({
    say: (message) => this.say(message),
    onCount: (open) => {
      this.openPhotos = open;
      this.renderPhotoState();
      this.renderInboxState();
      this.renderHomeNeeds();
    },
    openPlayer: (userid) => this.openPlayer(userid),
  });
  /** Players with open photo reports, or null before they are read. */
  private openPhotos: number | null = null;
  private readonly chat = new ChatPanel({
    openPlayer: (userid) => this.openPlayer(userid),
    say: (message) => this.say(message),
  });
  /** The global chat's Telegram bridge switch, under the chat on the Chat page (`telegramBridge.ts`). */
  private readonly telegramBridge = new TelegramBridgeView({ say: (message) => this.say(message) });
  /** The Pepe emojis' switch, last on the Chat page (`pepeEmojis.ts`). */
  private readonly pepeEmojis = new PepeEmojisView({ say: (message) => this.say(message) });
  /** The everyday Frozen Wasteland's switch, last on the Events page (`everydayWasteland.ts`). */
  private readonly everydayWasteland = new EverydayWastelandView({ say: (message) => this.say(message) });
  /** Players' suggestions from Discord (`suggestions.ts`), and the bot that reads them (`discordBot.ts`). */
  private readonly suggestions = new SuggestionsView({
    say: (message) => this.say(message),
    onFilter: (show) => history.replaceState(null, "", viewHash("suggestions", { show })),
  });
  private readonly discord = new DiscordBotView({
    say: (message) => this.say(message),
    onSwitch: () => void this.suggestions.refresh(),
  });
  /** "Connect Discord", under the bot on the same page (`discordLink.ts`). */
  private readonly discordLink = new DiscordLinkView({ say: (message) => this.say(message) });
  /** The service account: its switch, what waits for the owner and its log (`serviceAccount.ts`). */
  private readonly service = new ServiceAccountView({
    say: (message) => this.say(message),
    onWaiting: (count) => this.renderServiceState(count),
  });
  private readonly announcements = new AnnouncementsView({ say: (message) => this.say(message) });
  /** The server fund's two numbers (owner, 15 Dec 2026), a tab of Announcements. */
  private readonly serverFund = new ServerFundView({ say: (message) => this.say(message) });
  /**
   * The Events page (owner, 30 Nov 2026: mock-up A, the Agenda): every event
   * in one schedule. Read the first time it is opened; its running events
   * set the menu badge and Home's "Live events" line too.
   */
  private readonly events = new EventsView({
    say: (message) => this.say(message),
    ...(devEventsCalls ? { calls: devEventsCalls } : {}),
    onLive: (running, now) =>
      this.setLive({ now, count: running.length, running: running.map((r) => ({ ref: r.ref, name: r.name, kind: r.kind, endsAt: r.endsAt, playersToday: r.live?.playersToday ?? null })) }),
  });
  /** Monster Dominion's season, under the schedule. */
  private readonly dominion = new DominionSeasonView({ say: (message) => this.say(message) });
  private async refreshDiscord(): Promise<void> {
    await Promise.all([this.discord.refresh(), this.discordLink.refresh()]);
  }
  /** Whether the Events page has read the schedule once. */
  private eventsRead = false;
  /** The events running now, for the menu badge and Home, or null before they are read. */
  private live: LiveSummary | null = null;
  /** Home's live announcements and chat moderators, kept so the live events line can be redrawn alone. */
  private aroundAnnouncements: { id: number; title: string; endsAt: string | null }[] | null = null;
  private aroundModerators: number | null = null;
  /** The maintenance switch (owner, 22 Nov 2026), at the top of Server health. */
  private readonly maintenance = new MaintenanceView({ say: (message) => this.say(message) });
  /** Game activity's Monsters tab (owner, 23 Nov 2026), loaded the first time it is opened. */
  private readonly monsters = new MonstersView();
  private readonly errors = new ErrorsView(
    (message) => this.say(message),
    (totals, buckets) => {
      this.errorReading = { totals, buckets, at: new Date().toISOString() };
      this.renderServer();
    },
  );
  /** The last health report and error totals, for the Server health page. */
  private report: AdminHealthReport | null = null;
  private errorReading: ErrorReading | null = null;
  /** The error list, below Server health's cards. */
  private readonly errorsBox = h(
    "section",
    { class: "panel server-errors", attrs: { id: "health-errors", "aria-labelledby": "health-errors-title" } },
    h("h2", { class: "section-title", attrs: { id: "health-errors-title" } }, "Recorded errors"),
    this.errors.element,
  );
  private readonly sections: Record<SectionId, Section>;
  private readonly home: HTMLElement;
  private readonly nav: HTMLElement;
  private readonly menuButton: HTMLButtonElement;
  private readonly topbar: HTMLElement;
  /** Each page's menu link. */
  private readonly pageLinks = new Map<PageId, HTMLAnchorElement>();
  /** Each view's tab links under its page title: their state badges follow the view. */
  private readonly links = new Map<ViewId, HTMLAnchorElement[]>();
  private view: ViewId = "home";
  private readonly scrolls = new ScrollMemory();
  private newBugs: number | null = null;
  /** The newest new bug reports, for Home. */
  private newBugList: BugReportSummary[] = [];
  /** Reports with a player's answer the owner has not opened. */
  private bugReplies: BugReportSummary[] = [];
  /** Whether the owner opened the status strip's problems. */
  private statusOpen: boolean | null = null;
  private readonly homeNeeds = h("div", { class: "two-cols", attrs: { id: "home-needs" } });
  private readonly todayBox = h("div", { class: "metrics", attrs: { "aria-label": "Today so far" } });
  private readonly aroundBox = h("div", { class: "panel", attrs: { id: "home-around" } });
  /** Which problems' "What to do" is open, kept across the minutely refresh. */
  private openFixes: Set<string> | null = null;
  private toastTimer = 0;

  constructor(username: string) {
    const rangeButtons = h(
      "div",
      { class: "segmented", attrs: { role: "group", "aria-label": "How far back the charts go" } },
      ...RANGES.map(([days, label]) =>
        h(
          "button",
          {
            class: "seg",
            attrs: {
              type: "button",
              "aria-pressed": String(days === this.range),
              "data-days": String(days),
            },
            onClick: () => void this.setRange(days),
          },
          label,
        ),
      ),
    );

    this.nav = h(
      "nav",
      { class: "nav", attrs: { id: "views-nav", "aria-label": "Pages" } },
      ...PAGES.map(([id]) => {
        const link = h(
          "a",
          { class: "nav-link", attrs: { href: viewHash(pageHome(id)), "data-page": id } },
          icon(pageIcon(id), 20),
          h("span", { class: "nav-label" }, pageLabel(id)),
          h("span", { class: "nav-state" }),
        );
        link.addEventListener("click", () => this.setMenu(false));
        this.pageLinks.set(id, link);
        return link;
      }),
    );
    this.menuButton = h(
      "button",
      {
        class: "button quiet menu-toggle",
        attrs: { type: "button", "aria-expanded": "false", "aria-controls": "views-nav" },
        onClick: () => this.setMenu(this.menuButton.getAttribute("aria-expanded") !== "true"),
      },
      icon("menu", 18),
      h("span", {}, "Menu"),
    );

    const section = (id: SectionId, ...extra: HTMLElement[]): Section => {
      const page = pageOf(id);
      const views = pageViews(page);
      const body = h("div", { class: "section-body", attrs: { id: `${id}-body` } }, skeleton());
      const state = h("span", { class: "section-state" });
      const tabLink = (view: ViewId, extra = ""): HTMLElement => {
        const link = h(
          "a",
          {
            class: `subnav-link${extra}`,
            attrs: { href: viewHash(view), "data-view": view, ...(view === id ? { "aria-current": "page" } : {}) },
          },
          h("span", {}, viewLabel(view)),
          h("span", { class: "nav-state" }),
        );
        const list = this.links.get(view) ?? [];
        list.push(link);
        this.links.set(view, list);
        return link;
      };
      // The row's tabs, then "More" with the rest (and on a phone, the PHONE_MORE_VIEWS too).
      const later = views.filter((view) => MORE_VIEWS.has(view) || PHONE_MORE_VIEWS.has(view));
      const more = later.length
        ? h(
            "details",
            {
              class: `subnav-more${MORE_VIEWS.has(id) ? " is-current" : ""}${later.includes(id) ? " is-phone-current" : ""}${later.some((view) => MORE_VIEWS.has(view)) ? "" : " is-phone-only"}`,
            },
            h(
              "summary",
              { class: "subnav-link subnav-more-button" },
              h("span", { class: "more-wide" }, MORE_VIEWS.has(id) ? viewLabel(id) : "More"),
              h("span", { class: "more-phone" }, later.includes(id) ? viewLabel(id) : "More"),
              h("span", { class: "more-dot", attrs: { "aria-hidden": "true" } }),
              icon("chevron", 14),
            ),
            h(
              "div",
              { class: "subnav-menu" },
              ...later.map((view) => tabLink(view, MORE_VIEWS.has(view) ? "" : " is-phone-only")),
            ),
          )
        : null;
      const subnav =
        views.length > 1
          ? h(
              "nav",
              { class: "subnav", attrs: { "aria-label": `${pageLabel(page)} parts` } },
              ...views.filter((view) => !MORE_VIEWS.has(view)).map((view) => tabLink(view, PHONE_MORE_VIEWS.has(view) ? " is-wide-only" : "")),
              more,
            )
          : null;
      const element = h(
        "section",
        {
          class: `section view${WIDE_VIEWS.has(id) ? " is-wide" : ""}`,
          attrs: { id: viewElementId(id), "data-view": id, "data-page": page, "aria-labelledby": `${id}-title`, hidden: "" },
        },
        h(
          "header",
          { class: "page-heading" },
          h("h1", { attrs: { id: `${id}-title` } }, pageLabel(page), state, ...extra),
          pageLede(page) ? h("p", {}, pageLede(page)) : null,
          subnav,
        ),
        body,
      );
      return { element, body, state };
    };
    this.sections = {
      moderation: section("moderation"),
      photos: section("photos"),
      find: section("find"),
      attacks: section("attacks"),
      flagged: section("flagged"),
      suspicious: section("suspicious"),
      watch: section("watch"),
      moderators: section("moderators"),
      chatfilter: section("chatfilter"),
      modmail: section("modmail"),
      bugs: section("bugs"),
      shiny: section("shiny"),
      chat: section("chat"),
      suggestions: section("suggestions"),
      discord: section("discord"),
      service: section("service"),
      announcements: section("announcements"),
      serverfund: section("serverfund"),
      events: section("events"),
      players: section("players", rangeButtons),
      activity: section("activity"),
      monsters: section("monsters", this.monsters.picker),
      health: section("health"),
    };
    replace(this.sections.moderation.body, this.queue.element);
    replace(this.sections.photos.body, this.photos.element);
    replace(this.sections.find.body, this.moderation.element);
    replace(this.sections.bugs.body, this.bugs.element);
    replace(this.sections.attacks.body, this.attacks.element);
    replace(this.sections.flagged.body, this.flagged.element);
    replace(this.sections.suspicious.body, this.suspicious.element);
    replace(this.sections.watch.body, this.watch.element);
    replace(this.sections.moderators.body, this.moderators.element, this.modSteps.element);
    replace(this.sections.chatfilter.body, this.chatFilter.element);
    replace(this.sections.modmail.body, this.modMail.element);
    replace(this.sections.chat.body, this.chat.element, this.telegramBridge.element, this.pepeEmojis.element);
    replace(this.sections.shiny.body, this.shiny.element);
    replace(this.sections.suggestions.body, this.suggestions.element);
    replace(this.sections.discord.body, this.discord.element, this.discordLink.element);
    replace(this.sections.service.body, this.service.element);
    replace(this.sections.announcements.body, this.announcements.element);
    replace(this.sections.serverfund.body, this.serverFund.element);
    replace(this.sections.events.body, this.events.element, this.dominion.element, this.everydayWasteland.element);
    // "+ Schedule event" beside the page title.
    const eventsTitle = this.sections.events.element.querySelector(".page-heading h1");
    if (eventsTitle) {
      const row = h("div", { class: "ev-head-row" });
      eventsTitle.replaceWith(row);
      row.append(eventsTitle, this.events.headButton);
    }
    replace(this.sections.health.body, this.maintenance.element, this.errorsBox);
    replace(this.sections.monsters.body, this.monsters.element);
    // Since when monsters are counted, under the page's own line.
    this.sections.monsters.element.querySelector(".page-heading .subnav")?.before(this.monsters.counting);

    this.home = h(
      "section",
      { class: "view home", attrs: { id: viewElementId("home"), "data-view": "home", "aria-labelledby": "home-title", hidden: "" } },
      h(
        "header",
        { class: "page-heading" },
        h("h1", { attrs: { id: "home-title" } }, "Home"),
        h("p", {}, `Signed in as ${username}.`),
      ),
      h("h2", { class: "section-title" }, "What needs you now"),
      this.homeNeeds,
      h("div", { class: "health-summary" }, this.verdict),
      h("div", { class: "home-section" }, h("h2", { class: "section-title" }, "Today so far"), h("div", { class: "panel" }, this.todayBox)),
      h("div", { class: "home-section" }, h("h2", { class: "section-title" }, "Around the backyard"), this.aroundBox),
    );
    this.renderHomeNeeds();
    this.renderToday();
    this.renderAround();

    this.refreshButton = h(
      "button",
      {
        class: "button quiet refresh",
        attrs: { type: "button" },
        onClick: () => void this.loadAll(),
      },
      icon("refresh", 18),
      h("span", {}, "Refresh"),
    );
    this.topbar = h(
      "header",
      { class: "topbar" },
      h("span", { class: "mobile-brand" }, "BYMR dashboard"),
      h("span", { class: "desktop-meta small" }, `Signed in as ${username}`),
      h("div", { class: "top-actions" }, this.updated, this.refreshButton, themePicker(), this.menuButton),
    );

    document.title = "BYMR dashboard";
    document.body.className = "admin-body v2";
    replace(
      document.body,
      h(
        "div",
        { class: "shell" },
        h(
          "aside",
          { class: "side" },
          h("div", { class: "brand" }, h("strong", {}, "BYMR dashboard"), h("p", {}, "Backyard Monsters Revamped")),
          this.nav,
        ),
        h(
          "div",
          { class: "main-col" },
          this.topbar,
          h(
            "main",
            { class: "page" },
            h("p", { class: "to-desk" }, "Everything here is on the new dashboard now. ", h("a", { attrs: { href: "/desk" } }, "Open it")),
            this.home,
            ...VIEWS.filter(([id]) => id !== "home").map(([id]) => this.sections[id as SectionId].element),
          ),
        ),
      ),
      this.toast,
    );

    // The address names the view: a nav link, "See Server", a Telegram alert, Back.
    window.addEventListener("hashchange", () => this.route());
    window.addEventListener("popstate", () => this.route());
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        this.setMenu(false);
        this.closeMore(null);
      }
    });
    // A tab row's More closes on a press outside it, or on one of its tabs.
    document.addEventListener("click", (event) => {
      const target = event.target instanceof Element ? event.target : null;
      this.closeMore(target?.closest(".subnav-menu a") ? null : (target?.closest(".subnav-more") ?? null));
    });
    window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void this.loadHealth();
      void this.loadLive();
      // A run that has started becomes locked: the open Events page reads again (not while a sheet is open).
      if (this.view === "service") void this.service.refresh();
      if (this.view === "events" && this.eventsRead && !this.events.hasSheet) {
        void this.events.refresh();
        void this.dominion.refresh();
      }
      if (this.view === "discord") void this.refreshDiscord();
      if (this.view === "bugs") void this.bugs.poll();
    }, HEALTH_REFRESH_MS);
    // Back on this tab: news from while it was hidden shows at once.
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible") return;
      void this.loadHealth();
      if (this.view === "bugs") void this.bugs.poll();
    });
    // The game signing in again in another tab ends the token this page
    // started with and saves the new one; take it up straight away.
    window.addEventListener("storage", (event) => {
      if (event.key !== SESSION_STORAGE_KEY) return;
      if (adoptNewerSignIn() || this.signedOut) void this.loadAll();
    });
  }

  async start(): Promise<void> {
    const route = readRoute(location.search, location.hash);
    this.show(route.view, route.params);
    // The errors list loads with the stats, whose daily counts its charts use.
    await Promise.all([
      this.loadHealth(),
      this.loadStats(),
      this.queue.show(route.view === "moderation" ? route.params : {}),
      this.loadAround(),
      this.bugs.show(route.bug, route.view === "bugs" ? route.params : {}),
      this.moderation.refresh(),
      route.view === "attacks" ? this.attacks.show(route.params) : Promise.resolve(),
      route.view === "monsters" ? this.monsters.show() : Promise.resolve(),
      this.flagged.refresh(),
      this.suspicious.refresh(),
      this.watch.refresh().then(() => (route.view === "watch" ? this.watch.show(route.params) : undefined)),
      this.moderators.refresh(),
      this.modSteps.refresh(),
      this.chatFilter.refresh(),
      this.modMail.refresh(),
      this.telegramBridge.refresh(),
      this.pepeEmojis.refresh(),
      this.everydayWasteland.refresh(),
      this.shiny.refresh(),
      this.announcements.refresh(),
      this.serverFund.refresh(),
      this.photos.refresh(),
      this.loadLive(),
      route.view === "events" ? this.readEvents(route.params) : Promise.resolve(),
      this.maintenance.refresh(),
      this.service.refresh(),
      route.view === "suggestions" ? this.suggestions.show(route.params) : Promise.resolve(),
      route.view === "discord" ? this.refreshDiscord() : Promise.resolve(),
    ]);
  }

  /** Shows the view the address names, with what it asks for. */
  private route(): void {
    const route = readRoute(location.search, location.hash);
    this.show(route.view, route.params);
    if (route.view === "bugs") void this.bugs.show(route.bug, route.params);
    if (route.view === "moderation") void this.queue.show(route.params);
    if (route.view === "suggestions") void this.suggestions.show(route.params);
    if (route.view === "discord") void this.refreshDiscord();
    if (route.view === "attacks") void this.attacks.show(route.params);
    if (route.view === "monsters") void this.monsters.show();
    // The live feed is open only while its tab is.
    if (route.view === "watch") void this.watch.show(route.params);
    else this.watch.leave();
    if (route.view === "events") {
      if (this.eventsRead) this.events.openFromAddress(route.params);
      else void this.readEvents(route.params);
    }
  }

  /** Reads the schedule for the Events page (the first time it opens), then opens what the address names. */
  private async readEvents(params: ViewParams = {}): Promise<void> {
    this.eventsRead = true;
    this.events.openFromAddress(params);
    await Promise.all([this.events.refresh(), this.dominion.refresh()]);
  }

  /** The events running now (cheap, cached 60 s on the server): the menu badge and Home's line. */
  private async loadLive(): Promise<void> {
    try {
      const live = eventsMock ? await (await mockEvents()).fetchLive() : await fetchLive();
      if (live && Array.isArray(live.running)) this.setLive(live);
    } catch {
      // Not read: the badge and Home's line stay as they were.
    }
  }

  private setLive(live: LiveSummary): void {
    this.live = live;
    const count = live.count;
    const text = String(count);
    this.setPageBadge(
      "events",
      count ? () => h("span", { class: "count" }, text, h("span", { class: "sr-only" }, count === 1 ? " live event" : " live events")) : null,
    );
    this.renderAround();
  }

  /**
   * Shows one view and hides the rest. Leaving a view keeps its scroll
   * position; coming back puts it back.
   */
  private show(view: ViewId, _params: ViewParams): void {
    const before = this.view;
    const changed = before !== view;
    if (changed) this.scrolls.save(before, window.scrollY);
    this.view = view;
    this.home.hidden = view !== "home";
    for (const [id] of VIEWS) {
      if (id !== "home") this.sections[id as SectionId].element.hidden = id !== view;
    }
    const page = pageOf(view);
    for (const [id, link] of this.pageLinks) {
      if (id === page) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    this.setMenu(false);
    // Back (or a menu link) from Events closes an open Events sheet: it hangs off the body.
    if (view !== "events" && this.events.hasSheet) this.events.closeSheet();
    // A phone's tab row scrolls sideways: bring the open tab into view (neon, 24 Nov 2026).
    if (view !== "home") {
      const tab = this.sections[view as SectionId].element.querySelector<HTMLElement>(".subnav [aria-current='page']");
      try {
        tab?.scrollIntoView?.({ inline: "center", block: "nearest" });
      } catch {
        // An old browser without the options: the row stays where it was.
      }
    }
    document.title = view === "home" ? "BYMR dashboard" : `${viewLabel(view)} · BYMR dashboard`;
    if (changed) window.scrollTo?.(0, this.scrolls.restore(view));
  }

  /** Closes every open tab-row More but `keep`. */
  private closeMore(keep: Element | null): void {
    for (const more of document.querySelectorAll<HTMLDetailsElement>(".subnav-more[open]")) if (more !== keep) more.open = false;
  }

  /** Opens or closes the phone's menu of the six pages. */
  private setMenu(open: boolean): void {
    this.menuButton.setAttribute("aria-expanded", String(open));
    this.nav.closest(".side")?.classList.toggle("is-open", open);
  }

  /** Puts a state badge (or nothing) on a view's tab links. */
  private setBadge(view: ViewId, make: (() => Node) | null): void {
    for (const link of this.links.get(view) ?? []) {
      const badge = link.querySelector(".nav-state");
      if (!badge) continue;
      if (make) replace(badge, make());
      else replace(badge);
    }
  }

  /** Puts a state badge (or nothing) on a page's menu link. */
  private setPageBadge(page: PageId, make: (() => Node) | null): void {
    const badge = this.pageLinks.get(page)?.querySelector(".nav-state");
    if (!badge) return;
    if (make) replace(badge, make());
    else replace(badge);
  }

  private async loadAll(): Promise<void> {
    this.refreshButton.classList.add("is-busy");
    this.refreshButton.disabled = true;
    await Promise.all([
      this.loadHealth(),
      this.loadStats(),
      this.queue.refresh(),
      this.loadAround(),
      this.bugs.refresh(),
      this.moderation.refresh(),
      this.attacks.refresh(),
      this.flagged.refresh(),
      this.suspicious.refresh(),
      this.watch.refresh(),
      this.moderators.refresh(),
      this.modSteps.refresh(),
      this.chatFilter.refresh(),
      this.modMail.refresh(),
      this.telegramBridge.refresh(),
      this.pepeEmojis.refresh(),
      this.everydayWasteland.refresh(),
      this.shiny.refresh(),
      this.serverFund.refresh(),
      this.photos.refresh(),
      this.loadLive(),
      this.eventsRead ? Promise.all([this.events.refresh(), this.dominion.refresh()]) : Promise.resolve(),
      this.maintenance.refresh(),
      this.service.refresh(),
      this.suggestions.refresh(),
      this.refreshDiscord(),
      this.monsters.reload(),
    ]);
    this.refreshButton.classList.remove("is-busy");
    this.refreshButton.disabled = false;
    this.say("Up to date");
  }

  /**
   * The players waiting in the Moderation list on its tab and heading. The
   * Moderation menu link counts them and the open photo reports together, so
   * a reported photo shows from any page.
   */
  private renderInboxState(): void {
    const open = this.inboxCounts?.all ?? null;
    const { state } = this.sections.moderation;
    if (open) {
      const text = String(open);
      const badge = () => h("span", { class: "count" }, text, h("span", { class: "sr-only" }, " waiting"));
      this.setBadge("moderation", badge);
      replace(state, h("span", { class: "chip chip-info" }, open === 1 ? "1 player" : `${text} players`));
    } else {
      this.setBadge("moderation", null);
      replace(state);
    }
    const all = (open ?? 0) + (this.openPhotos ?? 0);
    const allText = String(all);
    this.setPageBadge(
      "moderation",
      all ? () => h("span", { class: "count" }, allText, h("span", { class: "sr-only" }, " waiting")) : null,
    );
  }

  /** The reports the service account left for the owner, on its tab. */
  private renderServiceState(waiting: number): void {
    const text = String(waiting);
    this.setBadge("service", waiting ? () => h("span", { class: "count" }, text, h("span", { class: "sr-only" }, " for you")) : null);
  }

  /** The players flagged this week (real entries only, each once) on the Flagged tab and heading. */
  private renderFlaggedState(): void {
    const recent = this.recentFlagged;
    const { state } = this.sections.flagged;
    if (recent) {
      const text = String(recent);
      this.setBadge("flagged", () => h("span", { class: "count" }, text, h("span", { class: "sr-only" }, " flagged this week")));
      replace(state, h("span", { class: "chip chip-info" }, `${plural(recent, "player")} this week`));
    } else {
      this.setBadge("flagged", null);
      replace(state);
    }
  }

  /** The players with open photo reports on the Photo reports tab and heading. */
  private renderPhotoState(): void {
    const open = this.openPhotos;
    const { state } = this.sections.photos;
    if (open) {
      const text = String(open);
      this.setBadge("photos", () => h("span", { class: "count" }, text, h("span", { class: "sr-only" }, " open")));
      replace(state, h("span", { class: "chip chip-info" }, open === 1 ? "1 photo report" : `${text} photo reports`));
    } else {
      this.setBadge("photos", null);
      replace(state);
    }
  }

  private say(message: string): void {
    this.toast.textContent = message;
    this.toast.hidden = false;
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => (this.toast.hidden = true), 4000);
  }

  /** Opens a bug report (or the list) in the Bug reports view, as a step Back can undo. */
  private openBug(id: number | null): void {
    // The list stays in the address, so Back and a reload keep it; an alert's
    // `?bug=` is dropped, or it would open that report again.
    const list = this.bugs.currentList;
    history.pushState(null, "", `${location.pathname}${viewHash("bugs", { list, bug: id })}`);
    this.show("bugs", {});
    void this.bugs.show(id, { list });
  }

  /** Shows another bug list (closing the open report), as a step Back can undo. */
  private openBugList(list: string): void {
    history.pushState(null, "", `${location.pathname}${viewHash("bugs", { list })}`);
    this.show("bugs", {});
    void this.bugs.show(null, { list });
  }

  /** Opens a player in the Find a player view (a name clicked in the chat panel, a record's account link). */
  private openPlayer(userid: number): void {
    history.pushState(null, "", `${location.pathname}${viewHash("find")}`);
    this.show("find", {});
    void this.moderation.open(userid);
  }

  private async setRange(days: number): Promise<void> {
    this.range = days;
    for (const button of this.sections.players.element.querySelectorAll<HTMLButtonElement>(
      "[data-days]",
    )) {
      button.setAttribute("aria-pressed", String(button.dataset["days"] === String(days)));
    }
    await this.loadStats();
  }

  private async loadHealth(): Promise<void> {
    let report: AdminHealthReport;
    try {
      const [health, bugs, replies] = await Promise.all([
        fetchHealth(),
        fetchBugReports("new").catch(() => null),
        fetchBugReports("replies").catch(() => null),
      ]);
      report = health;
      this.newBugs = bugs ? bugs.reports.length : null;
      this.newBugList = bugs ? bugs.reports.slice(0, 1) : [];
      if (replies) this.bugReplies = replies.reports;
      this.renderHomeNeeds();
    } catch (err) {
      this.showHealthFailure(err);
      return;
    }
    this.signedOut = false;
    this.renderVerdict(report);
    this.report = report;
    this.renderServer();
    this.updated.textContent = `Checked ${dateTime(report.health.generatedAt).split(" ").pop()}`;
  }

  /** Server health's cards, from the last report and error totals; the error list stays below. */
  private renderServer(): void {
    if (!this.report) return;
    replace(this.sections.health.body, this.maintenance.element, ...renderHealth(this.report, this.errorReading), this.errorsBox);
  }

  /**
   * Why the health could not be read, in the owner's words. The server
   * refusing this browser's sign-in is not the server being down: it answered.
   */
  private showHealthFailure(err: unknown): void {
    const kind = failureKind(err);
    this.signedOut = kind === "signedOut";
    const tryAgain = h(
      "button",
      {
        class: kind === "signedOut" ? "button" : "button primary",
        attrs: { type: "button" },
        onClick: () => void this.loadAll(),
      },
      "Try again",
    );
    const [title, sub, actions] =
      kind === "signedOut"
        ? [
            "Your dashboard sign-in has run out",
            "The server is up, but it no longer accepts the sign-in saved in this browser. " +
              "The game keeps one sign-in per account, so opening the game or signing in again, " +
              "here or on another device, ends the one this page was using. " +
              "Sign in to the game in this browser and this page picks it up by itself.",
            [
              h(
                "a",
                { class: "button primary", attrs: { href: "/", target: "_blank", rel: "noopener" } },
                "Sign in again",
              ),
              tryAgain,
            ],
          ]
        : kind === "unreachable"
          ? [
              "The server could not be reached",
              "The game server may be down or restarting, or this device may be offline. " +
                "If players also cannot get in, it is down.",
              [tryAgain],
            ]
          : [
              "The server's health could not be read",
              "The server answered, but not with its health report.",
              [tryAgain],
            ];
    this.verdict.className = "verdict verdict-bad";
    replace(
      this.verdict,
      h(
        "div",
        { class: "verdict-head" },
        h("span", { class: "verdict-icon" }, icon("bad", 18)),
        h(
          "div",
          {},
          h("h2", { attrs: { id: "verdict-title" } }, title),
          h("p", { class: "verdict-sub" }, sub),
        ),
      ),
      h(
        "div",
        { class: "verdict-actions" },
        h("div", { class: "verdict-buttons" }, ...actions),
        h("p", { class: "note" }, String(err)),
      ),
    );
  }

  /** Each view's heading and links say whether something there needs a look. */
  private renderStates(items: readonly TopItem[]): void {
    const levels = sectionLevels(items) as Partial<Record<ViewId, Level>>;
    let server: Level | null = null;
    for (const [id] of VIEWS) {
      if (id === "home" || id === "moderation" || id === "photos") continue;
      const { state } = this.sections[id];
      const level =
        id === "health"
          ? HEALTH_SECTIONS.map((s) => levels[s as ViewId]).reduce<Level | undefined>(
              (worst, l) => (worst === "bad" || l === undefined ? worst : l === "bad" || !worst ? l : worst),
              undefined,
            )
          : undefined;
      if (level && server !== "bad") server = level;
      // New reports and players' unread answers both wait for the owner.
      const waiting = (this.newBugs ?? 0) + this.bugReplies.length;
      if (id === "bugs" && waiting > 0) {
        const upTo = (n: number) => (n >= 30 ? "30+" : String(n));
        const words = [
          this.newBugs ? `${upTo(this.newBugs)} new` : null,
          this.bugReplies.length ? `${upTo(this.bugReplies.length)} unread ${this.bugReplies.length === 1 ? "reply" : "replies"}` : null,
        ]
          .filter(Boolean)
          .join(" · ");
        const badge = () =>
          h("span", { class: "count" }, h("span", { attrs: { "aria-hidden": "true" } }, upTo(waiting)), h("span", { class: "sr-only" }, words));
        this.setBadge(id, badge);
        this.setPageBadge("support", badge);
        replace(state, h("span", { class: "chip chip-info" }, words));
        continue;
      }
      if (id === "bugs") this.setPageBadge("support", null);
      if (level) {
        this.setBadge(id, () => mark(level));
        replace(state, h("span", { class: `chip chip-${level}` }, level === "bad" ? "Needs you" : "Check"));
      } else {
        this.setBadge(id, null);
        replace(state);
      }
    }
    this.setPageBadge("server", server ? () => mark(server) : null);
  }

  /**
   * The server's state in one line at the top of Home (owner, 8 Nov 2026: the
   * big box took the page). Problems open on demand below it; the first real
   * problem's "What to do" is open inside.
   */
  private renderVerdict(report: AdminHealthReport): void {
    const items = topItems(report);
    const level: Level = items.some((item) => item.level === "bad")
      ? "bad"
      : items.length
        ? "warn"
        : "ok";
    this.renderStates(items);
    this.verdict.className = `verdict verdict-${level}`;

    // At first only the first real problem shows its fix; after that, what
    // the owner opened stays open when the strip is drawn again.
    const firstBad = items.find((item) => item.level === "bad")?.key;
    const open = this.openFixes ?? new Set(firstBad ? [firstBad] : []);
    this.openFixes = open;
    const shown = Boolean(this.statusOpen);
    const list = items.length
      ? h(
          "ol",
          { class: "issues", attrs: { id: "status-issues", ...(shown ? {} : { hidden: "" }) } },
          ...items.map((item) => this.issue(item, open.has(item.key))),
        )
      : null;
    const toggle = list
      ? h(
          "button",
          {
            class: "button quiet verdict-toggle",
            attrs: { type: "button", "aria-expanded": String(shown), "aria-controls": "status-issues" },
          },
          shown ? "Hide" : "What to do",
          icon("chevron", 16),
        )
      : null;
    toggle?.addEventListener("click", () => {
      this.statusOpen = !this.statusOpen;
      list!.hidden = !this.statusOpen;
      toggle.setAttribute("aria-expanded", String(this.statusOpen));
      replace(toggle, this.statusOpen ? "Hide" : "What to do", icon("chevron", 16));
    });

    replace(
      this.verdict,
      h(
        "div",
        { class: "verdict-head" },
        h("span", { class: "verdict-icon" }, icon(level, 18)),
        h("h2", { attrs: { id: "verdict-title" } }, verdict(items)),
        h(
          "span",
          { class: "verdict-sub" },
          level === "ok" ? "Game server, database, disk and backups look right." : "Checked every minute.",
        ),
        toggle,
        level === "ok"
          ? h("a", { class: "verdict-link", attrs: { href: "#health" } }, "Server", icon("chevron", 16))
          : null,
      ),
      list,
    );
  }

  /** One problem: what, what it means, and (opened for the first real problem) what to do. */
  private issue(item: TopItem, open: boolean): HTMLElement {
    const steps = item.steps.length
      ? h(
          "details",
          { class: "fix", attrs: open ? { open: "" } : {} },
          h("summary", {}, "What to do"),
          h(
            "ol",
            { class: "steps" },
            ...item.steps.map((step) =>
              h(
                "li",
                {},
                h("span", {}, step.text),
                step.command ? this.command(step.command) : null,
              ),
            ),
          ),
          h("p", { class: "note" }, "Type these on the server, in /opt/bymr/server."),
        )
      : null;
    steps?.addEventListener("toggle", () => {
      if (steps.open) this.openFixes?.add(item.key);
      else this.openFixes?.delete(item.key);
    });
    const sectionName = isView(item.section) ? viewLabel(item.section) : "Server health";
    return h(
      "li",
      { class: `issue issue-${item.level}` },
      mark(item.level),
      h(
        "div",
        { class: "issue-text" },
        h("strong", { class: "issue-title" }, item.title),
        h("p", { class: "issue-detail" }, item.detail),
        steps,
        h(
          "a",
          { class: "issue-link", attrs: { href: `#${item.section}` } },
          `See ${sectionName}`,
          icon("chevron", 16),
        ),
      ),
    );
  }

  /** A command to type, with a button that copies it. */
  private command(text: string): HTMLElement {
    return h(
      "div",
      { class: "command" },
      h("code", {}, text),
      h(
        "button",
        {
          class: "copy",
          attrs: { type: "button", "aria-label": `Copy: ${text}` },
          onClick: () => {
            void navigator.clipboard
              ?.writeText(text)
              .then(() => this.say("Copied"))
              .catch(() => this.say("Could not copy; select it instead"));
          },
        },
        icon("copy", 16),
      ),
    );
  }

  /** Today's numbers, each from the server's own daily counts. */
  private renderToday(): void {
    const o = this.overview;
    const metric = (href: string, value: string, label: string) =>
      h("a", { class: "metric", attrs: { href } }, h("strong", {}, value), h("span", {}, label));
    replace(
      this.todayBox,
      metric("#players", count(o?.players.activeToday), "players today"),
      metric("#players", count(o?.today.newPlayers), "new players"),
      metric("#activity", count(o?.today.attacks), "attacks"),
      metric("#bugs", count(o?.today.bugReports), "bug reports"),
    );
  }

  /**
   * "What needs you now": the players waiting in Moderation (each player once,
   * split by where they came from, the two parts adding up to the total) and
   * the newest new bug report.
   */
  private renderHomeNeeds(): void {
    const counts = this.inboxCounts;
    const total = counts?.all ?? null;
    const bug = this.newBugList[0] ?? null;
    const replies = this.bugReplies.length;
    const replyLine = replies ? `${replies >= 30 ? "30+" : replies} ${replies === 1 ? "player's answer is" : "reports with answers are"} waiting to be read.` : null;
    const card = (href: string, iconName: "shield" | "support", title: string, sub: string, line: string | null, link: string) =>
      h(
        "a",
        { class: "panel needs-card", attrs: { href } },
        h("span", { class: "needs-icon" }, icon(iconName, 22)),
        h(
          "span",
          { class: "needs-text" },
          h("h3", {}, title),
          h("p", { class: "small" }, sub),
          line ? h("p", { class: "needs-line" }, line) : null,
          h("span", { class: "text-link" }, link),
        ),
        h("span", { class: "arrow" }, icon("arrow", 20)),
      );
    replace(
      this.homeNeeds,
      card(
        viewHash("moderation"),
        "shield",
        total === null ? "Players to review" : total === 0 ? "Nobody to review" : `${plural(total, "player")} to review`,
        counts ? homeSplitWords(counts) : "Not read yet",
        [
          this.openPhotos ? `Also ${plural(this.openPhotos, "reported profile photo")} in Photo reports.` : null,
          this.recentFlagged ? `${plural(this.recentFlagged, "player")} flagged by the cheat checks this week.` : null,
        ]
          .filter(Boolean)
          .join(" ") || null,
        "Open Moderation",
      ),
      card(
        bug ? viewHash("bugs", { bug: bug.id }) : replies ? viewHash("bugs", { list: "replies" }) : viewHash("bugs"),
        "support",
        this.newBugs === null ? "Bug reports" : this.newBugs === 0 ? "No new bug reports" : `${plural(this.newBugs >= 30 ? 30 : this.newBugs, "new bug report")}${this.newBugs >= 30 ? "+" : ""}`,
        bug ? `Newest from ${bug.username ?? "a signed-out player"}, ${ago(bug.createdAt)}` : "Reports from the game’s Help button",
        [bug ? `“${bug.preview}”` : null, replyLine].filter(Boolean).join(" ") || null,
        bug ? "Open the report" : replies ? "Read the answers" : "Open Player support",
      ),
    );
  }

  /** Live announcements and the chat moderators, for Home. */
  private async loadAround(): Promise<void> {
    const [announcements, moderators] = await Promise.all([
      fetchAnnouncements().then((a) => a.announcements.filter((x) => x.live)).catch(() => null),
      fetchModerators().then((a) => a.moderators.length).catch(() => null),
    ]);
    this.aroundAnnouncements = announcements;
    this.aroundModerators = moderators;
    this.renderAround();
  }

  /** "Around the backyard": live events first (owner, 30 Nov 2026), then announcements and chat moderators. */
  private renderAround(): void {
    const live = this.aroundAnnouncements;
    const moderators = this.aroundModerators;
    const events = this.live;
    const row = (href: string, title: Child, line: string) =>
      h("a", { class: "info-row", attrs: { href } }, h("span", {}, h("h3", {}, title), h("p", {}, line)), icon("chevron", 16));
    replace(
      this.aroundBox,
      row(
        "#events",
        events === null
          ? "Live events"
          : events.count
            ? h("span", {}, h("span", { class: "ev-live-dot", attrs: { "aria-hidden": "true" } }), plural(events.count, "live event"))
            : "No live events",
        events === null ? "Not read yet." : liveLine(events.running, events.now),
      ),
      row(
        "#announcements",
        live === null ? "Announcements" : live.length ? plural(live.length, "live announcement") : "No live announcement",
        live?.length ? live.map((a) => `“${a.title}”${a.endsAt ? ` until ${dateTime(a.endsAt)}` : ""}`).join(" · ") : "Players see nothing new when they open the game.",
      ),
      row(
        "#moderators",
        moderators === null ? "Chat moderators" : plural(moderators, "chat moderator"),
        "Players whose chat lines carry the [Mod] badge.",
      ),
    );
  }

  private async loadStats(): Promise<void> {
    const charts = [this.sections.players.body, this.sections.activity.body];
    for (const body of charts) body.classList.add("is-loading");
    try {
      this.overview = await fetchOverview(this.range);
    } catch (err) {
      this.say(`Player numbers could not be loaded: ${String(err)}`);
      return;
    } finally {
      for (const body of charts) body.classList.remove("is-loading");
    }
    replace(this.sections.players.body, ...renderPlayers(this.overview));
    replace(this.sections.activity.body, ...renderActivity(this.overview));
    // The box at the top shows today's numbers too.
    this.renderToday();
    this.errors.setDays(this.overview.days);
    await this.errors.refresh();
  }
}

/** Opens the dashboard for the owner, or "Not found" for anyone else. */
export const boot = async (): Promise<void> => {
  // Light or dark first, so nothing flashes in the other one.
  applyTheme(readTheme(), false);
  if (!restoreStoredSession()) {
    showNotFound();
    return;
  }
  let username: string;
  try {
    username = (await fetchMe()).username;
  } catch (err) {
    if (err instanceof ApiError || !navigator.onLine) {
      showNotFound();
      return;
    }
    document.body.className = "notfound-body";
    replace(
      document.body,
      h(
        "main",
        { class: "notfound" },
        h("h1", {}, "Could not reach the server"),
        h("p", {}, "Check the connection and try again."),
        h(
          "button",
          { class: "button primary", attrs: { type: "button" }, onClick: () => location.reload() },
          "Try again",
        ),
      ),
    );
    return;
  }
  // An alert's link goes to the new dashboard, once this is known to be the owner.
  const desk = linkedDesk();
  if (desk) {
    location.replace(desk);
    return;
  }
  await new Dashboard(username).start();
};
