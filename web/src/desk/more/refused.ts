import { fetchCheatPlayer, fetchCheatPlayers, isNotFound, type CheatEntry, type CheatPlayer } from "../../admin/api";
import { h, type Child } from "../../admin/dom";
import { count } from "../../admin/format";
import { bugWords, fieldWord, KIND_HINTS, KIND_WORDS, shownPlayers, triesOf, tryQuiet, yardName } from "../../admin/flagged";
import { errorWords } from "../../admin/shiny";
import type { Desk } from "../frame";
import { btn, errorBox, link, quiet, reasonOf, Region, when } from "../parts";
import { moreHash, playerHash } from "../route";
import { fold, Page, segments } from "./page";

/** Saves the server did not take, or took and wrote down, by player. What an update or a known fault explains is apart. */

const PAGE = 30;
const QUIET_WORDS = { siege: "Only the siege number was different", bug: "A known fault, fixed since", update: "Within 3 hours of an update" } as const;

/** What was found about one player, one line for each kind. */
export const countLines = (player: CheatPlayer, real: boolean): string[] => {
  const c = real ? player.tidy.realCounts : player.counts;
  const lines: [number, string, string][] = [
    [c.fight.refused, "fight refused", "fights refused"],
    [c.economy.refused, "yard save refused", "yard saves refused"],
    [c.yardSave, "yard save made by hand", "yard saves made by hand"],
    [c.loot, "time too much loot claimed", "times too much loot claimed"],
    [c.attack, "attack changed on the way", "attacks changed on the way"],
    [c.fight.flagged, "fight let through but written down", "fights let through but written down"],
    [c.economy.flagged, "yard save let through but written down", "yard saves let through but written down"],
    [c.other, "other", "others"],
  ];
  return lines.filter(([n]) => n > 0).map(([n, one, more]) => `${count(n)} ${n === 1 ? one : more}`);
};

const entry = (one: CheatEntry, ...more: Child[]): HTMLElement =>
  h(
    "li",
    {},
    h("p", {}, h("strong", {}, KIND_WORDS[one.kind]), one.outcome ? `, ${one.outcome === "refused" ? "refused" : "let through"}` : "", h("small", {}, ` ${when(one.time)}`)),
    one.yard ? h("p", {}, `Yard: ${yardName(one.yard)}${one.yard.owner?.bot ? " (computer-run)" : ""}`) : null,
    one.fields.length ? h("p", {}, `Did not match: ${one.fields.map(fieldWord).join(", ")}`) : null,
    h("small", {}, KIND_HINTS[one.kind], "."),
    one.bug ? h("p", {}, `${bugWords(one.bug)}. ${one.bug.why}`) : null,
    h("details", { attrs: { "data-key": `raw-${one.time}-${one.kind}` } }, h("summary", {}, "As the server wrote it"), h("p", { class: "raw" }, one.message)),
    ...more,
  );

const tryItem = (group: readonly CheatEntry[]): HTMLElement => {
  const head = group.find((one) => one.quiet === null) ?? group[0]!;
  const why = tryQuiet(group);
  return entry(head, why ? h("p", {}, h("em", {}, QUIET_WORDS[why])) : null, group.length > 1 ? h("p", {}, `Tried ${count(group.length)} times within minutes`) : null);
};

export class RefusedPage extends Page<readonly CheatPlayer[]> {
  private readonly region = new Region(h("div", {}));
  private everyone = false;
  private shown = PAGE;

  constructor(desk: Desk) {
    super(desk, { id: "refused", topics: ["moderation"], onReturn: true, lede: "A refused save gave the player nothing. One line here is not proof of cheating: open the player and look at how many, and what." });
  }

  protected fetch(): Promise<readonly CheatPlayer[]> {
    return fetchCheatPlayers().then((answer) => answer.players);
  }

  protected parts(): Child[] {
    return [this.region.element];
  }

