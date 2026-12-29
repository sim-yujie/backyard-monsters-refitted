import {
  fetchClosed,
  fetchInbox,
  type BugReportSummary,
  type ClosedDecision,
  type InboxPlayer,
  type PhotoCaseView,
  type TicketStatus,
} from "../admin/api";
import { KIND_WORDS, STATUS_WORDS } from "../admin/discordWords";
import { outcomeWords, rowWords } from "../admin/evidence";
import { plural, statusWord } from "../admin/format";
import type { SuggestionFilter, SuggestionLine, SuggestionSort } from "../admin/suggestions";
import { fetchAllianceReports, fetchCaseMarks, fetchIdeas, fetchPhotos, fetchReleaseCheck, fetchReports, fetchTickets, type CaseMark, type ReleaseCheck, type AllianceReport, type ReportQuery, type Ticket } from "./calls";
import type { Topic } from "./live";
import { Reader, titleOf } from "./parts";

/** The lists of cases: each place asks the server as today's pages do, and all become one kind of row. */

export type RowKind = "game" | "discord" | "chat" | "photo" | "alliance" | "idea";

export interface CaseRow {
  /** Its address: `report-12`, `ticket-9`, `chat-5`, `photo-5`, `alliance-7`, `idea-g3`. */
  readonly key: string;
  readonly kind: RowKind;
  readonly critical: boolean;
  readonly title: string;
  readonly who: string | null;
  readonly words: string;
  /** What it should be sorted by and shown with. */
  readonly at: string;
  /** Null while it only waits for the owner, which an open list need not say. */
  readonly status: string | null;
  /** Something the owner has not opened. */
  readonly news: string | null;
  /** The player sent a picture with it. */
  readonly photo?: boolean;
}

/** A new report, an open ticket and what else nobody has answered are the same to the owner. */
export const WAITING = "Waiting";
export const deskStatus = (status: TicketStatus): string => (status === "new" ? WAITING : statusWord(status));

export const KIND_LABEL: Readonly<Record<RowKind, string>> = { game: "In-game report", discord: "Discord ticket", chat: "Chat", photo: "Photo", alliance: "Alliance", idea: "Suggestion" };

export const reportRow = (report: BugReportSummary): CaseRow => {
  const discord = report.source === "discord";
  return {
    key: `report-${report.id}`,
    kind: discord ? "discord" : "game",
    critical: report.critical === "open",
    title: titleOf(report.preview),
    who: report.username,
    words: discord ? ["Bug", report.username].filter(Boolean).join(", ") : report.userid === null ? "Sent while signed out" : (report.username ?? `#${report.userid}`),
    at: report.createdAt,
    status: report.status === "new" ? null : deskStatus(report.status),
    news: report.unreadReplies > 0 ? "Player answered" : report.discordNews ? "New on Discord" : null,
    photo: report.hasPicture,
  };
};

export const ticketRow = (ticket: Ticket): CaseRow => ({
  key: `ticket-${ticket.channelId}`,
  kind: "discord",
  critical: ticket.critical === "open",
  title: ticket.title || "A ticket the bot could not read",
  who: ticket.player?.username ?? null,
  words: [ticket.kind ? KIND_WORDS[ticket.kind] : "The bot has not read it", ticket.player?.username].filter(Boolean).join(", "),
  at: ticket.changedAt ?? ticket.openedAt,
  status: ticket.closedAt ? "Closed" : null,
  news: null,
});

export const chatRow = (player: InboxPlayer): CaseRow => ({
  key: `chat-${player.userid}`,
  kind: "chat",
  critical: false,
  title: player.preview ? titleOf(player.preview.text) : "Reported chat",
  who: player.username ?? `#${player.userid}`,
  words: `${player.username ?? `#${player.userid}`}. ${rowWords(player)}`,
  at: player.latestAt,
  status: null,
  news: null,
});

