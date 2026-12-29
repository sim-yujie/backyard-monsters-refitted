import { h, type Child } from "../../admin/dom";
import { count } from "../../admin/format";
import { actionWord } from "../../admin/moderation";
import { errorWords } from "../../admin/shiny";
import { deskStatus } from "../feeds";
import { fetchDone, type DoneKind, type DoneRow } from "../calls";
import type { Desk } from "../frame";
import type { Topic } from "../live";
import { btn, link, quiet, Region, when } from "../parts";
import { caseHash, moreHash, playerHash } from "../route";
import { Page } from "./page";

/** Everything done to players and the game, from one record (server `services/desk/doneLog.ts`). */

const KINDS: readonly (readonly [DoneKind | "all", string])[] = [
  ["all", "Everything"],
  ["players", "Bans and pauses"],
  ["repairs", "Repairs"],
  ["shiny", "Shiny"],
  ["reports", "Reports"],
  ["alliances", "Alliances"],
  ["events", "Events"],
  ["automatic", "Service account"],
];
const TOPICS: readonly Topic[] = ["moderation", "repairs", "reports", "alliances", "events", "service"];
const STEP: Readonly<Record<string, string>> = { rename: "Alliance renamed", clear_ad: "Alliance advert emptied", disband: "Alliance disbanded", note: "Note on a report" };

/** What was done, in a few words. */
export const doneTitle = (row: DoneRow): string => {
  switch (row.kind) {
    case "players":
      return actionWord(row.action as Parameters<typeof actionWord>[0]);
    case "repairs":
      return "Repair";
    case "shiny":
      return `${count(row.amount ?? 0)} Shiny given`;
    case "reports":
      return STEP[row.action] ?? `Report: ${deskStatus(row.action as Parameters<typeof deskStatus>[0]).toLowerCase()}`;
    case "alliances":
      return STEP[row.action] ?? "Alliance";
    case "events":
      return "Event";
    case "automatic":
      return "By itself";
  }
};

export class DonePage extends Page<{ rows: readonly DoneRow[]; next: string | null }> {
  private readonly region = new Region(h("div", {}));
  private readonly filters: HTMLElement;
  private readonly kind: DoneKind | "all";
  private older: DoneRow[] = [];
  private olderNext: string | null | undefined;

  constructor(desk: Desk, query: URLSearchParams) {
    super(desk, { id: "done", topics: TOPICS, lede: "Newest first. Changes to announcements and switches are not in it; their own pages say when they last changed." });
    this.kind = KINDS.find(([id]) => id === query.get("kind"))?.[0] ?? "all";
    this.filters = h("nav", { class: "filters", attrs: { "aria-label": "Which kind" } }, ...KINDS.map(([id, words]) => h("a", { attrs: { href: moreHash("done", "", { kind: id === "all" ? undefined : id }), ...(id === this.kind ? { "aria-current": "true" } : {}) } }, words)));
  }

  private ask(before?: string): Promise<{ rows: readonly DoneRow[]; next: string | null }> {
    return fetchDone({ kind: this.kind === "all" ? undefined : this.kind, before });
  }

  protected fetch(): Promise<{ rows: readonly DoneRow[]; next: string | null }> {
    return this.ask();
  }

  protected parts(): Child[] {
    return [this.filters, this.region.element];
  }

  protected draw({ rows, next }: { rows: readonly DoneRow[]; next: string | null }): void {
    // Rows pushed off the first page by newer ones stay between it and the older ones.
    const all = new Map([...rows, ...this.older].map((row) => [`${row.kind}-${row.id}`, row]));
    const list = [...all.values()].sort((a, b) => b.at.localeCompare(a.at));
    const more = this.olderNext === undefined ? next : this.olderNext;
    const days = new Map<string, DoneRow[]>();
    for (const row of list) {
      const day = new Date(row.at).toDateString();
      days.set(day, [...(days.get(day) ?? []), row]);
    }
    this.region.show([list, more, new Date().toDateString()], () => [
      ...[...days.values()].map((of) => h("section", { class: "step card" }, h("h2", {}, when(of[0]!.at).replace(/ \d\d:\d\d$/, "")), h("ul", { class: "log" }, ...of.map((row) => this.item(row))))),
      list.length ? null : quiet("Nothing yet."),
      more !== null
        ? h("p", { class: "pad" }, btn("Show older", () => void this.showOlder(more), { key: "older" }))
        : null,
    ]);
  }

  private item(row: DoneRow): HTMLElement {
    return h(
      "li",
      {},
      h("p", {}, h("strong", {}, doneTitle(row)), row.userid === null ? null : ": ", row.userid === null ? null : link(playerHash(row.userid), row.username ?? `Number ${row.userid}`), row.until ? `, until ${when(row.until)}` : row.kind === "players" && row.action === "ban" ? ", for good" : null),
      row.text ? h("p", { class: "pre" }, row.text) : null,
      h("small", {}, `${new Date(row.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}${row.kind === "automatic" ? "" : `, by ${row.byName ?? (row.byId === null ? "the game" : `number ${row.byId}`)}`}`, row.reportId === null ? null : ", ", row.reportId === null ? null : link(caseHash(`report-${row.reportId}`), "open the report")),
    );
  }

  private async showOlder(before: string): Promise<void> {
    try {
      // The rows on the page now stay, whatever the first page becomes.
      const kept = this.value!.rows;
      const { rows, next } = await this.ask(before);
      this.older.push(...(this.olderNext === undefined ? kept : []), ...rows);
      this.olderNext = next;
      this.draw(this.value!);
    } catch (err) {
      this.desk.say(`Not read: ${errorWords(err)}`);
    }
  }
}
