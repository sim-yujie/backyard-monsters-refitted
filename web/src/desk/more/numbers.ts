import { fetchOverview, type DailyStat, type StatsOverview } from "../../admin/api";
import { h, type Child } from "../../admin/dom";
import { count, dayLabel, LOOK_WORDS, percent, plural } from "../../admin/format";
import { average, chartCard, eventTotal, growth, series, total } from "../../admin/sections";
import type { Desk } from "../frame";
import { quiet, Region, when } from "../parts";
import { card, figures, fold, Page, pairs, segments } from "./page";

/** How many play, join and fight, day by day. Counted by the server once a day; read here when the page is opened. */

type Range = "7" | "30" | "90";
const DEVICES: Readonly<Record<string, string>> = { pc: "PC", phone: "Phone", tablet: "Tablet", unknown: "Unknown" };
const notKnown = (value: number | null | undefined): string => (value === null || value === undefined ? "–" : count(value));

/** Every day in a table that scrolls by itself. */
export const table = (head: readonly string[], rows: readonly (readonly string[])[]): HTMLElement =>
  h("div", { class: "table-wrap", attrs: { tabindex: "0", role: "region", "aria-label": "Table" } }, h("table", {}, h("thead", {}, h("tr", {}, ...head.map((words) => h("th", { attrs: { scope: "col" } }, words)))), h("tbody", {}, ...rows.map(([first, ...rest]) => h("tr", {}, h("th", { attrs: { scope: "row" } }, first), ...rest.map((value) => h("td", {}, value)))))));

/** "Same as style: 12 (40%)", one line each. */
const split = <K extends string>(words: Readonly<Record<K, string>>, counts: Readonly<Record<K, number>>, of: number): HTMLElement =>
  h("ul", { class: "bits" }, ...(Object.keys(words) as K[]).map((key) => h("li", {}, `${words[key]}: ${count(counts[key] ?? 0)}${of ? ` (${percent(((counts[key] ?? 0) / of) * 100)})` : ""}`)));

export class NumbersPage extends Page<StatsOverview> {
  private readonly region = new Region(h("div", {}));
  private range: Range = "30";

  constructor(desk: Desk) {
    super(desk, { id: "numbers", topics: [], onReturn: true, wide: true, lede: "Real players only. A day starts at midnight UTC, 8:00 Singapore time." });
  }

  protected fetch(): Promise<StatsOverview> {
    return fetchOverview(Number(this.range));
  }

  protected parts(): Child[] {
    return [this.region.element];
  }

  protected draw(view: StatsOverview): void {
    const { players, today, days } = view;
    const before = days.at(-1);
    const line = (pick: (day: DailyStat) => number | null) => series(days, pick);
    const fresh = line((day) => day.newPlayers);
    const active = line((day) => day.activePlayers);
    const all = line((day) => day.totalPlayers);
    const attacks = line((day) => day.attacks);
    const raids = line((day) => day.tribeRaids);
    const span = `in ${days.length} days`;
    const said = (value: number | null, words: (value: number) => string): string | null => (value === null ? null : words(value));
    this.region.show([view], () => [
      figures(
        [count(players.activeToday), "played today", before ? `${count(before.activePlayers)} yesterday` : undefined],
        [count(today.newPlayers), "joined today", before ? `${count(before.newPlayers)} yesterday` : undefined],
        [notKnown(today.attacks), "attacks today", before ? `${notKnown(before.attacks)} yesterday` : undefined],
        [count(players.active7), "played in 7 days"],
        [count(players.active30), "played in 30 days"],
        [count(players.total), "players in all"],
      ),
      h("div", { class: "row tools" }, segments("How far back", "range", [["7", "7 days"], ["30", "30 days"], ["90", "90 days"]], this.range, (value) => {
        this.range = value;
        void this.again();
      })),
      h(
        "div",
        { class: "charts" },
        chartCard("Players who played", said(average(active), (n) => `About ${count(Math.round(n))} on a usual day`), active, { kind: "line", unit: "players", week: "mean" }),
        chartCard("New players", said(total(fresh), (n) => `${count(n)} joined ${span}`), fresh, { kind: "bar", unit: "new players", week: "sum" }),
        chartCard("Attacks", said(total(attacks), (n) => `${count(n)} ${span}`), attacks, { kind: "bar", unit: "attacks", week: "sum" }),
        chartCard("Raids on tribes", said(total(raids), (n) => `${count(n)} ${span}`), raids, { kind: "bar", unit: "raids", week: "sum" }),
        chartCard("Players in an event", null, line(eventTotal), { kind: "bar", unit: "players", week: "mean" }),
        chartCard("Players in all", said(growth(all), (n) => `${count(n)} more ${span}`), all, { kind: "line", unit: "players", week: "last", zero: false }),
      ),
      this.tutorial(view),
      this.looks(view),
      fold(
        "Every day as numbers",
        "days",
        table(["Day", "Played", "New", "In all", "Attacks", "Raids", "In an event", "Bug reports"], [...days].reverse().map((day) => [dayLabel(day.day), notKnown(day.activePlayers), notKnown(day.newPlayers), notKnown(day.totalPlayers), notKnown(day.attacks), notKnown(day.tribeRaids), notKnown(eventTotal(day)), notKnown(day.bugReports)])),
      ),
      quiet(`Read ${when(view.generatedAt)}.`),
    ]);
  }

  private tutorial({ tutorial }: StatsOverview): Child {
    if (!tutorial) return null;
    const { started, rules, steps, alarms, startedByDevice } = tutorial;
    const loud = new Set(alarms.map((one) => one.step));
    const stuck = steps.reduce((sum, one) => sum + one.stuck, 0);
    const devices = (by: Readonly<Record<string, number>>): string => Object.entries(by).sort(([a], [b]) => a.localeCompare(b)).map(([device, n]) => `${DEVICES[device] ?? device} ${count(n)}`).join(", ");
    return card(
      "Where new players stop in the tutorial",
      h("p", {}, `${count(started)} started in the last ${rules.windowHours} hours. ${count(stuck)} of them stopped${started ? ` (${percent((stuck / started) * 100)})` : ""}.`),
      steps.length ? h("ul", { class: "rows" }, ...steps.map((one) => h("li", { class: loud.has(one.step) ? "is-warn" : "" }, h("span", {}, h("strong", {}, one.step), h("small", {}, devices(one.byDevice)), loud.has(one.step) ? h("small", { class: "need" }, "More than usual") : null), h("span", { class: "end" }, count(one.stuck))))) : quiet("Nobody is stuck."),
      quiet(`Stopped means nothing done for ${rules.idleHours} hours. They play on: ${devices(startedByDevice) || "nothing yet"}.`),
    );
  }

  private looks({ looks }: StatsOverview): Child {
    if (!looks?.reported) return null;
    const of = looks.reported;
    return card(
      "What players chose",
      pairs(["Look", split(LOOK_WORDS.style, looks.style, of)], ["Music", split(LOOK_WORDS.music, looks.music, of)], ["Quality", split(LOOK_WORDS.quality, looks.quality, of)], ["Letters", split(LOOK_WORDS.font, looks.font, of)]),
      quiet(`${plural(of, "player")} who opened their yard in the last ${looks.days} days.`),
    );
  }
}
