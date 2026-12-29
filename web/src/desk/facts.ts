import {
  fetchAttackLog,
  fetchPlayerModeration,
  type AttackLogView,
  type BugReportSummary,
  type PlayerModeration,
} from "../admin/api";
import { h, type Child } from "../admin/dom";
import { count, lookName, plural } from "../admin/format";
import { banStatus } from "../admin/moderation";
import { fetchPlayerPage, fetchReports, fetchTickets, type PlayerPageView, type Ticket, type YardJob } from "./calls";
import { errorList } from "./errorList";
import { touches, type Desk, type Topics } from "./frame";
import { face, link, Reader, Region, titleOf, when } from "./parts";
import { caseHash, playerHash } from "./route";

/** What the server already knows about a case, each fact with where it comes from. */

export interface Fact {
  /** Tells two facts with the same title apart. */
  readonly id?: string;
  readonly title: string;
  readonly value: string;
  /** The ones to read first: errors, and what is stuck, full or out of date. The others are folded away. */
  readonly main?: boolean;
  /** Looked at and in order, in a few words: said on the fold it is in. */
  readonly fine?: string;
  /** Changes all the time, so a change gets no mark. */
  readonly restless?: boolean;
  /** Drawn in place of `value`, which still says whether it changed. */
  readonly body?: () => Child;
  readonly source: string;
  /** Links under the value. */
  readonly links?: readonly { readonly href: string; readonly words: string }[];
}

/** One reading that may fail while the others work. */
export interface Part<T> {
  value: T | null;
  failed: boolean;
}

const JOB_WORDS = { build: "being built", upgrade: "upgrading", fortify: "being fortified" } as const;

let names: ((type: number) => string | null) | null = null;
/** The buildings' names, with the game's own table: loaded once, when first needed. */
const loadNames = async (): Promise<void> => {
  names ??= await import("@/game/yard/buildingArt").then((m) => m.buildingName).catch(() => () => null);
};

/** "Monster Lab (level 2) upgrading, timer to Today 14:05". */
export const jobWords = (job: YardJob): string => {
  const name = names?.(job.type) ?? `Building type ${job.type}`;
  return `${name}${job.level ? ` (level ${job.level})` : ""} ${JOB_WORDS[job.kind]}, ${job.endsAt ? `timer to ${when(job.endsAt)}` : "timer waits while it is damaged"}`;
};

/** Everything read about one player, each part on its own. */
export class PlayerReading {
  readonly page: Part<PlayerPageView> = { value: null, failed: false };
  readonly attacks: Part<AttackLogView> = { value: null, failed: false };
  readonly record: Part<PlayerModeration> = { value: null, failed: false };
  readonly reports: Part<{ reports: BugReportSummary[]; more: boolean; tickets: Ticket[] }> = { value: null, failed: false };
  /** The answer to the first reading of `page` when it failed. */
  error: unknown = null;
  private readers: { topics: Parameters<typeof touches> extends [Topics, ...infer T] ? T : never; reader: Reader }[];

  constructor(
    readonly userid: number,
    private readonly changed: () => void,
    /** A case whose facts the server gathers needs only the profile and the player's other cases. */
    private readonly lean = false,
  ) {
    const reader = <T>(part: Part<T>, read: () => Promise<T>): Reader =>
      new Reader(async () => {
        try {
          part.value = await read();
          part.failed = false;
          if (part === (this.page as unknown)) this.error = null;
        } catch (err) {
          part.failed = true;
          if (part === (this.page as unknown)) this.error = err;
        }
        this.changed();
      });
    this.readers = [
      { topics: ["player", "shiny", "repairs", "moderation", "photos"], reader: reader(this.page, async () => (await Promise.all([fetchPlayerPage(userid), loadNames()]))[0].player) },
      { topics: ["player"], reader: reader(this.attacks, async () => (await fetchAttackLog(userid, { side: "both", range: "7d" })).log) },
      { topics: ["moderation", "chat"], reader: reader(this.record, async () => (await fetchPlayerModeration(userid)).player) },
      {
        topics: ["reports", "tickets"],
        reader: reader(this.reports, async () => {
          const [mine, tickets] = await Promise.all([fetchReports({ filter: "all", userid }), fetchTickets({ userid })]);
          return { reports: mine.reports, more: mine.nextBefore !== null || tickets.more, tickets: tickets.tickets };
        }),
      },
    ];
    if (lean) this.readers = [this.readers[0]!, this.readers[3]!];
  }

  async refresh(topics: Topics): Promise<void> {
    await Promise.all(this.readers.filter((one) => touches(topics, ...one.topics)).map((one) => one.reader.ask()));
  }

