import {
  fetchCheatPlayer,
  fetchCheatPlayers,
  type CheatBug,
  type CheatCounts,
  type CheatEntry,
  type CheatKind,
  type CheatPlayer,
  type CheatYard,
} from "./api";
import { h, replace, type Child } from "./dom";
import { ago, count, dateTime, plural } from "./format";
import { icon } from "./icons";
import { errorWords } from "./shiny";

/**
 * The Flagged list (owner, 11 Nov 2026): the players the cheat checks caught,
 * one row per player, newest first. Each row shows how many saves the checks
 * refused (fight and economy), what did not match, which yards (the yard
 * owner's name, "Bot" when the computer runs it) and when. Opening a row
 * loads every entry. Read-only: nothing here bans or changes a player; the
 * row links to Find a player and the Attack log for that.
 *
 * Tidied so the few real entries stand out (owner, desk card flag-review1,
 * 17 Dec 2026; the server marks them, `flaggedPlayers.ts` `tidyEntries`):
 * entries from within 3 hours after an update and ones where only the siege
 * differs are tucked away, and retries on one yard minutes apart are one try
 * with a count. So are entries a known game bug caused, since fixed, each
 * labelled with the bug (owner, desk card flag-tidy1, 18 Dec 2026; server
 * `knownFlagBugs.ts`). The list shows the players with a real try; "Show all" brings
 * back the rest, and an opened player keeps every entry one click away. The
 * figures, the tab's badge and Home count real tries, each once.
 */

/** Short words for the fight check's fields (`battle.ts` `battleMismatches`). */
const FIELD_WORDS: Readonly<Record<string, string>> = {
  damage: "Damage %",
  destroyed: "Destroyed",
  buildinghealthdata: "Building health",
  firedTraps: "Traps",
  attackloot: "Loot",
  attackerchampion: "Champion HP",
  attackersiege: "Siege",
  champion: "Defending champion",
  // Not a replay field: a fling fuller than the Flinger holds (`recordFlingRoom.ts`).
  flingOverRoom: "Fling over Flinger room",
  // The resources a save claimed too much of (`flagReports.ts`, `cappedLootMessage`).
  r1: "Twigs",
  r2: "Pebbles",
  r3: "Putty",
  r4: "Goo",
};

/** A field or rule as short words: the fight's in plain words, an economy rule split at its capitals. */
export const fieldWord = (name: string): string =>
  FIELD_WORDS[name] ??
  name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replace(/^./, (first) => first.toUpperCase());

export const KIND_WORDS: Readonly<Record<CheatKind, string>> = {
  fight: "Fight",
  economy: "Economy",
  attack: "Tampered attack",
  yardSave: "Hand-made yard save",
  loot: "Claimed more loot than allowed",
  other: "Other",
};

export const KIND_HINTS: Readonly<Record<CheatKind, string>> = {
  fight: "The attack save did not match the server's own replay of the battle",
  economy: "A yard save broke an economy rule",
  attack: "The attack request was changed (this check also bans)",
  yardSave: "A save of the player's own yard that the game no longer sends, so it was made by hand. Refused",
  loot: "An attack save asked for more loot than the server allows. The extra loot was not given",
  other: "Another report",
};

/** Plain words for why an entry is tucked away. */
const AFTER_UPDATE_HINT =
  "Came within 3 hours after the game server was updated or restarted. Pages opened before it can disagree with the new game, so this is usually not cheating";
const SIEGE_HINT = "Only the siege number differed. The server never refuses a save for it";

/** A known bug's label: "Known bug: Descent loot, fixed in 9". */
export const bugWords = (bug: Pick<CheatBug, "label" | "fixedIn">): string => `Known bug: ${bug.label}, fixed in ${bug.fixedIn}`;
const bugHint = (bug: CheatBug): string => `${bug.why}. Not cheating`;

/** Why a try (its entries) is tucked away, as the server decides it: the siege, else a known bug, else an update. */
export const tryQuiet = (group: readonly CheatEntry[]): "siege" | "bug" | "update" | null =>
  group.some((entry) => entry.quiet === null)
    ? null
    : group.every((entry) => entry.quiet === "siege")
      ? "siege"
      : group.some((entry) => entry.quiet === "bug")
        ? "bug"
        : "update";

