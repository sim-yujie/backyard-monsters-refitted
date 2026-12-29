import { fetchMonsterStats, type ChampionOwnership, type ChampionScope, type MonsterCount, type MonsterPeriod, type MonsterSide, type MonsterStats, type TribeCount } from "../../admin/api";
import { h, type Child } from "../../admin/dom";
import { count, dayLabel, plural } from "../../admin/format";
import { chartCard } from "../../admin/sections";
import { CHAMPION_NAMES, countingWords, periodWords, share } from "../../admin/monsters";
import type { Desk } from "../frame";
import { quiet, Region } from "../parts";
import { table } from "./numbers";
import { card, Page, segments } from "./page";

/** Which monsters players throw, at whom, which camps they attack, and which champions they own. */

interface Reading {
  readonly stats: MonsterStats;
  readonly champions: ChampionOwnership;
}
type Sort = "flung" | "attacks" | "players";

const bar = (part: number, most: number): HTMLElement => {
  const fill = h("i", {});
  fill.style.width = `${most ? (part / most) * 100 : 0}%`;
  return h("span", { class: "bar100", attrs: { "aria-hidden": "true" } }, fill);
};

export class MonstersPage extends Page<Reading> {
  private readonly region = new Region(h("div", {}));
  private period: MonsterPeriod = "30";
  private side: "players" | "camps" = "players";
  private sort: Sort = "flung";
  private who: "active" | "every" = "active";

  constructor(desk: Desk) {
    super(desk, { id: "monsters", topics: [], onReturn: true, lede: "Test accounts are left out." });
  }

  protected fetch(): Promise<Reading> {
    return fetchMonsterStats(this.period);
  }

  protected parts(): Child[] {
    return [this.region.element];
  }

  private pick(change: () => void): void {
    change();
    this.draw(this.value!);
  }

  protected draw({ stats, champions }: Reading): void {
    const side: MonsterSide = stats[this.side];
    const span = periodWords(stats.period, stats.days.length);
    const list = [...side.monsters].sort((a, b) => b[this.sort] - a[this.sort]);
    const most = Math.max(1, ...side.monsters.map((one) => one[this.sort]));
    this.region.show([stats, champions, this.side, this.sort, this.who], () => [
      quiet(`${countingWords(stats).replaceAll(" · ", ", ").replace(/\.$/, "")}.`),
      h("div", { class: "row tools" }, segments("How far back", "period", [["7", "7 days"], ["30", "30 days"], ["all", "All"]], this.period, (value) => {
        this.period = value;
        void this.again();
      })),
      card(
        "Monsters thrown",
        h(
          "div",
          { class: "row tools" },
          segments("At whom", "side", [["players", "At players"], ["camps", "At camps"]], this.side, (value) => this.pick(() => (this.side = value))),
          segments("Sort by", "sort", [["flung", "Thrown"], ["attacks", "In attacks"], ["players", "Players"]], this.sort, (value) => this.pick(() => (this.sort = value))),
        ),
        h("p", {}, `${plural(side.attacks, "attack")} by ${plural(side.players, "player")} ${span}, ${count(side.flung)} monsters.`),
        chartCard("Each day", null, stats.days.map((day, i) => ({ day, value: side.daily[i] ?? 0 })), { kind: "bar", unit: "monsters", barMax: 40, week: "sum" }),
        h("ul", { class: "rows tall" }, ...list.map((one) => this.monster(one, side, most))),
        stats.unreplayed ? quiet(`${plural(stats.unreplayed, "attack")} could not be played back, so its monsters are counted from what was thrown.`) : null,
      ),
      this.camps(stats, span),
      this.owned(champions),
    ]);
  }

  private monster(one: MonsterCount, side: MonsterSide, most: number): HTMLElement {
    return h(
      "li",
      { class: one.flung ? "" : "is-off" },
      h(
        "details",
        { attrs: { "data-key": `monster-${one.id}` } },
        h("summary", {}, h("span", { class: "rank" }, h("strong", {}, one.name), h("span", {}, this.sort === "attacks" ? share(one.attacks, side.attacks) : count(one[this.sort]))), bar(one[this.sort], most)),
        h("p", {}, `${count(one.flung)} thrown, in ${share(one.attacks, side.attacks)} of the attacks, by ${plural(one.players, "player")}.`),
        table(["Level", "Thrown", "In attacks", "Players"], one.levels.map((level) => [String(level.level), count(level.flung), share(level.attacks, side.attacks), count(level.players)])),
      ),
    );
  }

  private camps({ camps, since }: MonsterStats, span: string): HTMLElement {
    const tribes = camps.tribes.filter((tribe) => tribe.attacks > 0).sort((a, b) => b.attacks - a.attacks);
    const most = Math.max(1, ...tribes.map((tribe) => tribe.attacks));
    const word = (tribe: TribeCount): string => (tribe.where === "Descent" || tribe.where === "Event" ? "Yard" : "Level");
    return card(
      "Camps attacked",
      h("p", {}, `${plural(camps.attacks, "attack")} by ${plural(camps.players, "player")} ${span}. Repeat attacks count too.`),
      tribes.length
        ? h(
            "ul",
            { class: "rows tall" },
            ...tribes.map((tribe) =>
              h(
                "li",
                {},
                h(
                  "details",
                  { attrs: { "data-key": `tribe-${tribe.key}` } },
                  h("summary", {}, h("span", { class: "rank" }, h("span", {}, h("strong", {}, tribe.name), h("small", {}, tribe.where)), h("span", {}, count(tribe.attacks))), bar(tribe.attacks, most)),
                  tribe.levels.length ? table([word(tribe), "Attacks", "Players"], tribe.levels.map((level) => [String(level.level), count(level.attacks), count(level.players)])) : quiet(`By ${plural(tribe.players, "player")}. This camp has no level.`),
                ),
              ),
            ),
          )
        : quiet("None."),
      since ? quiet(`Nothing before ${dayLabel(since)} is counted.`) : null,
    );
  }

  private owned(champions: ChampionOwnership): HTMLElement {
    const scope: ChampionScope = champions[this.who];
    const sum = scope.owned.reduce((n, one) => n + one.count, 0);
    const most = Math.max(1, ...scope.owned.map((one) => one.count));
    return card(
      "Champions owned",
      h("div", { class: "row tools" }, segments("Which players", "owners", [["active", "Here in 30 days"], ["every", "Everybody"]], this.who, (value) => this.pick(() => (this.who = value)))),
      h("ul", { class: "rows" }, ...scope.owned.map((one) => h("li", {}, h("div", { class: "grow" }, h("span", { class: "rank" }, h("strong", {}, CHAMPION_NAMES[one.id] ?? one.id), h("span", {}, `${count(one.count)} (${share(one.count, sum)})`)), bar(one.count, most))))),
      h("ul", { class: "bits" }, h("li", {}, `${count(scope.none)} of ${plural(scope.players, "player")} own none`), ...scope.byCount.map((n, i) => (n ? h("li", {}, `${count(n)} own ${i + 1}`) : null))),
      quiet("As it is now: the days above do not change it."),
    );
  }
}