  get loading(): boolean {
    return (this.lean ? [this.page, this.reports] : [this.page, this.attacks, this.record, this.reports]).some((part) => part.value === null && !part.failed);
  }

  /** The facts a case shows about its player. `without`: the case itself, not listed as an earlier one. */
  facts(without: string): Fact[] {
    const facts: Fact[] = [];
    const failed = (title: string): Fact => ({ title, main: true, value: "Could not be read.", source: "The game server" });
    const page = this.page.value;
    if (page) {
      facts.push({
        title: "Player",
        value: [
          page.bot ? "A computer-run neighbour" : null,
          page.yard ? `Level ${page.yard.level}, Town Hall ${page.yard.townHall}, ${count(page.yard.shiny)} Shiny` : "No yard",
          `last here ${when(page.lastSeenAt)}`,
        ]
          .filter(Boolean)
          .join(", "),
        source: "Account and yard, as last saved",
        links: [{ href: playerHash(page.userid), words: `Open ${page.username}` }],
      });
      if (page.yard) {
        const { jobs, savedAt, damaged, protectedUntil } = page.yard;
        facts.push({
          title: "Yard",
          value: [
            ...(jobs.length ? jobs.map(jobWords) : ["Nothing is being built"]),
            damaged ? `${plural(damaged, "damaged building")}` : null,
            protectedUntil ? `protected until ${when(protectedUntil)}` : null,
          ]
            .filter(Boolean)
            .join("\n"),
          source: `Yard, last saved ${when(savedAt)}. A job finishes when the yard is next opened`,
        });
      }
      if (page.errors.length) {
        facts.push({
          title: "Errors in their game",
          main: true,
          value: page.errors.map((error) => `${error.message} ${error.lastSeen}`).join("\n"),
          body: () => errorList(page.errors),
          source: "Recorded errors, newest first",
        });
      }
    } else if (this.page.failed) facts.push(failed("Player"));
    const log = this.attacks.value;
    if (log) {
      const newest = log.attacks[0];
      facts.push({
        title: "Attacks, last 7 days",
        value: newest
          ? `${plural(log.summary.made, "attack")} made, ${count(log.summary.received)} received. Newest: ${newest.direction === "made" ? "attacked" : "attacked by"} ${newest.other.username}, ${when(newest.time)}`
          : "None",
        source: "Attack log",
      });
    } else if (this.attacks.failed) facts.push(failed("Attacks, last 7 days"));
    const earlier = this.reports.value;
    if (earlier) {
      const links = caseLinks(earlier).filter((one) => one.href !== caseHash(without));
      facts.push({
        title: "Other reports",
        value: links.length ? `${links.length}${earlier.more ? "+" : ""}` : "None",
        source: "Reports in the game, and Discord tickets known to be theirs",
        links: links.slice(0, 5),
      });
    } else if (this.reports.failed) facts.push(failed("Other reports"));
    const record = this.record.value;
    if (record) facts.push({ title: "Moderation", main: record.log.length > 0 || record.banned || record.muteUntil !== null, value: recordWords(record), source: "Moderation history" });
    else if (this.record.failed) facts.push(failed("Moderation"));
    if (page?.shinyGiven.length) {
      const last = page.shinyGiven[0]!;
      facts.push({ title: "Shiny given before", value: `${plural(page.shinyGiven.length, "time")}, last ${count(last.amount)} on ${when(last.at)}: ${last.reason}`, source: "Shiny given" });
    }
    return facts;
  }
}

/** "Warned once, chat paused twice. Banned until 5 Jan 14:00". */
export const recordWords = (record: PlayerModeration): string => {
  const times = (kind: string): number => record.log.filter((entry) => entry.action === kind).length;
  const before = [
    [times("warn"), "warning"],
    [times("mute"), "chat pause"],
    [times("ban"), "ban"],
  ] as const;
  const words = before.filter(([n]) => n > 0).map(([n, word]) => plural(n, word));
  const now = [banStatus(record), record.muteUntil ? `Chat paused until ${when(record.muteUntil)}` : null].filter(Boolean);
  return [words.length ? words.join(", ") : "Never warned, paused or banned", ...now, record.gameTeam ? "Game team account" : null].filter(Boolean).join(". ");
};

export const caseLinks = (earlier: { reports: BugReportSummary[]; tickets: Ticket[] }): { href: string; words: string; at: string }[] =>
  [
    ...earlier.reports.map((report) => ({ href: caseHash(`report-${report.id}`), words: titleOf(report.preview), at: report.createdAt })),
    ...earlier.tickets.map((ticket) => ({ href: caseHash(`ticket-${ticket.channelId}`), words: ticket.title || "A ticket", at: ticket.changedAt ?? ticket.openedAt })),
  ].sort((a, b) => b.at.localeCompare(a.at));