/** How far back the tab's badge and Home count flagged players. */
export const RECENT_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Players with a real try in the last {@link RECENT_DAYS} days, each once: the tab's badge and Home. */
export const recentFlagged = (players: readonly CheatPlayer[], now: number = Date.now()): number =>
  players.filter((p) => p.tidy.real > 0 && p.tidy.lastReal !== null && now - Date.parse(p.tidy.lastReal) < RECENT_DAYS * DAY_MS)
    .length;

/**
 * The players the list shows: by default those with a real try, newest real
 * try first; with "Show all", everyone, newest entry first (as the server sent them).
 */
export const shownPlayers = (players: readonly CheatPlayer[], all: boolean): CheatPlayer[] =>
  all
    ? [...players]
    : players
        .filter((p) => p.tidy.real > 0)
        .sort((one, other) => (other.tidy.lastReal ?? "").localeCompare(one.tidy.lastReal ?? "") || one.userid - other.userid);

/** Refused tries in counts: fight and economy refused, hand-made yard saves, loot claimed over the limit. */
const refusedOf = (c: CheatCounts): number => c.fight.refused + c.economy.refused + c.yardSave + c.loot;

/** An opened player's entries as tries (entries with one try number), real tries and tucked-away ones apart. */
export const triesOf = (history: readonly CheatEntry[]): { real: CheatEntry[][]; quiet: CheatEntry[][] } => {
  const byTry = new Map<number, CheatEntry[]>();
  for (const entry of history) {
    const group = byTry.get(entry.try);
    if (group) group.push(entry);
    else byTry.set(entry.try, [entry]);
  }
  const real: CheatEntry[][] = [];
  const quiet: CheatEntry[][] = [];
  for (const key of [...byTry.keys()].sort((a, b) => a - b)) {
    const group = byTry.get(key)!;
    (group.some((entry) => entry.quiet === null) ? real : quiet).push(group);
  }
  return { real, quiet };
};

/** The first Descent yard's base id: yards 1-13 are 201-213. */
const DESCENT_FIRST_BASEID = 201;

/**
 * A yard by what it is: its owner's name ("yardlord"), "Descent yard 1",
 * "Moloch tribe (base 300)", "Map Room 1 tribe (base 5)", or plainly
 * "base 201" when the entry did not say what it is or the yard is gone.
 * Never an owner guessed from a base id alone.
 */
export const yardName = (yard: CheatYard): string => {
  switch (yard.kind) {
    case "descent": {
      const level = Number(yard.baseid) - DESCENT_FIRST_BASEID + 1;
      return Number.isInteger(level) && level >= 1 ? `Descent yard ${level}` : `Descent (base ${yard.baseid})`;
    }
    case "inferno-tribe":
      return `Moloch tribe (base ${yard.baseid})`;
    case "mr1-tribe":
      return `Map Room 1 tribe (base ${yard.baseid})`;
    case "wasteland":
      return `Wasteland (base ${yard.baseid})`;
    case "event-yard":
      return `Event yard (base ${yard.baseid})`;
    case "yard":
      return yard.owner?.username ?? (yard.baseid ? `base ${yard.baseid}` : "a yard now gone");
    default:
      return `base ${yard.baseid}`;
  }
};

const botChip = (yard: CheatYard | null): Child =>
  yard?.owner?.bot
    ? h("span", { class: "chip chip-warn", attrs: { title: "Run by the computer, not a real player" } }, "Bot")
    : null;

/**
 * A count chip: an icon, a word and ×n, nothing when n is 0. Red for refused
 * saves (and tampered attack requests), amber "logged" for saves only logged,
 * so the red chips add up to the "Refused saves" figure and the amber ones to
 * "Only logged".
 */
