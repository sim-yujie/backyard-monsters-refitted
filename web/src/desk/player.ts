import { fetchAttackLog, moderatePlayer, type AttackRow, type ModerationKind, type PlayerModeration } from "../admin/api";
import { lootWords, resultWords, yardWord } from "../admin/attacks";
import { h, type Child } from "../admin/dom";
import { count, lookName, plural, shortDay, splitLine } from "../admin/format";
import { actionWord, BAN_LENGTHS, banStatus, DEFAULT_WARNING, MUTE_LENGTHS, untilWords } from "../admin/moderation";
import { errorWords } from "../admin/shiny";
import { errorList } from "./errorList";
import { revealEmail, type PlayerPageView } from "./calls";
import { caseLinks, jobWords, PlayerReading, recordWords } from "./facts";
import { DecisionForm, type Choice, type Decision } from "./forms";
import { type Desk, type Screen, type Topics } from "./frame";
import { errorBox, face, gameIcon, ic, link, linkBtn, quiet, reasonOf, Region, skeleton, time, when } from "./parts";
import { checksPart } from "./playerChecks";
import { RepairPanel, repairList } from "./repair";
import { playerHash } from "./route";

/** One player: who they are, when they play, their yard, attacks, reports, and what was done for or about them. */

const RESOURCES = [
  ["twigs", "Twigs"],
  ["pebbles", "Pebbles"],
  ["putty", "Putty"],
  ["goo", "Goo"],
] as const;

/** The steps that fit a player as they are now, with today's lengths and words. */
export const playerChoices = (record: PlayerModeration): Choice[] => {
  const name = record.username;
  const note = { reason: "note" } as const;
  return [
    { id: "warn", label: "Warn", means: "They see your reason in a pop-up in the game and in their mail.", reason: "player", start: DEFAULT_WARNING, question: () => `Warn ${name}?`, yes: "Yes, warn" },
    record.muteUntil
      ? { id: "unmute", label: "Lift the chat pause", means: "They can write in chat again.", ...note, question: () => `Let ${name} write in chat again?`, yes: "Yes, lift it" }
      : {
          id: "mute",
          label: "Pause chat",
          means: "They can read chat but not write in it until it ends. They see your reason in a pop-up and in their mail.",
          reason: "player",
          lengths: MUTE_LENGTHS,
          length: 24,
          question: (length) => `Pause ${name}'s chat for ${length}?`,
          yes: "Yes, pause",
        },
    ...(record.banned ? [{ id: "unban", label: "Lift the ban", means: "They can sign in again.", ...note, question: () => `Lift the ban of ${name}?`, yes: "Yes, lift it" }] : []),
    {
      id: "ban",
      label: record.banned ? "Change the ban" : "Ban",
      means: record.banned ? "The new end counts from now. They see your new reason when they try to sign in." : "They are signed out at once. When they try to sign in, they see your reason and when the ban ends.",
      danger: true,
      reason: "player",
      // Mostly only the end changes: the reason they see now is offered again.
      ...(record.banned && record.banReason ? { start: record.banReason } : {}),
      lengths: BAN_LENGTHS,
      question: (length) => {
        const asked = `Ban ${name} ${length === "For good" ? "for good" : `for ${length}${record.banned ? " from now" : ""}`}?`;
        return record.banned ? `${asked} ${record.banUntil ? `The ban they have ends ${when(record.banUntil)}.` : "They are banned for good now."}` : asked;
      },
      yes: record.banned ? "Yes, change it" : "Yes, ban",
    },
  ];
};

/** Attacks shown before "Show older attacks". */
const NEWEST = 6;

class Fold {
  readonly body = h("div", {}, skeleton());
  readonly element: HTMLDetailsElement;
  constructor(title: string, open = true) {
    this.element = h("details", { class: "fold", attrs: open ? { open: "" } : {} }, h("summary", {}, h("h2", {}, title)), this.body);
  }
}

