import { MAX_REPLY, replyToReport, TICKET_STATUSES, updateTicket, type SupportMessage, type TicketStatus } from "../admin/api";
import { discordLink } from "../admin/discordWords";
import { changeText } from "../admin/bugWords";
import { h } from "../admin/dom";
import { count, plural } from "../admin/format";
import { errorWords } from "../admin/shiny";
import { CaseHelp, Draft } from "./caseHelp";
import { fetchCaseRepairs, fetchReport, replyToAll, type CaseView, type KnownPlayer, type RepairRecord, type ReportDetail } from "./calls";
import { errorList, reportErrors } from "./errorList";
import { DiscordReply } from "./discordReply";
import { Evidence } from "./evidence";
import { deskStatus } from "./feeds";
import { caseLinks, FactList, playerCard, PlayerReading, type Fact } from "./facts";
import { CaseFrame, draftField, touches, type Desk, type Next, type Screen, type Topics } from "./frame";
import { btn, errorBox, link, linkBtn, quiet, Reader, Region, time, titleOf, when } from "./parts";
import { CriticalForm, RepairPanel, repairWords, type Group } from "./repair";
import { caseHash } from "./route";

/**
 * One bug report: sent in the game, or from a Discord ticket. Reads itself
 * again when something changed, without marking anything as read: what the
 * player wrote meanwhile waits behind a button, so nothing jumps and nothing
 * is missed.
 */

const NOTE_MAX = 4000;

export class ReportCase implements Screen {
  readonly title: string;
  readonly element: HTMLElement;
  private readonly key: string;
  private readonly frame: CaseFrame;
  private report: ReportDetail | null = null;
  /** What the newest reading has and the page does not show yet. */
  private waiting: ReportDetail | null = null;
  private player: PlayerReading | null = null;
  /** Whom the Repair card was made for; undefined before it was made. */
  private playerFor: number | null | undefined;
  private readonly message = new Region(h("div", { class: "thread" }));
  private readonly pictures = new Map<"screenshot" | "picture", Evidence>();
  private readonly news = new Region(h("div", { attrs: { "aria-live": "polite" } }));
  private readonly facts = new FactList();
  private readonly others = new Region(h("div", {}));
  private readonly card = new Region(h("div", {}));
  private readonly status = new Region(h("div", {}));
  private readonly history = new Region(h("div", {}));
  private readonly note: NoteBox;
  private panel: RepairPanel | null = null;
  /** Something in the player's yard is stuck. */
  private stuck = false;
  private repairs: RepairRecord[] = [];
  private readonly critical: CriticalForm;
  private readonly help: CaseHelp;
  private reply: GameReply | null = null;
  private readonly discord: DiscordReply;
  private readonly reader = new Reader(() => this.read(true));

  constructor(
    private readonly desk: Desk,
    private readonly id: number,
  ) {
    this.key = `report-${id}`;
    this.title = `Report ${id}`;
    this.frame = new CaseFrame(desk, this.key, [
      ["said", "Message"],
      ["know", "Facts"],
      ["fix", "Repair"],
      ["reply", "Reply"],
    ]);
    this.element = this.frame.element;
    this.help = new CaseHelp(desk, this.key, {
      facts: this.facts,
      changed: () => {
        if (this.report) this.draw();
      },
      start: (repair) => this.panel?.start(repair) ?? false,
    });
    this.discord = new DiscordReply(desk, this.key, () => this.progress(), (words) => this.help.askButton(words));
    this.note = new NoteBox(desk, `${this.key}:note`, async (notes) => {
      this.takeQuietly((await updateTicket(this.id, { notes })).report);
      this.desk.say("Note saved");
    });
    this.critical = new CriticalForm(desk, this.key, () => void Promise.all([this.reader.ask(), this.help.ask()]));
    void this.open();
    void this.done.ask();
  }

  /** What was repaired from this case. */
  private readonly done = new Reader(async () => {
    const read = await fetchCaseRepairs({ report: this.id }).catch(() => null);
    if (!read) return;
    this.repairs = read.repairs;
    if (this.report) this.draw();
  });

  /** The owner opens it: this reading marks the answers as read. */
  private async open(): Promise<void> {
    await this.read(false);
    // A Discord ticket's "changed" mark says nothing when it is taken off (it would ask for itself).
    if (this.report?.source === "discord") void this.desk.open.discord.refresh();
  }

