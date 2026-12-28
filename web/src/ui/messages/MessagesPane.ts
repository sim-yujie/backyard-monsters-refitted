import { allianceApi, type AllianceApi } from "@/api/alliance";
import { getSession } from "@/api/auth";
import { mailApi, type MailApi, type Outgoing } from "@/api/mail";
import { messagesApi, type Conversation, type ConversationRow, type MessagesApi, type Person } from "@/api/messages";
import { blockPlayer } from "@/api/privacy";
import type { OffsetCell } from "@/game/HexGrid";
import { shieldUrl } from "@/game/alliance/allianceRules";
import { emojiNodes } from "@/game/emoji/emojiText";
import { onlineText, seenTitle } from "@/game/friends/friendText";
import {
  INVITE_SUBJECT,
  INVITE_TEXT,
  INVITE_WARNING,
  INVITE_WITHDRAW_TEXT,
  INVITE_ABOUT,
  INVITE_PAY_STATE,
  inviteCard,
  invitePayDetail,
  invitePayLabel,
  inviteState,
} from "@/game/mail/invite";
import {
  INVITE_PRICE,
  invitedMovePrice,
  movePriceText,
  storageBelowText,
  storageTooSmall,
  type MovePayment,
  type MovePrice,
} from "@/game/maproom/rules/movePrice";
import { NO_SUBJECT, SUPPORT_SENDER, type MailAllianceInvite, type MailContact } from "@/game/mail/mailbox";
import {
  canPropose,
  REQUEST_DAYS,
  TRUCE_ACCEPT_TEXT,
  TRUCE_DAYS,
  TRUCE_REJECT_TEXT,
  TRUCE_REQUEST_TEXT,
  truceCard,
  truceState,
} from "@/game/mail/truce";
import { reportStrip } from "@/ui/messages/ReportStrip";
import { scrollFade } from "@/ui/scrollFade";
import { guideBus, GuideScreen } from "@/game/guide/guideBus";
import { clockText, dayLabel, isPlayer, lastLine, linesOf, shortTime, type Line } from "@/game/messages/messageText";
import { playerPicture, showPlayerPicture } from "@/game/playerPicture";
import { shinyLocked } from "@/game/shinyLock";
import type { OwnOutpost } from "@/game/yard/ownYards";
import { gameIcon } from "@/ui/gameIcon";
import { modalLayer } from "@/ui/events/WhatsNewDialog";
import { openProfile } from "@/ui/profile/ProfileDialog";
import { settingsFailure } from "@/ui/AccountSettings";
import { MessageWriter } from "./MessageWriter";
import { gmBadge, modBadge } from "./MessageToast";
import { requestCard, type RequestAction } from "./RequestCard";
import "@/ui/styles/messages.css";

/**
 * The chat's Messages tab (owner, beta 13; it was the Mail window): the list
 * of people, and one conversation with a way back. A conversation reads like
 * the chat: photo, name, time, text. Truce requests, invitations to move and
 * alliance invites are plates in it, answered there.
 *
 * A conversation is every mail thread with that player together (the server
 * does it). A plain message goes into their newest thread, and an answer into
 * its request's own, so the old rules and older game pages keep working.
 *
 * The pane fetches when the tab is shown, when the player opens something,
 * and when the door says a message came (`MessagesDoor`); never on a timer.
 */

/** A player a message is for. */
export interface MessageTarget {
  readonly userid: number;
  readonly name: string;
}

/** A truce proposed from a map: the player, and the yard it was proposed on (#203). */
export interface TruceTarget extends MessageTarget {
  readonly baseid: string;
}

/** An invitation to move from the map (#205): to that yard's player, or one the player picks; onto one of `outposts`. */
export interface InviteTarget {
  readonly to: MessageTarget | null;
  readonly outposts: readonly OwnOutpost[];
  /** What the player holds; null when it is not known. */
  readonly held: Readonly<Record<string, number | undefined>> | null;
  /** The most of each resource they can store; 0 when it is not known. */
  readonly storage: number;
}

export interface MessagesPaneOptions {
  readonly api?: MessagesApi;
  readonly mail?: MailApi;
  readonly allianceApi?: Pick<AllianceApi, "answerInvite">;
  readonly block?: (userid: number) => Promise<void>;
  readonly myId?: () => number | null;
  /** Unix seconds. */
  readonly now?: () => number;
  readonly friends?: () => Promise<readonly MailContact[]>;
  /** Unread messages as the list last had them. */
  readonly onUnread?: (count: number) => void;
  /** Opens a player's yard read-only; absent: no Visit yard. */
  readonly onVisit?: (userid: number) => Promise<void>;
  /** A notice's or an invitation's cell; absent: no such button. */
  readonly onShowOnMap?: (cell: OffsetCell) => void;
  readonly onTruceAccepted?: () => void;
  readonly onInviteAccepted?: (coords: readonly [number, number] | null) => void;
  readonly onInviteChanged?: () => void;
  readonly onAllianceJoined?: () => void;
  /** A conversation is on show. */
  readonly onConversation?: () => void;
  /** The typing box took the focus (a phone's sheet goes full height). */
  readonly onTyping?: () => void;
}

type View =
  | { readonly kind: "list" }
  | { readonly kind: "people"; readonly invite: InviteTarget | null }
  | { readonly kind: "conversation"; readonly key: Key }
  | { readonly kind: "form" };