export class PlayerScreen implements Screen {
  title = "Player";
  readonly element: HTMLElement;
  private readonly reading: PlayerReading;
  private readonly head = new Region(h("header", { class: "phead" }));
  private readonly sum = new Region(h("div", { class: "sum" }));
  private readonly parts: Record<"repair" | "reports" | "visits" | "yard" | "attacks" | "record" | "checks" | "done" | "given" | "errors", Fold>;
  private readonly regions: Record<"reports" | "visits" | "yard" | "attacks" | "log" | "done" | "given" | "errors", Region>;
  private readonly older = h("div", {});
  private readonly formBox = h("div", {});
  private formFor = "";
  private panel: RepairPanel | null = null;
  private email: string | null = null;
  private checked = false;
  private olderRows: AttackRow[] = [];
  private olderNext: { time: string; id: number } | null | undefined;
  /** The last attack above the older ones. */
  private cut: AttackRow | null = null;

  constructor(
    private readonly desk: Desk,
    private readonly userid: number,
  ) {
    this.parts = {
      repair: new Fold("Repairs"),
      reports: new Fold("Reports"),
      visits: new Fold("Days played"),
      yard: new Fold("Yard"),
      attacks: new Fold("Attacks, last 7 days"),
      record: new Fold("Moderation"),
      checks: new Fold("Robot or cheating", false),
      done: new Fold("Repairs done", false),
      given: new Fold("Shiny given", false),
      errors: new Fold("Errors in their game", false),
    };
    const region = (): Region => new Region(h("div", {}));
    this.regions = { reports: region(), visits: region(), yard: region(), attacks: region(), log: region(), done: region(), given: region(), errors: region() };
    this.element = h("main", { class: "col pl" }, this.head.element, this.sum.element, h("div", { class: "folds" }, ...Object.values(this.parts).map((part) => part.element)));
    this.head.show(null, () => [skeleton()]);
    for (const name of ["reports", "visits", "yard", "done", "given", "errors"] as const) {
      this.parts[name].body.replaceChildren(this.regions[name].element);
      this.regions[name].show(null, () => [skeleton()]);
    }
    this.parts.attacks.body.replaceChildren(this.regions.attacks.element, this.older);
    this.parts.record.body.replaceChildren(this.regions.log.element, this.formBox);
    this.reading = new PlayerReading(userid, () => this.draw());
    void this.reading.refresh("all");
  }

  look(): number {
    return this.userid;
  }

  async refresh(topics: Topics): Promise<void> {
    await Promise.all([this.panel?.refresh(topics), this.reading.refresh(topics)]);
  }

