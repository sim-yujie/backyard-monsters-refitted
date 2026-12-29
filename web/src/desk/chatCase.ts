import {
  actOnInboxPlayer,
  fetchChatCase,
  fetchChatFlags,
  fetchClosed,
  fetchInbox,
  type ChatCaseView,
  type ClosedDecision,
  type FlagLine,
  type InboxActionBody,
  type InboxPlayer,
} from "../admin/api";
import { defaultAward, nameOf, PRIVATE_WORDS } from "../admin/cases";
import { h, type Child } from "../admin/dom";
import { closesWords, mergeEvidence, outcomeWords, reportedByWords, rowWords, scopeOf, scopeWords, type EvidenceLine } from "../admin/evidence";
import { plural } from "../admin/format";
import { BAN_LENGTHS, DEFAULT_WARNING, isPrivateMessage, roomLabel } from "../admin/moderation";
import { doneWords, RESTRICT_LENGTHS } from "../admin/queue";
import { errorWords } from "../admin/shiny";
import { thanksForm } from "./caseThanks";
import { playerHash } from "./route";
import { FactList, playerCard, PlayerReading, type Fact } from "./facts";
import { DecisionForm, type Choice, type Decision } from "./forms";
import { CaseFrame, touches, type Desk, type Screen, type Topics } from "./frame";
import { btn, doneBox, errorBox, linkBtn, quiet, Reader, reasonOf, Region, time, titleOf, when } from "./parts";

/**
 * One player in the moderation list: what they wrote that players reported or
 * the word filter caught, and one decision that closes it all. The server
 * refuses a decision when something came in that is not on this page.
 */

interface Reading {
  readonly row: InboxPlayer | null;
  readonly chatCase: ChatCaseView | null;
  readonly flags: readonly FlagLine[];
  readonly closed: readonly ClosedDecision[];
}

const readChat = async (userid: number): Promise<Reading> => {
  const [inbox, flags, closed] = await Promise.all([fetchInbox({ userid }), fetchChatFlags({ userid, lines: 50 }), fetchClosed({ userid })]);
  const row = inbox.players[0] ?? null;
  const caseId = row?.caseId ?? null;
  return {
    row,
    chatCase: caseId === null ? null : (await fetchChatCase(caseId)).case,
    flags: flags.players.find((one) => one.userid === userid)?.lines ?? [],
    closed: closed.decisions,
  };
};

export const chatChoices = (name: string): Choice[] => [
  { id: "dismiss", label: "Dismiss", means: "Nothing happens to the player and they are not told.", reason: "note", question: () => `Dismiss for ${name}?`, yes: "Yes, dismiss" },
  { id: "warn", label: "Warn", means: "They see your reason in a pop-up in the game and in their mail.", reason: "player", start: DEFAULT_WARNING, question: () => `Warn ${name}?`, yes: "Yes, warn" },
  {
    id: "mute",
    label: "Pause chat",
    means: "They can read chat but not write in it until it ends. They see your reason in a pop-up and in their mail.",
    reason: "player",
    lengths: RESTRICT_LENGTHS,
    length: 24,
    question: (length) => `Pause ${name}'s chat for ${length}?`,
    yes: "Yes, pause",
  },
  {
    id: "ban",
    label: "Ban",
    means: "They are signed out at once. When they try to sign in, they see your reason and when the ban ends.",
    danger: true,
    reason: "player",
    lengths: BAN_LENGTHS,
    question: (length) => `Ban ${name} ${length === "For good" ? "for good" : `for ${length}`}?`,
    yes: "Yes, ban",
  },
];

const bodyOf = ({ choice, length, reason }: Decision): InboxActionBody =>
  choice === "warn"
    ? { action: "warn", reason }
    : choice === "mute"
      ? { action: "mute", reason, hours: length ?? 24 }
      : choice === "ban"
        ? { action: "ban", reason, days: length }
        : reason
          ? { action: "dismiss", note: reason }
          : { action: "dismiss" };

export class ChatCase implements Screen {
  readonly title = "Chat";
  readonly element: HTMLElement;
  private readonly key: string;
  private readonly frame: CaseFrame;
  private shown: Reading | null = null;
  private waiting: Reading | null = null;
  private readonly player: PlayerReading;
  private readonly lines = new Region(h("div", {}));
  private readonly news = new Region(h("div", { attrs: { "aria-live": "polite" } }));
  private readonly facts = new FactList();
  private readonly scope = new Region(h("div", {}));
  private readonly result = h("div", { attrs: { role: "status" } });
  private form: DecisionForm | null = null;
  private readonly formBox = h("div", {});
  private readonly card = new Region(h("div", {}));
  private readonly history = new Region(h("div", {}));
  private readonly reader = new Reader(() => this.read());