/** "Nothing is stuck, storage is not full. Device, Shiny, Attacked": what is under the fold, so nothing has to be opened to know. */
const foldWords = (rest: readonly Fact[]): string => {
  const fine = rest.flatMap((fact) => fact.fine ?? []).join(", ");
  const others = [...new Set(rest.filter((fact) => !fact.fine).map((fact) => fact.title))].join(", ");
  return [fine && fine.charAt(0).toUpperCase() + fine.slice(1), others].filter(Boolean).join(". ");
};

/** The facts, in the server's order (`value` is a fact's number there). One that changes while the case is open says so. */
export class FactList {
  private readonly region = new Region(h("div", {}));
  private readonly seen = new Map<string, string>();
  private readonly moved = new Set<string>();
  readonly element = this.region.element;

  /** Shows the fact with this number: scrolls to it and marks it for a moment. */
  point(n: number): void {
    const item = this.element.querySelector<HTMLElement>(`ol.facts > li[value="${n}"]`);
    if (!item) return;
    const fold = item.closest("details");
    if (fold) fold.open = true;
    for (const other of this.element.querySelectorAll(".pointed")) other.classList.remove("pointed");
    item.classList.add("pointed");
    item.scrollIntoView({ block: "nearest" });
    item.focus({ preventScroll: true });
  }

  show(facts: readonly Fact[], loading: boolean): void {
    for (const { id, title, value, restless } of facts) {
      const key = id ?? title;
      const before = this.seen.get(key);
      if (!restless && before !== undefined && before !== value) this.moved.add(key);
      this.seen.set(key, value);
    }
    this.region.show([facts, loading, [...this.moved]], () => {
      const numbered = facts.map((fact, i) => ({ fact, n: i + 1 }));
      const first = numbered.filter(({ fact }) => fact.main || this.moved.has(fact.id ?? fact.title));
      const rest = numbered.filter((one) => !first.includes(one));
      const list = (some: typeof numbered): HTMLElement => h("ol", { class: "facts" }, ...some.map(({ fact, n }) => this.item(fact, n)));
      return [
        ...(facts.some((fact) => fact.main || fact.fine) && rest.length > 1
          ? [first.length ? list(first) : null, h("details", { class: "do", attrs: { "data-key": "more-facts" } }, h("summary", {}, `${rest.length} ${first.length ? "more facts" : "facts"}`, h("small", {}, foldWords(rest.map(({ fact }) => fact)))), list(rest))]
          : [list(numbered)]),
        loading ? h("p", { class: "quiet", attrs: { role: "status" } }, "Reading more about the player…") : null,
      ];
    });
  }

  private item(fact: Fact, n: number): HTMLElement {
    return h(
            "li",
            { attrs: { value: String(n), "data-key": `fact-${fact.id ?? fact.title}`, tabindex: "-1" } },
            h("h3", {}, fact.title),
            fact.body ? fact.body() : h("p", { class: "pre" }, fact.value),
            fact.links?.length ? h("p", { class: "links" }, ...fact.links.map((one): Child => link(one.href, one.words))) : null,
            h("small", {}, fact.source, this.moved.has(fact.id ?? fact.title) ? h("b", { class: "changed" }, " Changed while you were here") : null),
    );
  }
}

/** The small card about the player beside a case. */
export const playerCard = (desk: Desk, page: PlayerPageView | null, known: { userid: number; username: string }): Child[] => {
  // Now their picture is known too, for "Opened lately".
  if (page) desk.opened(known.userid, known.username, page.picture);
  return [
  h(
    "div",
    { class: "pcard" },
    face(known.userid, page?.picture, "big"),
    h(
      "div",
      {},
      h("a", { class: "pname", attrs: { href: playerHash(known.userid), "data-key": "pcard" } }, known.username),
      page ? h("p", {}, page.yard ? `Level ${page.yard.level}` : "No yard") : null,
    ),
    page
        ? h(
            "small",
            {},
            [
              page.joinedAt ? `joined ${when(page.joinedAt)}` : null,
              lookName(page.look),
              page.device ? page.device.device : null,
              page.lastSeenAt ? `last here ${when(page.lastSeenAt)}` : null,
            ]
              .filter(Boolean)
              .join(", ")
              .replace(/^./, (first) => first.toUpperCase()),
          )
        : null,
  ),
  ];
};