const countChip = (kind: Exclude<CheatKind, "other">, n: number, outcome: "refused" | "logged"): Child => {
  if (n === 0) return null;
  const refused = outcome === "refused";
  const title =
    kind === "attack"
      ? `${n} tampered attack ${n === 1 ? "request" : "requests"} · ${KIND_HINTS[kind]}`
      : kind === "yardSave" || kind === "loot"
        ? `${n} ${n === 1 ? "save" : "saves"} · ${KIND_HINTS[kind]}`
        : `${n} ${n === 1 ? "save" : "saves"} ${refused ? "refused" : "only logged, not refused"} · ${KIND_HINTS[kind]}`;
  return h(
    "span",
    {
      class: `chip chip-icon ${refused ? "chip-bad" : "chip-warn"} flagged-count`,
      attrs: { title, "data-kind": kind, "data-outcome": outcome },
    },
    icon(refused ? "bad" : "warn", 14),
    `${KIND_WORDS[kind]} ×${count(n)}${refused ? "" : " logged"}`,
  );
};

/** A grey chip for tries tucked away, nothing when n is 0. */
const quietChip = (quiet: "update" | "siege", n: number): Child =>
  n === 0
    ? null
    : h(
        "span",
        {
          class: "chip chip-quiet flagged-quiet-count",
          attrs: { title: `${n} tucked away · ${quiet === "update" ? AFTER_UPDATE_HINT : SIEGE_HINT}`, "data-quiet": quiet },
        },
        `${quiet === "update" ? "After an update" : "Siege only"} ×${count(n)}`,
      );

/** A grey chip per known bug with tucked-away tries: "Known bug: Descent loot, fixed in 9 ×3". */
const bugChips = (bugs: readonly (CheatBug & { count: number })[]): Child[] =>
  bugs.map((bug) =>
    h(
      "span",
      {
        class: "chip chip-quiet flagged-quiet-count",
        attrs: { title: `${bug.count} tucked away · ${bugHint(bug)}`, "data-quiet": "bug", "data-bug": bug.id },
      },
      `${bugWords(bug)} ×${count(bug.count)}`,
    ),
  );

const fieldChips = (fields: readonly { name: string; count?: number }[]): Child[] =>
  fields.map(({ name, count: n }) =>
    h(
      "span",
      { class: "chip chip-quiet flagged-field", attrs: { title: name, "data-field": name } },
      fieldWord(name),
      n !== undefined && n > 1 ? ` ×${count(n)}` : null,
    ),
  );

export interface FlaggedOptions {
  say(message: string): void;
  /** The players with a real try in the last {@link RECENT_DAYS} days, after each load: the tab's badge and Home. */
  onRecent?(recent: number): void;
  /** Opens the player in Find a player (to warn or ban). */
  openPlayer(userid: number): void;
  /** Opens the player's Attack log. */
  openAttacks(userid: number): void;
}

export class FlaggedSection {
  readonly element = h("div", { class: "flagged" });
  private readonly body = h("div", { class: "flagged-body" });
  private players: CheatPlayer[] | null = null;
  private loadSeq = 0;
  /** "Show all": every player, the ones with only tucked-away entries too. */
  private all = false;

  constructor(private readonly options: FlaggedOptions) {
    replace(
      this.element,
      h(
        "p",
        { class: "lede" },
        "Players the cheat checks caught. A refused save gave the player nothing for that fight or save. " +
          "Entries from the 3 hours after an update, ones where only the siege differs, and ones a known game bug " +
          "(since fixed) caused are tucked away; " +
          "retries on the same yard a few minutes apart count once.",
      ),
      this.body,
    );
  }

  async refresh(): Promise<void> {
    const seq = ++this.loadSeq;
    if (this.players === null) replace(this.body, h("div", { class: "skeleton" }));
    let players: CheatPlayer[];
    try {
      players = (await fetchCheatPlayers()).players;
    } catch (err) {
      if (seq !== this.loadSeq) return;
      replace(this.body, h("p", { class: "form-error" }, `Could not load the flagged players: ${errorWords(err)}`));
      return;
    }
    if (seq !== this.loadSeq) return;
    this.players = players;
    this.options.onRecent?.(recentFlagged(players));
    this.render();
  }