  private draw(): void {
    const { page, attacks, record, reports } = this.reading;
    if (!page.value) {
      if (page.failed) {
        const missing = reasonOf(this.reading.error) === "noPlayer";
        this.element.replaceChildren(
          missing ? h("div", { class: "state" }, h("h1", {}, "No such player"), h("p", {}, "The account was deleted, or the address is wrong."), h("p", {}, link("#/players", "Find a player"))) : errorBox(`This player could not be read: ${errorWords(this.reading.error)}`, () => void this.reading.refresh("all")),
        );
      }
      return;
    }
    const player = page.value;
    if (!this.head.element.isConnected && this.element.isConnected) this.element.replaceChildren(this.head.element, this.sum.element, h("div", { class: "folds" }, ...Object.values(this.parts).map((part) => part.element)));
    this.title = player.username;
    this.desk.opened(player.userid, player.username, player.picture);
    this.drawHead(player);
    this.sum.show([record.value && recordWords(record.value), player.yard?.jobs.length, player.yard?.damaged, player.yard?.protectedUntil], () => [
      h(
        "p",
        {},
        record.value && banStatus(record.value) ? h("strong", {}, `${banStatus(record.value)}. `) : null,
        player.yard ? `${player.yard.jobs.length ? `${plural(player.yard.jobs.length, "job")} running in the yard` : "Nothing is being built"}${player.yard.damaged ? `, ${plural(player.yard.damaged, "damaged building")}` : ""}${player.yard.protectedUntil ? `, protected until ${when(player.yard.protectedUntil)}` : ""}.` : "This player has no yard.",
        record.value ? ` ${recordWords(record.value)}.` : null,
      ),
    ]);
    if (player.bot) {
      this.parts.repair.body.replaceChildren(quiet("This is a computer-run neighbour."));
      this.regions.done.show(null, () => [quiet("Nothing was repaired yet.")]);
    } else if (!this.panel) {
      this.panel = new RepairPanel(this.desk, player, {
        key: `player-${player.userid}`,
        facts: () => this.reading.page.value,
        changed: (view) => this.regions.done.show(view.repairs, () => [repairList(view.repairs)]),
      });
      this.parts.repair.body.replaceChildren(this.panel.element);
    }
    if (!this.checked) {
      this.checked = true;
      this.parts.checks.body.replaceChildren(player.bot ? quiet("This is a computer-run neighbour.") : checksPart(this.desk, this.userid, player.username));
    }
    this.drawYard(player);
    this.regions.visits.show([player.visits, player.lastSeenAt], () => visitsView(player));
    this.regions.given.show([player.shinyGiven], () => [
      player.shinyGiven.length
        ? h("ul", { class: "log" }, ...player.shinyGiven.map((award) => h("li", {}, h("small", {}, time(award.at)), h("strong", {}, `${count(award.amount)} Shiny`), h("span", {}, ` ${award.reason}`))))
        : quiet("None was given by hand."),
    ]);
    this.regions.errors.show([player.errors], () => [
      player.errors.length
        ? errorList(player.errors)
        : quiet("None recorded."),
    ]);
    if (reports.value) {
      const links = caseLinks(reports.value);
      this.regions.reports.show([links, reports.value.more], () => [
        links.length ? h("ul", { class: "reps" }, ...links.map((one) => h("li", {}, link(one.href, one.words), h("small", {}, time(one.at))))) : quiet("No reports."),
        reports.value!.more ? quiet("Older ones are not listed.") : null,
      ]);
    } else if (reports.failed) this.regions.reports.show("failed", () => [quiet("Could not be read.")]);
    if (attacks.value) {
      const log = attacks.value;
      // Once older ones are shown below, the newest reach down to them, so no attack falls between the two.
      const cut = this.cut;
      const newest = cut ? log.attacks.filter((row) => row.time >= cut.time) : log.attacks.slice(0, NEWEST);
      this.regions.attacks.show([newest, log.summary], () => [
        log.attacks.length ? quiet(`${plural(log.summary.made, "attack")} made, ${count(log.summary.received)} received.`) : quiet("No attacks in the last 7 days."),
        log.attacks.length ? h("ul", { class: "atk" }, ...newest.map(attackItem)) : null,
      ]);
      this.drawOlder(log.attacks.length > NEWEST || log.next !== null, log.attacks[NEWEST - 1] ?? null, log.retentionDays);
    } else if (attacks.failed) this.regions.attacks.show("failed", () => [quiet("Could not be read.")]);
    if (record.value) this.drawRecord(record.value);
    else if (record.failed) this.regions.log.show("failed", () => [quiet("Could not be read.")]);
  }