  async refresh(topics: Topics): Promise<void> {
    await Promise.all([touches(topics, "reports", "tickets", "shiny") ? this.reader.ask() : undefined, touches(topics, "repairs") ? this.done.ask() : undefined, touches(topics, "reports", "tickets", "repairs", "shiny", "moderation", "player") ? this.help.ask() : undefined, this.panel?.refresh(topics), this.player?.refresh(topics)]);
  }

  casesChanged(): void {
    this.frame.draw();
  }

  look(): number {
    return this.player?.userid ?? 0;
  }

  step(by: number): void {
    this.frame.step(by);
  }

  leave(): void {
    this.frame.leave();
    for (const picture of this.pictures.values()) picture.leave();
  }

  private async read(peek: boolean): Promise<void> {
    try {
      const { report } = await fetchReport(this.id, peek);
      if (peek) this.takeQuietly(report);
      else this.take(report);
    } catch (err) {
      if (!this.report) this.frame.fail(err, () => void this.open(), "This report was deleted, or the address is wrong.");
    }
  }

  /** A reading the owner did not ask for: everything shows at once but the player's new words, which wait for a press. */
  private takeQuietly(report: ReportDetail): void {
    if (!this.report || !this.hasNews(report)) return this.take(report);
    this.waiting = report;
    this.take({ ...report, message: this.report.message, thread: this.report.thread }, true);
  }

  private hasNews(report: ReportDetail): boolean {
    const known = new Set(this.report!.thread.map((message) => message.id));
    return report.message !== this.report!.message || report.thread.some((message) => message.from === "player" && !known.has(message.id));
  }

  private async showNews(): Promise<void> {
    await this.read(false);
    const last = this.message.element.lastElementChild;
    last?.scrollIntoView({ block: "nearest" });
  }

  private take(report: ReportDetail, held = false): void {
    const first = this.report === null;
    this.report = report;
    if (!held) this.waiting = null;
    if (first) this.build(report);
    this.draw();
  }

  private who(): KnownPlayer | null {
    const report = this.report!;
    if (report.source === "discord") return report.discord?.player ?? null;
    return report.userid === null || report.cannotReply === "noPlayer" ? null : { userid: report.userid, username: report.username ?? `#${report.userid}` };
  }

  private build(report: ReportDetail): void {
    this.frame.ready();
    this.frame.body("said").replaceChildren(this.message.element, this.help.translation, this.news.element, this.help.repeats);
    this.frame.body("know").replaceChildren(this.help.cause, h("h3", { class: "h3" }, "What we know"), this.facts.element, this.others.element);
    this.buildReply(report);
    this.frame.who.replaceChildren(this.card.element, this.status.element);
    this.frame.side.replaceChildren(
      this.critical.element,
      this.help.mark.element,
      h("details", { attrs: { "data-key": "history" } }, h("summary", {}, "History"), this.history.element),
      this.note.element,
    );
  }

  private buildPlayer(): void {
    const who = this.who();
    if (this.playerFor === (who?.userid ?? null)) return;
    this.playerFor = who?.userid ?? null;
    if (!who) {
      this.player = null;
      this.panel = null;
      this.frame.body("fix").replaceChildren(this.help.fix, this.help.hand, quiet(this.report!.source === "discord" ? "It is not known which player in the game this is, so there is nothing to repair from here." : "There is no game account with this report, so there is nothing to repair from here."));
      return;
    }
    this.desk.opened(who.userid, who.username);
    const reading: PlayerReading = new PlayerReading(who.userid, () => {
      if (this.player === reading) this.draw();
    }, true);
    this.player = reading;
    this.panel = new RepairPanel(this.desk, who, {
      key: this.key,
      from: { reportId: this.id },
      fits: this.fits(),
      facts: () => reading.page.value,
      changed: (view) => {
        this.stuck = view.yards.some((yard) => yard.problems.length > 0);
        void this.done.ask();
        this.progress();
      },
    });
    this.frame.body("fix").replaceChildren(this.help.fix, this.panel.element, this.help.hand);
    void reading.refresh("all");
  }

  /** What a critical ticket's reason points at. */
  private fits(): Group[] {
    const reason = this.report!.discord?.criticalReason;
    return reason === "lost_progress" ? ["give"] : reason === "cannot_play" ? ["account"] : [];
  }