  private render(): void {
    const players = this.players ?? [];
    if (!players.length) {
      replace(this.body, h("p", { class: "note" }, "Nobody has been flagged."));
      return;
    }
    // Each figure counts real tries once, the sum of one colour of chip on the rows it shows by default.
    const real = players.filter((p) => p.tidy.real > 0);
    const refused = real.reduce((sum, p) => sum + refusedOf(p.tidy.realCounts), 0);
    const logged = real.reduce((sum, p) => sum + p.tidy.realCounts.fight.flagged + p.tidy.realCounts.economy.flagged, 0);
    const tampered = real.reduce((sum, p) => sum + p.tidy.realCounts.attack, 0);
    const afterUpdate = players.reduce((sum, p) => sum + p.tidy.afterUpdate, 0);
    const siegeOnly = players.reduce((sum, p) => sum + p.tidy.siegeOnly, 0);
    const knownBug = players.reduce((sum, p) => sum + p.tidy.knownBugs.reduce((n, bug) => n + bug.count, 0), 0);
    const hiddenPlayers = players.length - real.length;
    const shown = shownPlayers(players, this.all);
    replace(
      this.body,
      h(
        "div",
        { class: "figures flagged-figures" },
        h(
          "div",
          { class: "figure", attrs: { title: "Players with at least one entry that is not tucked away" } },
          h("span", { class: "figure-label" }, icon("flag", 14), " Players"),
          h("span", { class: "figure-value" }, count(real.length)),
        ),
        h(
          "div",
          { class: "figure" },
          h("span", { class: "figure-label" }, icon("bad", 14), " Refused saves"),
          h("span", { class: "figure-value" }, count(refused)),
        ),
        h(
          "div",
          { class: "figure", attrs: { title: "Saves that broke a check but were let through (the check only logs)" } },
          h("span", { class: "figure-label" }, icon("warn", 14), " Only logged"),
          h("span", { class: "figure-value" }, count(logged)),
        ),
        tampered
          ? h(
              "div",
              { class: "figure" },
              h("span", { class: "figure-label" }, icon("bad", 14), " Tampered attacks"),
              h("span", { class: "figure-value" }, count(tampered)),
            )
          : null,
        h(
          "div",
          {
            class: "figure",
            attrs: {
              title: `${count(afterUpdate)} within 3 hours after an update, ${count(siegeOnly)} where only the siege differs, ${count(knownBug)} from known bugs since fixed. Open a player or press Show all to see them`,
            },
          },
          h("span", { class: "figure-label" }, icon("minus", 14), " Tucked away"),
          h("span", { class: "figure-value" }, count(afterUpdate + siegeOnly + knownBug)),
        ),
      ),
      hiddenPlayers || this.all
        ? h(
            "div",
            { class: "flagged-toggle" },
            h(
              "button",
              {
                class: "button quiet",
                attrs: { type: "button", "aria-pressed": String(this.all) },
                onClick: () => {
                  this.all = !this.all;
                  this.render();
                },
              },
              this.all ? "Show only the real ones" : `Show all ${count(players.length)} players`,
            ),
            hiddenPlayers
              ? h(
                  "span",
                  { class: "hint" },
                  `${plural(hiddenPlayers, "player")} ${hiddenPlayers === 1 ? "has" : "have"} only tucked-away entries${this.all ? "" : " and " + (hiddenPlayers === 1 ? "is" : "are") + " not shown"}.`,
                )
              : null,
          )
        : null,
      shown.length
        ? h("ul", { class: "rows flagged-rows" }, ...shown.map((player) => this.playerRow(player)))
        : h("p", { class: "note" }, "No real entries: everything is tucked away. Press Show all to see them."),
    );
  }

