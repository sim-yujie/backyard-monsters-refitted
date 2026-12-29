import { h, type Child } from "../../admin/dom";
import { count, plural } from "../../admin/format";
import { fetchIdeaRecords, type IdeaOutcome, type IdeaRecord, type IdeaSummary } from "../calls";
import type { Desk } from "../frame";
import { btn, link, quiet, Region, when } from "../parts";
import { caseHash, casesHash } from "../route";
import { figures, Page, segments } from "./page";

/** What became of every idea players wrote on Discord. The bot and Claude Code keep it; the owner reads it here. */

const OUTCOMES: readonly (readonly [IdeaOutcome, string])[] = [
  ["built", "Built"],
  ["open", "Open"],
  ["already_there", "Was there"],
  ["not_doing", "Not planned"],
  ["unclear", "Not clear"],
];
const WHY: Readonly<Record<string, string>> = { closed: "The post was closed without a word", quiet: "Nobody wrote in it for long", no_version: "Marked done, but not in which version" };

interface Reading {
  readonly summary: IdeaSummary;
  readonly records: readonly IdeaRecord[];
  readonly more: boolean;
}

export class IdeasPage extends Page<Reading> {
  private readonly region = new Region(h("div", {}));
  private outcome: IdeaOutcome = "built";
  private pages = 1;

  constructor(desk: Desk) {
    super(desk, { id: "ideas", topics: ["suggestions"], lede: "Every idea from Discord once, the most wanted first. If one is wrong, tell Claude in Claude Code." });
  }

  protected async fetch(): Promise<Reading> {
    const { outcome } = this;
    const records = new Map<number, IdeaRecord>();
    let answer = await fetchIdeaRecords({ outcome });
    for (const one of answer.records) records.set(one.id, one);
    for (let page = 1; page < this.pages && answer.more; page++) {
      answer = await fetchIdeaRecords({ outcome, offset: records.size });
      for (const one of answer.records) records.set(one.id, one);
    }
    return { summary: answer.summary, records: [...records.values()], more: answer.more };
  }

  protected parts(): Child[] {
    return [h("p", { class: "links" }, link(casesHash("ideas"), "Ideas that wait for your answer")), this.region.element];
  }

  protected draw({ summary, records, more }: Reading): void {
    const { counts, waitDays, since, unreadPosts } = summary;
    this.region.show([summary, records, more, this.outcome], () => [
      figures([count(counts.built), "built after somebody asked"], [count(counts.open), "open"], [waitDays ? count(Math.round(waitDays.typical)) : "–", "days to build one, mostly"]),
      h("div", { class: "row tools" }, segments("Which ideas", "outcome", OUTCOMES.map(([id, words]) => [id, `${words} ${count(counts[id])}`] as const), this.outcome, (value) => {
        this.outcome = value;
        this.pages = 1;
        void this.again();
      })),
      records.length ? h("ul", { class: "step card rows tall" }, ...records.map((one) => this.item(one))) : quiet("None."),
      more ? h("p", { class: "pad" }, btn("Show more", () => {
        this.pages += 1;
        void this.again();
      }, { key: "more" })) : null,
      since ? quiet(`Since ${when(since)}.${unreadPosts ? ` ${plural(unreadPosts, "post")} not read yet.` : ""}`) : null,
    ]);
  }

  private item(one: IdeaRecord): HTMLElement {
    return h(
      "li",
      {},
      h(
        "span",
        {},
        one.key ? link(caseHash(`idea-${one.key}`), one.idea) : h("strong", {}, one.idea),
        h("small", {}, `${plural(one.players, "player")}, ${plural(one.reactions, "reaction")}, first ${when(one.firstPostedAt)}`),
        one.outcome === "built" || one.outcome === "already_there" ? h("small", {}, `In beta ${one.version ?? "?"}${one.builtAt ? `, ${when(one.builtAt)}` : ""}`) : null,
        one.why ? h("small", {}, WHY[one.why] ?? "") : null,
        one.note ? h("p", {}, one.note) : null,
      ),
    );
  }
}
