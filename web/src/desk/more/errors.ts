import { bucketCount, fetchErrors, type BucketTotals, type ErrorBucket, type ErrorGroup, type ErrorSource } from "../../admin/api";
import { h, type Child } from "../../admin/dom";
import { count, plural } from "../../admin/format";
import { groupErrors } from "../errorList";
import type { Desk } from "../frame";
import { btn, link, quiet, Region, when } from "../parts";
import { moreHash, playerHash } from "../route";
import { Page, segments } from "./page";

/** The errors of every player's game and of the server: one kind to an item, in plain words, the exact text folded away. */

const LISTS: readonly (readonly [ErrorBucket, string, string, string])[] = [
  ["action", "To fix", "In the game's own code or on the server. Only these are counted.", "Nothing to fix. No errors in the game's own code in the last 30 days."],
  ["watch", "Keep an eye on", "Not crashes: old graphics cards, lost connections, refusals the server meant. Look when one keeps growing.", "Nothing to keep an eye on."],
  ["noise", "Not ours", "From add-ons and apps in the player's browser. Kept, never counted.", "Nothing from add-ons or apps."],
];
const SOURCES: readonly (readonly [ErrorSource | "all", string])[] = [
  ["all", "Everywhere"],
  ["browser", "In browsers"],
  ["server", "On the server"],
];
const SHOWN = 20;

interface Reading {
  readonly groups: readonly ErrorGroup[];
  readonly buckets: BucketTotals | null;
}

const item = (group: ErrorGroup): Child => {
  const [plain] = groupErrors([{ message: group.message, place: group.place }]);
  const versions = group.versions ?? [];
  const more = (group.versionCount ?? versions.length) - versions.length;
  return h(
    "li",
    {},
    h("p", { class: "what" }, h("strong", {}, plain!.title), h("span", { class: "times" }, `${count(group.count)} ${group.count === 1 ? "time" : "times"}`)),
    h("p", {}, plain!.note),
    h("small", {}, [group.source === "server" ? "On the server" : "In browsers", `last ${when(group.lastSeen)}`, group.userids.length ? plural(group.userids.length, "player") : null, group.gameVersion ? `version ${group.gameVersion.replace(/^2\.0\.0-/, "")}` : null].filter(Boolean).join(" · ")),
    h(
      "details",
      { attrs: { "data-key": `error-${group.id}` } },
      h("summary", {}, "Who had it, and the exact text"),
      group.why ? h("p", {}, `Why it is in this list: ${group.why}`) : null,
      group.reporters.length ? h("h3", { class: "h3" }, "Who had it last") : null,
      group.reporters.length
        ? h("ul", { class: "log" }, ...group.reporters.map((one) => h("li", {}, one.userid === null ? "Not signed in" : link(playerHash(one.userid), one.username || `Number ${one.userid}`), h("small", {}, [when(one.lastSeen), one.ip ? `address ${one.ip}` : null].filter(Boolean).join(", ")))))
        : group.userids.length
          ? h("p", { class: "links" }, ...group.userids.map((id) => link(playerHash(id), `Number ${id}`)))
          : null,
      h("h3", { class: "h3" }, "Exact text"),
      h("ol", { class: "raw" }, ...(versions.length > 1 ? versions.map((one) => h("li", {}, `${count(one.count)} × ${one.message}`, one.place ? h("small", {}, one.place) : null)) : [h("li", {}, group.message, group.place ? h("small", {}, group.place) : null)])),
      more > 0 ? quiet(`And ${plural(more, "more version")}.`) : null,
      h("small", {}, `First seen ${when(group.firstSeen)}${group.screen ? `, on “${group.screen}”` : ""}`),
      group.stack ? h("details", { attrs: { "data-key": `stack-${group.id}` } }, h("summary", {}, "Where in the code"), h("pre", { class: "raw stack" }, group.stack)) : null,
    ),
  );
};

export class ErrorsPage extends Page<Reading> {
  private readonly bucket: ErrorBucket;
  private source: ErrorSource | "all" = "all";
  private sort: "last" | "count" = "last";
  private most = SHOWN;
  private readonly lists = new Region(h("div", {}));
  private readonly tools = new Region(h("div", { class: "row tools" }));
  private readonly list = new Region(h("div", {}));

  constructor(desk: Desk, show: string | null) {
    super(desk, { id: "errors", topics: [], onReturn: true, lede: "One item per kind of error, from every player's game and the server. Each is kept until 30 days after it last happened." });
    this.bucket = LISTS.find(([id]) => id === show)?.[0] ?? "action";
  }

  protected fetch(): Promise<Reading> {
    return fetchErrors(this.source, this.sort, this.bucket).then(({ groups, buckets }) => ({ groups, buckets: buckets ?? null }));
  }

  protected parts(): Child[] {
    return [this.lists.element, this.tools.element, this.list.element];
  }

  protected draw({ groups, buckets }: Reading): void {
    const [, , means, none] = LISTS.find(([id]) => id === this.bucket)!;
    this.lists.show([buckets, this.source], () => [
      h("nav", { class: "filters", attrs: { "aria-label": "Which errors" } }, ...LISTS.map(([id, words]) => {
        const n = id === "noise" ? null : bucketCount(buckets, this.source, id);
        return h("a", { attrs: { href: moreHash("errors", "", { show: id === "action" ? "" : id }), "data-key": `list-${id}`, ...(id === this.bucket ? { "aria-current": "true" } : {}) } }, words, n?.groups ? h("b", {}, count(n.groups)) : null);
      })),
      quiet(means),
    ]);
    const choose = (set: () => void): void => {
      set();
      void this.again();
    };
    this.tools.show([this.source, this.sort], () => [
      segments("Where", "err-source", SOURCES, this.source, (value) => choose(() => (this.source = value))),
      segments("Order", "err-sort", [["last", "Newest first"], ["count", "Most often first"]], this.sort, (value) => choose(() => (this.sort = value))),
      btn("Read again", () => void this.again(), { key: "again", look: "small" }),
    ]);
    this.list.show([groups, this.most], () => [
      groups.length ? h("ul", { class: "errs onpage" }, ...groups.slice(0, this.most).map(item)) : h("p", { class: "quiet pad" }, none),
      groups.length > this.most
        ? h("p", { class: "pad" }, btn(`Show ${plural(groups.length - this.most, "more", "more")}`, () => {
            this.most = groups.length;
            this.draw({ groups, buckets });
          }, { key: "more" }))
        : groups.length >= 100
          ? quiet("Only the first 100 are listed. Pick another order to see others.")
          : null,
    ]);
  }
}
