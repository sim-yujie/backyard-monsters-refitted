import { discordLink, KIND_WORDS } from "../admin/discordWords";
import { h } from "../admin/dom";
import { fetchTickets, type Ticket } from "./calls";
import { CaseHelp } from "./caseHelp";
import { DiscordReply } from "./discordReply";
import { caseLinks, FactList, playerCard, PlayerReading, type Fact } from "./facts";
import { CaseFrame, touches, type Desk, type Screen, type Topics } from "./frame";
import { link, quiet, Reader, Region, time, when } from "./parts";
import { CriticalForm, RepairPanel, type Group } from "./repair";
import { caseHash } from "./route";

/** The repairs a kind of ticket is usually about. */
const FITS: Partial<Record<NonNullable<Ticket["kind"]>, readonly Group[]>> = { account: ["account"], payment: ["give"] };

/** A Discord ticket that is no bug: a ban appeal, a payment, a question... It is answered and closed on Discord. */
export class TicketCase implements Screen {
  readonly title = "Discord ticket";
  readonly element: HTMLElement;
  private readonly key: string;
  private readonly frame: CaseFrame;
  private ticket: Ticket | null = null;
  private player: PlayerReading | null = null;
  private readonly message = new Region(h("div", {}));
  private readonly facts = new FactList();
  private readonly others = new Region(h("div", {}));
  private readonly help: CaseHelp;
  private readonly card = new Region(h("div", {}));
  private readonly reply: DiscordReply;
  private readonly critical: CriticalForm;
  private panel: RepairPanel | null = null;
  private repaired = false;
  private readonly reader = new Reader(() => this.read());