  constructor(
    private readonly desk: Desk,
    private readonly userid: number,
  ) {
    this.key = `chat-${userid}`;
    this.frame = new CaseFrame(desk, this.key, [
      ["said", "The report"],
      ["know", "Facts"],
      ["fix", "Your decision"],
    ]);
    this.element = this.frame.element;
    this.player = new PlayerReading(userid, () => this.shown && this.draw());
    void this.reader.ask();
    void this.player.refresh("all");
  }

  async refresh(topics: Topics): Promise<void> {
    await Promise.all([touches(topics, "chat", "moderation") ? this.reader.ask() : undefined, this.player.refresh(topics)]);
  }

  casesChanged(): void {
    this.frame.draw();
  }

  look(): number {
    return this.userid;
  }

  step(by: number): void {
    this.frame.step(by);
  }

  leave(): void {
    this.frame.leave();
  }

  private async read(): Promise<void> {
    try {
      const next = await readChat(this.userid);
      // New lines wait for a press: a decision covers what the owner has read, never more.
      const known = this.shown?.row ?? null;
      const came = known !== null && next.row !== null && (next.row.reports > known.reports || (next.row.flagsUpTo ?? 0) > (known.flagsUpTo ?? 0) || next.row.caseId !== known.caseId);
      if (came) this.waiting = next;
      else this.show(next);
      if (came) this.draw();
    } catch (err) {
      if (!this.shown) this.frame.fail(err, () => void this.reader.ask());
    }
  }

  private show(reading: Reading): void {
    if (!this.shown) {
      this.frame.ready();
      this.frame.body("said").replaceChildren(this.lines.element, this.news.element);
      this.frame.body("know").replaceChildren(this.facts.element);
      this.frame.body("fix").replaceChildren(this.result, this.formBox, this.scope.element);
      this.frame.who.replaceChildren(this.card.element);
      this.frame.side.replaceChildren(h("details", { attrs: { "data-key": "history" } }, h("summary", {}, "Earlier decisions"), this.history.element));
    }
    this.shown = reading;
    this.waiting = null;
    this.draw();
  }

  private get name(): string {
    return this.shown?.row?.username ?? this.player.page.value?.username ?? `#${this.userid}`;
  }

