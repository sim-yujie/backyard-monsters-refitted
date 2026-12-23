import { onWorldChatChange, worldChatOn } from "@/game/chat/worldChatSetting";
import { ChatBox, type ChatBoxOptions } from "./ChatBox";

/**
 * World chat's place on a screen, following the player's "World chat" switch
 * (owner, 1 Nov 2026): the chat box while it is on, nothing at all while it is
 * off. Turned on again, the box comes back in the same place without a reload.
 *
 * With a Messages tab (beta 13) the box stays when world chat is off, holding
 * that tab alone: messages are not world chat, and had their own button.
 *
 * The connection follows the same switch on its own (`worldChat`); this is
 * only the box.
 */
export class WorldChatBox {
  private box: ChatBox | null = null;
  /** Stepped aside for something that takes the screen (the planner). */
  private hidden = false;
  /** Where the box goes, so one made later sits where the first one did. */
  private readonly anchor: Comment;
  private readonly stopListening: () => void;
  /** The second tab's listeners and whether it is offered, kept for a box made later. */
  private readonly pageListeners = new Set<(page: string | null) => void>();
  private pageAvailable = true;
  private on: boolean | null = null;
  private unread = 0;

  constructor(private readonly options: ChatBoxOptions) {
    this.anchor = document.createComment("world chat");
    options.container.append(this.anchor);
    this.sync(worldChatOn());
    this.stopListening = onWorldChatChange((on) => this.sync(on));
  }

  /** The box, while world chat is on. */
  get current(): ChatBox | null {
    return this.box;
  }

  setOpen(open: boolean, page?: string): void {
    this.box?.setOpen(open, page);
  }

  /** Opens the chat on its Messages tab. */
  showMessages(): void {
    this.box?.showMessages();
  }

  get showsMessages(): boolean {
    return this.box?.showsMessages ?? false;
  }

  setUnreadMessages(count: number): void {
    this.unread = count;
    this.box?.setUnreadMessages(count);
  }

  /** The open chat's second tab's page (`ChatBoxOptions.page`), while world chat is on. */
  get pageElement(): HTMLElement | null {
    return this.box?.pageElement ?? null;
  }

  /** Calls back with the tab the open chat shows (null folded, or world chat off); returns the stop. */
  onPage(listener: (page: string | null) => void): () => void {
    this.pageListeners.add(listener);
    return () => this.pageListeners.delete(listener);
  }

  /** Whether the second tab is offered (`ChatBox.setPageAvailable`). */
  setPageAvailable(available: boolean): void {
    this.pageAvailable = available;
    this.box?.setPageAvailable(available);
  }

  /** Steps aside while something else takes the screen (the planner). */
  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    this.box?.setHidden(hidden);
  }

  destroy(): void {
    this.stopListening();
    this.box?.destroy();
    this.box = null;
    this.pageListeners.clear();
    this.anchor.remove();
  }

  private sync(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    const open = this.box?.showsMessages ?? false;
    this.box?.destroy();
    this.box = null;
    if (!on && !this.options.messages) return;
    const box = new ChatBox({ ...this.options, messagesOnly: !on });
    this.anchor.after(box.element);
    box.setHidden(this.hidden);
    box.setPageAvailable(this.pageAvailable);
    box.setUnreadMessages(this.unread);
    box.onPage((page) => {
      for (const listener of this.pageListeners) listener(page);
    });
    this.box = box;
    if (open) box.showMessages();
  }
}