  private buildReply(report: ReportDetail): void {
    if (report.source === "discord") {
      this.frame.body("reply").replaceChildren(this.discord.element);
      return;
    }
    if (report.cannotReply) {
      const email = report.contactEmail;
      this.frame.body("reply").replaceChildren(
        report.cannotReply === "signedOut" ? quiet("Sent while signed out, so there is no game account to write to.") : quiet("The player's account is gone, so they cannot get messages."),
        ...(email ? [hiddenEmail(email)] : []),
      );
      return;
    }
    this.reply = new GameReply(this.desk, this.key, report, (words) => this.help.askButton(words), async (text, others) => {
      if (others.length === 0) {
        this.take((await replyToReport(this.id, text)).report);
        this.desk.say("Reply sent");
        return;
      }
      const { sent, skipped, case: view } = await replyToAll(this.key, text, [this.id, ...others]);
      this.help.take(view);
      await this.read(true);
      this.desk.say(`Sent to ${plural(sent.length, "player")}${skipped.length ? `. ${plural(skipped.length, "player")} had this text already or cannot get mail` : ""}`);
    });
    this.frame.body("reply").replaceChildren(this.reply.element);
  }

  private draw(): void {
    const report = this.report!;
    const discord = report.discord ?? null;
    this.buildPlayer();
    const critical = report.critical === "open";
    this.frame.showHead({
      critical: critical ? "Critical: it blocks the next release" : null,
      title: titleOf(report.message),
      from: `${report.source === "discord" ? "Discord ticket" : "Report from the game"}, ${when(report.createdAt)}`,
    });
    const name = report.username ?? "The player";
    this.message.show([report.message, report.thread, report.hasScreenshot, report.hasPicture, discord?.pictures, discord?.url], () => [
      h(
        "div",
        { class: "msg" },
        h("p", { class: "by" }, h("strong", {}, report.source === "discord" ? "Summed up by the Discord bot" : report.userid === null ? "A signed-out player" : name), " ", h("span", {}, time(report.createdAt))),
        h("p", { class: "pre words" }, report.message),
        discord?.pictures ? quiet(`Pictures in the ticket: ${discord.pictures}`) : null,
        discord?.url ? h("p", { class: "links" }, discordLink(discord.url, "Read it on Discord")) : null,
        report.hasScreenshot || report.hasPicture
          ? h("div", { class: "shots" }, report.hasPicture ? this.evidence("picture", "The player's picture") : null, report.hasScreenshot ? this.evidence("screenshot", "Screenshot of the game") : null)
          : null,
      ),
      ...report.thread.map((message) => bubble(message, name)),
    ]);
    // Words that wait behind the button are not told in English before it is pressed.
    if (!this.waiting) this.help.showTranslation(report.source === "game" ? (report.thread.filter((message) => message.from === "player").at(-1)?.at ?? null) : null);
    const newWords = this.waiting ? this.waiting.thread.filter((message) => message.from === "player" && !report.thread.some((known) => known.id === message.id)).length : 0;
    this.news.show([this.waiting !== null, newWords], () =>
      this.waiting ? [btn(newWords ? `${plural(newWords, "new message")}. Show ${newWords === 1 ? "it" : "them"}` : "The ticket changed. Show it", () => void this.showNews(), { look: "pill", key: "show-news" })] : [],
    );
    const gathered = this.help.facts();
    this.facts.show(gathered ?? [...this.ownFacts(report), ...(this.player?.facts(this.key) ?? [])], gathered ? false : this.help.loading || (this.player?.loading ?? false));
    this.showOthers(report, gathered !== null);
    const who = this.who();
    this.card.show([who, this.player?.page.value], () => (who ? playerCard(this.desk, this.player?.page.value ?? null, who) : [quiet(report.source === "discord" ? "It is not known which player this is." : "No game account.")]));
    this.status.show([report.status], () => [this.statusPick(report.status), this.frame.sideLink("Critical, note, history")]);
    this.critical.show(critical, report.status === "fixed");
    const gifts = report.awards.filter((award) => !this.repairs.some((repair) => repair.kind === "shiny" && repair.at === award.at));
    this.history.show([report.changes, gifts, this.repairs], () => [
      report.changes.length + gifts.length + this.repairs.length
        ? h(
            "ul",
            { class: "log" },
            ...[
              ...report.changes.map((change) => ({ at: change.at, words: changeText(change, report.userid, deskStatus) })),
              ...this.repairs.map((repair) => ({ at: repair.at, words: repairWords(repair) })),
              ...gifts.map((award) => ({ at: award.at, words: `${count(award.amount)} Shiny given: ${award.reason}` })),
            ]
              .sort((a, b) => b.at.localeCompare(a.at))
              .map((entry) => h("li", {}, h("small", {}, time(entry.at)), h("span", {}, entry.words))),
          )
        : quiet("Nothing done yet."),
    ]);
    this.note.take(report.ownerNotes);
    const suggestion = this.help.view?.suggestion ?? null;
    this.reply?.draw(report, this.help.view);
    if (report.source === "discord") this.discord.take(suggestion);
    if (report.source === "discord") this.discord.draw(discord?.url ?? null, discord?.closedAt ?? null);
    this.progress();
  }

