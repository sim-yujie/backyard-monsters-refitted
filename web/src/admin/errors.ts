import {
  bucketCount,
  fetchErrors,
  type BucketCount,
  type BucketTotals,
  type DailyStat,
  type ErrorBucket,
  type ErrorGroup,
  type ErrorReporter,
  type ErrorSource,
  type ErrorTotals,
} from "./api";
import { h, replace } from "./dom";
import { ago, count, dateTime, plural } from "./format";
import { icon } from "./icons";
import { chartCard, series, total } from "./sections";

/**
 * The errors section: the game's errors grouped by kind, from players'
 * browsers and from the server, with how often, and when first and last seen.
 * Tap one for where it happened, who hit it (name, account number and
 * address: shown here only, never anywhere players see) and its stack.
 *
 * The grouped list comes first (owner, 8 Nov 2026: what matters is which
 * error, how often, when last); the daily charts are folded below it.
 *
 * Three lists (owner, 17 Dec 2026, desk card server-tidy1): Needs action
 * first, the only one counted; Watch; and Noise (browser add-ons and apps),
 * shut until picked. Near-copies of one message are one group with a total;
 * opened, it lists its versions. The sorting is the server's
 * (`server/src/services/errors/errorSort.ts`).
 */

const BUCKETS: readonly [ErrorBucket, string][] = [
  ["action", "Needs action"],
  ["watch", "Watch"],
  ["noise", "Noise"],
];

/** What each list holds, under the buttons. */
const BUCKET_NOTE: Record<ErrorBucket, string> = {
  action: "Errors in the game's own code or on the game server. These are the ones to fix, and the only ones counted.",
  watch:
    "Not crashes: graphics fallbacks (kept as info, not errors), graphics trouble on some devices, dropped connections and refusals the server meant to give. Worth a look if one keeps growing.",
  noise: "Browser add-ons and apps that put their own scripts or rules into the game's page. Kept, never counted.",
};

const EMPTY_WORDS: Record<ErrorBucket, [string, string]> = {
  action: ["Nothing needs action", "No errors in the game's own code"],
  watch: ["Nothing to watch", "Nothing of this kind"],
  noise: ["No noise", "Nothing from add-ons or apps"],
};

const SOURCES: readonly [ErrorSource | "all", string][] = [
  ["all", "All"],
  ["browser", "Players' browsers"],
  ["server", "Game server"],
];

const SORTS: readonly ["last" | "count", string][] = [
  ["last", "Newest"],
  ["count", "Most often"],
];

const SOURCE_WORD: Record<ErrorSource, string> = { browser: "Browser", server: "Server" };

/** One sender: `Name #12 · 203.0.113.7 · 2 h ago`, or `Signed out · address · when`. */
const reporterLine = (reporter: ErrorReporter): string =>
  [
    reporter.userid === null ? "Signed out" : `${reporter.username || "?"} #${reporter.userid}`,
    reporter.ip || null,
    ago(reporter.lastSeen),
  ]
    .filter(Boolean)
    .join(" · ");

const SOURCE_PLACE: Record<ErrorSource, string> = { browser: "players' browsers", server: "the game server" };

const listNote = (action: BucketCount | null, watch: BucketCount | null, noise: BucketCount | null): string =>
  [
    action
      ? `Needs action: ${plural(action.groups, "group")} (${plural(action.reports, "time")}). Watch: ${plural(watch!.groups, "group")} (${plural(watch!.reports, "time")}). Noise: ${plural(noise!.groups, "group")} (${plural(noise!.reports, "time")}).`
      : null,
    "Only Needs action is counted on the dashboard. Copies of one message that differ only in numbers, ids, addresses or the player's device are one group. Everything is kept until 30 days after it last happens.",
    "The charts below count every error per day, so their totals are higher.",
  ]
    .filter(Boolean)
    .join(" ");

