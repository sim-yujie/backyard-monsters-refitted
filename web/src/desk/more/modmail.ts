import { fetchModConversation, fetchModConversations, type ModConversation, type ModConversationSummary } from "../../admin/api";
import { h, type Child } from "../../admin/dom";
import { count, plural } from "../../admin/format";
import { writtenText } from "../../admin/modmail";
import type { Desk } from "../frame";
import { btn, link, quiet, Region, time, when } from "../parts";
import { moreHash, playerHash } from "../route";
import { Page } from "./page";

/** What moderators and players wrote to each other in the game's mail, both sides. Moderators never see this page. */

const KINDS: Readonly<Record<string, string>> = { trucerequest: "Truce request", truceaccept: "Truce accepted", trucereject: "Truce refused", migraterequest: "Invitation", migraterevoke: "Invitation taken back" };
const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

interface List {
  readonly conversations: readonly ModConversationSummary[];
  readonly next: number | null;
}

export class ModMailPage extends Page<List> {
  private readonly list = new Region(h("div", {}));
  private readonly moderator = h("input", { attrs: { type: "search", autocomplete: "off", autocapitalize: "off", spellcheck: "false" } });
  private readonly player = h("input", { attrs: { type: "search", autocomplete: "off", autocapitalize: "off", spellcheck: "false" } });
  private pages = 1;

  constructor(desk: Desk, query: URLSearchParams) {
    super(desk, { id: "modmail", topics: [], onReturn: true, lede: "Every conversation between a moderator and a player, both sides. It is kept when they delete it." });
    this.moderator.value = query.get("moderator") ?? "";
    this.player.value = query.get("player") ?? "";
  }

  protected async fetch(): Promise<List> {
    const conversations = new Map<number, ModConversationSummary>();
    let next: number | null | undefined;
    for (let page = 0; page < this.pages && next !== null; page++) {
      const answer: List = await fetchModConversations({ moderator: this.moderator.value.trim(), recipient: this.player.value.trim(), before: next });
      for (const one of answer.conversations) conversations.set(one.threadid, one);
      next = answer.next;
    }
    return { conversations: [...conversations.values()], next: next ?? null };
  }

  protected parts(): Child[] {
    const form = h(
      "form",
      { class: "step card", attrs: { role: "search", novalidate: "" } },
      h("div", { class: "amounts" }, h("label", { class: "field" }, h("span", {}, "Moderator, name or number"), this.moderator), h("label", { class: "field" }, h("span", {}, "Player, name or number"), this.player)),
      h("div", { class: "row foot" }, btn("Search", null, { submit: true, look: "primary" })),
    );
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      history.replaceState(null, "", moreHash("modmail", "", { moderator: this.moderator.value.trim(), player: this.player.value.trim() }));
      this.pages = 1;
      void this.again();
    });
    return [form, this.list.element];
  }

  protected draw({ conversations, next }: List): void {
    this.list.show([conversations, next, new Date().toDateString()], () => [
      conversations.length
        ? h(
            "ul",
            { class: "wait" },
            ...conversations.map((one) =>
              h(
                "li",
                {},
                link(
                  moreHash("modmail", one.threadid),
                  h("span", {}, h("strong", {}, `${one.moderatorName} and ${one.playerName}`), h("small", {}, `${one.lastSender === "moderator" ? one.moderatorName : one.playerName}: ${KINDS[one.lastType] ?? (oneLine(one.lastMessage) || one.lastSubject || "No words")}`.slice(0, 160))),
                  h("span", { class: "end" }, h("small", {}, plural(one.messages, "message")), h("small", {}, when(one.lastAt))),
                ),
              ),
            ),
          )
        : h("p", { class: "quiet pad" }, this.moderator.value || this.player.value ? "No conversation fits." : "No moderator has written to a player yet."),
      next !== null
        ? h("p", { class: "pad" }, btn("Show older", () => {
            this.pages += 1;
            void this.again();
          }, { key: "older" }))
        : null,
    ]);
  }
}

export class ModThreadPage extends Page<ModConversation> {
  private readonly thread = new Region(h("div", {}));

  constructor(
    desk: Desk,
    private readonly id: number,
  ) {
    super(desk, { id: "modmail", title: "Conversation", topics: [], onReturn: true, lede: null });
  }

  protected fetch(): Promise<ModConversation> {
    return fetchModConversation(this.id).then((answer) => answer.conversation);
  }

  protected parts(): Child[] {
    return [this.thread.element];
  }

  protected draw(value: ModConversation): void {
    this.thread.show(value, () => [
      h("p", { class: "links" }, link(playerHash(value.moderatorId), `${value.moderatorName}, moderator`), link(playerHash(value.playerId), `${value.playerName}, player`)),
      h("p", { class: "quiet" }, `${count(value.messages.length)} ${value.messages.length === 1 ? "message" : "messages"}, oldest first.`),
      h(
        "ol",
        { class: "step card thread" },
        ...value.messages.map((message) =>
          h(
            "li",
            { class: `msg${message.sender === "moderator" ? " me" : ""}` },
            h("p", { class: "by" }, h("strong", {}, message.senderName), message.sender === "moderator" ? " (moderator) " : " ", h("span", {}, time(message.sentAt))),
            message.subject.trim() && !/^re:/i.test(message.subject.trim()) ? h("small", {}, message.subject.trim()) : null,
            KINDS[message.messagetype] ? h("p", {}, h("strong", {}, KINDS[message.messagetype])) : null,
            h("p", { class: "words pre" }, message.message),
            message.written === null ? null : h("p", { class: "care-note" }, h("span", {}, h("strong", {}, "Typed, before the word filter: "), writtenText(message.written))),
          ),
        ),
      ),
      value.cut ? quiet("This conversation is too long to show whole: the newest messages are missing here.") : null,
    ]);
  }
}