  private playerRow(player: CheatPlayer): HTMLElement {
    const { tidy } = player;
    const counts = tidy.realCounts;
    const real = tidy.real > 0;
    const fields = real ? tidy.realFields : player.fields;
    const when = real ? tidy.lastReal : player.last;
    const history = h("div", { class: "flagged-history" }, h("div", { class: "skeleton" }));
    let loaded = false;
    const details = h(
      "details",
      {
        class: `error-row flagged-row${real ? "" : " is-quiet"}`,
        attrs: { "data-player": String(player.userid), "data-real": String(tidy.real) },
      },
      h(
        "summary",
        {},
        h(
          "span",
          { class: "row-main" },
          h(
            "span",
            { class: "row-top" },
            h("span", { class: "row-title" }, player.username),
            h("span", { class: "chip chip-quiet" }, `#${player.userid}`),
            player.banned ? h("span", { class: "chip chip-bad" }, "Banned") : null,
            player.gone ? h("span", { class: "chip chip-quiet", attrs: { title: "This account no longer exists" } }, "Gone") : null,
            when ? h("span", { class: "row-when", attrs: { title: new Date(when).toLocaleString() } }, ago(when)) : null,
          ),
          h(
            "span",
            { class: "row-top flagged-counts" },
            countChip("fight", counts.fight.refused, "refused"),
            countChip("economy", counts.economy.refused, "refused"),
            countChip("fight", counts.fight.flagged, "logged"),
            countChip("economy", counts.economy.flagged, "logged"),
            countChip("yardSave", counts.yardSave, "refused"),
            countChip("loot", counts.loot, "refused"),
            countChip("attack", counts.attack, "refused"),
            counts.other ? h("span", { class: "chip chip-quiet" }, `Other ×${count(counts.other)}`) : null,
            quietChip("update", tidy.afterUpdate),
            quietChip("siege", tidy.siegeOnly),
            ...bugChips(tidy.knownBugs),
            tidy.folded
              ? h(
                  "span",
                  {
                    class: "chip chip-quiet flagged-folded",
                    attrs: { title: "Entries on the same yard a few minutes apart (a retry) count as one try" },
                  },
                  `${plural(tidy.folded, "retry", "retries")} folded in`,
                )
              : null,
          ),
          fields.length ? h("span", { class: "row-top flagged-fields" }, ...fieldChips(fields)) : null,
          player.yards.length
            ? h(
                "span",
                { class: "row-meta flagged-yards" },
                icon("home", 14),
                ...player.yards.flatMap((yard, i) => [
                  i > 0 ? " · " : null,
                  h("span", { class: "flagged-yard", attrs: { title: `Base ${yard.baseid}` } }, yardName(yard)),
                  yard.owner?.bot ? " (bot)" : null,
                  yard.count > 1 ? ` ×${count(yard.count)}` : null,
                ]),
              )
            : null,
        ),
        icon("chevron", 16),
      ),
      h(
        "div",
        { class: "row-more" },
        h(
          "div",
          { class: "flagged-actions" },
          player.gone
            ? null
            : h(
                "button",
                { class: "button quiet", attrs: { type: "button" }, onClick: () => this.options.openPlayer(player.userid) },
                "Find a player",
              ),
          h(
            "button",
            { class: "button quiet", attrs: { type: "button" }, onClick: () => this.options.openAttacks(player.userid) },
            "Attack log",
          ),
        ),
        player.banReason
          ? h("p", { class: "hint" }, `Ban reason: ${player.banReason.message}`)
          : null,
        history,
      ),
    );
    details.addEventListener("toggle", () => {
      if (!details.open || loaded) return;
      loaded = true;
      void this.loadHistory(player.userid, history).catch(() => {
        loaded = false;
      });
    });
    return h("li", {}, details);
  }