  constructor(
    private readonly desk: Desk,
    private readonly id: string,
  ) {
    this.key = `ticket-${id}`;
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
        if (this.ticket) this.draw();
      },
      start: (repair) => this.panel?.start(repair) ?? false,
    });
    this.reply = new DiscordReply(desk, this.key, () => this.progress(), (words) => this.help.askButton(words));
    this.critical = new CriticalForm(desk, this.key, () => void Promise.all([this.reader.ask(), this.help.ask()]));
    void this.reader.ask();
  }

  async refresh(topics: Topics): Promise<void> {
    await Promise.all([touches(topics, "tickets") ? this.reader.ask() : undefined, touches(topics, "tickets", "reports", "repairs", "shiny", "moderation", "player") ? this.help.ask() : undefined, this.panel?.refresh(topics), this.player?.refresh(topics)]);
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
  }

  private async read(): Promise<void> {
    try {
      const ticket = (await fetchTickets({ id: this.id })).tickets[0] ?? null;
      if (!ticket) {
        if (!this.ticket) this.frame.gone("This ticket was deleted on Discord, or it is a bug report now.");
        return;
      }
      if (!this.ticket) {
        this.frame.ready();
        this.frame.body("said").replaceChildren(this.message.element, this.help.translation, this.help.repeats);
        this.frame.body("know").replaceChildren(this.help.cause, h("h3", { class: "h3" }, "What we know"), this.facts.element, this.others.element);
        this.frame.body("reply").replaceChildren(this.reply.element);
        this.frame.body("fix").replaceChildren(this.help.fix, this.help.hand, quiet("It is not known which player in the game this is, so there is nothing to repair from here."));
        this.frame.who.replaceChildren(this.card.element, h("p", { class: "quiet how" }, "This ticket has no status here: close it on Discord, and it leaves the list by itself."), this.frame.sideLink("Mark as critical"));
        this.frame.side.replaceChildren(this.critical.element, this.help.mark.element);
      }
      this.ticket = ticket;
      const who = ticket.player ?? null;
      if (who && this.player?.userid !== who.userid) {
        this.desk.opened(who.userid, who.username);
        const reading: PlayerReading = new PlayerReading(who.userid, () => {
          if (this.player === reading) this.draw();
        }, true);
        this.player = reading;
        this.panel = new RepairPanel(this.desk, who, {
          key: this.key,
          from: { ticketId: this.id },
          fits: ticket.kind ? (FITS[ticket.kind] ?? []) : [],
          facts: () => reading.page.value,
          changed: (view) => {
            this.repaired = view.repairs.some((repair) => repair.ticketId === this.id);
            this.progress();
          },
        });
        this.frame.body("fix").replaceChildren(this.help.fix, this.panel.element, this.help.hand);
        void reading.refresh("all");
      }
      this.draw();
    } catch (err) {
      if (!this.ticket) this.frame.fail(err, () => void this.reader.ask());
    }
  }

  private draw(): void {
    const ticket = this.ticket!;
    const at = ticket.changedAt ?? ticket.openedAt;
    this.frame.showHead({
      critical: ticket.critical === "open" ? "Critical: it blocks the next release" : null,
      title: ticket.title || "A ticket the bot could not read",
      from: `Discord ticket, ${ticket.kind ? KIND_WORDS[ticket.kind].toLowerCase() : "not read"}, ${when(ticket.openedAt)}`,
    });
    this.message.show([ticket.summary, ticket.failed, at, ticket.url], () => [
      h(
        "div",
        { class: "msg" },
        h("p", { class: "by" }, h("strong", {}, "Summed up by the Discord bot"), " ", h("span", {}, time(at))),
        ticket.failed ? h("p", {}, "The bot could not read the newest messages. Open the ticket on Discord.") : h("p", { class: "pre words" }, ticket.summary),
      ),
      quiet("The player's original words are on Discord only."),
      h("p", { class: "links" }, discordLink(ticket.url, "Read it on Discord")),
    ]);
    this.help.showTranslation(null);
    const facts: Fact[] = [];
    if (ticket.finding) facts.push({ title: "What was found out", main: true, value: ticket.finding, source: "Written by Claude after looking into it" });
    if (!ticket.sure && !ticket.failed) facts.push({ title: "Not certain", main: true, value: "The bot was not sure what this ticket is about. Read it on Discord.", source: "The Discord bot" });
    if (!ticket.player) facts.push({ title: "Player", main: true, value: "It is not known which player in the game this is.", source: "The Discord bot" });
    const gathered = this.help.facts();
    this.facts.show(gathered ?? [...facts, ...(this.player?.facts(this.key) ?? [])], gathered ? false : this.help.loading || (this.player?.loading ?? false));
    const earlier = gathered ? this.player?.reports.value : null;
    const links = earlier ? caseLinks(earlier).filter((one) => one.href !== caseHash(this.key)) : [];
    this.others.show([links, ticket.finding, ticket.sure, gathered !== null], () => [
      gathered && ticket.finding ? h("div", { class: "found" }, h("h3", {}, "What Claude found out"), h("p", { class: "pre" }, ticket.finding)) : null,
      gathered && !ticket.sure && !ticket.failed ? quiet("The bot was not sure what this ticket is about. Read it on Discord.") : null,
      links.length ? h("details", { class: "do", attrs: { "data-key": "earlier" } }, h("summary", {}, `${links.length} other ${links.length === 1 ? "case" : "cases"} of this player`), h("ul", { class: "reps" }, ...links.slice(0, 10).map((one) => h("li", {}, link(one.href, one.words), h("small", {}, when(one.at)))))) : null,
    ]);
    const who = ticket.player ?? null;
    this.card.show([who, this.player?.page.value], () => (who ? playerCard(this.desk, this.player?.page.value ?? null, who) : [quiet("It is not known which player this is.")]));
    this.critical.show(ticket.critical === "open", false);
    this.reply.take(this.help.view?.suggestion ?? null);
    this.reply.draw(ticket.url, ticket.closedAt);
    this.progress();
  }

  private progress(): void {
    this.panel?.foldFor(this.help.view?.suggestion.repair?.state === "open");
    if (!this.ticket) return;
    const closed = this.ticket.closedAt !== null;
    const handed = closed ? null : this.help.next(this.reply.copied);
    this.frame.set(
      new Set([...(this.repaired ? ["fix"] : []), ...(this.reply.copied || closed ? ["reply"] : [])]),
      closed && this.ticket.critical === "open"
        ? { step: null, small: "One thing left", words: "It still blocks the release", act: { label: "Is it solved?", run: () => this.critical.focus() } }
        : closed
        ? { step: null, small: "All steps done", words: "Closed on Discord" }
        : (handed ?? (this.reply.copied
          ? { step: null, small: "Last step, on Discord", words: "Close the ticket there and it leaves this list" }
          : { step: "reply", small: "Next step", words: "Reply on Discord", go: "Go to the reply" })),
    );
  }
}