  private drawHead(player: PlayerPageView): void {
    const { yard } = player;
    this.head.show([player.username, player.picture, yard?.level, yard?.townHall, yard?.shiny, player.lastSeenAt, player.alliance, player.discordTag, player.look, player.device, player.country, this.email, player.emailMasked, player.bot, player.gameTeam], () => [
      face(player.userid, player.picture, "huge"),
      h(
        "div",
        {},
        h("h1", {}, player.username),
        h("p", {}, [player.bot ? "Computer-run neighbour" : null, player.gameTeam ? "Game team" : null, yard ? `Level ${yard.level}, Town Hall ${yard.townHall}, ${count(yard.shiny)} Shiny` : "No yard"].filter(Boolean).join(". ")),
        h(
          "p",
          { class: "quiet" },
          [
            `Number ${player.userid}`,
            `joined ${when(player.joinedAt)}`,
            `last here ${when(player.lastSeenAt)}`,
            player.alliance ? `alliance ${player.alliance}` : "no alliance",
            lookName(player.look),
            player.discordTag ? `Discord ${player.discordTag}` : null,
            player.country,
            player.device ? `${player.device.device}, ${player.device.browser} (from a report, ${when(player.device.at)})` : null,
          ]
            .filter(Boolean)
            .join(", "),
        ),
        h("p", { class: "email" }, h("span", {}, this.email ?? player.emailMasked), " ", linkBtn(this.email ? "Hide" : "Show email", () => void this.reveal(), "email")),
      ),
    ]);
  }

  private async reveal(): Promise<void> {
    if (this.email) this.email = null;
    else {
      try {
        this.email = (await revealEmail(this.userid)).email;
      } catch (err) {
        this.desk.say(`Not shown: ${errorWords(err)}`);
      }
    }
    if (this.reading.page.value) this.drawHead(this.reading.page.value);
  }

  private drawYard({ yard }: PlayerPageView): void {
    this.regions.yard.show([yard], () => [
      yard
        ? h(
            "div",
            {},
            h("ul", { class: "res" }, ...RESOURCES.map(([key, word]) => h("li", {}, gameIcon(`resicons/modern/${key}`), h("small", {}, word), h("strong", {}, count(yard.resources[key]))))),
            h("h3", { class: "h3" }, yard.jobs.length ? "Being built" : "Nothing is being built"),
            yard.jobs.length ? h("ul", { class: "log" }, ...yard.jobs.map((job) => h("li", {}, jobWords(job)))) : null,
            quiet(`${plural(yard.buildings, "building")}${yard.damaged ? `, ${count(yard.damaged)} damaged` : ""}. Map Room ${yard.mapRoom}. As last saved, ${when(yard.savedAt)}: a job finishes when the yard is next opened.`),
          )
        : quiet("This player has no yard."),
    ]);
  }

  /** Attacks older than the newest: read only when asked, and never moved by news. */
  private drawOlder(has: boolean, from: AttackRow | null, days: number): void {
    if (this.olderRows.length || !has || !from) return;
    const button = linkBtn("Show older attacks", () => void this.moreAttacks(from, days), "older");
    if (!this.older.childElementCount) this.older.replaceChildren(h("p", {}, button));
    else this.older.querySelector("button")?.replaceWith(button);
  }

  private async moreAttacks(from: AttackRow, days: number): Promise<void> {
    try {
      const before = this.olderNext ?? { time: from.time, id: from.id };
      const { log } = await fetchAttackLog(this.userid, { side: "both", range: "all", before });
      const known = new Set(this.olderRows.map((row) => row.id));
      this.olderRows.push(...log.attacks.filter((row) => !known.has(row.id)));
      this.olderNext = log.next;
      this.cut = from;
      this.older.replaceChildren(
        h("h3", { class: "h3" }, "Older"),
        h("ul", { class: "atk" }, ...this.olderRows.map(attackItem)),
        log.next ? h("p", {}, linkBtn("Show older attacks", () => void this.moreAttacks(from, days), "older")) : quiet(`That is all: attacks are kept for ${plural(days, "day")}.`),
      );
    } catch (err) {
      this.desk.say(`Not read: ${errorWords(err)}`);
    }
  }