/** The messages folded into a group, most frequent first. */
const versionList = (group: ErrorGroup): HTMLElement | null => {
  const versions = group.versions ?? [];
  if (versions.length < 2) return null;
  const more = (group.versionCount ?? versions.length) - versions.length;
  return h(
    "div",
    { class: "error-versions" },
    h("strong", {}, `${plural(group.versionCount ?? versions.length, "version")} folded together`),
    h(
      "ul",
      {},
      ...versions.map((v) =>
        h(
          "li",
          {},
          h("span", { class: "row-count" }, `${count(v.count)}×`),
          h("span", { class: "code-ish" }, v.place ? `${v.message} · ${v.place}` : v.message),
        ),
      ),
    ),
    more > 0 ? h("p", { class: "note" }, `and ${plural(more, "more version")}`) : null,
  );
};

export class ErrorsView {
  readonly element = h("div", { class: "errors" });
  private bucket: ErrorBucket = "action";
  private source: ErrorSource | "all" = "all";
  private sort: "last" | "count" = "last";
  private days: readonly DailyStat[] = [];
  /** Whether the owner opened the charts, kept across refreshes. */
  private chartsOpen = false;

  constructor(
    private readonly onError: (message: string) => void,
    /** Told the totals each time the list loads (Server health's Recorded errors card). */
    private readonly onTotals: (totals: ErrorTotals, buckets: BucketTotals | null) => void = () => {},
  ) {}

  /** The daily counts for the charts (from the stats overview). */
  setDays(days: readonly DailyStat[]): void {
    this.days = days;
  }

  async refresh(): Promise<void> {
    this.element.classList.add("is-loading");
    try {
      const { groups, totals, buckets } = await fetchErrors(this.source, this.sort, this.bucket);
      this.render(groups, buckets ?? null);
      this.onTotals(totals, buckets ?? null);
    } catch (err) {
      this.onError(`Errors could not be loaded: ${String(err)}`);
    } finally {
      this.element.classList.remove("is-loading");
    }
  }

  private segmented<T extends string>(
    options: readonly [T, string][],
    current: T,
    pick: (value: T) => void,
    label: string,
    counts: Partial<Record<T, number>> = {},
  ) {
    return h(
      "div",
      { class: "segmented", attrs: { role: "group", "aria-label": label } },
      ...options.map(([value, text]) =>
        h(
          "button",
          {
            class: "seg",
            attrs: { type: "button", "aria-pressed": String(value === current), "data-value": value },
            onClick: () => {
              pick(value);
              void this.refresh();
            },
          },
          text,
          counts[value] === undefined ? null : h("span", { class: "seg-count" }, ` ${count(counts[value]!)}`),
        ),
      ),
    );
  }

