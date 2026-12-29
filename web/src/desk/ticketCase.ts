import { discordLink, KIND_WORDS } from "../admin/discordWords";
import { h } from "../admin/dom";
import { fetchTickets, type Ticket } from "./calls";
import { DiscordReply } from "./discordReply";
import { FactList, playerCard, PlayerReading, type Fact } from "./facts";
import { CaseFrame, touches, type Desk, type Screen, type Topics } from "./frame";
import { quiet, Reader, Region, time, when } from "./parts";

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
  private readonly card = new Region(h("div", {}));
  private readonly reply: DiscordReply;
  private readonly reader = new Reader(() => this.read());

  constructor(
    private readonly desk: Desk,
    private readonly id: string,
  ) {
    this.key = `ticket-${id}`;
    this.frame = new CaseFrame(desk, this.key, [
      ["said", "Message"],
      ["know", "Facts"],
      ["reply", "Reply"],
    ]);
    this.element = this.frame.element;
    this.reply = new DiscordReply(desk, this.key, () => this.progress());
    void this.reader.ask();
  }

  async refresh(topics: Topics): Promise<void> {
    await Promise.all([touches(topics, "tickets") ? this.reader.ask() : undefined, this.player?.refresh(topics)]);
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
        this.frame.body("said").replaceChildren(this.message.element);
        this.frame.body("know").replaceChildren(this.facts.element);
        this.frame.body("reply").replaceChildren(this.reply.element);
        this.frame.side.replaceChildren(this.card.element, quiet("This ticket has no status here: close it on Discord, and it leaves the list by itself."));
      }
      this.ticket = ticket;
      const who = ticket.player ?? null;
      if (who && this.player?.userid !== who.userid) {
        this.desk.opened(who.userid, who.username);
        const reading: PlayerReading = new PlayerReading(who.userid, () => {
          if (this.player === reading) this.draw();
        });
        this.player = reading;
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
      quiet("The player's own words are on Discord only."),
      h("p", { class: "links" }, discordLink(ticket.url, "Read it on Discord")),
    ]);
    const facts: Fact[] = [];
    if (ticket.finding) facts.push({ title: "What was found out", value: ticket.finding, source: "Written by Claude after looking into it" });
    if (!ticket.sure && !ticket.failed) facts.push({ title: "Not certain", value: "The bot was not sure what this ticket is about. Read it on Discord.", source: "The Discord bot" });
    if (!ticket.player) facts.push({ title: "Player", value: "It is not known which player in the game this is.", source: "The Discord bot" });
    this.facts.show([...facts, ...(this.player?.facts(this.key) ?? [])], this.player?.loading ?? false);
    const who = ticket.player ?? null;
    this.card.show([who, this.player?.page.value], () => (who ? playerCard(this.player?.page.value ?? null, who) : [quiet("It is not known which player this is.")]));
    this.reply.draw(ticket.url, ticket.closedAt);
    this.progress();
  }

  private progress(): void {
    if (!this.ticket) return;
    const closed = this.ticket.closedAt !== null;
    this.frame.set(
      new Set(this.reply.copied || closed ? ["reply"] : []),
      closed
        ? { step: null, small: "All steps done", words: "Closed on Discord" }
        : this.reply.copied
          ? { step: null, small: "Last step, on Discord", words: "Close the ticket there and it leaves this list" }
          : { step: "reply", small: "Next step", words: "Reply on Discord", go: "Go to the reply" },
    );
  }
}