interface Key {
  readonly userid: number;
  readonly thread: number;
  readonly name: string;
}

const LOAD_FAILED = "Could not load your messages.";

const ALLIANCE_LOOK: Readonly<Record<MailAllianceInvite["state"], { label: string; tone: "info" | "good" | "muted" }>> = {
  pending: { label: "Waiting for you", tone: "info" },
  accepted: { label: "Accepted", tone: "good" },
  declined: { label: "Declined", tone: "muted" },
  closed: { label: "Closed", tone: "muted" },
};

export const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

export const buttonOf = (className: string, text: string, onClick: () => void): HTMLButtonElement => {
  const node = make("button", className, text);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
};

export class MessagesPane {
  readonly element = make("div", "messages");

  private readonly api: MessagesApi;
  private readonly mail: MailApi;
  private readonly now: () => number;
  private readonly myId: () => number;

  private rows: readonly ConversationRow[] | null = null;
  private friends: readonly MailContact[] = [];
  private mayWriteToAnyone = false;
  private view: View = { kind: "list" };
  private shown = false;
  private destroyed = false;
  /** Bumped when another view is asked for, so a late answer for the last one is dropped. */
  private turn = 0;
  /** The message whose strip is open. */
  private picked: string | null = null;

  /* The open conversation. */
  private conversation: Conversation | null = null;
  private older: Conversation["messages"] = [];
  private moreOlder = false;
  private drawnKey = "";
  private lines: HTMLOListElement | null = null;
  private writer: MessageWriter | null = null;
  /** Read to the newest line: a new one is followed. */
  private atEnd = true;
  private readonly resize: ResizeObserver | null;