  /** Beside the numbered facts: what the lead found out about a ticket, and the player's other cases. */
  private showOthers(report: ReportDetail, gathered: boolean): void {
    const earlier = gathered ? this.player?.reports.value : null;
    const links = earlier ? caseLinks(earlier).filter((one) => one.href !== caseHash(this.key)) : [];
    const finding = gathered && !this.help.view?.finding ? report.discord?.finding : null;
    this.others.show([links, earlier?.more, finding, gathered && report.discord?.sure === false], () => [
      finding ? h("div", { class: "found" }, h("h3", {}, "What Claude found out"), h("p", { class: "pre" }, finding)) : null,
      gathered && report.discord?.sure === false ? quiet("The bot was not sure what this ticket is about. Read it on Discord.") : null,
      links.length
        ? h("details", { class: "do", attrs: { "data-key": "earlier" } }, h("summary", {}, `${links.length}${earlier?.more ? "+" : ""} other ${links.length === 1 ? "case" : "cases"} of this player`), h("ul", { class: "reps" }, ...links.slice(0, 10).map((one) => h("li", {}, link(one.href, one.words), h("small", {}, when(one.at))))))
        : null,
    ]);
  }

  private ownFacts(report: ReportDetail): Fact[] {
    const facts: Fact[] = [];
    if (report.discord?.finding) facts.push({ title: "What was found out", main: true, value: report.discord.finding, source: "Written by Claude after looking into it" });
    if (report.discord && !report.discord.sure) facts.push({ title: "Not certain", main: true, value: "The bot was not sure what this ticket is about. Read it on Discord.", source: "The Discord bot" });
    if (report.source === "game" && (report.device || report.browser || report.gameVersion)) {
      facts.push({
        title: "Device and version",
        value: [report.device, report.browser, report.screenSize, report.screen ? `on “${report.screen}”` : null, report.gameVersion ? `version ${report.gameVersion}` : null].filter(Boolean).join("\n"),
        source: "Sent with the report",
      });
    }
    if (report.errors.length) facts.push({ title: "Errors at that moment", main: true, value: report.errors.join("\n"), body: () => errorList(reportErrors(report.errors)), source: "Sent with the report" });
    return facts;
  }

  /** Made once: a page drawn again keeps the picture it has. */
  private evidence(which: "screenshot" | "picture", words: string): HTMLElement {
    const shown = this.pictures.get(which) ?? new Evidence(this.desk, this.id, which, words);
    this.pictures.set(which, shown);
    return shown.element;
  }

  private statusPick(status: TicketStatus): HTMLElement {
    const pick = h(
      "select",
      { attrs: { id: "status", "data-key": "status" } },
      ...TICKET_STATUSES.map((one) => h("option", { attrs: { value: one, ...(one === status ? { selected: "" } : {}) } }, deskStatus(one))),
    );
    pick.addEventListener("change", () => void this.setStatus(pick.value as TicketStatus).then((done) => done || (pick.value = status)));
    return h("label", { class: "status" }, "Status ", pick);
  }

  private async setStatus(status: TicketStatus): Promise<boolean> {
    try {
      this.takeQuietly((await updateTicket(this.id, { status })).report);
      this.desk.say(`Set to ${deskStatus(status)}`);
      return true;
    } catch (err) {
      this.desk.say(`Not changed: ${errorWords(err)}`);
      return false;
    }
  }