  protected draw(players: readonly CheatPlayer[]): void {
    const list = shownPlayers(players, this.everyone);
    const rest = players.length - shownPlayers(players, false).length;
    const again = (change: () => void) => (): void => {
      change();
      this.draw(this.value!);
    };
    this.region.show([players, this.everyone, this.shown, new Date().toDateString()], () => [
      segments("Who", "who", [["real", "To look at"], ["all", `With explained ones (${rest} more)`]], this.everyone ? "all" : "real", (value) => again(() => (this.everyone = value === "all"))()),
      list.length ? h("ul", { class: "wait" }, ...list.slice(0, this.shown).map((player) => this.row(player))) : h("p", { class: "quiet pad" }, "Nobody."),
      list.length > this.shown ? h("p", { class: "pad" }, btn("Show more", again(() => (this.shown += PAGE)), { key: "more" })) : null,
    ]);
  }

  private row(player: CheatPlayer): HTMLElement {
    const real = player.tidy.real > 0;
    return h(
      "li",
      {},
      link(
        moreHash("refused", player.userid),
        h("span", {}, h("strong", {}, player.username), h("ul", { class: "bits" }, ...countLines(player, real).map((words) => h("li", {}, words)), real ? null : h("li", {}, "All explained by an update or a known fault"))),
        h("span", { class: "end" }, player.banned ? h("small", {}, "Banned") : player.gone ? h("small", {}, "Deleted") : null, h("small", {}, when(real ? player.tidy.lastReal : player.last))),
      ),
    );
  }
}

/** The saves of one player, for this page and the player's own. */
export const triesView = (history: readonly CheatEntry[]): Child[] => {
  const { real, quiet: explained } = triesOf(history);
  return [
    real.length ? h("ul", { class: "log" }, ...real.map(tryItem)) : quiet(explained.length ? "Nothing that is not explained." : "None."),
    explained.length ? h("details", { attrs: { "data-key": "explained" } }, h("summary", {}, `${count(explained.length)} more, explained by an update or a known fault`), h("ul", { class: "log" }, ...explained.map(tryItem))) : null,
  ];
};

export class RefusedPlayerPage extends Page<{ player: CheatPlayer; history: CheatEntry[] }> {
  private readonly region = new Region(h("div", {}));

  constructor(
    desk: Desk,
    private readonly userid: number,
  ) {
    super(desk, { id: "refused", title: "Refused saves of one player", topics: ["moderation"], onReturn: true, lede: null });
  }

  protected fetch(): Promise<{ player: CheatPlayer; history: CheatEntry[] }> {
    return fetchCheatPlayer(this.userid);
  }

  protected parts(): Child[] {
    return [this.region.element];
  }

  protected draw({ player, history }: { player: CheatPlayer; history: CheatEntry[] }): void {
    this.element.querySelector("h1")!.textContent = `Refused saves of ${player.username}`;
    this.region.show([player, history], () => [
      player.gone ? quiet("This account is deleted.") : h("p", { class: "links" }, link(playerHash(player.userid), `Open ${player.username}, to warn, pause or ban`)),
      player.banReason ? h("p", {}, h("strong", {}, "Banned: "), player.banReason.message) : null,
      h("section", { class: "step card" }, h("h2", {}, "What was refused"), h("ul", { class: "bits" }, ...countLines(player, player.tidy.real > 0).map((words) => h("li", {}, words)))),
      player.yards.length ? fold("Which yards", "yards", h("ul", { class: "bits" }, ...player.yards.map((yard) => h("li", {}, `${yardName(yard)}${yard.owner?.bot ? " (computer-run)" : ""}${yard.count > 1 ? `, ${count(yard.count)} times` : ""}`)))) : null,
      h("section", { class: "step card" }, h("h2", {}, "One by one, newest first"), ...triesView(history)),
    ]);
  }
}

/** The same inside the player's page: read when it is opened. */
export const loadTries = async (userid: number, region: Region): Promise<void> => {
  try {
    const { history } = await fetchCheatPlayer(userid);
    region.show(history, () => triesView(history));
  } catch (err) {
    // The server answers a player with none of them as unknown.
    if (isNotFound(err) && reasonOf(err) !== null) region.show([], () => [quiet("None.")]);
    else region.show(errorWords(err), () => [errorBox(`Not read: ${errorWords(err)}`)]);
  }
};