  private render(groups: ErrorGroup[], buckets: BucketTotals | null): void {
    const inList = (bucket: ErrorBucket): BucketCount | null => bucketCount(buckets, this.source, bucket);
    const inBrowsers = series(this.days, (d) => d.browserErrors);
    const onServer = series(this.days, (d) => d.serverErrors);
    const sum = (points: typeof inBrowsers) => {
      const n = total(points);
      return n === null ? null : `${count(n)} ${n === 1 ? "error" : "errors"} in the last ${this.days.length} days`;
    };
    const list = groups.length
      ? h(
          "ul",
          { class: "rows" },
          ...groups.map((group) =>
            h(
              "li",
              {},
              h(
                "details",
                { class: "row error-row" },
                h(
                  "summary",
                  {},
                  h("span", { class: "row-count" }, `${count(group.count)}×`),
                  h(
                    "span",
                    { class: "row-main" },
                    h(
                      "span",
                      { class: "row-title code-ish" },
                      group.level === "info"
                        ? h("span", { class: "chip chip-info", attrs: { title: "Recorded as info, not an error" } }, "Info")
                        : null,
                      group.level === "info" ? " " : null,
                      group.thirdParty
                        ? h(
                            "span",
                            {
                              class: "chip chip-warn",
                              attrs: { title: "Its stack names none of the game's code" },
                            },
                            "Third-party",
                          )
                        : null,
                      group.thirdParty ? " " : null,
                      group.message,
                    ),
                    h(
                      "span",
                      { class: "row-meta" },
                      [
                        SOURCE_WORD[group.source],
                        `last seen ${ago(group.lastSeen)}`,
                        group.userids.length ? plural(group.userids.length, "player") : null,
                        (group.versionCount ?? 1) > 1 ? plural(group.versionCount!, "version") : null,
                      ]
                        .filter(Boolean)
                        .join(" · "),
                    ),
                  ),
                  icon("chevron", 16),
                ),
                h(
                  "div",
                  { class: "row-more" },
                  h(
                    "dl",
                    { class: "facts" },
                    group.why ? h("dt", {}, "Why here") : null,
                    group.why ? h("dd", {}, group.why) : null,
                    h("dt", {}, "Where"),
                    h("dd", {}, group.place || "–"),
                    h("dt", {}, "First seen"),
                    h("dd", {}, dateTime(group.firstSeen)),
                    h("dt", {}, "Last seen"),
                    h("dd", {}, dateTime(group.lastSeen)),
                    group.gameVersion ? h("dt", {}, "Version") : null,
                    group.gameVersion ? h("dd", {}, group.gameVersion) : null,
                    group.screen ? h("dt", {}, "Screen") : null,
                    group.screen ? h("dd", {}, group.screen) : null,
                    group.reporters.length ? h("dt", {}, "Who") : null,
                    group.reporters.length
                      ? h(
                          "dd",
                          { class: "reporters" },
                          ...group.reporters.map((r) => h("div", {}, reporterLine(r))),
                        )
                      : null,
                    !group.reporters.length && group.userids.length
                      ? h("dt", {}, "Players")
                      : null,
                    !group.reporters.length && group.userids.length
                      ? h("dd", {}, group.userids.map((id) => `#${id}`).join(", "))
                      : null,
                  ),
                  versionList(group),
                  group.stack ? h("pre", { class: "code" }, group.stack) : null,
                ),
              ),
            ),
          ),
        )
      : h(
          "div",
          { class: "empty" },
          h("strong", {}, EMPTY_WORDS[this.bucket][0]),
          h(
            "p",
            {},
            `${EMPTY_WORDS[this.bucket][1]}${this.source === "all" ? "" : ` from ${SOURCE_PLACE[this.source]}`} in the last 30 days.`,
          ),
        );

    const charts = h(
      "details",
      { class: "fold error-charts", attrs: this.chartsOpen ? { open: "" } : {} },
      h(
        "summary",
        {},
        icon("chevron", 16),
        h("span", {}, "Errors per day"),
        h("span", { class: "fold-count" }, `${this.days.length} days`),
      ),
      h(
        "div",
        { class: "charts" },
        chartCard("In players' browsers", sum(inBrowsers), inBrowsers, {
          kind: "bar",
          unit: "browser errors",
        }),
        chartCard("On the game server", sum(onServer), onServer, {
          kind: "bar",
          unit: "server errors",
        }),
      ),
    );
    charts.addEventListener("toggle", () => (this.chartsOpen = charts.open));

    replace(
      this.element,
      h(
        "div",
        { class: "toolbar" },
        this.segmented(
          BUCKETS,
          this.bucket,
          (value) => (this.bucket = value),
          "Which list",
          buckets ? Object.fromEntries(BUCKETS.map(([b]) => [b, inList(b)!.groups])) : {},
        ),
        this.segmented(SOURCES, this.source, (value) => (this.source = value), "Which errors"),
        this.segmented(SORTS, this.sort, (value) => (this.sort = value), "Order"),
      ),
      h("p", { class: "lede bucket-note" }, BUCKET_NOTE[this.bucket]),
      list,
      h("p", { class: "note" }, listNote(inList("action"), inList("watch"), inList("noise"))),
      charts,
    );
  }
}