  private drawRecord(record: PlayerModeration): void {
    this.regions.log.show([record.log, record.splits, record.muteUntil, record.banned, record.banReason], () => [
      record.banned ? h("p", {}, h("strong", {}, banStatus(record)), record.banReason ? `: ${record.banReason}` : null) : null,
      record.muteUntil ? h("p", {}, h("strong", {}, `Chat paused until ${when(record.muteUntil)}`)) : null,
      record.log.length
        ? h(
            "ul",
            { class: "log" },
            ...record.log.map((entry) => {
              const until = untilWords(entry);
              return h("li", {}, h("small", {}, time(entry.at), entry.byName ? `, ${entry.byName}` : null), h("strong", {}, actionWord(entry.action)), until ? ` ${until}` : null, entry.reason ? h("p", {}, entry.reason) : null);
            }),
          )
        : quiet("Never warned, paused or banned."),
      ...(record.splits ?? []).map((split) => quiet(splitLine(split))),
      h("p", { class: "links" }, link(`#/case/chat-${this.userid}`, "Chat reports"), link(`#/case/photo-${this.userid}`, "Photo reports")),
    ]);
    // The form is made again only when the steps that fit have changed.
    const fits = JSON.stringify([record.gameTeam, record.banned, record.banUntil, record.banReason, record.muteUntil !== null]);
    if (fits === this.formFor) return;
    this.formFor = fits;
    this.formBox.replaceChildren(
      ...(record.gameTeam ? [quiet("A game team account cannot be warned, paused or banned.")] : [h("details", { class: "do", attrs: this.desk.drafts.get(`player-${this.userid}:reason`) ? { open: "" } : {} }, h("summary", {}, `Warn, pause or ban ${record.username}`), new DecisionForm(this.desk, `player-${this.userid}`, "What should happen?", playerChoices(record), (decision) => this.moderate(decision)).element)]),
    );
  }

  private async moderate({ choice, length, reason }: Decision): Promise<void> {
    const kind = choice as ModerationKind;
    const { player } = await moderatePlayer(this.userid, kind, {
      ...(reason ? { reason } : {}),
      ...(kind === "ban" ? { days: length } : {}),
      ...(kind === "mute" ? { hours: length ?? 24 } : {}),
    });
    this.reading.record.value = player;
    // Sent: the form made for the next step must not start with these words.
    this.desk.drafts.delete(`player-${this.userid}:reason`);
    this.desk.say(`${actionWord(kind)}: ${player.username}`);
    this.draw();
  }
}

const visitsView = (player: PlayerPageView): Child[] => {
  if (!player.visits) return [quiet("The record of days could not be read.")];
  const played = player.visits.filter((day) => day.played).length;
  return [
    h(
      "ul",
      { class: "days" },
      ...player.visits.map(({ day, played: here }, i) => h("li", { class: here ? "on" : "" }, h("i", { attrs: { "aria-hidden": "true" } }, null), h("span", { class: "sr" }, here ? "Played" : "Not here"), h("small", {}, i === player.visits!.length - 1 ? "Today" : shortDay(day)))),
    ),
    quiet(`Played on ${played} of the last ${player.visits.length} days. Last here ${when(player.lastSeenAt)}. Older days are not kept. A day starts at midnight UTC, ${when(`${player.visits.at(-1)!.day}T00:00:00Z`).slice(-5)} here.`),
  ];
};

const attackItem = (row: AttackRow): HTMLElement =>
  h(
    "li",
    {},
    ic(row.direction === "made" ? "out" : "in", 18),
    h(
      "span",
      {},
      h("strong", {}, row.direction === "made" ? "Attacked " : "Attacked by ", row.other.gone ? row.other.username : h("a", { attrs: { href: playerHash(row.other.userid), "data-key": `attack-${row.id}` } }, row.other.username)),
      row.other.bot ? " (computer-run)" : null,
      h("small", {}, `${yardWord(row.type)}, `, time(row.time)),
    ),
    h("span", {}, resultWords(row.report) ?? "", h("small", {}, lootWords(row.loot) ?? "")),
  );