  constructor(private readonly options: MessagesPaneOptions = {}) {
    this.api = options.api ?? messagesApi;
    this.mail = options.mail ?? mailApi;
    this.now = options.now ?? (() => Math.floor(Date.now() / 1000));
    this.myId = () => (options.myId ? options.myId() : getSession()?.userId) ?? -1;
    this.element.setAttribute("role", "tabpanel");
    this.element.setAttribute("aria-label", "Messages");
    this.element.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || event.defaultPrevented || this.view.kind === "list") return;
      event.preventDefault();
      event.stopPropagation();
      void this.showList();
    });
    // The keyboard coming up, a sheet pulled: the newest line stays in sight.
    this.resize =
      typeof ResizeObserver === "function"
        ? new ResizeObserver(() => {
            if (this.picked) this.toPicked();
            else if (this.atEnd) this.toEnd();
          })
        : null;
  }

  /** The tab came up, or went. Coming up it fetches what it shows. */
  setShown(shown: boolean): void {
    if (this.shown === shown || this.destroyed) return;
    this.shown = shown;
    if (!shown) {
      this.writer?.closeEmojis();
      return;
    }
    guideBus.emit("screen", { id: GuideScreen.MAIL, root: this.element, header: null });
    if (this.view.kind === "list") void this.showList();
    else this.refresh();
  }

  /** Something came or changed: what is on the screen is fetched again. */
  refresh(): void {
    if (!this.shown || this.destroyed) return;
    if (this.view.kind === "conversation") void this.load(this.view.key);
    else if (this.view.kind === "list") void this.loadList();
  }

  /** What the open chat's focus goes to. */
  focus(): void {
    if (this.writer) this.writer.focus();
    else this.element.querySelector<HTMLElement>("button, input")?.focus({ preventScroll: true });
  }

  destroy(): void {
    this.destroyed = true;
    this.resize?.disconnect();
    this.writer?.destroy();
    this.element.remove();
  }

  /* ── The list ───────────────────────────────────────────────────────── */

  async showList(): Promise<void> {
    this.setView({ kind: "list" });
    this.drawList();
    await this.loadList();
  }

  private async loadList(): Promise<void> {
    const turn = this.turn;
    try {
      this.rows = await this.api.list();
      this.options.onUnread?.(this.rows.reduce((sum, row) => sum + row.unread, 0));
    } catch {
      if (this.stale(turn) || this.view.kind !== "list") return;
      if (this.rows === null) {
        this.draw(this.plate(this.emptyNote(LOAD_FAILED, buttonOf("btn messages__retry", "Try again", () => void this.showList()))));
      }
      return;
    }
    if (!this.stale(turn) && this.view.kind === "list") this.drawList();
  }

  private drawList(): void {
    const rows = this.rows;
    if (rows === null) {
      this.draw(this.plate(make("p", "messages__empty", "Loading…")));
      return;
    }
    const now = this.now();
    const list = make("ul", "messages__people");
    list.append(...rows.map((row) => this.personRow(row, now)));
    const write = buttonOf("btn btn--primary messages__new", "New message", () => void this.showPeople(null));
    const old = this.element.querySelector(".messages__plate")?.scrollTop ?? 0;
    const plate = this.plate(rows.length ? list : this.emptyNote("No messages yet"));
    this.draw(plate, write);
    plate.scrollTop = old;
    if (rows.length) scrollFade(plate, list);
  }

  private personRow(row: ConversationRow, now: number): HTMLLIElement {
    const item = make("li", "messages__item");
    const button = buttonOf("messages__person", "", () => void this.open(row));
    button.classList.toggle("messages__person--unread", row.unread > 0);
    button.dataset["user"] = String(row.userid);
    const name = make("span", "messages__name", row.name);
    if (row.gm) name.prepend(gmBadge());
    else if (row.mod) name.prepend(modBadge());
    const last = make("span", "messages__last");
    last.append(...emojiNodes(lastLine(row)));
    const words = make("span", "messages__words");
    words.append(name, last);
    const side = make("span", "messages__side");
    side.append(make("span", "messages__time", shortTime(row.time, now)));
    if (row.unread > 0) {
      const count = make("span", "messages__count", row.unread > 99 ? "99+" : String(row.unread));
      count.setAttribute("aria-label", `${row.unread} unread`);
      side.append(count);
    }
    button.append(this.face(row), words, side);
    item.append(button);
    return item;
  }

  /** A player's photo or critter with their online dot; the game's own sign for the game. */
  private face(person: Person): HTMLElement {
    const face = make("span", "messages__face");
    if (!isPlayer(person)) {
      face.classList.add("messages__face--game");
      face.append(gameIcon(person.userid === SUPPORT_SENDER ? "tools" : "mail", { size: 24, decorative: true }));
      return face;
    }
    face.append(this.picture(person.userid, person.pic, person.photo));
    if (person.seen) {
      const dot = make("span", "messages__dot");
      dot.classList.toggle("messages__dot--on", person.seen === "online");
      dot.title = seenTitle(person.seen);
      face.append(dot);
    }
    return face;
  }

  private picture(userid: number, pic: string | null, photo: number | null): HTMLImageElement {
    const image = make("img", "messages__pic");
    image.alt = "";
    image.decoding = "async";
    image.loading = "lazy";
    image.draggable = false;
    return showPlayerPicture(image, playerPicture(userid, pic, photo, "small"));
  }

  /* ── Whom to write to ───────────────────────────────────────────────── */

  /** New message (or an invitation to move with nobody named): friends and past contacts, and for staff any player. */
  async showPeople(invite: InviteTarget | null): Promise<void> {
    this.setView({ kind: "people", invite });
    const turn = this.turn;
    this.drawPeople(invite, true);
    const [rows, friends, status] = await Promise.all([
      this.rows ?? this.api.list().catch(() => []),
      this.options.friends?.().catch(() => []) ?? [],
      this.mail.status?.().catch(() => null) ?? null,
    ]);
    if (this.stale(turn)) return;
    this.rows ??= rows;
    this.friends = friends;
    this.mayWriteToAnyone = status?.mod ?? false;
    this.drawPeople(invite, false);
  }

  private drawPeople(invite: InviteTarget | null, loading: boolean): void {
    const typed = this.element.querySelector<HTMLInputElement>(".messages__find")?.value ?? "";
    const people = new Map<number, MailContact & { row?: ConversationRow }>();
    for (const friend of this.friends) people.set(friend.userid, friend);
    for (const row of this.rows ?? []) {
      if (isPlayer(row) && !row.deleted) people.set(row.userid, { userid: row.userid, name: row.name, row });
    }
    const all = [...people.values()].sort((a, b) => a.name.localeCompare(b.name));
    const pick = (one: MessageTarget): void =>
      invite ? this.showInviteForm({ ...invite, to: one }) : void this.open({ ...one, thread: 0 });

    const find = make("input", "messages__find");
    find.type = "search";
    find.placeholder = this.mayWriteToAnyone ? "Name or #number" : "Find a friend";
    find.setAttribute("aria-label", this.mayWriteToAnyone ? "Any player, by name or account number" : "Find a friend");
    find.autocomplete = "off";
    find.maxLength = 40;
    find.value = typed;
    const list = make("ul", "messages__people");
    const note = make("p", "messages__empty");
    const show = (): void => {
      const query = find.value.trim().toLowerCase();
      const found = all.filter((one) => one.name.toLowerCase().includes(query));
      list.replaceChildren(
        ...found.map((one) => {
          const item = make("li", "messages__item");
          const button = buttonOf("messages__person messages__person--pick", "", () => pick(one));
          button.append(
            one.row ? this.face(one.row) : this.face({ ...one, thread: 0, pic: null, photo: null, level: null, deleted: false, mod: false, gm: false, seen: null }),
            make("span", "messages__name", one.name),
          );
          item.append(button);
          return item;
        }),
      );
      note.hidden = found.length > 0;
      note.textContent = loading
        ? "Loading…"
        : this.mayWriteToAnyone && query
          ? "Press Enter to find this player."
          : all.length === 0
            ? "Add friends, or tap Message on a player's profile or yard."
            : "Nobody by that name.";
    };
    find.addEventListener("input", show);
    find.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || !this.mayWriteToAnyone || !this.mail.findPlayer || !find.value.trim()) return;
      event.preventDefault();
      const exact = all.find((one) => one.name.toLowerCase() === find.value.trim().toLowerCase());
      if (exact) return pick(exact);
      const turn = this.turn;
      void this.mail.findPlayer(find.value.trim()).then((found) => {
        if (this.stale(turn)) return;
        if (found.ok) pick(found);
        else {
          note.hidden = false;
          note.textContent = found.reason;
        }
      });
    });
    show();
    this.draw(this.head(invite ? "Invite a player to move" : "New message"), find, this.plate(list, note));
    if (typed || !matchMedia?.("(pointer: coarse)").matches) find.focus({ preventScroll: true });
  }

  /* ── A conversation ─────────────────────────────────────────────────── */

  /** Opens the conversation with `target` (0: the game's notices, -1 with its thread: the game team). */
  async open(target: MessageTarget & { readonly thread?: number }): Promise<void> {
    const key: Key = { userid: target.userid, thread: target.thread ?? 0, name: target.name };
    this.setView({ kind: "conversation", key });
    this.draw(this.head(target.name), this.plate(make("p", "messages__empty", "Loading…")));
    await this.load(key);
  }

  private async load(key: Key): Promise<void> {
    const turn = this.turn;
    let next: Conversation;
    try {
      next = await this.api.open(key.userid, key.thread);
    } catch {
      if (this.stale(turn) || this.conversation) return;
      this.draw(
        this.head(key.name),
        this.plate(this.emptyNote(LOAD_FAILED, buttonOf("btn messages__retry", "Try again", () => void this.open(key)))),
      );
      return;
    }
    if (this.stale(turn)) return;
    const first = this.conversation === null;
    // Pages already fetched stay when the newest page moves on.
    const known = new Set(next.messages.map((message) => message.id));
    const before = first ? [] : [...this.older, ...(this.conversation?.messages ?? [])].filter((message) => !known.has(message.id));
    this.older = before;
    if (first || before.length === 0) this.moreOlder = next.more;
    this.conversation = next;
    if (this.rows) {
      this.rows = this.rows.map((row) => (row.userid === key.userid && row.thread === key.thread ? { ...row, unread: 0 } : row));
      this.options.onUnread?.(this.rows.reduce((sum, row) => sum + row.unread, 0));
    } else void this.countAgain();
    if (first) {
      this.drawConversation(key, next);
      this.options.onConversation?.();
    }
    this.drawLines();
    if (first) this.toEnd();
  }

  /** A conversation opened straight from outside the list: the number on the chat bar still needs the rest. */
  private async countAgain(): Promise<void> {
    try {
      this.rows = await this.api.list();
      this.options.onUnread?.(this.rows.reduce((sum, row) => sum + row.unread, 0));
    } catch {
      // The next check brings it.
    }
  }

  private drawConversation(key: Key, conversation: Conversation): void {
    const person = conversation.with;
    const lines = make("ol", "messages__plate messages__lines");
    lines.setAttribute("aria-live", "polite");
    lines.addEventListener("scroll", () => (this.atEnd = lines.scrollHeight - lines.scrollTop - lines.clientHeight < 24), { passive: true });
    this.lines = lines;
    this.drawnKey = "";
    const parts: HTMLElement[] = [this.conversationHead(key, conversation), lines];
    if (conversation.answerable) {
      this.writer = new MessageWriter({
        label: "Send",
        name: `Message to ${person.name}`,
        placeholder: `Message ${person.name}`,
        ...(this.options.onTyping && { onTyping: this.options.onTyping }),
        send: async (text) => {
          const reason = await this.send(key, { message: text });
          if (reason === null) this.atEnd = true;
          return reason;
        },
      });
      parts.push(this.writer.element);
    } else if (conversation.blocked) {
      parts.push(make("p", "messages__note", `You blocked ${person.name}. Settings can unblock them.`));
    } else if (person.deleted) {
      parts.push(make("p", "messages__note", "This player deleted their account."));
    }
    this.draw(...parts);
    this.resize?.observe(lines);
    if (this.writer && !matchMedia?.("(pointer: coarse)").matches) this.writer.focus();
  }

  private conversationHead(key: Key, conversation: Conversation): HTMLElement {
    const person = conversation.with;
    if (!isPlayer(person)) {
      const head = this.head(person.name, this.face(person));
      // Which report it is about; the notices have nothing to add.
      if (person.userid === SUPPORT_SENDER) head.title = conversation.messages[0]?.subject ?? "";
      return head;
    }
    const who = person.deleted ? make("div", "messages__who") : buttonOf("messages__who", "", () => void openProfile({ container: modalLayer(), userid: person.userid }));
    if (!person.deleted) who.setAttribute("aria-label", `${person.name}'s profile`);
    const name = make("span", "messages__title", person.name);
    if (person.gm) name.prepend(gmBadge());
    else if (person.mod) name.prepend(modBadge());
    const words = make("span", "messages__words");
    words.append(name, make("span", "messages__sub", [onlineText(person.seen), person.level ? `Level ${person.level}` : ""].filter(Boolean).join(" · ")));
    who.append(this.face(person), words);
    const head = make("header", "messages__head");
    head.append(this.back(), who);
    if (person.deleted) return head;

    const visit = this.options.onVisit;
    const goThere = (): void =>
      void visit?.(person.userid).catch(() => this.say("That player's yard could not be opened."));
    if (visit) head.append(buttonOf("btn messages__visit", "Visit yard", goThere));
    const more = buttonOf("btn messages__more", "⋯", () => {
      menu.hidden = !menu.hidden;
      more.setAttribute("aria-expanded", String(!menu.hidden));
      if (!menu.hidden) menu.querySelector("button")?.focus();
    });
    more.setAttribute("aria-label", "More");
    more.setAttribute("aria-expanded", "false");
    const menu = make("div", "messages__menu");
    menu.hidden = true;
    const choice = (text: string, icon: Parameters<typeof gameIcon>[0], run: () => void, className = ""): HTMLButtonElement => {
      const button = buttonOf(`messages__choice ${className}`.trim(), "", () => {
        menu.hidden = true;
        more.setAttribute("aria-expanded", "false");
        run();
      });
      button.append(gameIcon(icon, { size: 24, decorative: true }), text);
      return button;
    };
    if (visit) menu.append(choice("Visit yard", "townhall", goThere, "messages__choice--visit"));
    menu.append(choice("Propose truce", "shield", () => this.proposeTruce(key, person)));
    if (!conversation.blocked) menu.append(choice(`Block ${person.name}`, "mute", () => this.askBlock(person), "messages__choice--block"));
    menu.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      menu.hidden = true;
      more.setAttribute("aria-expanded", "false");
      more.focus();
    });
    menu.addEventListener("focusout", (event) => {
      if (event.relatedTarget instanceof Node && (menu.contains(event.relatedTarget) || event.relatedTarget === more)) return;
      menu.hidden = true;
      more.setAttribute("aria-expanded", "false");
    });
    head.append(more, menu);
    return head;
  }

  private get all(): Line[] {
    return this.conversation ? linesOf([...this.older, ...this.conversation.messages], this.myId()) : [];
  }

  /** Draws the lines when anything in them changed; what the player scrolled to stays. */
  private drawLines(): void {
    const { lines, conversation } = this;
    if (!lines || !conversation) return;
    const key = JSON.stringify([this.moreOlder, [...this.older, ...conversation.messages].map((m) => [m.id, m.trucestate, m.truceexpire, m.migratestate, m.allianceinvite?.state])]);
    if (key === this.drawnKey) return;
    this.drawnKey = key;
    const now = this.now();
    const all = this.all;
    const nodes: HTMLElement[] = [];
    if (this.moreOlder) {
      const item = make("li", "messages__older");
      item.append(buttonOf("btn messages__retry", "Older messages", () => void this.loadOlder()));
      nodes.push(item);
    }
    let day = "";
    for (const line of all) {
      const label = dayLabel(line.time, now);
      if (label !== day) nodes.push(make("li", "messages__day", label));
      day = label;
      nodes.push(this.line(line, conversation, now));
    }
    if (all.length === 0) nodes.push(make("li", "messages__empty", `Say hello to ${conversation.with.name}.`));
    const fromEnd = lines.scrollHeight - lines.scrollTop;
    lines.replaceChildren(...nodes);
    if (this.picked) this.toPicked();
    else if (this.atEnd) this.toEnd();
    else lines.scrollTop = lines.scrollHeight - fromEnd;
  }

  private async loadOlder(): Promise<void> {
    const { conversation } = this;
    const oldest = this.older[0] ?? conversation?.messages[0];
    if (!conversation || !oldest) return;
    const turn = this.turn;
    try {
      const page = await this.api.open(conversation.with.userid, conversation.with.thread, oldest.id);
      if (this.stale(turn)) return;
      this.older = [...page.messages, ...this.older];
      this.moreOlder = page.more;
      this.atEnd = false;
      this.drawLines();
    } catch {
      if (!this.stale(turn)) this.say("Could not load older messages. Try again.");
    }
  }

  private line(line: Line, conversation: Conversation, now: number): HTMLLIElement {
    const person = conversation.with;
    const item = make("li", line.mine ? "messages__line messages__line--own" : "messages__line");
    item.dataset["message"] = line.id;
    if (line.mine) item.append(this.picture(this.myId(), conversation.me.pic, conversation.me.photo));
    else if (isPlayer(person)) item.append(this.picture(person.userid, person.pic, person.photo));
    else item.append(this.face(person));
    // The other player's name opens the strip with Report, as a name in the world chat does. An invite's set words are not theirs.
    const reportable = !line.mine && isPlayer(person) && !person.deleted && Boolean(line.text) && !line.allianceInvite;
    const by = reportable
      ? buttonOf("messages__by messages__by--pick", person.name, () => this.pick(line.id, person))
      : make("span", "messages__by", line.mine ? "You" : person.name);
    if (reportable) by.title = `${person.name}: report this message`;
    item.classList.toggle("messages__line--picked", line.id === this.picked);
    const time = make("time", "messages__at", clockText(line.time));
    time.dateTime = new Date(line.time * 1000).toISOString();
    item.append(by, time);
    // A bug report's subject says what the team is writing about.
    if (line.first && person.userid === SUPPORT_SENDER && line.subject && line.subject !== NO_SUBJECT) {
      item.append(make("strong", "messages__subject", line.subject));
    }
    const plate = this.plateFor(line, conversation, now);
    const answer = plate?.classList.contains("messages__tag");
    if (plate && answer) item.append(plate);
    // An alliance invite's plate says it all: its text would say it twice.
    if (line.text && !line.allianceInvite) {
      const text = make("p", "messages__text");
      text.append(...emojiNodes(line.text));
      item.append(text);
    }
    if (plate && !answer) item.append(plate);
    const { onShowOnMap } = this.options;
    if (line.notice && line.cell && onShowOnMap) {
      const cell = line.cell;
      item.append(buttonOf("btn messages__map", "Show on map", () => onShowOnMap(cell)));
    }
    return item;
  }

  /** A message's strip in the typing box's place; the same name again, or null, puts it away. */
  private pick(id: string | null, person?: Person): void {
    const next = id === this.picked ? null : id;
    this.picked = next;
    this.element.querySelector(".messages__strip")?.remove();
    for (const line of this.lines?.children ?? []) {
      line.classList.toggle("messages__line--picked", next !== null && (line as HTMLElement).dataset["message"] === next);
    }
    this.writer?.closeEmojis();
    if (this.writer) this.writer.element.hidden = next !== null;
    if (next === null || !person) return;
    this.element.append(reportStrip({ person, report: () => this.api.report(next), onClose: () => this.pick(null) }));
    this.toPicked();
  }

  /** The strip changes height with its step: the message it is about stays in sight. */
  private toPicked(): void {
    this.lines?.querySelector(".messages__line--picked")?.scrollIntoView?.({ block: "nearest" });
  }

  /* ── Requests ───────────────────────────────────────────────────────── */

  private plateFor(line: Line, conversation: Conversation, now: number): HTMLElement | null {
    if (line.type === "trucerequest") return this.trucePlate(line, conversation, now);
    if (line.invite) return this.invitePlate(line, conversation, now);
    if (line.allianceInvite) return this.alliancePlate(line, line.allianceInvite, conversation);
    if (!line.label) return null;
    // An answer: what it was, over its words.
    const tag = make("strong", "messages__tag", line.label);
    tag.dataset["type"] = line.type;
    return tag;
  }

  private trucePlate(line: Line, conversation: Conversation, now: number): HTMLElement {
    const name = conversation.with.name;
    const state = truceState(line.truce, now);
    // Replaced by a later request in the same thread, or too old for the server to know.
    if (!state) return requestCard({ title: "Truce request", state: "Over", tone: "muted", detail: "" });
    const card = truceCard(state, line.truce?.until ?? null, line.mine, name, now);
    const answer = async (accept: boolean): Promise<string | null> => {
      const reason = await this.answer(line, accept ? "truceaccept" : "trucereject", accept ? TRUCE_ACCEPT_TEXT : TRUCE_REJECT_TEXT);
      if (reason === null && accept) this.options.onTruceAccepted?.();
      return reason;
    };
    return requestCard({
      title: state === "active" ? "Truce" : "Truce request",
      state: card.label,
      tone: card.tone,
      detail: card.detail,
      ...(card.canAnswer && {
        actions: [
          { label: "Accept", style: "primary", run: () => answer(true) },
          { label: "Decline", style: "outline", run: () => answer(false) },
        ],
      }),
    });
  }

  private invitePlate(line: Line, conversation: Conversation, now: number): HTMLElement | null {
    const invite = line.invite!;
    const state = inviteState(invite, now);
    if (!state) return null;
    const name = conversation.with.name;
    const card = inviteCard(state, invite.until, line.mine, name, invite.cell, now, invite);
    const { cell } = invite;
    const { onShowOnMap } = this.options;
    const actions: RequestAction[] = [];
    if (line.current && card.canAnswer) {
      actions.push(
        {
          label: "Accept",
          style: "primary",
          run: async () => {
            node.replaceWith(this.priceChoice(line, conversation));
            return null;
          },
        },
        { label: "Decline", style: "outline", run: () => this.after(this.mail.declineInvite(line.threadid)) },
      );
      if (cell && onShowOnMap) {
        actions.push({
          label: "View on map",
          style: "outline",
          run: async () => {
            onShowOnMap(cell);
            return null;
          },
        });
      }
    } else if (line.current && card.canWithdraw) {
      actions.push({
        label: "Withdraw",
        style: "outline",
        run: async () => {
          const reason = await this.answer(line, "migraterevoke", INVITE_WITHDRAW_TEXT);
          if (reason === null) this.options.onInviteChanged?.();
          return reason;
        },
      });
    }
    const node = requestCard({ title: "Invitation to move", state: card.label, tone: card.tone, detail: card.detail, actions });
    return node;
  }

  /**
   * Accept's second step: the price, and one press that pays it, in resources
   * or in Shiny, and moves (the owner's rule); Back shows the invitation again.
   * While the player's Shiny is locked only resources are offered. When the price went up
   * meanwhile nothing was charged, and the plate asks again with the new one:
   * `changed` is the server's words for that.
   */
  private priceChoice(line: Line, conversation: Conversation, price?: MovePrice, changed = ""): HTMLElement {
    const { shared, cell } = line.invite!;
    const prices = price ?? invitedMovePrice(shared);
    const locked = shinyLocked();
    const pay = (payment: MovePayment): RequestAction => ({
      label: invitePayLabel(prices, payment),
      style: "primary",
      run: async () => {
        const result = await this.mail.acceptInvite(line.threadid, payment, prices[payment]);
        if (!result.ok) {
          if (result.price === undefined || result.price === prices[payment]) return result.reason;
          node.replaceWith(this.priceChoice(line, conversation, { ...prices, [payment]: result.price }, result.reason));
          return null;
        }
        this.options.onInviteAccepted?.(result.coords);
        this.reload();
        return null;
      },
    });
    const node = requestCard({
      title: "Invitation to move",
      state: changed ? "New price" : INVITE_PAY_STATE,
      tone: "info",
      detail: (changed ? `${changed} ` : "") + invitePayDetail(prices, shared, conversation.with.name, cell, locked),
      actions: [
        // First, where Accept was: a double tap on Accept must not pay and move.
        {
          label: "Back",
          style: "outline",
          wide: !locked,
          run: async () => {
            this.drawnKey = "";
            this.drawLines();
            return null;
          },
        },
        pay("resources"),
        ...(locked ? [] : [pay("shiny")]),
      ],
    });
    return node;
  }

  private alliancePlate(line: Line, invite: MailAllianceInvite, conversation: Conversation): HTMLElement {
    const alliance = invite.allianceName ?? "an alliance";
    const other = conversation.with.name;
    const look = ALLIANCE_LOOK[invite.state];
    const { id } = invite;
    const answer = async (accept: boolean): Promise<string | null> => {
      const result = await (this.options.allianceApi ?? allianceApi).answerInvite(id!, accept);
      if (!result.ok) return result.message;
      if (accept) this.options.onAllianceJoined?.();
      this.reload();
      return null;
    };
    const node = requestCard({
      title: "Alliance invite",
      state: line.mine && invite.state === "pending" ? "Waiting" : look.label,
      tone: look.tone,
      detail:
        invite.state === "closed"
          ? `The invite to ${alliance} can no longer be answered.`
          : line.mine
            ? `You invited ${other} to ${alliance}.`
            : `${other} invites you to ${alliance}.`,
      ...(invite.state === "pending" &&
        !line.mine &&
        id !== null && {
          actions: [
            { label: "Accept", style: "primary" as const, run: () => answer(true) },
            { label: "Decline", style: "outline" as const, run: () => answer(false) },
          ],
        }),
    });
    if (invite.allianceImage !== null) {
      const shield = make("img", "mail-request__shield");
      shield.src = shieldUrl(invite.allianceImage, "medium");
      shield.alt = "";
      shield.decoding = "async";
      node.querySelector(".mail-request__head")?.prepend(shield);
    }
    return node;
  }

  /** Answers a request in its own thread, with what the player typed or the usual words. */
  private async answer(line: Line, type: NonNullable<Outgoing["type"]>, words: string): Promise<string | null> {
    const typed = this.writer?.text ?? null;
    const result = await this.mail.send({
      threadid: line.threadid,
      targetid: this.conversation?.with.userid ?? 0,
      subject: line.subject || NO_SUBJECT,
      message: typed ?? words,
      type,
    });
    if (!result.ok) return result.reason;
    if (typed !== null) this.writer?.clear();
    this.reload();
    return null;
  }

  private async after(done: Promise<{ readonly ok: true } | { readonly ok: false; readonly reason: string }>): Promise<string | null> {
    const result = await done;
    if (!result.ok) return result.reason;
    this.reload();
    return null;
  }

  private reload(): void {
    if (this.view.kind === "conversation" && !this.destroyed) void this.load(this.view.key);
  }

  private async send(key: Key, message: { message: string }): Promise<string | null> {
    const thread = this.conversation?.replyThread ?? 0;
    const last = this.conversation?.messages.filter((one) => Number(one.threadid) === thread).at(-1);
    const result = await this.mail.send({ threadid: thread, targetid: key.userid, subject: last?.subject || NO_SUBJECT, ...message });
    if (!result.ok) return result.reason;
    await this.load(key);
    return null;
  }

  private askBlock(person: Person): void {
    const ask = make("div", "messages__ask");
    ask.setAttribute("role", "alertdialog");
    ask.setAttribute("aria-label", `Block ${person.name}`);
    const words = make("p", "messages__ask-words", `Block ${person.name}? They cannot write to you or be your friend, and this conversation goes.`);
    const no = buttonOf("btn", "Cancel", () => ask.remove());
    const yes = buttonOf("btn btn--danger", "Block", () => {
      yes.disabled = true;
      (this.options.block ?? blockPlayer)(person.userid).then(
        () => void this.showList(),
        (error: unknown) => {
          yes.disabled = false;
          words.textContent = settingsFailure(error);
        },
      );
    });
    ask.append(words, yes, no);
    this.element.querySelector(".messages__ask")?.remove();
    this.element.append(ask);
    no.focus();
  }

  /* ── The two forms: a truce and an invitation to move ───────────────── */

  private proposeTruce(key: Key, person: Person): void {
    const requests = this.all.filter((line) => line.truce !== null);
    const now = this.now();
    // Why not, said rather than a dead button: one runs or waits, or their No is under two days old.
    for (const line of requests) {
      const state = truceState(line.truce, now);
      if (state && !canPropose(state, line.truce?.until ?? null, line.mine, now)) {
        this.say(truceCard(state, line.truce?.until ?? null, line.mine, person.name, now).detail);
        return;
      }
    }
    const thread = this.conversation?.truceThread ?? 0;
    this.showTruceForm(person, (message) =>
      this.mail.send({ threadid: thread, targetid: key.userid, subject: NO_SUBJECT, message, type: "trucerequest" }),
    );
  }

  /** From a map: a truce with the owner of a yard. */
  openTruce(to: TruceTarget): void {
    this.showTruceForm(to, (message) => this.mail.requestTruce(to.baseid, message));
  }

  private showTruceForm(to: MessageTarget, send: (message: string) => ReturnType<MailApi["send"]>): void {
    this.setView({ kind: "form" });
    const about = make(
      "p",
      "messages__about",
      `If ${to.name} accepts, neither of you can attack the other's yards or outposts for ${TRUCE_DAYS} days. They have ${REQUEST_DAYS} days to answer.`,
    );
    this.drawForm(`Truce with ${to.name}`, [about], TRUCE_REQUEST_TEXT, "Send", async (text) => {
      const result = await send(text);
      if (!result.ok) return result.reason;
      void this.open(to);
      return null;
    });
  }

  /** From the map: an invitation to move onto one of the player's outposts. */
  openInvite(target: InviteTarget): void {
    if (target.to) this.showInviteForm({ ...target, to: target.to });
    else void this.showPeople(target);
  }

  private showInviteForm(target: InviteTarget & { readonly to: MessageTarget }): void {
    this.setView({ kind: "form" });
    const { to, outposts } = target;
    if (outposts.length === 0) {
      this.draw(this.head(`Invite ${to.name}`), this.plate(this.emptyNote("You have no outpost to invite anyone to.")));
      return;
    }
    const pick = (caption: string, choices: readonly (readonly [string, string])[]) => {
      const label = make("label", "messages__field");
      const select = make("select", "messages__select");
      for (const [value, text] of choices) select.append(new Option(text, value));
      label.append(make("span", "messages__caption", caption), select);
      return { label, select };
    };
    const onto = pick("Onto", outposts.map((one) => [one.baseid, `Outpost at (${one.cell.col}, ${one.cell.row})`]));
    // Their own choice, paid only when it is accepted; no Shiny while theirs is locked.
    let prices = INVITE_PRICE;
    const ways: readonly MovePayment[] = shinyLocked() ? ["resources"] : ["resources", "shiny"];
    const pay = pick("You pay", ways.map((way) => [way, movePriceText(prices[way], way)]));
    const payment = (): MovePayment => (pay.select.value === "shiny" ? "shiny" : "resources");
    // Said before they send it: accepting would fail while their storage cannot hold their share.
    const storage = make("p", "messages__about messages__storage");
    const showStorage = (): void => {
      const share = prices.resources;
      storage.hidden = payment() === "shiny" || !storageTooSmall(target.held, share, target.storage);
      storage.textContent = storage.hidden ? "" : storageBelowText("Your share", share, target.storage);
    };
    pay.select.addEventListener("change", showStorage);
    showStorage();
    const about = make("p", "messages__about", INVITE_ABOUT);
    const tick = make("input", "messages__tick");
    tick.type = "checkbox";
    const warning = make("label", "messages__warning");
    warning.append(tick, make("span", "", INVITE_WARNING));
    this.drawForm(`Invite ${to.name} to move`, [onto.label, pay.label, storage, warning, about], INVITE_TEXT, "Send", async (text) => {
      if (!tick.checked) return "Tick the box first: the outpost is replaced if they accept.";
      const way = payment();
      const result = await this.mail.send({
        threadid: 0,
        targetid: to.userid,
        subject: INVITE_SUBJECT,
        message: text,
        type: "migraterequest",
        baseid: onto.select.value,
        hostpayment: way,
        hostprice: prices[way],
      });
      if (!result.ok) {
        // The price went up since this page was opened: the form shows the new one, to send again.
        prices = { ...prices, [way]: result.price ?? prices[way] };
        pay.select.selectedOptions[0]!.textContent = movePriceText(prices[way], way);
        showStorage();
        return result.reason;
      }
      this.options.onInviteChanged?.();
      void this.open(to);
      return null;
    });
  }

  private drawForm(title: string, fields: readonly HTMLElement[], words: string, label: string, send: (text: string) => Promise<string | null>): void {
    const plate = this.plate(...fields);
    plate.classList.add("messages__form");
    this.writer = new MessageWriter({
      label,
      name: "Your message",
      placeholder: "Your message",
      initial: words,
      ...(this.options.onTyping && { onTyping: this.options.onTyping }),
      send,
    });
    this.draw(this.head(title), plate, this.writer.element);
  }

  /* ── Pieces ─────────────────────────────────────────────────────────── */

  private setView(view: View): void {
    this.turn += 1;
    this.view = view;
    this.conversation = null;
    this.older = [];
    this.moreOlder = false;
    this.atEnd = true;
    this.picked = null;
    this.lines = null;
    this.resize?.disconnect();
    this.writer?.destroy();
    this.writer = null;
  }

  private toEnd(): void {
    if (this.lines) this.lines.scrollTop = this.lines.scrollHeight;
    this.atEnd = true;
  }

  private stale(turn: number): boolean {
    return this.destroyed || turn !== this.turn;
  }

  private draw(...parts: HTMLElement[]): void {
    this.element.replaceChildren(...parts);
  }

  private plate(...inside: HTMLElement[]): HTMLElement {
    const plate = make("div", "messages__plate");
    plate.append(...inside);
    return plate;
  }

  private emptyNote(text: string, button?: HTMLElement): HTMLElement {
    const note = make("div", "messages__empty");
    note.append(gameIcon("mail", { size: 32, decorative: true }), make("span", "", text));
    if (button) note.append(button);
    return note;
  }

  private back(): HTMLButtonElement {
    const back = buttonOf("messages__back", "‹", () => void this.showList());
    back.setAttribute("aria-label", "Back to all messages");
    return back;
  }

  private head(title: string, face?: HTMLElement): HTMLElement {
    const head = make("header", "messages__head");
    head.append(this.back(), ...(face ? [face] : []), make("h3", "messages__title", title));
    return head;
  }

  /** A line of the game's own over the box, until something else is said or opened. */
  private say(text: string): void {
    this.element.querySelector(".messages__say")?.remove();
    const say = make("p", "messages__say", text);
    say.setAttribute("role", "status");
    say.append(buttonOf("messages__say-ok", "OK", () => say.remove()));
    this.element.querySelector(".messages__plate")?.after(say);
  }
}