  private progress(): void {
    this.panel?.foldFor(this.help.view?.suggestion.repair?.state === "open");
    const report = this.report;
    if (!report) return;
    const answered = report.source === "discord" ? this.discord.copied : report.cannotReply !== null || report.thread.at(-1)?.from === "team";
    const done = new Set<string>();
    const repaired = report.awards.length + this.repairs.length > 0;
    if (repaired) done.add("fix");
    if (answered && report.cannotReply !== "signedOut") done.add("reply");
    const closed = report.status === "fixed" || report.status === "wontfix";
    const handed = closed ? null : this.help.next(answered);
    const suggested = this.help.view?.suggestion.repair?.state === "open";
    let next: Next;
    if (this.waiting) next = { step: "said", small: "Next step", words: "Read the new message", go: "Go to the message" };
    else if (closed && report.critical === "open") next = { step: null, small: "One thing left", words: "It still blocks the release", act: { label: "Is it solved?", run: () => this.critical.focus() } };
    else if (closed) next = { step: null, small: "All steps done", words: `Closed: ${deskStatus(report.status)}` };
    else if (handed) next = handed;
    else if (!answered)
      next = {
        ...(this.panel && !repaired && (suggested || this.stuck || report.discord?.finding) ? { via: { step: "fix", words: suggested ? "Look at the suggested repair" : this.stuck ? "Something in the yard is stuck" : "Read the facts, then repair", go: "Go to the repair" } } : {}),
        step: "reply", small: "Next step", words: report.source === "discord" ? "Reply on Discord" : "Reply", go: "Go to the reply" };
    else next = { step: null, small: "All steps done", words: "Close this case", act: { label: "Mark as fixed, next case", run: () => void this.close() } };
    this.frame.set(done, next);
  }

  private async close(): Promise<void> {
    if (!(await this.setStatus("fixed"))) return;
    // A critical one asks one more thing before the next case.
    if (this.report?.critical === "open") this.critical.focus();
    else this.frame.step(1);
  }
}

/** A signed-out player's email: masked until pressed. */
const hiddenEmail = (email: string): HTMLElement => {
  const line = h("p", {}, "They left an email. ", linkBtn("Show email", () => line.replaceChildren(h("a", { attrs: { href: `mailto:${email}` } }, email)), "show-email"));
  return line;
};

const bubble = (message: SupportMessage, name: string): HTMLElement =>
  h(
    "div",
    { class: `msg${message.from === "team" ? " me" : ""}` },
    h("p", { class: "by" }, h("strong", {}, message.from === "team" ? "You, as The game team" : name), " ", h("span", {}, time(message.at))),
    h("p", { class: "pre words" }, message.text),
  );

/** The answer in the game's mail. */
class GameReply {
  readonly element: HTMLElement;
  private readonly box: HTMLTextAreaElement;
  private readonly counter = h("span", { attrs: { id: "reply-count" } });
  private readonly send: HTMLButtonElement;
  private readonly problem = h("div", {});
  private readonly sent = new Region(h("div", {}));
  private busy = false;
  private readonly draft: Draft;
  /** Other players with the same problem who get the same text: only those the owner ticks. */
  private readonly alsoTo = new Set<number>();
  private readonly also = new Region(h("div", {}));

  constructor(desk: Desk, key: string, report: ReportDetail, askButton: (words: string) => HTMLButtonElement, run: (text: string, others: readonly number[]) => Promise<void>) {
    const name = report.username ?? "the player";
    this.box = draftField(desk, `${key}:reply`, h("textarea", { attrs: { id: "reply", rows: "5", maxlength: String(MAX_REPLY), "aria-describedby": "reply-count reply-how" } }), "", () => this.sync());
    this.send = btn("Send reply", () => {
      const text = this.box.value.trim();
      if (!text || this.busy || this.draft.lock) return;
      this.busy = true;
      this.sync();
      this.problem.replaceChildren();
      void run(text, [...this.alsoTo])
        .then(() => {
          this.alsoTo.clear();
          for (const tick of this.also.element.querySelectorAll<HTMLInputElement>("input")) tick.checked = false;
          this.box.value = "";
          this.box.dispatchEvent(new Event("input"));
        })
        .catch((err: unknown) => this.problem.replaceChildren(errorBox(`Not sent, and your text is still here: ${errorWords(err)}`)))
        .finally(() => {
          this.busy = false;
          this.sync();
        });
    }, { look: "primary" });
    this.draft = new Draft(this.box, `Your reply to ${name}`, askButton, () => this.sync());
    this.element = h(
      "div",
      { class: "composer" },
      this.sent.element,
      this.draft.head.element,
      this.box,
      this.draft.foot.element,
      h("p", { class: "hint", attrs: { id: "reply-how" } }, "Goes to their mail in the game, from The game team. ", this.counter),
      this.also.element,
      this.problem,
      h("div", { class: "row" }, this.send),
    );
    this.sync();
  }