const closedChatRow = (closed: ClosedDecision): CaseRow => ({
  key: `chat-${closed.userid}`,
  kind: "chat",
  critical: false,
  title: closed.preview ? titleOf(closed.preview.text) : "Reported chat",
  who: closed.username ?? `#${closed.userid}`,
  words: closed.username ?? `#${closed.userid}`,
  at: closed.closedAt,
  status: outcomeWords(closed),
  news: null,
});

const PHOTO_OUTCOME = { kept: "Kept", removed: "Removed", blocked: "Blocked", replaced: "Replaced" } as const;

export const photoRow = (view: PhotoCaseView): CaseRow => ({
  key: `photo-${view.userid}`,
  kind: "photo",
  critical: false,
  title: `Photo of ${view.username ?? `#${view.userid}`}`,
  who: view.username ?? `#${view.userid}`,
  words: `Reported by ${plural(view.reporters.length, "player")}${view.hidden && !view.closed ? ", hidden for now" : ""}`,
  at: view.closed?.at ?? view.lastReportAt ?? "",
  status: view.closed ? PHOTO_OUTCOME[view.closed.outcome] : null,
  news: null,
});

export const allianceRow = (report: AllianceReport): CaseRow => ({
  key: `alliance-${report.alliance_id}`,
  kind: "alliance",
  critical: false,
  title: `Alliance “${report.name ?? report.reported_name}”`,
  who: null,
  words: `Reported by ${plural(report.reports, "player")}${report.reasons[0] ? `: ${titleOf(report.reasons[0], 60)}` : ""}`,
  at: report.last_at,
  status: null,
  news: null,
});

export const ideaRow = (line: SuggestionLine): CaseRow => {
  const status = line.posts.find((post) => post.status !== null)?.status ?? null;
  return {
    key: `idea-${line.key}`,
    kind: "idea",
    critical: false,
    title: line.title,
    who: null,
    words: `${plural(line.players, "player")} asked${line.reactions ? `, ${plural(line.reactions, "reaction")}` : ""}`,
    at: line.posts[0]?.postedAt ?? "",
    status: status ? STATUS_WORDS[status] : line.posts.some((post) => post.done) ? "Done" : null,
    news: null,
  };
};

interface FeedPage {
  readonly rows: CaseRow[];
  readonly next: number | null;
  /** How many there are in all, when the server says. */
  readonly total?: number;
}

/** One list from the server, kept as long as the owner has made it. */
export class Feed {
  rows: CaseRow[] = [];
  total: number | null = null;
  more = false;
  state: "new" | "ready" | "failed" = "new";
  error: unknown = null;
  private pages = 1;
  private readonly reader = new Reader(() => this.read());

  constructor(
    readonly topics: readonly Topic[],
    private readonly page: (cursor: number | undefined) => Promise<FeedPage>,
    private readonly changed: () => void,
  ) {}

  refresh(): Promise<void> {
    return this.reader.ask();
  }

  showMore(): Promise<void> {
    this.pages += 1;
    return this.reader.ask();
  }

  private async read(): Promise<void> {
    try {
      const rows = new Map<string, CaseRow>();
      let cursor: number | undefined;
      let answer: FeedPage;
      let read = 0;
      do {
        answer = await this.page(cursor);
        for (const row of answer.rows) if (!rows.has(row.key)) rows.set(row.key, row);
        cursor = answer.next ?? undefined;
        read += 1;
      } while (cursor !== undefined && read < this.pages);
      this.rows = [...rows.values()];
      this.more = cursor !== undefined;
      this.total = answer.total ?? (this.more ? null : this.rows.length);
      this.state = "ready";
      this.error = null;
    } catch (err) {
      // What was read before stays on screen.
      this.error = err;
      if (this.state === "new") this.state = "failed";
    }
    this.changed();
  }
}

type Changed = () => void;