  /** Loads one player's entries into their opened row. */
  async loadHistory(userid: number, into: HTMLElement): Promise<void> {
    let history: CheatEntry[];
    try {
      history = (await fetchCheatPlayer(userid)).history;
    } catch (err) {
      replace(into, h("p", { class: "form-error" }, `Could not load the entries: ${errorWords(err)}`));
      throw err;
    }
    if (!history.length) {
      replace(into, h("p", { class: "note" }, "No entries."));
      return;
    }
    const { real, quiet } = triesOf(history);
    const why = quiet.map(tryQuiet);
    const updates = why.filter((one) => one === "update").length;
    const sieges = why.filter((one) => one === "siege").length;
    const bugs = why.filter((one) => one === "bug").length;
    replace(
      into,
      real.length
        ? h("ol", { class: "flagged-entries flagged-tries" }, ...real.map((group) => this.tryRow(group)))
        : h("p", { class: "note" }, "Every entry is tucked away."),
      quiet.length
        ? h(
            "details",
            { class: "flagged-quiet" },
            h(
              "summary",
              {},
              `Show ${plural(quiet.length, "tucked-away entry", "tucked-away entries")}`,
              h(
                "span",
                { class: "hint" },
                ` (${[
                  updates ? `${count(updates)} after an update` : null,
                  sieges ? `${count(sieges)} siege only` : null,
                  bugs ? `${count(bugs)} from ${bugs === 1 ? "a known bug" : "known bugs"}` : null,
                ]
                  .filter(Boolean)
                  .join(", ")})`,
              ),
            ),
            h("ol", { class: "flagged-entries" }, ...quiet.map((group) => this.tryRow(group))),
          )
        : null,
    );
  }

  /** One try: its newest real entry (or newest entry), with the retries folded in behind a count. */
  private tryRow(group: readonly CheatEntry[]): HTMLElement {
    const head = group.find((entry) => entry.quiet === null) ?? group[0]!;
    if (group.length === 1) return this.entryRow(head);
    return this.entryRow(
      head,
      h(
        "span",
        {
          class: "chip chip-info flagged-try-count",
          attrs: { title: "Entries on the same yard a few minutes apart (a retry), counted as one try" },
        },
        `×${count(group.length)} tries`,
      ),
      h(
        "details",
        { class: "flagged-retries" },
        h("summary", {}, `Show all ${count(group.length)} tries`),
        h("ol", { class: "flagged-entries" }, ...group.map((entry) => this.entryRow(entry))),
      ),
    );
  }

  private entryRow(entry: CheatEntry, tries: Child = null, more: Child = null): HTMLElement {
    const refused = entry.outcome === "refused";
    return h(
      "li",
      {
        class: `flagged-entry${entry.quiet ? " is-quiet" : ""}`,
        attrs: { "data-kind": entry.kind, "data-try": String(entry.try) },
      },
      h(
        "span",
        { class: "row-top" },
        h(
          "span",
          {
            class: `chip chip-icon ${entry.kind === "other" ? "chip-quiet" : refused || entry.kind === "attack" ? "chip-bad" : "chip-warn"}`,
            attrs: { title: KIND_HINTS[entry.kind] },
          },
          icon(entry.kind === "other" ? "flag" : refused || entry.kind === "attack" ? "bad" : "warn", 14),
          KIND_WORDS[entry.kind],
          entry.outcome ? ` · ${refused ? "Refused" : "Logged"}` : null,
        ),
        entry.yard
          ? h(
              "span",
              { class: "flagged-yard", attrs: { title: `Base ${entry.yard.baseid}` } },
              icon("home", 14),
              " ",
              yardName(entry.yard),
            )
          : null,
        botChip(entry.yard),
        tries,
        entry.afterUpdate
          ? h("span", { class: "chip chip-quiet flagged-mark", attrs: { title: AFTER_UPDATE_HINT, "data-mark": "update" } }, "After an update")
          : null,
        entry.quiet === "siege"
          ? h("span", { class: "chip chip-quiet flagged-mark", attrs: { title: SIEGE_HINT, "data-mark": "siege" } }, "Siege only")
          : null,
        entry.bug
          ? h(
              "span",
              { class: "chip chip-quiet flagged-mark", attrs: { title: bugHint(entry.bug), "data-mark": "bug", "data-bug": entry.bug.id } },
              bugWords(entry.bug),
            )
          : null,
        entry.time
          ? h("span", { class: "row-when", attrs: { title: new Date(entry.time).toLocaleString() } }, dateTime(entry.time))
          : null,
      ),
      entry.fields.length ? h("span", { class: "row-top flagged-fields" }, ...fieldChips(entry.fields.map((name) => ({ name })))) : null,
      h("span", { class: "row-meta flagged-message" }, entry.message),
      more,
    );
  }
}