  draw(report: ReportDetail, view: CaseView | null): void {
    this.draft.take(view?.suggestion ?? null, report.thread.filter((message) => message.from === "team").at(-1)?.at ?? null);
    const others = (view?.group ?? []).filter((member) => member.canWrite && member.open).map((member) => ({ id: Number(member.key.replace("report-", "")), name: member.username ?? "", line: member.line, answered: member.answered }));
    for (const id of this.alsoTo) if (!others.some((one) => one.id === id)) this.alsoTo.delete(id);
    this.also.show([others, this.draft.foreign], () =>
      others.length
        ? [
            h(
              "details",
              { class: "do also", attrs: { "data-key": "also" } },
              h("summary", {}, `Also send it to others with the same problem (${others.length})`),
              h("p", { class: "hint" }, "Only those you tick get these words. A repair is always one player at a time."),
              this.draft.foreign ? h("p", { class: "care-note" }, `This draft is in ${this.draft.foreign}. Tick only players who read that.`) : null,
              ...others.map((one) => {
                const tick = h("input", { attrs: { type: "checkbox", "data-key": `also-${one.id}` } });
                tick.checked = this.alsoTo.has(one.id);
                tick.addEventListener("change", () => {
                  if (tick.checked) this.alsoTo.add(one.id);
                  else this.alsoTo.delete(one.id);
                  this.sync();
                });
                return h("label", { class: "tick" }, tick, h("span", {}, h("strong", {}, one.name), h("small", {}, `${one.line}${one.answered ? " (answered before)" : ""}`)));
              }),
            ),
          ]
        : [],
    );
    this.sync();
    const last = report.thread.at(-1);
    this.sent.show(last?.from === "team" ? last.at : null, () => (last?.from === "team" ? [quiet("You wrote last, ", time(last.at), ".")] : []));
  }

  private sync(): void {
    this.counter.textContent = `${this.box.value.length} of ${MAX_REPLY}`;
    this.box.readOnly = this.busy;
    this.send.disabled = this.busy || this.box.value.trim() === "" || this.draft.lock !== null;
    this.send.lastElementChild!.textContent = this.busy ? "Sending…" : this.alsoTo.size ? `Send to ${this.alsoTo.size + 1} players` : "Send reply";
  }
}

/** The owner's private note. One changed somewhere else never replaces what is being typed. */
export class NoteBox {
  readonly element: HTMLElement;
  private readonly box: HTMLTextAreaElement;
  private readonly foot = new Region(h("div", {}));
  private saved: string | null = null;
  /** Saved elsewhere while words were typed here. */
  private other: string | null = null;
  private busy = false;

  constructor(
    private readonly desk: Desk,
    private readonly key: string,
    private readonly run: (notes: string) => Promise<void>,
  ) {
    this.box = h("textarea", { attrs: { id: "note", rows: "3", maxlength: String(NOTE_MAX), placeholder: "Only you see this" } });
    this.box.addEventListener("input", () => this.typed());
    this.element = h("div", { class: "note" }, h("label", { attrs: { for: "note" } }, "Your private note"), this.box, this.foot.element);
  }

  private get typing(): boolean {
    return this.saved !== null && this.box.value !== this.saved;
  }

  private typed(): void {
    if (this.typing) this.desk.drafts.set(this.key, this.box.value);
    else this.desk.drafts.delete(this.key);
    this.draw();
  }

  take(notes: string): void {
    const first = this.saved === null;
    if (first) {
      this.box.value = this.desk.drafts.get(this.key) ?? notes;
      this.saved = notes;
    } else if (notes !== this.saved) {
      if (this.typing && this.box.value !== notes) this.other = notes;
      else this.box.value = notes;
      this.saved = notes;
    }
    this.typed();
  }

  private draw(): void {
    const { other } = this;
    this.foot.show([this.typing, other, this.busy], () => [
      other !== null && this.typing
        ? h(
            "div",
            { class: "care-note" },
            h("p", { class: "pre" }, h("strong", {}, "The note was changed somewhere else to: "), other || "(empty)"),
            linkBtn("Use that one", () => {
              this.box.value = other;
              this.other = null;
              this.typed();
            }, "note-other"),
          )
        : null,
      this.typing ? btn(this.busy ? "Saving…" : "Save note", () => void this.save(), { look: "small", key: "note-save", off: this.busy }) : null,
    ]);
  }

  private async save(): Promise<void> {
    this.busy = true;
    this.draw();
    try {
      await this.run(this.box.value);
      this.other = null;
    } catch (err) {
      this.desk.say(`Note not saved: ${errorWords(err)}`);
    }
    this.busy = false;
    this.typed();
  }
}