export const reportFeed = (query: Omit<ReportQuery, "before">, changed: Changed): Feed =>
  new Feed(
    query.source === "game" ? ["reports"] : ["reports", "tickets"],
    async (before) => {
      const { reports, nextBefore } = await fetchReports({ ...query, before });
      return { rows: reports.map(reportRow), next: nextBefore };
    },
    changed,
  );

export const ticketFeed = (query: { state?: "open" | "closed"; q?: string; userid?: number }, changed: Changed): Feed =>
  new Feed(
    ["tickets"],
    async (offset = 0) => {
      const { tickets, more } = await fetchTickets({ ...query, offset });
      return { rows: tickets.map(ticketRow), next: more ? offset + tickets.length : null };
    },
    changed,
  );

export const chatFeed = (changed: Changed): Feed =>
  new Feed(
    ["chat", "moderation"],
    async (offset) => {
      const { players, nextOffset, counts } = await fetchInbox({ offset });
      return { rows: players.map(chatRow), next: nextOffset, total: counts.all };
    },
    changed,
  );

export const closedChatFeed = (changed: Changed): Feed =>
  new Feed(
    ["chat", "moderation"],
    async (offset) => {
      const { decisions, nextOffset } = await fetchClosed({ offset });
      return { rows: decisions.map(closedChatRow), next: nextOffset };
    },
    changed,
  );

export const photoFeed = (status: "open" | "closed", changed: Changed): Feed =>
  new Feed(
    ["photos"],
    async (offset) => {
      const { cases, nextOffset, open } = await fetchPhotos({ status, offset });
      return { rows: cases.map(photoRow), next: nextOffset, ...(status === "open" ? { total: open } : {}) };
    },
    changed,
  );

const ALLIANCES_PAGE = 50;
export const allianceFeed = (changed: Changed): Feed =>
  new Feed(
    ["alliances"],
    async (offset = 0) => {
      const { reports } = await fetchAllianceReports({ offset, limit: ALLIANCES_PAGE });
      return { rows: reports.map(allianceRow), next: reports.length === ALLIANCES_PAGE ? offset + reports.length : null };
    },
    changed,
  );

export const ideaFeed = (query: { filter: SuggestionFilter; sort: SuggestionSort; q?: string }, changed: Changed): Feed =>
  new Feed(
    ["suggestions"],
    async (offset = 0) => {
      const { lines, more, counts } = await fetchIdeas({ ...query, offset });
      return { rows: lines.map(ideaRow), next: more ? offset + lines.length : null, ...(query.q ? {} : { total: counts[query.filter] }) };
    },
    changed,
  );

/** Critical first, then what the owner has not opened, then the newest. */
export const sortRows = (rows: readonly CaseRow[]): CaseRow[] =>
  [...rows].sort((a, b) => Number(b.critical) - Number(a.critical) || Number(b.news !== null) - Number(a.news !== null) || b.at.localeCompare(a.at) || a.key.localeCompare(b.key));

/** "12", or "30+" while a list has more than is loaded. */
export const countWords = (feeds: readonly Feed[]): string => {
  const sum = feeds.reduce((n, feed) => n + (feed.total ?? feed.rows.length), 0);
  return `${sum}${feeds.some((feed) => feed.total === null && feed.more) ? "+" : ""}`;
};

/** Everything open: what Now, the menu's count and "Case x of y" read. */
export class OpenCases {
  readonly game: Feed;
  readonly discord: Feed;
  readonly tickets: Feed;
  readonly chat: Feed;
  readonly photos: Feed;
  readonly alliances: Feed;
  readonly ideas: Feed;
  /** The cases that wait for an answer or a decision: all but the suggestions. */
  readonly waiting: readonly Feed[];
  /** Which cases are with Claude, and how many players share one; by the case's address. */
  marks: ReadonlyMap<string, CaseMark> = new Map();
  release: ReleaseCheck | null = null;
  releaseError: unknown = null;
  private releaseTimer = 0;
  private readonly marksReader = new Reader(async () => {
    try {
      this.marks = new Map((await fetchCaseMarks()).marks.map((mark) => [mark.key, mark]));
    } catch {
      return; // The rows show without their marks; the next change reads them again.
    }
    this.changed();
  });
  private readonly releaseReader = new Reader(() => this.readRelease());