  private draw(): void {
    const { row, chatCase, flags, closed } = this.shown!;
    const lines = mergeEvidence(chatCase, row ? flags : []);
    this.desk.opened(this.userid, this.name);
    this.frame.showHead({
      critical: null,
      title: row?.preview ? `“${titleOf(row.preview.text)}”` : `Chat of ${this.name}`,
      from: row ? `${this.name}, ${rowWords(row)}, since ${when(row.oldestAt)}` : `${this.name}. Nothing is open for this player.`,
    });
    this.lines.show([lines, row === null], () => [
      lines.length ? h("ul", { class: "evidence" }, ...lines.map((line) => evidenceItem(line, this.userid))) : quiet(row ? "The lines are not kept any more." : "No open reports or caught lines."),
      lines.some((line) => isPrivateMessage(line.channel)) ? quiet(PRIVATE_WORDS) : null,
    ]);
    const more = this.waiting?.row && row ? this.waiting.row.messages - row.messages : 0;
    this.news.show([this.waiting !== null, more], () =>
      this.waiting ? [btn(more > 0 ? `${plural(more, "new line")}. Show ${more === 1 ? "it" : "them"}` : "Something new was reported. Show it", () => this.show(this.waiting!), { look: "pill", key: "show-news" })] : [],
    );
    const facts: Fact[] = row
      ? [{ title: "Reported by", main: true, value: chatCase?.reporters.length ? reportedByWords(chatCase.reporters) : "Nobody: the word filter caught it", source: "Chat reports and the word filter", links: (chatCase?.reporters ?? []).slice(0, 8).map((one) => ({ href: playerHash(one.userid), words: `Open ${one.username ?? `#${one.userid}`}` })) }]
      : [];
    this.facts.show([...facts, ...this.player.facts(this.key)], this.player.loading);
    if (row && !row.gameTeam) {
      if (!this.form) {
        this.form = new DecisionForm(this.desk, this.key, "What should happen?", chatChoices(this.name), (decision) => this.act(decision));
        this.formBox.replaceChildren(this.form.element);
      }
    } else {
      this.form = null;
      this.formBox.replaceChildren(...(row?.gameTeam ? [quiet("A game team account cannot be warned, paused or banned.")] : []));
    }
    this.scope.show([row && !row.gameTeam ? scopeOf(row) : null], () => (row && !row.gameTeam ? [quiet(`${scopeWords(scopeOf(row))}.`)] : []));
    this.card.show([this.name, this.player.page.value], () => playerCard(this.desk, this.player.page.value, { userid: this.userid, username: this.name }));
    this.history.show([closed], () => [
      closed.length
        ? h(
            "ul",
            { class: "log" },
            ...closed.map((one) => h("li", {}, h("small", {}, time(one.closedAt), one.closedByName ? `, ${one.closedByName}` : null), h("strong", {}, outcomeWords(one)), one.note ? h("span", {}, ` ${one.note}`) : null, one.caseId !== null && one.outcome !== "dismiss" ? h("p", {}, linkBtn("Thank the reporters", () => void this.thank(one.caseId!).then((form) => { this.result.replaceChildren(form); form.scrollIntoView({ block: "center" }); }), `thank-${one.caseId}`)) : null)),
          )
        : quiet("None."),
    ]);
    this.frame.set(
      new Set(row ? [] : ["fix"]),
      this.waiting
        ? { step: "said", small: "Next step", words: "Read what is new", go: "Go to the report" }
        : row && !row.gameTeam
          ? { step: "fix", small: "Next step", words: "Your decision", go: "Go to your decision" }
          : { step: null, small: "All done", words: closed[0] && !row ? outcomeWords(closed[0]) : "Nothing to decide" },
    );
  }

  /** Shiny for the reporters of a closed case, read as it is now. */
  private async thank(caseId: number): Promise<HTMLElement> {
    try {
      const { case: view, award } = await fetchChatCase(caseId);
      return thanksForm(this.desk, view, (reporter) => defaultAward(reporter, award));
    } catch (err) {
      return errorBox(`The reporters could not be read: ${errorWords(err)}`);
    }
  }

  private async act(decision: Decision): Promise<void> {
    const row = this.shown!.row!;
    const body = bodyOf(decision);
    const name = this.name;
    try {
      const { closed, player } = await actOnInboxPlayer(this.userid, body, { caseId: row.caseId, reports: row.reports, flagsUpTo: row.flagsUpTo });
      const thanks = closed.caseId !== null && body.action !== "dismiss";
      this.result.replaceChildren(
        doneBox(
          h("strong", {}, doneWords(name, body)),
          h("br"),
          `Closed ${closesWords({ messages: 0, reports: closed.reports, filterOnly: closed.filterOnlyLines })}.`,
          player ? " Something newer came in and stays open." : null,
        ),
      );
      if (thanks) this.result.append(await this.thank(closed.caseId!));
      this.desk.say(doneWords(name, body));
      this.show(await readChat(this.userid));
    } catch (err) {
      const why = reasonOf(err);
      if (why !== "changed" && why !== "nothingOpen") throw err;
      this.show(await readChat(this.userid));
      this.result.replaceChildren(errorBox(why === "changed" ? "Not done: something new came in since you opened this. Everything is shown above now. Look again, then decide." : "Not done: this was already closed."));
    }
  }
}

const evidenceItem = (line: EvidenceLine, userid: number): HTMLElement => {
  const around = line.reported?.message.snapshot.lines ?? [];
  const marks: Child[] = [
    line.reported ? h("span", { class: "tagword" }, `Reported by ${plural(line.reported.reporters.length, "player")}`) : null,
    line.filter ? h("span", { class: "tagword" }, `Word filter${line.filter.words.length ? `: ${line.filter.words.join(", ")}` : ""}`) : null,
    line.reported && !line.reported.message.verified && !line.filter ? h("span", { class: "tagword" }, "Not checked: the server kept no copy") : null,
  ];
  return h(
    "li",
    { attrs: { "data-key": `line-${line.ts}` } },
    h("p", { class: "pre words" }, line.message),
    h("small", {}, `${roomLabel(line.channel)}, ${when(new Date(line.ts).toISOString())}`),
    h("p", { class: "tagwords" }, ...marks),
    around.length > 1
      ? h(
          "details",
          { attrs: { "data-key": `around-${line.ts}` } },
          h("summary", {}, "The room at that time"),
          h(
            "ul",
            { class: "lines" },
            ...around.map((one) =>
              h("li", { class: one.reported ? "hit" : "" }, h("small", {}, when(new Date(one.at).toISOString())), " ", h("strong", {}, nameOf(one.userid, one.name), one.userid === userid ? " (them)" : ""), " ", one.text, one.reported ? h("em", {}, " reported") : null),
            ),
          ),
        )
      : null,
  );
};
