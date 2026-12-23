import { mailApi, type LatestMail, type MailApi, type MailStatus } from "@/api/mail";
import { setPepeOn } from "@/game/emoji/pepeSwitch";
import { friendsStore } from "@/game/friends/friendsStore";
import type { MailContact } from "@/game/mail/mailbox";
import { SUPPORT_SENDER } from "@/game/mail/mailbox";
import { MailWatch, type AlertMemory, type MailChat, type PageVisibility } from "@/game/mail/mailWatch";
import type { ChatMessages } from "@/ui/chat/ChatBox";
import type { WorldChatBox } from "@/ui/chat/WorldChatBox";
import { MessagesPane, type InviteTarget, type MessagesPaneOptions, type MessageTarget, type TruceTarget } from "./MessagesPane";
import { MessageToast } from "./MessageToast";

/**
 * A screen's way into the player's messages (beta 13; the Mail button and its
 * window before): the chat's Messages tab, its unread number, and the pop-up
 * for a new message. The Message buttons on profiles, friends, the
 * leaderboard and the maps come here, and the chat opens on the conversation.
 *
 * New messages are heard as before (`game/mail/mailWatch.ts`): the chat
 * connection says "something came", with nothing in it, and the game asks the
 * server as the signed-in player. The number is the server's own count.
 */

/** Under this many px of screen a phone's half sheet is too low for a conversation (Safari's bars on an iPhone: 664). */
const SHORT_PHONE = 760;

export interface MessagesDoorOptions extends Omit<MessagesPaneOptions, "onUnread" | "mail" | "onTyping" | "onConversation"> {
  /** Where the pop-up goes: the scene's overlay content. */
  readonly container: HTMLElement;
  /** Before the chat opens for it: the scene closes what is in the way. */
  readonly onOpen?: () => void;
  /** An "attacked your yard" pop-up was pressed: the list of attacks. */
  readonly onOpenAttacks?: () => void;
  readonly mail?: MailApi;
  readonly live: {
    readonly chat: MailChat;
    /** For a test: the pop-up memory, the page and the timings. */
    readonly memory?: AlertMemory;
    readonly page?: PageVisibility;
    readonly pollMs?: number;
    readonly nudgeDelayMs?: number;
  };
}

/** The shared friends list, fetched afresh, as people to write to. */
const listedFriends = async (): Promise<readonly MailContact[]> => {
  await friendsStore.refresh();
  return friendsStore.friends.map((friend) => ({ userid: friend.userid, name: friend.username }));
};

export class MessagesDoor {
  /** For the chat box's options. */
  readonly tab: ChatMessages;
  readonly toast = new MessageToast();
  readonly watch: MailWatch;
  private readonly pane: MessagesPane;
  private box: WorldChatBox | null = null;
  private count = 0;

  constructor(private readonly options: MessagesDoorOptions) {
    const { container, onOpen: _open, onOpenAttacks: _attacks, live, ...pane } = options;
    this.pane = new MessagesPane({
      friends: listedFriends,
      ...pane,
      onUnread: (count) => this.show(count),
      onTyping: () => this.box?.current?.typing(),
      // Its head and its box leave a short phone's half sheet two lines: full height at once.
      onConversation: () => {
        if (window.innerHeight < SHORT_PHONE) this.box?.current?.typing();
      },
    });
    this.tab = this.pane;
    container.append(this.toast.element);
    const api = options.mail ?? mailApi;
    this.watch = new MailWatch({
      status: () => (api.status ? api.status() : Promise.reject(new Error("no status"))),
      onStatus: (status, alert) => this.heard(status, alert),
      ...live,
    });
    this.watch.start();
  }

  /** The chat box holding the tab. */
  attach(box: WorldChatBox | null): void {
    this.box = box;
    box?.setUnreadMessages(this.count);
  }

  get unread(): number {
    return this.count;
  }

  /** The list of people. */
  open(): void {
    this.reveal();
    void this.pane.showList();
  }

  /** The conversation with a player. */
  openWith(to: MessageTarget & { readonly thread?: number }): void {
    this.reveal();
    void this.pane.open(to);
  }

  /** A truce proposed to the owner of a yard the map showed (#203). */
  openTruce(to: TruceTarget): void {
    this.reveal();
    this.pane.openTruce(to);
  }

  /** An invitation to move onto one of the player's outposts, from the map (#205). */
  openInvite(target: InviteTarget): void {
    this.reveal();
    this.pane.openInvite(target);
  }

  destroy(): void {
    this.watch.stop();
    this.toast.destroy();
    this.pane.destroy();
    this.box = null;
  }

  private reveal(): void {
    this.toast.hide();
    this.options.onOpen?.();
    this.box?.showMessages();
  }

  private show(count: number): void {
    this.count = count;
    this.box?.setUnreadMessages(count);
  }

  private heard(status: MailStatus, alert: LatestMail | null): void {
    setPepeOn(status.pepe);
    this.show(status.messages);
    if (!alert) return;
    // With the tab up, the list or the conversation shows it.
    if (this.box?.showsMessages && !alert.attack) {
      this.pane.refresh();
      return;
    }
    this.toast.show(alert, () => {
      if (alert.attack && this.options.onOpenAttacks) this.options.onOpenAttacks();
      else this.openWith({ userid: alert.from, name: alert.name, ...(alert.from === SUPPORT_SENDER && { thread: alert.threadid }) });
    });
  }
}