  constructor(private readonly changed: Changed) {
    this.game = reportFeed({ filter: "waiting", source: "game" }, changed);
    this.discord = reportFeed({ filter: "waiting", source: "discord" }, changed);
    this.tickets = ticketFeed({ state: "open" }, changed);
    this.chat = chatFeed(changed);
    this.photos = photoFeed("open", changed);
    this.alliances = allianceFeed(changed);
    this.ideas = ideaFeed({ filter: "open", sort: "wanted" }, changed);
    this.waiting = [this.game, this.discord, this.tickets, this.chat, this.photos, this.alliances];
  }

  async refresh(topics: ReadonlySet<Topic> | "all"): Promise<void> {
    const wanted = (feed: { topics: readonly Topic[] }): boolean => topics === "all" || feed.topics.some((topic) => topics.has(topic));
    await Promise.all([
      ...[...this.waiting, this.ideas].filter(wanted).map((feed) => feed.refresh()),
      ...(wanted({ topics: ["tickets", "reports"] }) ? [this.releaseReader.ask(), this.marksReader.ask()] : []),
    ]);
  }

  get ready(): boolean {
    return this.waiting.every((feed) => feed.state !== "new");
  }

  rows(): CaseRow[] {
    const criticals = this.criticals();
    const known = new Set(criticals.map((row) => row.key));
    return sortRows([...criticals, ...this.waiting.flatMap((feed) => feed.rows).filter((row) => !known.has(row.key))]);
  }

  /** The cases handed over for a code fix, and those that came back, newest first; also one far down its list. */
  handed(): CaseRow[] {
    const known = new Map([...this.criticals(), ...this.waiting.flatMap((feed) => feed.rows)].map((row) => [row.key, row]));
    return [...this.marks.values()]
      .flatMap(({ key, hand, handed }): CaseRow[] => {
        if (!hand || !handed) return [];
        const row = known.get(key);
        return [{ key, kind: key.startsWith("ticket-") ? "discord" : "game", critical: false, title: titleOf(handed.title), who: handed.who, words: handed.who ?? "", status: "Closed", news: null, ...row, at: handed.at }];
      })
      .sort((a, b) => b.at.localeCompare(a.at));
  }

  /** Every open critical case, also one far down its list. */
  criticals(): CaseRow[] {
    return (this.release?.critical ?? []).map((ticket) => ({
      key: ticket.bugReportId === null ? `ticket-${ticket.id}` : `report-${ticket.bugReportId}`,
      kind: ticket.id.startsWith("report-") ? "game" : "discord",
      critical: true,
      title: this.game.rows.find((row) => row.key === ticket.id)?.title ?? (ticket.title || "A critical ticket"),
      who: ticket.player?.username ?? null,
      words: ticket.summary,
      at: ticket.changedAt ?? ticket.openedAt ?? "",
      status: null,
      news: null,
    }));
  }

  stop(): void {
    window.clearTimeout(this.releaseTimer);
  }

  private async readRelease(): Promise<void> {
    try {
      this.release = (await fetchReleaseCheck()).check;
      this.releaseError = null;
      // A ticket that waits too long changes the answer with nothing written: read once, then.
      window.clearTimeout(this.releaseTimer);
      const wait = this.release.changesAt ? Date.parse(this.release.changesAt) - Date.now() : null;
      if (wait !== null) this.releaseTimer = window.setTimeout(() => void this.releaseReader.ask(), Math.min(Math.max(wait, 5_000), 86_400_000));
    } catch (err) {
      this.releaseError = err;
    }
    this.changed();
  }
}
