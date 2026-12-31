import { modalLayer } from "@/ui/events/WhatsNewDialog";
import { openProfile } from "@/ui/profile/ProfileDialog";
import { cardProfileOf } from "@/ui/profile/titles";
import { playerCard } from "@/ui/card/playerCard";
import type { ShownTitle } from "@/api/titles";
import { ApiError } from "@/api/http";
import type { ChatApi } from "@/api/chat";
import {
  ALLIANCE_ROOM,
  ChatStatus,
  shownPin,
  visibleEntries,
  type ChatEntry,
  type ChatLine,
  type ChatPin,
  type ChatRoom,
  type ChatSession,
  type ChatState,
} from "@/game/chat/chatSession";
import { countryLabel, countryName } from "@/game/account/countries";
import { countryLabelNodes } from "@/ui/countryFlag";
import { shieldUrl } from "@/game/alliance/allianceRules";
import { allianceOpener } from "@/game/alliance/allianceView";
import { allianceTradeOn, TRADE_OFF_TITLE } from "@/game/alliance/tradeSwitch";
import { icon } from "@/ui/icons";
import { gameIcon, type GameIconName } from "@/ui/gameIcon";
import { BanSheet } from "@/ui/moderation/banForm";
import { isModerator } from "@/ui/moderation/modStatus";
import { addFriendButton } from "@/ui/friends/AddFriendButton";
import { playerPicture, showPlayerPicture } from "@/game/playerPicture";
import type { FriendsApi } from "@/api/friends";
import type { FriendRelations } from "@/game/friends/friendRelations";
import "@/ui/styles/chat.css";
import "@/ui/styles/chat-ticker.css";
import { isPhoneLayout } from "@/ui/phoneLayout";
import { EmojiField } from "@/ui/emoji/emojiField";
import { cutLine, LINE_STORED, withEmojis } from "@/game/emoji/emojiText";
import {
  CHAT_TICKER,
  CHAT_TICKER_TEXT,
  atNodes,
  levelOf,
  mentions,
  nameOnly,
} from "./chatTicker";

/**
 * The yard's world chat box (#282): a see-through box in the top-left corner
 * showing the room's last few lines, which opens to the whole room and an
 * input. On a phone it folds to a one-line strip.
 *
 * Folded, nothing in it takes a click but its "World chat" tab, so the yard
 * under the lines can still be tapped. Open, a player's name opens a strip of
 * what can be done about them: add them as a friend (owner, 8 Nov 2026), mute
 * or unmute (the server's ignore list), view their yard, or report the line;
 * their name in the strip opens their profile. Muted players' lines leave the box.
 * The strip's buttons are painted icons with a tiny word under them, which a
 * phone drops (owner, 8 Nov: "consider using icon rather than words").
 *
 * The box only draws the session's state and calls back; the connection is
 * `game/chat/chatSession.ts`'s, and outlives the box. A new line is added on
 * its own, the oldest dropped as the room's history fills; every line is
 * drawn afresh only when the room, the mute list or the box's opening changes.
 *
 * A player whose country has a room (owner 3 Nov 2026) gets a second tab
 * beside Global in the open box; Global stays the default and carries a short
 * line saying it is in English.
 *
 * A player in an alliance (beta 7, design v5 §7c) gets the Alliance room
 * between them: Global | Alliance | Country, its tab the alliance's own
 * shield. Its automatic lines (joins, leaves, under-attack alerts) read as
 * plain notes, an alert with a Map button that opens the map on the yard.
 * Lines there cannot be reported (members kick instead; the server takes no
 * alliance reports). One of its messages may be pinned (beta 14): a line of
 * its own over the room, tapped to read it whole. The Leader and Officers pin
 * from a message's strip, their own messages' too, and unpin there or on the pin.
 */

export interface ChatBoxOptions {
  readonly session: ChatSession;
  readonly api: ChatApi;
  readonly container: HTMLElement;
  /** Opens a player's yard read-only; the scene finds it and goes there. */
  readonly onViewYard: (userId: number) => Promise<void>;
  /** An under-attack alert's Map button: opens Map Room 2 on that cell. Absent: no button. */
  readonly onShowOnMap?: (cell: { readonly x: number; readonly y: number }) => void;
  /** The friend request flow behind Add friend; the game's own unless a test swaps it. */
  readonly friends?: { readonly api?: FriendsApi; readonly relations?: FriendRelations };
  /** The Ticker Dock (`chatTicker.ts`) or the old box; {@link CHAT_TICKER} unless a test picks. */
  readonly ticker?: boolean;
  /**
   * A second tab beside Chat in the open chat (the new HUD's My yards, owner
   * 16 Dec 2026): its page ({@link ChatBox.pageElement}) holds what another
   * part of the screen puts there. Chat is the tab shown on opening.
   */
  readonly page?: ChatPage;
  /** The Messages tab, last in the rooms' row (owner, beta 13): a player's conversations. */
  readonly messages?: ChatMessages;
  /** World chat is switched off: the box holds the Messages tab alone. */
  readonly messagesOnly?: boolean;
  /** On a map: no dock and no yard switcher to keep clear of, the map's own tools instead. */
  readonly onMap?: boolean;
}

/** What the Messages tab shows, kept by its maker (`ui/messages/MessagesDoor.ts`) while the box comes and goes. */
export interface ChatMessages {
  readonly element: HTMLElement;
  /** The tab came up, or went (another room, the chat folded). */
  setShown(shown: boolean): void;
  focus(): void;
}

/** The Messages tab's words. */
export const MESSAGES_TEXT = {
  tab: "Messages",
  unread: (count: number): string => (count === 1 ? "1 unread message" : `${count} unread messages`),
} as const;

/** The open chat's second tab: its id and its word. */
export interface ChatPage {
  readonly id: string;
  readonly label: string;
}

/** The open chat's own tab: the rooms, the lines and the input. */
export const CHAT_PAGE = "chat";

/** How far a phone's open chat sheet is pulled up: half way (the dock stays usable) or the whole screen. */
export type ChatSheet = "half" | "full";

/** Pixels a finger moves before a press on the sheet's head counts as a drag. */
const DRAG_SLOP = 8;
/** Pixels a drag must cover to move the sheet a step up or down. */
export const SHEET_FLICK = 60;
/** The shortest a sheet is drawn while dragged down: its head and a line. */
const SHEET_MIN_DRAG = 96;
/** The room the window's sign takes above a full sheet (chat-ticker.css `--tk-sign-room`). */
const SHEET_SIGN_ROOM = 26;
/** Keyboard heights under this are the browser's own bars coming and going. */
const KEYBOARD_MIN = 80;
/** Lines scrolled this close to the newest (px) count as read to the newest, and follow new ones. */
const END_SLACK = 24;

/**
 * Whether a half sheet leaves room for a conversation: not on a phone on its
 * side (500 px tall or less), where half way up showed about one line
 * (astra, 16 Dec 2026). There the ticker opens the full sheet.
 */
export const halfSheetFits = (): boolean => typeof window === "undefined" || window.innerHeight > 500;

/**
 * Where a phone's chat sheet settles after its head is dragged `pulled`
 * pixels up (negative: down): a step up or down per {@link SHEET_FLICK},
 * two steps for a long drag; null is folded back to the ticker.
 */
export const sheetAfterDrag = (from: ChatSheet, pulled: number): ChatSheet | null => {
  const steps = ["fold", "half", "full"] as const;
  const at = steps.indexOf(from);
  const by = Math.abs(pulled) < SHEET_FLICK ? 0 : Math.abs(pulled) < SHEET_FLICK * 4 ? 1 : 2;
  const next = steps[Math.max(0, Math.min(2, at + Math.sign(pulled) * by))] ?? "fold";
  return next === "fold" ? null : next;
};

/**
 * How long the Mute ask's own Mute button waits before it counts (ms): the
 * second tap of a double tap on the strip's Mute can land on it.
 */
export const MUTE_ASK_ARM_MS = 400;

/** The strip's words: each button's tooltip and screen-reader name, and its tiny label. */
export const CHAT_STRIP_TEXT = {
  profile: (name: string): string => `${name}'s profile`,
  mute: "Mute",
  /** Mute asks once more first, for a slipped finger (owner, 18 Dec 2026); Unmute does not. */
  muteAsk: (name: string): string => `Mute ${name}? You won't see their messages.`,
  cancel: "Cancel",
  unmute: "Unmute",
  viewYard: "View yard",
  report: "Report",
  ban: "Ban",
  pin: "Pin",
  unpin: "Unpin",
  /** Pin's tooltip while another message is up: there is one pin, so it goes. */
  replacePin: "Pin this message in place of the one pinned now",
} as const;

/** The pinned message's words (beta 14). */
export const CHAT_PIN_TEXT = {
  open: "Pinned message: read it all",
  close: "Pinned message: fold it up",
  said: (when: string, by: string | null): string => (by ? `${when} · Pinned by ${by}` : when),
  unpin: "Unpin",
} as const;

/** When a pinned message was said, in the player's own time: "31 Dec, 20:05". */
const saidAt = (ts: number): string =>
  new Date(ts).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** The Alliance room's words: its tab, and an alert's map button (word and tooltip). */
export const ALLIANCE_ROOM_TEXT = {
  tab: "Alliance",
  map: "Map",
  showOnMap: (cell: { readonly x: number; readonly y: number }): string => `Show on map (${cell.x}, ${cell.y})`,
  /** A trade request line's button: opens the Trade tab on that request (design v5 §7c). */
  trade: "Trade",
  tradeTitle: "Open this request in the Trade tab",
} as const;

/** What the open box says under the lines while the room is not joined. */
export const statusText = (status: ChatStatus): string | null => {
  switch (status) {
    case ChatStatus.CONNECTING:
      return "Connecting to world chat…";
    case ChatStatus.RECONNECTING:
      return "Reconnecting…";
    case ChatStatus.SIGNED_OUT:
      return "World chat is taking a nap. It will be back when your yard reloads.";
    case ChatStatus.ELSEWHERE:
      return "World chat is open in another window.";
    case ChatStatus.OFF:
      return "World chat is off.";
    default:
      return null;
  }
};

/** A finger rather than a mouse: a phone or a tablet. */
const coarsePointer = (): boolean =>
  typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

/** Global's tab. */
export const GLOBAL_LABEL = "\u{1F310} Global";

/** Global's tab in the Ticker Dock, whose header row has no room for the globe. */
export const TICKER_GLOBAL_LABEL = "Global";

/** What a room's tab says: "🌐 Global", "Alliance" (beside its shield) or "🇵🇭 Philippines". */
export const roomLabel = (room: ChatRoom): string =>
  room.kind === "alliance"
    ? ALLIANCE_ROOM_TEXT.tab
    : room.kind === "country" && room.country
      ? countryLabel(room.country)
      : GLOBAL_LABEL;

/** The Alliance room's tab: the alliance's own painted shield, then "Alliance". */
const allianceLabelNodes = (room: ChatRoom): Node[] => {
  const shield = document.createElement("img");
  shield.className = "chat-box__shield";
  shield.src = shieldUrl(room.alliance?.image ?? 1, "small");
  shield.alt = "";
  shield.width = 18;
  shield.height = 18;
  return [shield, document.createTextNode(ALLIANCE_ROOM_TEXT.tab)];
};

const MESSAGES_TAB = "messages";

/** The Messages tab, its unread number at its corner. */
const messagesTab = (): HTMLButtonElement => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "chat-box__room chat-box__room--messages";
  button.setAttribute("role", "tab");
  button.dataset["room"] = MESSAGES_TAB;
  const count = document.createElement("span");
  count.className = "chat-box__room-count";
  count.hidden = true;
  button.append(MESSAGES_TEXT.tab, count);
  return button;
};

/** The line at the top of Global: English there, and the country room for the player's own language. */
export const globalRuleText = (hasCountryRoom: boolean): string =>
  hasCountryRoom
    ? "Global chat is in English. Use your country chat for your own language."
    : "Global chat is in English.";

/** Ticker Dock: Global's line, short enough for a phone's row (astra, 16 Dec 2026). */
export const tickerRuleText = (hasCountryRoom: boolean): string =>
  hasCountryRoom ? "Global: English · your language: flag tab" : "Global: English";

/** What the chat filter puts where it cut a link (`services/chat/chatFilter.ts` `LINK_REMOVED`). */
export const LINK_REMOVED = "[link removed]";

/** A line's words as text, the chat filter's "[link removed]" marked so it reads as the game's, not the player's. */
export const bodyNodes = (text: string): Node[] =>
  text.split(LINK_REMOVED).flatMap((part, at) => {
    const nodes: Node[] = [];
    if (at > 0) {
      const cut = document.createElement("span");
      cut.className = "chat-line__cut";
      cut.textContent = LINK_REMOVED;
      nodes.push(cut);
    }
    if (part) nodes.push(document.createTextNode(part));
    return nodes;
  });

const REPORTED_TEXT = "Thanks. The moderators will take a look.";
const REPORT_FAILED_TEXT = "That report could not be sent. Try again in a moment.";
const NO_YARD_TEXT = "That player's yard could not be opened.";

/**
 * How many of `before`'s newest entries start `after`, when `after` is
 * `before` with entries dropped from the front and added at the end (the
 * session's only change to a room's entries); null when it is anything else.
 */
const keptOf = (before: readonly ChatEntry[], after: readonly ChatEntry[]): number | null => {
  const last = before.at(-1);
  if (last === undefined) return null;
  const kept = after.lastIndexOf(last) + 1;
  return kept > 0 && after[0] === before[before.length - kept] ? kept : null;
};

/** The server's own words for a refusal, when it sent some. */
const failureText = (error: unknown, fallback: string): string =>
  error instanceof ApiError && typeof error.code === "string" && error.code
    ? error.code
    : fallback;

export class ChatBox {
  readonly element: HTMLElement;

  private readonly tab: HTMLButtonElement;
  private readonly tabLabel: HTMLElement;
  private readonly dot: HTMLElement;
  /** Global and the country room's tabs, shown open when there are two. */
  private readonly rooms: HTMLElement;
  /** "Global chat is in English", over Global's lines. */
  private readonly rule: HTMLElement;
  /** The Alliance room's pinned message, over its lines; hidden while there is none. */
  private readonly pin: HTMLElement;
  /** The pin shown whole rather than on its one line. */
  private pinOpen = false;
  /** What the pin was last drawn from. */
  private pinKey = "";
  private readonly lines: HTMLOListElement;
  private readonly status: HTMLElement;
  private readonly statusText: HTMLElement;
  private readonly reconnect: HTMLButtonElement;
  private readonly player: HTMLElement;
  private readonly form: HTMLFormElement;
  private readonly input: HTMLTextAreaElement;
  private readonly send: HTMLButtonElement;
  private readonly unsubscribe: () => void;

  /** The Ticker Dock's look (`chatTicker.ts`); the old box when false. */
  private readonly ticker: boolean;
  /** Ticker Dock: the folded ticker's two newest lines, inside the tab. */
  private readonly tickerLines: HTMLElement | null = null;
  /** Ticker Dock: how many lines came in since the chat was folded. */
  private readonly badge: HTMLElement | null = null;
  /** Ticker Dock: one of those lines names the player. */
  private readonly ping: HTMLElement | null = null;
  /** Ticker Dock: the open chat's head, a game window's: its sign, its close disc and (a phone's sheet) its grip. */
  private readonly head: HTMLElement | null = null;
  private readonly closeButton: HTMLButtonElement | null = null;
  /** Ticker Dock on a phone: how far the bottom sheet is pulled up while open. */
  private sheet: ChatSheet = "half";
  /** A drag of the sheet's head (or the folded ticker) under way. */
  private drag: { readonly id: number; readonly y: number; readonly height: number; moved: boolean; readonly from: "head" | "tab" } | null = null;
  /** The press that ended a drag of the ticker: its click must not open the chat again. */
  private dragged = false;
  /** Whether the lines were last scrolled to the newest. */
  private atEnd = true;
  /** A scroll to the newest line waiting for the next frame ({@link scrollToEndSoon}). */
  private scrollFrame: number | null = null;
  /** Where a finger on the lines came down (its clientY), or null: a line coming in does not move the lines under it. */
  private touchY: number | null = null;
  /** A line came in under the finger while read to the newest: follow it when the finger lifts. */
  private followOnLift = false;
  /** Ticker Dock: the frame that ends {@link measureLines}. */
  private measureFrame: number | null = null;
  /** The lines' width as their ResizeObserver last saw it (0 while not shown). */
  private linesWidth = 0;
  /** Keeps the newest line in sight as the lines' box changes height. */
  private resizeWatch: ResizeObserver | null = null;
  /** Stops following the phone's on-screen keyboard (visualViewport). */
  private stopKeyboard: (() => void) | null = null;
  /** Ticker Dock: the newest line's time when the chat was last open (or first heard); null before any. */
  private seenTs: number | null = null;
  /** Ticker Dock: what the ticker was last drawn from. */
  private tickerKey = "";

  private state: ChatState;
  private open = false;
  /** The Messages tab is the one up, rather than a room. */
  private onMessages: boolean;
  private unreadMessages = 0;
  /** Ticker Dock: unread messages, on the folded chat's right end; pressed, it opens them. */
  private readonly mailCount: HTMLElement | null = null;
  /** The press on the folded chat began on that number (a drag's pointer capture hides it from the click). */
  private pressedMail = false;
  private readonly emojis: EmojiField;
  /** The Chat / second-page tabs, with a {@link ChatBoxOptions.page}. */
  private readonly pageTabs: HTMLElement | null = null;
  /** The second tab's page: the part of the screen that asked for it fills it. */
  readonly pageElement: HTMLElement | null = null;
  /** The tab the open chat shows: {@link CHAT_PAGE} or the second page's id. */
  private shownPage: string = CHAT_PAGE;
  private readonly pageListeners = new Set<(page: string | null) => void>();
  /** The page the listeners last heard. */
  private lastToldPage: string | null = null;
  /** The line whose speaker's strip is showing; null when none is. */
  private picked: ChatLine | null = null;
  /** The strip's question or answer, when it shows one instead of the actions. */
  private pickedNote: { text: string; confirmReport?: boolean; confirmMute?: boolean } | null = null;
  /** When the Mute ask went up (Date.now), for {@link MUTE_ASK_ARM_MS}. */
  private muteAskedAt = 0;
  /** What the lines were last drawn from; null before the first draw. */
  private drawn: {
    readonly entries: readonly ChatEntry[];
    readonly muted: ReadonlySet<number>;
    readonly channel: string | null;
    readonly open: boolean;
    readonly me: string | null;
    readonly canPin: boolean;
  } | null = null;

  constructor(private readonly options: ChatBoxOptions) {
    this.state = options.session.current;
    this.ticker = options.ticker ?? CHAT_TICKER;
    this.onMessages = !!options.messagesOnly;

    this.element = document.createElement("section");
    this.element.className = "chat-box";
    this.element.setAttribute("aria-label", "World chat");

    this.tab = document.createElement("button");
    this.tab.type = "button";
    this.tab.className = "chat-box__tab";
    this.dot = document.createElement("span");
    this.dot.className = "chat-box__dot";
    this.tabLabel = document.createElement("span");
    this.tabLabel.className = "chat-box__tab-label";
    this.tabLabel.textContent = "World chat";
    const close = icon("close", 14, "chat-box__close-icon");
    this.tab.append(this.dot, this.tabLabel, close);
    this.tab.addEventListener("click", (event) => {
      if (this.dragged) {
        this.dragged = false;
        return;
      }
      const onMail = this.pressedMail || (event.target instanceof Element && event.target.closest(".chat-box__mail"));
      this.pressedMail = false;
      if (onMail) {
        this.showMessages();
        return;
      }
      this.setOpen(!this.open);
    });

    if (this.ticker) {
      this.element.classList.add("chat-box--ticker");
      this.element.classList.toggle("chat-box--map", !!options.onMap);
      // The folded ticker: the painted speech bubble with its marks, then the two newest lines.
      const mark = document.createElement("span");
      mark.className = "chat-box__mark";
      this.badge = document.createElement("span");
      this.badge.className = "chat-box__badge";
      this.badge.hidden = true;
      this.ping = document.createElement("span");
      this.ping.className = "chat-box__ping";
      this.ping.textContent = "@";
      this.ping.title = CHAT_TICKER_TEXT.mentioned;
      this.ping.hidden = true;
      mark.append(gameIcon("chat", { size: 32, decorative: true, className: "chat-box__bubble" }), this.badge, this.ping);
      this.tickerLines = document.createElement("span");
      this.tickerLines.className = "chat-box__ticker";
      this.tab.prepend(mark);
      this.mailCount = document.createElement("span");
      this.mailCount.className = "chat-box__mail";
      this.mailCount.hidden = true;
      this.tab.append(this.tickerLines, this.mailCount);
      this.tab.addEventListener("pointerdown", (event) => {
        this.pressedMail = event.target instanceof Element && event.target.closest(".chat-box__mail") !== null;
        this.startDrag(event, "tab");
      });

      // Open, the chat is a game window (owner, beta 12): the window's sign on
      // its top edge and the painted close disc, which folds it back to the
      // ticker. On a phone the head is the sheet's handle, with a grip.
      this.head = document.createElement("div");
      this.head.className = "panel__titlebar chat-box__head";
      const grip = document.createElement("span");
      grip.className = "chat-box__grip";
      grip.setAttribute("aria-hidden", "true");
      const title = document.createElement("h2");
      title.className = "panel__title chat-box__title";
      title.textContent = CHAT_TICKER_TEXT.title;
      this.closeButton = document.createElement("button");
      this.closeButton.type = "button";
      this.closeButton.className = "btn chat-box__close";
      this.closeButton.setAttribute("aria-label", CHAT_TICKER_TEXT.close);
      this.closeButton.title = CHAT_TICKER_TEXT.fold;
      this.closeButton.textContent = "\u00d7";
      this.closeButton.addEventListener("click", () => this.setOpen(false));
      this.head.append(grip, title, this.closeButton);
      this.head.addEventListener("pointerdown", (event) => this.startDrag(event, "head"));
      for (const target of [this.head, this.tab]) {
        target.addEventListener("pointermove", (event) => this.moveDrag(event));
        target.addEventListener("pointerup", (event) => this.endDrag(event));
        target.addEventListener("pointercancel", () => this.cancelDrag());
      }
    }

    this.rooms = document.createElement("div");
    this.rooms.className = "tab-row chat-box__rooms";
    this.rooms.setAttribute("role", "tablist");
    this.rooms.setAttribute("aria-label", "Chat rooms");
    this.rooms.hidden = true;
    this.rooms.addEventListener("click", (event) => {
      const button = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-room]") : null;
      const channel = button?.dataset["room"];
      if (!channel) return;
      this.pick(null);
      if (channel === MESSAGES_TAB) {
        this.showMessages();
        return;
      }
      this.setOnMessages(false);
      options.session.showRoom(channel);
      this.scrollToEnd();
    });

    this.rule = document.createElement("p");
    this.rule.className = "chat-box__rule";
    this.rule.hidden = true;

    this.pin = document.createElement("div");
    this.pin.className = "chat-box__pin";
    this.pin.hidden = true;

    this.lines = document.createElement("ol");
    this.lines.className = "chat-box__lines";
    this.lines.setAttribute("aria-live", "polite");
    this.lines.addEventListener("click", (event) => this.onLinesClick(event));
    // Read to the newest line, the newest line stays in sight when the lines
    // get shorter (the keyboard coming up, a sheet pulled down: astra, round 3).
    this.lines.addEventListener("scroll", () => {
      this.atEnd = this.lines.scrollHeight - this.lines.scrollTop - this.lines.clientHeight < END_SLACK;
    }, { passive: true });
    // A finger on the lines holds them where it put them (owner, 19 Dec 2026:
    // scrolling up from the bottom felt jittery): a line coming in waits for it to lift.
    this.lines.addEventListener("touchstart", (event) => {
      this.touchY = event.touches[0]?.clientY ?? 0;
    }, { passive: true });
    const lift = (event: TouchEvent): void => {
      if (event.touches.length > 0) return;
      const from = this.touchY ?? 0;
      this.touchY = null;
      if (!this.followOnLift) return;
      this.followOnLift = false;
      // Pulled down, the player scrolled up to read: they stay there.
      const pulled = (event.changedTouches[0]?.clientY ?? from) - from;
      if (this.open && pulled < END_SLACK) this.scrollToEndSoon();
    };
    this.lines.addEventListener("touchend", lift, { passive: true });
    this.lines.addEventListener("touchcancel", lift, { passive: true });
    if (typeof ResizeObserver === "function") {
      this.resizeWatch = new ResizeObserver((entries) => {
        // Narrower or wider, long lines wrap anew: measure them again (measureLines).
        const width = Math.round(entries[0]?.contentRect.width ?? 0);
        if (width !== this.linesWidth) {
          if (this.linesWidth > 0 && width > 0 && this.open) this.measureLines();
          this.fitInput();
          this.linesWidth = width;
        }
        if (this.open && this.atEnd) this.scrollToEnd();
      });
      this.resizeWatch.observe(this.lines);
    }

    this.status = document.createElement("div");
    this.status.className = "chat-box__status";
    this.statusText = document.createElement("span");
    this.reconnect = document.createElement("button");
    this.reconnect.type = "button";
    this.reconnect.className = "chat-box__link";
    this.reconnect.textContent = "Use it here";
    this.reconnect.addEventListener("click", () => options.session.reconnect());
    this.status.append(this.statusText, this.reconnect);

    this.player = document.createElement("div");
    this.player.className = "chat-box__player";
    this.player.hidden = true;
    // Escape backs out of the strip's Mute ask, muting no one.
    this.player.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !this.pickedNote?.confirmMute || !this.picked) return;
      event.stopPropagation();
      this.cancelMute(this.picked);
    });

    this.form = document.createElement("form");
    this.form.className = "chat-box__form";
    // Grows to a few lines, so a long message can be read and tapped anywhere (owner, 26 Dec 2026).
    this.input = document.createElement("textarea");
    this.input.rows = 1;
    this.input.enterKeyHint = "send";
    this.input.className = "chat-box__input";
    // Room for codes, which count as two each; the emoji field keeps the line itself to its length (cutLine).
    this.input.maxLength = LINE_STORED;
    this.input.placeholder = "Say something to the world…";
    this.input.setAttribute("aria-label", "Message to world chat");
    this.input.autocomplete = "off";
    this.send = document.createElement("button");
    this.send.type = "submit";
    this.send.className = "btn btn--primary chat-box__send";
    this.send.textContent = "Send";
    this.emojis = new EmojiField({
      input: this.input,
      host: () => ({ parent: this.element, before: this.form }),
      cut: cutLine,
      onOpen: (open) => {
        this.element.classList.toggle("chat-box--picking", open);
        // A phone's half sheet shows two rows of them: full height, as for typing.
        if (open) this.typing();
      },
    });
    const field = document.createElement("span");
    field.className = "chat-box__field";
    field.append(this.input, this.emojis.button);
    this.form.append(field, this.send);
    this.form.addEventListener("submit", (event) => {
      event.preventDefault();
      // A chat line is one line, whatever was pasted.
      if (!options.session.say(this.emojis.toSend().replace(/\s*[\r\n]+\s*/g, " "))) return;
      this.emojis.text = "";
      this.emojis.close();
      this.fitInput();
    });
    this.input.addEventListener("keydown", (event) => {
      if (event.key === "Escape") this.setOpen(false);
      if (event.key !== "Enter" || event.isComposing || event.defaultPrevented) return;
      event.preventDefault();
      this.send.click();
    });
    for (const event of ["input", "change"]) this.input.addEventListener(event, () => this.fitInput());
    // A phone's sheet goes full height while typing, its input kept over the keyboard.
    if (this.ticker) this.input.addEventListener("focus", () => this.typing());

    this.element.append(this.tab, this.rooms, this.rule, this.pin, this.lines, this.status, this.player, this.form);
    if (this.head) this.tab.after(this.head);
    if (options.messages) {
      this.element.append(options.messages.element);
      this.element.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && this.onMessages && !event.defaultPrevented) this.setOpen(false);
      });
    }
    if (options.page) {
      // Chat | My yards (owner, 16 Dec 2026): under the sign, over the rooms.
      this.pageTabs = document.createElement("div");
      this.pageTabs.className = "tab-row chat-box__pages";
      this.pageTabs.setAttribute("role", "tablist");
      this.pageTabs.setAttribute("aria-label", "Chat and your yards");
      for (const [id, label] of [[CHAT_PAGE, CHAT_TICKER_TEXT.title], [options.page.id, options.page.label]] as const) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "chat-box__page-tab";
        button.dataset["page"] = id;
        button.setAttribute("role", "tab");
        button.textContent = label;
        button.addEventListener("click", () => this.showPage(id));
        this.pageTabs.append(button);
      }
      (this.head ?? this.tab).after(this.pageTabs);
      this.pageElement = document.createElement("div");
      this.pageElement.className = "chat-box__page";
      this.pageElement.setAttribute("role", "tabpanel");
      this.pageElement.hidden = true;
      this.form.after(this.pageElement);
      this.element.classList.add("chat-box--pages");
    }
    options.container.append(this.element);

    this.unsubscribe = options.session.subscribe((state) => this.render(state));
    this.setOpen(false);
  }

  get isOpen(): boolean {
    return this.open;
  }

  /**
   * Opens the box to the whole room and the input (or on the second tab,
   * `page`), or folds it back; folded, it opens on Chat next time.
   */
  setOpen(open: boolean, page: string = CHAT_PAGE): void {
    this.open = open;
    this.setShownPage(open ? page : CHAT_PAGE);
    this.element.classList.toggle("chat-box--open", open);
    this.tab.setAttribute("aria-expanded", String(open));
    this.tab.title = open ? "Fold world chat away" : "Open world chat";
    if (this.ticker) {
      this.tab.setAttribute("aria-label", open ? CHAT_TICKER_TEXT.fold : CHAT_TICKER_TEXT.open);
      // Folded, the ticker is the way in; open, the close disc is the way out.
      this.tab.tabIndex = open ? -1 : 0;
      // Opened or folded, what the chat shows now counts as seen.
      this.seenTs = this.newestTs(this.state) ?? this.seenTs;
      // A phone's sheet opens half way up (the dock stays usable) and folds from there.
      if (!open || !this.element.dataset["sheet"]) this.setSheet(halfSheetFits() ? "half" : "full");
      this.followKeyboard(open);
    }
    if (!open) {
      this.pinOpen = false;
      this.pick(null);
      this.emojis.close();
    }
    this.render(this.state);
    this.tellMessages();
    if (open) {
      this.scrollToEnd();
      // Not on a touch screen: opening to read should not throw the keyboard up.
      if (!coarsePointer() && this.shownPage === CHAT_PAGE) {
        if (this.onMessages) this.options.messages?.focus();
        else this.input.focus({ preventScroll: true });
      }
    }
    this.tellPage();
  }

  /** Opens the chat on the Messages tab. */
  showMessages(): void {
    if (!this.options.messages) return;
    this.pick(null);
    this.setOnMessages(true);
    if (!this.open) this.setOpen(true);
    else if (this.shownPage !== CHAT_PAGE) this.showPage(CHAT_PAGE);
  }

  /** A box in it is typed in: a phone's sheet goes full height, the box kept over the keyboard. */
  typing(): void {
    if (this.open && isPhoneLayout()) this.setSheet("full");
  }

  /** Whether the open chat shows the Messages tab. */
  get showsMessages(): boolean {
    return this.open && this.onMessages && this.shownPage === CHAT_PAGE;
  }

  /** The unread number on the Messages tab and the folded chat. */
  setUnreadMessages(count: number): void {
    if (count === this.unreadMessages) return;
    this.unreadMessages = count;
    this.renderUnread();
  }

  private setOnMessages(on: boolean): void {
    if (this.onMessages === on || (!on && this.options.messagesOnly)) return;
    this.onMessages = on;
    this.emojis.close();
    this.render(this.state);
    this.tellMessages();
  }

  private tellMessages(): void {
    this.element.classList.toggle("chat-box--messages", this.onMessages);
    this.options.messages?.setShown(this.showsMessages);
  }

  private renderUnread(): void {
    const count = this.unreadMessages;
    const text = count > 99 ? "99+" : String(count);
    if (this.mailCount) {
      this.mailCount.hidden = count === 0;
      this.mailCount.title = MESSAGES_TEXT.unread(count);
      this.mailCount.replaceChildren(gameIcon("mail", { size: 24, decorative: true }), text);
    }
    this.element.dataset["mail"] = count > 0 ? "true" : "false";
    const mark = this.rooms.querySelector<HTMLElement>(".chat-box__room-count");
    if (!mark) return;
    mark.hidden = count === 0;
    mark.textContent = text;
    mark.setAttribute("aria-label", MESSAGES_TEXT.unread(count));
  }

  /** The tab the open chat shows, or null while it is folded. */
  get page(): string | null {
    return this.open ? this.shownPage : null;
  }

  /** Shows Chat or the second tab in the open chat. */
  showPage(page: string): void {
    if (!this.pageElement || page === this.shownPage) return;
    this.setShownPage(page);
    if (page === CHAT_PAGE && this.open) this.scrollToEnd();
    this.tellMessages();
    this.tellPage();
  }

  /** Whether the second tab is offered (the yards list exists on this yard); without it the chat is Chat alone. */
  setPageAvailable(available: boolean): void {
    if (!this.pageTabs) return;
    this.pageTabs.hidden = !available;
    if (!available && this.shownPage !== CHAT_PAGE) this.showPage(CHAT_PAGE);
  }

  /** Calls back with {@link page} whenever it changes; returns the stop. */
  onPage(listener: (page: string | null) => void): () => void {
    this.pageListeners.add(listener);
    return () => this.pageListeners.delete(listener);
  }

  private setShownPage(page: string): void {
    const shown = this.pageElement ? page : CHAT_PAGE;
    this.shownPage = shown;
    if (!this.pageElement || !this.pageTabs) return;
    this.element.dataset["page"] = shown;
    this.pageElement.hidden = shown === CHAT_PAGE;
    for (const tab of this.pageTabs.querySelectorAll<HTMLElement>("[data-page]")) {
      const on = tab.dataset["page"] === shown;
      tab.classList.toggle("chat-box__page-tab--on", on);
      tab.setAttribute("aria-selected", String(on));
    }
  }

  private tellPage(): void {
    const page = this.page;
    if (page === this.lastToldPage) return;
    this.lastToldPage = page;
    for (const listener of this.pageListeners) listener(page);
  }

  /** Steps aside while something else takes the screen (the planner). */
  setHidden(hidden: boolean): void {
    this.element.hidden = hidden;
  }

  /** Ticker Dock on a phone: how far the open bottom sheet is pulled up. */
  get sheetHeight(): ChatSheet {
    return this.sheet;
  }

  /**
   * Ticker Dock on a phone: pulls the open bottom sheet half way up (clear of
   * the dock) or to the full screen. Elsewhere the stylesheet ignores it.
   */
  setSheet(sheet: ChatSheet): void {
    if (!this.ticker) return;
    this.sheet = sheet;
    this.element.dataset["sheet"] = sheet;
    if (this.open) this.scrollToEnd();
  }

  destroy(): void {
    this.cancelScrollSoon();
    if (this.measureFrame !== null) cancelAnimationFrame(this.measureFrame);
    this.measureFrame = null;
    this.followKeyboard(false);
    this.resizeWatch?.disconnect();
    this.unsubscribe();
    this.emojis.destroy();
    this.options.messages?.setShown(false);
    this.options.messages?.element.remove();
    this.element.remove();
    if (this.lastToldPage !== null) {
      this.lastToldPage = null;
      for (const listener of this.pageListeners) listener(null);
    }
    this.pageListeners.clear();
  }

  /**
   * A finger (or the mouse) on the sheet's head or the folded ticker, on a
   * phone: the sheet follows it up and down, and where it is let go picks
   * folded, half or full ({@link sheetAfterDrag}). The close disc and the
   * room tabs keep their own presses.
   */
  private startDrag(event: PointerEvent, from: "head" | "tab"): void {
    if (!isPhoneLayout() || event.button !== 0) return;
    if (from === "head" && event.target instanceof Element && event.target.closest("button")) return;
    if (from === "tab" && this.open) return;
    this.drag = { id: event.pointerId, y: event.clientY, height: this.element.getBoundingClientRect().height, moved: false, from };
    (event.currentTarget as HTMLElement | null)?.setPointerCapture?.(event.pointerId);
  }

  private moveDrag(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || drag.id !== event.pointerId) return;
    const pulled = drag.y - event.clientY;
    if (!drag.moved && Math.abs(pulled) < DRAG_SLOP) return;
    drag.moved = true;
    if (drag.from === "head") {
      this.element.classList.add("chat-box--dragging");
      // Never taller than the screen under the sign's room (the full sheet's top).
      const tallest = this.element.getBoundingClientRect().bottom - SHEET_SIGN_ROOM;
      const height = Math.min(Math.max(SHEET_MIN_DRAG, drag.height + pulled), Math.max(SHEET_MIN_DRAG, tallest));
      this.element.style.setProperty("--sheet-drag", `${height}px`);
    }
  }

  private endDrag(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || drag.id !== event.pointerId) return;
    this.cancelDrag();
    const pulled = drag.y - event.clientY;
    if (!drag.moved) {
      // A tap on the head's grip: half and full in turn.
      if (drag.from === "head" && this.open && halfSheetFits()) this.setSheet(this.sheet === "half" ? "full" : "half");
      return;
    }
    if (drag.from === "tab") {
      // The ticker pulled up: open, all the way when pulled far.
      this.dragged = true;
      if (pulled > DRAG_SLOP) {
        this.setOpen(true);
        if (pulled > SHEET_FLICK * 2) this.setSheet("full");
      }
      return;
    }
    let next = sheetAfterDrag(this.sheet, pulled);
    // Too short a screen for a half sheet: up is full, down is folded.
    if (next === "half" && !halfSheetFits()) next = pulled > 0 ? "full" : null;
    if (next === null) this.setOpen(false);
    else this.setSheet(next);
  }

  private cancelDrag(): void {
    this.drag = null;
    this.element.classList.remove("chat-box--dragging");
    this.element.style.removeProperty("--sheet-drag");
  }

  /**
   * While open on a touch screen, keeps `--chat-kb` at the height the
   * on-screen keyboard takes off the bottom of the page (iOS Safari leaves
   * the page its full height and lays the keyboard over it): the phone's
   * sheet stands on it, so the input stays in sight.
   */
  private followKeyboard(on: boolean): void {
    this.stopKeyboard?.();
    this.stopKeyboard = null;
    this.element.style.removeProperty("--chat-kb");
    this.element.classList.remove("chat-box--typing");
    const viewport = typeof window !== "undefined" ? window.visualViewport : null;
    if (!on || !viewport) return;
    const update = (): void => {
      const covered = Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop));
      const typing = covered > KEYBOARD_MIN;
      if (typing) this.element.style.setProperty("--chat-kb", `${covered}px`);
      else this.element.style.removeProperty("--chat-kb");
      this.element.classList.toggle("chat-box--typing", typing);
    };
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    this.stopKeyboard = () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
    };
    update();
  }

  private render(state: ChatState): void {
    // Nothing here reads the page's layout (scrollHeight and the like): a line
    // arriving would make the browser lay the whole page out there and then,
    // about 20 ms a line on a slow phone (bug report 113, 19 Dec 2026). Where
    // the lines were scrolled is kept by their scroll listener instead.
    const wasAtEnd = this.atEnd;
    const bounced =
      state.bounced !== null && state.bounced !== this.state.bounced ? state.bounced : null;
    this.state = state;

    const online = state.status === ChatStatus.ONLINE;
    this.element.dataset["status"] = state.status;
    this.dot.title = online ? "Connected" : (statusText(state.status) ?? "");

    this.renderRooms(state);
    this.renderPin(state);
    this.renderLines(state);
    if (this.ticker) this.renderTicker(state);

    const words = online ? null : statusText(state.status);
    this.status.hidden = words === null;
    this.statusText.textContent = words ?? "";
    this.reconnect.hidden = state.status !== ChatStatus.ELSEWHERE;

    this.input.disabled = !online;
    this.send.disabled = !online;
    if (bounced && !this.input.value) {
      this.emojis.text = bounced;
      this.fitInput();
    }

    if (this.picked && !online) this.pick(null);
    else this.renderPlayer();

    // Folded, the Ticker Dock's lines are not drawn at all; opening scrolls them.
    if (!this.open) {
      if (!this.ticker) this.scrollToEndSoon();
    } else if (wasAtEnd) {
      if (this.touchY !== null) this.followOnLift = true;
      else this.scrollToEndSoon();
    }
  }

  /** The room tabs, the folded tab's name, Global's English line and the input's words. */
  private renderRooms(state: ChatState): void {
    const shown = state.rooms.find((room) => room.channel === state.channel) ?? null;
    const country = state.rooms.find((room) => room.kind === "country") ?? null;
    const inCountry = shown?.kind === "country" && !!shown.country;
    const inAlliance = shown?.kind === "alliance";

    const labelKey = inCountry && shown?.country
      ? shown.country
      : inAlliance
        ? `alliance:${shown.alliance?.image ?? 1}`
        : "";
    if (this.tabLabel.dataset["country"] !== labelKey) {
      this.tabLabel.dataset["country"] = labelKey;
      if (inAlliance && shown) this.tabLabel.replaceChildren(...allianceLabelNodes(shown));
      else if (labelKey) this.tabLabel.replaceChildren(...countryLabelNodes(labelKey));
      else this.tabLabel.textContent = "World chat";
    }
    this.element.dataset["unread"] = state.unread.size > 0 ? "true" : "false";

    // The Ticker Dock's room tabs are its header: there even with Global alone.
    const rooms = this.options.messagesOnly ? [] : state.rooms;
    const { messages } = this.options;
    const two = rooms.length > 1 || (this.ticker && rooms.length === 1) || !!messages;
    this.rooms.hidden = !two || !this.open;
    if (two) {
      const key = rooms.map((room) => `${room.channel}|${room.country}|${room.alliance?.image ?? ""}`).join(",");
      if (this.rooms.dataset["key"] !== key) {
        this.rooms.dataset["key"] = key;
        this.rooms.replaceChildren(
          ...rooms.map((room) => {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "chat-box__room";
            button.setAttribute("role", "tab");
            button.dataset["room"] = room.channel;
            if (room.kind === "country" && room.country) {
              // The name in a span of its own: a narrow Ticker Dock shows the flag alone.
              button.classList.add("chat-box__room--country");
              button.replaceChildren(
                ...countryLabelNodes(room.country).map((node) => {
                  if (!(node instanceof Text)) return node;
                  const name = document.createElement("span");
                  name.className = "chat-box__room-name";
                  name.append(node);
                  return name;
                }),
              );
              button.title = countryName(room.country);
            } else if (room.kind === "alliance") {
              button.classList.add("chat-box__room--alliance");
              button.replaceChildren(...allianceLabelNodes(room));
              button.title = room.alliance?.name ?? ALLIANCE_ROOM_TEXT.tab;
            } else button.textContent = this.ticker ? TICKER_GLOBAL_LABEL : roomLabel(room);
            return button;
          }),
          ...(messages ? [messagesTab()] : []),
        );
        this.renderUnread();
      }
      for (const button of this.rooms.querySelectorAll<HTMLElement>("[data-room]")) {
        const channel = button.dataset["room"] ?? "";
        const selected = channel === MESSAGES_TAB ? this.onMessages : !this.onMessages && channel === state.channel;
        button.setAttribute("aria-selected", String(selected));
        button.classList.toggle("chat-box__room--on", selected);
        button.classList.toggle("chat-box__room--unread", state.unread.has(channel));
        button.tabIndex = this.open ? 0 : -1;
      }
    } else if (this.rooms.childElementCount > 0) {
      this.rooms.replaceChildren();
      delete this.rooms.dataset["key"];
    }

    this.rule.hidden = !this.open || shown?.kind !== "global";
    this.rule.textContent = this.ticker ? tickerRuleText(!!country) : globalRuleText(!!country);

    const where = inCountry && shown?.country
      ? countryName(shown.country)
      : inAlliance
        ? (shown.alliance?.name ?? ALLIANCE_ROOM_TEXT.tab)
        : null;
    this.input.placeholder = where ? `Say something to ${where}…` : "Say something to the world…";
    this.input.setAttribute("aria-label", where ? `Message to ${where} chat` : "Message to world chat");
  }

  /** The pinned message over the Alliance room: one line, or the whole of it once tapped. */
  private renderPin(state: ChatState): void {
    const pin = this.open ? shownPin(state) : null;
    const me = this.me(state);
    const key = pin ? [pin.lineId, pin.name, pin.by, state.canPin, me].join("|") : "";
    if (key === this.pinKey) return;
    // Another message, or none: back to one line.
    if (pin?.lineId !== this.pin.dataset["line"]) this.pinOpen = false;
    this.pinKey = key;
    this.pin.hidden = !pin;
    if (pin) this.drawPin(pin, state.canPin, me);
    else {
      delete this.pin.dataset["line"];
      this.pin.replaceChildren();
    }
  }

  private drawPin(pin: ChatPin, canPin: boolean, me: string | null): void {
    this.pin.dataset["line"] = pin.lineId;
    this.pin.classList.toggle("chat-box__pin--open", this.pinOpen);

    const words = (className: string): HTMLElement => {
      const body = document.createElement("span");
      body.className = className;
      body.append(...withEmojis(bodyNodes(pin.body).flatMap((node) => (node instanceof Text ? atNodes(node.data, me) : [node]))));
      return body;
    };

    const line = document.createElement("button");
    line.type = "button";
    line.className = "chat-box__pin-line";
    line.setAttribute("aria-expanded", String(this.pinOpen));
    line.title = this.pinOpen ? CHAT_PIN_TEXT.close : CHAT_PIN_TEXT.open;
    const name = document.createElement("span");
    name.className = "chat-box__pin-name";
    name.textContent = pin.name;
    line.append(gameIcon("pin", { size: 16, decorative: true, className: "chat-box__pin-icon" }), name);
    if (!this.pinOpen) line.append(words("chat-box__pin-words"));
    const arrow = document.createElement("span");
    arrow.className = "chat-box__pin-arrow";
    arrow.setAttribute("aria-hidden", "true");
    line.append(arrow);
    line.addEventListener("click", () => {
      const wasAtEnd = this.atEnd;
      this.pinOpen = !this.pinOpen;
      // A phone's half sheet has no room for the whole message and the chat: full height, as for typing.
      if (this.pinOpen) this.typing();
      this.drawPin(pin, canPin, me);
      // The lines just changed height: read to the newest, they stay there.
      if (wasAtEnd) this.scrollToEnd();
      this.pin.querySelector<HTMLElement>(".chat-box__pin-line")?.focus({ preventScroll: true });
    });
    this.pin.replaceChildren(line);
    if (!this.pinOpen) return;

    const foot = document.createElement("div");
    foot.className = "chat-box__pin-foot";
    const said = document.createElement("span");
    said.className = "chat-box__pin-said";
    said.textContent = CHAT_PIN_TEXT.said(saidAt(pin.ts), pin.by);
    foot.append(said);
    if (canPin) {
      const off = document.createElement("button");
      off.type = "button";
      off.className = "btn chat-box__unpin";
      off.textContent = CHAT_PIN_TEXT.unpin;
      off.addEventListener("click", () => this.options.session.unpin());
      foot.append(off);
    }
    this.pin.append(words("chat-box__pin-whole"), foot);
  }

  /** Whether this player may pin from the room shown (the Alliance room, as its Leader or an Officer). */
  private pinsHere(state: ChatState): boolean {
    return state.canPin && state.channel === ALLIANCE_ROOM;
  }

  /**
   * Brings the lines up to `state`: a line that came in is added and the ones
   * the history dropped are taken off the top; anything else (another room,
   * a mute, the box opening or folding) draws every line afresh.
   */
  private renderLines(state: ChatState): void {
    const drawn = this.drawn;
    const me = this.me(state);
    const canPin = this.pinsHere(state);
    this.drawn = { entries: state.entries, muted: state.muted, channel: state.channel, open: this.open, me, canPin };
    if (
      drawn &&
      drawn.muted === state.muted &&
      drawn.channel === state.channel &&
      drawn.open === this.open &&
      drawn.canPin === canPin &&
      drawn.me === me
    ) {
      if (drawn.entries === state.entries) return;
      const kept = keptOf(drawn.entries, state.entries);
      if (kept !== null) {
        const dropped = drawn.entries.slice(0, drawn.entries.length - kept);
        for (let gone = visibleEntries({ ...state, entries: dropped }).length; gone > 0; gone -= 1) {
          this.lines.firstElementChild?.remove();
        }
        const added = visibleEntries({ ...state, entries: state.entries.slice(kept) });
        this.lines.append(...added.map((entry) => this.entry(entry)));
        return;
      }
    }
    this.lines.replaceChildren(...visibleEntries(state).map((entry) => this.entry(entry)));
    if (this.open) this.measureLines();
  }

  /**
   * Ticker Dock, open: draws every line in full for one frame, so each one
   * keeps its real height once it is scrolled out of sight and no longer
   * drawn (content-visibility: auto with contain-intrinsic-size: auto). Lines
   * never drawn would stand in at 48 px and take their real height only as
   * they scroll into sight, moving the lines under the finger: scrolling up
   * from the newest line jumped on iPhones (owner, 19 Dec 2026). Lines
   * coming in later are drawn as they arrive at the bottom.
   */
  private measureLines(): void {
    if (!this.ticker || typeof requestAnimationFrame !== "function") return;
    this.lines.classList.add("chat-box__lines--measure");
    if (this.measureFrame !== null) cancelAnimationFrame(this.measureFrame);
    // The next frame draws them all; the one after lets them go.
    this.measureFrame = requestAnimationFrame(() => {
      this.measureFrame = requestAnimationFrame(() => {
        this.measureFrame = null;
        this.lines.classList.remove("chat-box__lines--measure");
      });
    });
  }

  private entry(entry: ChatEntry): HTMLLIElement {
    const item = document.createElement("li");
    if (entry.kind === "notice") {
      item.className = "chat-line chat-line--notice";
      item.textContent = entry.text;
      return item;
    }
    if (entry.auto) return this.autoEntry(item, entry);
    item.className = entry.own ? "chat-line chat-line--own" : "chat-line";
    if (entry.gm) item.classList.add("chat-line--gm");
    else if (entry.mod) item.classList.add("chat-line--mod");
    item.dataset["line"] = String(entry.id);

    // Their own lines have a strip only for who may pin them.
    const pinOwn = entry.own && entry.lineId !== null && this.pinsHere(this.state);
    if (pinOwn) item.classList.add("chat-line--pinnable");
    const name = document.createElement(entry.own && !pinOwn ? "span" : "button");
    name.className = "chat-line__name";
    name.textContent = entry.name;
    const level = this.ticker ? levelOf(entry.name) : null;
    if (level !== null) {
      // The level moves onto the picture; the name reads as before ("[12] Bob") to a screen reader.
      const lv = document.createElement("span");
      lv.className = "chat-line__lv";
      lv.textContent = entry.name.slice(0, entry.name.length - nameOnly(entry.name).length);
      name.replaceChildren(lv, document.createTextNode(nameOnly(entry.name)));
    }
    if (name instanceof HTMLButtonElement) {
      name.type = "button";
      name.title = `${entry.name}: mute, view yard or report`;
      // Folded, the lines take no clicks; open, Tab can reach the names.
      name.tabIndex = this.open ? 0 : -1;
    }
    if (entry.own) name.title = pinOwn ? "You: pin this message" : "You";

    const body = document.createElement("span");
    body.className = "chat-line__body";
    if (this.ticker) {
      const me = this.me(this.state);
      body.append(...withEmojis(bodyNodes(entry.body).flatMap((node) => (node instanceof Text ? atNodes(node.data, me) : [node]))));
      if (!entry.own && mentions(entry.body, me)) item.classList.add("chat-line--mention");
    } else body.append(...withEmojis(bodyNodes(entry.body)));

    if (entry.gm) {
      const badge = document.createElement("span");
      badge.className = "chat-line__gm";
      badge.textContent = "GM";
      badge.title = "The game team";
      item.append(badge);
    } else if (entry.mod) {
      const badge = document.createElement("span");
      badge.className = "chat-line__mod";
      badge.textContent = "Mod";
      badge.title = "Moderator";
      item.append(badge);
    }
    item.prepend(this.picture(entry));
    // The level's stamp under the picture is drawn from this (chat-ticker.css), not a word in the line.
    if (level !== null) item.dataset["level"] = level;
    item.append(name, body);
    return item;
  }

  /**
   * The speaker's picture before their name (owner, 13 Nov 2026): their
   * uploaded photo when others may see it, else their critter, by the rule
   * every list uses (`game/playerPicture.ts`). Open, it picks the speaker as
   * their name does; the name says who it is, so the picture has no words.
   */
  private picture(entry: ChatLine): HTMLImageElement {
    const image = document.createElement("img");
    image.className = "chat-line__pic";
    image.alt = "";
    image.width = 20;
    image.height = 20;
    image.decoding = "async";
    image.loading = "lazy";
    image.draggable = false;
    return showPlayerPicture(image, playerPicture(entry.userId, entry.pic, entry.photo, "small"));
  }

  /**
   * An Alliance room's automatic line (design v5 §7c): the server's sentence
   * alone, no name to pick; an under-attack alert ends with a Map button that
   * opens the map on the attacked yard.
   */
  private autoEntry(item: HTMLLIElement, entry: ChatLine): HTMLLIElement {
    item.className = entry.cell ? "chat-line chat-line--auto chat-line--alert" : "chat-line chat-line--auto";
    item.dataset["line"] = String(entry.id);
    const body = document.createElement("span");
    body.className = "chat-line__body";
    body.textContent = entry.body;
    item.append(body);
    const cell = entry.cell;
    const onShowOnMap = this.options.onShowOnMap;
    if (cell && onShowOnMap) {
      const label = ALLIANCE_ROOM_TEXT.showOnMap(cell);
      const map = document.createElement("button");
      map.type = "button";
      map.className = "chat-line__map";
      map.title = label;
      map.setAttribute("aria-label", label);
      map.tabIndex = this.open ? 0 : -1;
      const word = document.createElement("span");
      word.textContent = ALLIANCE_ROOM_TEXT.map;
      map.append(gameIcon("pin", { size: 16, decorative: true }), word);
      map.addEventListener("click", () => {
        if (this.open) onShowOnMap(cell);
      });
      item.append(map);
    }
    // A mate's trade request: Trade opens the alliance window's Trade tab on it.
    const request = entry.tradeRequest;
    const openAlliance = allianceOpener();
    if (request && openAlliance && !entry.own) {
      // Trading switched off (beta 7): the button stays, greyed out, "Coming soon".
      const tradeOn = allianceTradeOn();
      const give = document.createElement("button");
      give.type = "button";
      give.className = "chat-line__map chat-line__give";
      give.title = tradeOn ? ALLIANCE_ROOM_TEXT.tradeTitle : TRADE_OFF_TITLE;
      give.disabled = !tradeOn;
      give.tabIndex = this.open ? 0 : -1;
      const word = document.createElement("span");
      word.textContent = ALLIANCE_ROOM_TEXT.trade;
      give.append(gameIcon("income", { size: 16, decorative: true }), word);
      give.addEventListener("click", () => {
        if (this.open && tradeOn) allianceOpener()?.("trade", { request });
      });
      item.append(give);
    }
    return item;
  }

  private onLinesClick(event: MouseEvent): void {
    if (!this.open || !(event.target instanceof Element)) return;
    // The speaker's name or their picture (not their own line's: that has no strip).
    const name = event.target.closest("button.chat-line__name, .chat-line:is(:not(.chat-line--own), .chat-line--pinnable) > .chat-line__pic");
    const item = name?.closest<HTMLElement>(".chat-line");
    if (!item) return;
    const id = Number(item.dataset["line"]);
    const line = this.state.entries.find(
      (entry): entry is ChatLine => entry.kind === "line" && entry.id === id,
    );
    if (line && (!line.own || (line.lineId !== null && this.pinsHere(this.state)))) this.pick(this.picked?.id === line.id ? null : line);
  }

  /** Shows (or, with null, hides) the strip for a line's speaker. */
  private pick(line: ChatLine | null): void {
    this.picked = line;
    this.pickedNote = null;
    // The strip needs the room an open pin takes: back to its one line.
    if (line && this.pinOpen) {
      this.pinOpen = false;
      this.pinKey = "";
      this.renderPin(this.state);
    }
    // Pin is about the one message, not its speaker: mark which.
    for (const old of this.lines.querySelectorAll(".chat-line--picked")) old.classList.remove("chat-line--picked");
    if (line && this.pinsHere(this.state)) this.lines.querySelector(`[data-line="${line.id}"]`)?.classList.add("chat-line--picked");
    this.renderPlayer();
    // Ticker Dock: the strip is taller than the input it replaces; the picked line stays in view.
    if (line && this.ticker) {
      this.lines.querySelector<HTMLElement>(`[data-line="${line.id}"]`)?.scrollIntoView?.({ block: "nearest" });
    }
  }

  private renderPlayer(): void {
    // Each chat update redraws the strip; a focused button (the Mute ask's
    // Cancel, say) gets the focus back on its new self.
    const active = document.activeElement;
    const focused = active instanceof HTMLElement && this.player.contains(active) ? active.dataset["action"] : undefined;
    this.drawPlayer();
    if (focused) this.player.querySelector<HTMLElement>(`[data-action="${focused}"]`)?.focus();
  }

  private drawPlayer(): void {
    const line = this.picked;
    this.player.hidden = !line || !this.open;
    this.form.hidden = !this.player.hidden;
    if (!line) {
      this.player.replaceChildren();
      return;
    }

    // The name opens their profile (it was a Profile button before the strip went icon-first).
    const name = document.createElement("button");
    name.type = "button";
    name.className = "chat-box__player-name";
    name.textContent = line.name;
    // The Ticker Dock's strip is one row: its level is for a screen reader only (the line's stamp shows it).
    if (this.ticker && levelOf(line.name) !== null) {
      const lv = document.createElement("span");
      lv.className = "chat-line__lv";
      lv.textContent = line.name.slice(0, line.name.length - nameOnly(line.name).length);
      name.replaceChildren(lv, document.createTextNode(nameOnly(line.name)));
    }
    name.title = CHAT_STRIP_TEXT.profile(line.name);
    name.setAttribute("aria-label", CHAT_STRIP_TEXT.profile(line.name));
    name.addEventListener("click", () => void openProfile({ container: modalLayer(), userid: line.userId }));
    // Player cards (beta 12): the speaker's card (banner, name, title) in the
    // strip, a tap opening their profile. Chat lines themselves stay plain.
    const open = (): void => void openProfile({ container: modalLayer(), userid: line.userId });
    const cardOf = (title: ShownTitle | null, banner: string | null): HTMLElement => {
      const card = playerCard(
        { userid: line.userId, name: nameOnly(line.name), title, banner },
        { size: "strip", onOpen: open, openLabel: CHAT_STRIP_TEXT.profile(line.name) },
      );
      card.classList.add("chat-box__player-name", "chat-box__player-card");
      return card;
    };
    let head = cardOf(null, null);
    void cardProfileOf(line.userId).then((profile) => {
      if (!profile || this.picked?.id !== line.id || !head.isConnected) return;
      const full = cardOf(profile.title ?? null, profile.banner ?? null);
      head.replaceWith(full);
      head = full;
    });

    const actions = document.createElement("div");
    actions.className = "chat-box__actions";
    const note = this.pickedNote;
    if (note) {
      const text = document.createElement("span");
      text.className = "chat-box__note";
      text.textContent = note.text;
      actions.append(text);
      if (note.confirmReport) {
        actions.append(
          this.button("Report", () => void this.report(line), "btn--danger"),
          this.button("Cancel", () => this.pick(line)),
        );
      } else if (note.confirmMute) {
        // The ask's yes is a real Mute button, the strip's picture and word on the
        // kit's main plate (owner, 18 Dec 2026), with Cancel beside it.
        const yes = this.button("", () => this.mute(line), "btn--primary chat-box__confirm chat-box__confirm--mute");
        yes.dataset["action"] = "mute-confirm";
        yes.setAttribute("aria-label", CHAT_STRIP_TEXT.mute);
        const word = document.createElement("span");
        word.textContent = CHAT_STRIP_TEXT.mute;
        yes.append(gameIcon("mute", { size: 24, decorative: true }), word);
        const no = this.button(CHAT_STRIP_TEXT.cancel, () => this.cancelMute(line), "chat-box__confirm");
        no.dataset["action"] = "mute-cancel";
        text.id = `chat-mute-ask-${line.id}`;
        yes.setAttribute("aria-describedby", text.id);
        actions.append(yes, no);
      } else {
        actions.append(this.button("OK", () => this.pick(null)));
      }
    } else if (line.own) {
      actions.append(...this.pinActions(line));
    } else {
      const muted = this.state.muted.has(line.userId);
      const friend = addFriendButton({
        userid: line.userId,
        username: line.name,
        className: "btn chat-box__action chat-box__action--icon",
        compact: {
          labelClassName: "chat-box__action-label",
          onNote: (text) => {
            if (this.picked?.id !== line.id) return;
            this.pickedNote = { text };
            this.renderPlayer();
          },
        },
        ...this.options.friends,
      });
      friend.classList.add("chat-box__friend");
      const mute = this.iconButton(muted ? CHAT_STRIP_TEXT.unmute : CHAT_STRIP_TEXT.mute, "mute", () =>
        muted ? this.unmute(line) : this.askMute(line),
      );
      // Muted, the same picture sits on a lit button and the word turns to Unmute.
      mute.classList.toggle("chat-box__action--on", muted);
      actions.append(friend, mute, this.iconButton(CHAT_STRIP_TEXT.viewYard, "townhall", () => void this.viewYard(line)));
      actions.append(...this.pinActions(line));
      // Trading is swaps only (owner, 16 Nov 2026): a mate's name has no Send; their request lines carry Trade.
      // The Alliance room's lines are not reported: the server takes no alliance reports, and members kick.
      if (this.state.channel !== ALLIANCE_ROOM) {
        actions.append(
          this.iconButton(CHAT_STRIP_TEXT.report, "report", () => {
            this.pickedNote = {
              text: `Report this message from ${line.name}?`,
              confirmReport: true,
            };
            this.renderPlayer();
          }),
        );
      }
    }

    const close = document.createElement("button");
    close.type = "button";
    close.className = "chat-box__player-close";
    close.setAttribute("aria-label", "Close");
    close.append(icon("close", 14));
    close.addEventListener("click", () => this.pick(null));

    // A moderator bans from a name too (owner, 24 Nov 2026): a red plate at the end of the
    // strip's row, after Report (18 Dec 2026: on the name's row it covered Add friend and
    // pushed the pictures into a column); never on the game team or another moderator.
    const canBan = !note && this.state.channel !== ALLIANCE_ROOM && isModerator() && !line.gm && !line.mod;
    if (canBan) {
      const ban = document.createElement("button");
      ban.type = "button";
      ban.className = "btn btn--primary chat-box__action chat-box__ban";
      ban.dataset["action"] = "ban";
      ban.textContent = CHAT_STRIP_TEXT.ban;
      ban.title = `Ban ${line.name} (moderators)`;
      ban.setAttribute("aria-label", CHAT_STRIP_TEXT.ban);
      ban.addEventListener("click", () => this.openBan(line));
      actions.append(ban);
    }
    this.player.replaceChildren(head, actions, close);
  }

  private button(label: string, onClick: () => void, variant?: string): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = variant ? `btn ${variant} chat-box__action` : "btn chat-box__action";
    button.textContent = label;
    button.addEventListener("click", onClick);
    return button;
  }

  /** A painted icon with a tiny word under it; the word is also its tooltip and accessible name. */
  private iconButton(label: string, picture: GameIconName, onClick: () => void): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn chat-box__action chat-box__action--icon";
    button.title = label;
    button.setAttribute("aria-label", label);
    button.dataset["action"] = picture;
    const word = document.createElement("span");
    word.className = "chat-box__action-label";
    word.textContent = label;
    button.append(gameIcon(picture, { size: 24, decorative: true }), word);
    button.addEventListener("click", onClick);
    return button;
  }

  /** Pin, or Unpin on the pinned message, for the Leader and Officers in the Alliance room. */
  private pinActions(line: ChatLine): HTMLButtonElement[] {
    if (!this.pinsHere(this.state) || line.lineId === null) return [];
    const { session } = this.options;
    const pinned = this.state.pin?.lineId === line.lineId;
    const button = this.iconButton(pinned ? CHAT_STRIP_TEXT.unpin : CHAT_STRIP_TEXT.pin, "pin", () => {
      if (pinned) session.unpin();
      else session.pin(line);
      this.pick(null);
    });
    button.classList.toggle("chat-box__action--on", pinned);
    if (!pinned && this.state.pin) button.title = CHAT_STRIP_TEXT.replacePin;
    return [button];
  }

  private openBan(line: ChatLine): void {
    new BanSheet({
      userid: line.userId,
      name: line.name,
      onBanned: (text) => {
        if (this.picked?.id !== line.id) return;
        this.pickedNote = { text };
        this.renderPlayer();
      },
    }).mount(modalLayer());
  }

  /** Mute asks first in the strip ("Mute <name>?"); only its Mute button mutes. */
  private askMute(line: ChatLine): void {
    this.pickedNote = { text: CHAT_STRIP_TEXT.muteAsk(nameOnly(line.name)), confirmMute: true };
    this.muteAskedAt = Date.now();
    this.renderPlayer();
    // Keyboard: the ask takes the focus on Cancel, so a second Enter does not mute.
    this.player.querySelector<HTMLButtonElement>('[data-action="mute-cancel"]')?.focus();
  }

  /** Cancel (or Escape): the strip again, its Mute picture holding the focus. */
  private cancelMute(line: ChatLine): void {
    this.pick(line);
    this.player.querySelector<HTMLButtonElement>('[data-action="mute"]')?.focus();
  }

  private mute(line: ChatLine): void {
    // A double tap on Mute lands its second tap on the ask: too soon to count.
    if (Date.now() - this.muteAskedAt < MUTE_ASK_ARM_MS) return;
    this.options.session.mute(line.userId);
    this.pick(null);
  }

  private unmute(line: ChatLine): void {
    this.options.session.unmute(line.userId);
    this.pick(null);
  }

  private async viewYard(line: ChatLine): Promise<void> {
    try {
      await this.options.onViewYard(line.userId);
    } catch (error) {
      if (this.picked?.id !== line.id) return;
      this.pickedNote = { text: failureText(error, NO_YARD_TEXT) };
      this.renderPlayer();
    }
  }

  private async report(line: ChatLine): Promise<void> {
    const channel = this.state.channel;
    if (!channel) return;
    this.pickedNote = { text: "Sending…" };
    this.renderPlayer();
    let text = REPORTED_TEXT;
    try {
      await this.options.api.report({
        userId: line.userId,
        channel,
        body: line.body,
        ts: line.ts,
      });
    } catch (error) {
      text = failureText(error, REPORT_FAILED_TEXT);
    }
    if (this.picked?.id !== line.id) return;
    this.pickedNote = { text };
    this.renderPlayer();
  }

  /** The player's own name without its level, once the server has said who they are. */
  private me(state: ChatState): string | null {
    return state.self ? nameOnly(state.self.name) : null;
  }

  /** The newest line's time in the room shown; null when it has none. */
  private newestTs(state: ChatState): number | null {
    let newest: number | null = null;
    for (const entry of state.entries) if (entry.kind === "line" && (newest === null || entry.ts > newest)) newest = entry.ts;
    return newest;
  }

  /**
   * Ticker Dock: the folded ticker's two newest lines (or what the chat is
   * doing, while it is not joined), and its marks: how many lines came in
   * since it was folded, and an "@" when one of them names the player.
   */
  private renderTicker(state: ChatState): void {
    const lines = this.tickerLines;
    const badge = this.badge;
    const ping = this.ping;
    if (!lines || !badge || !ping) return;
    const shown = visibleEntries(state);
    const newest = this.newestTs(state);
    // The room's history as it arrives is not news; nor is anything said while the chat is open.
    if (this.seenTs === null || this.open) this.seenTs = newest;
    const seen = this.seenTs;
    const me = this.me(state);
    const fresh = shown.filter(
      (entry): entry is ChatLine => entry.kind === "line" && !entry.own && seen !== null && entry.ts > seen,
    );
    const count = fresh.length;
    badge.hidden = count === 0;
    badge.textContent = count > 99 ? "99+" : String(count);
    badge.title = CHAT_TICKER_TEXT.newLines(count);
    const named = fresh.some((entry) => mentions(entry.body, me));
    ping.hidden = !named;
    this.element.dataset["mention"] = named ? "true" : "false";

    const words = this.options.messagesOnly
      ? MESSAGES_TEXT.tab
      : state.status === ChatStatus.ONLINE
        ? null
        : statusText(state.status);
    const last = shown.slice(-2);
    const key = words ?? last.map((entry) => entry.id).join(",") + `|${me ?? ""}`;
    if (key === this.tickerKey) return;
    this.tickerKey = key;
    if (words) {
      const row = document.createElement("span");
      row.className = "chat-box__tick chat-box__tick--status";
      row.textContent = words;
      lines.replaceChildren(row);
      return;
    }
    lines.replaceChildren(...last.map((entry) => this.tick(entry, me)));
  }

  /** One of the folded ticker's messages: the speaker's level and name and their words, on two rows at most (chat-ticker.css). */
  private tick(entry: ChatEntry, me: string | null): HTMLElement {
    const row = document.createElement("span");
    row.className = "chat-box__tick";
    if (entry.kind === "notice" || entry.auto) {
      row.classList.add("chat-box__tick--note");
      row.textContent = entry.kind === "notice" ? entry.text : entry.body;
      return row;
    }
    if (entry.gm || entry.mod) {
      const badge = document.createElement("span");
      badge.className = entry.gm ? "chat-box__tick-gm" : "chat-box__tick-mod";
      badge.textContent = entry.gm ? "GM" : "Mod";
      row.append(badge);
      row.classList.add(entry.gm ? "chat-box__tick--gm" : "chat-box__tick--mod");
    }
    const level = levelOf(entry.name);
    if (level !== null) {
      const chip = document.createElement("span");
      chip.className = "chat-box__tick-lv";
      chip.textContent = level;
      chip.title = `Level ${level}`;
      row.append(chip);
    }
    if (entry.own) row.classList.add("chat-box__tick--own");
    else if (mentions(entry.body, me)) row.classList.add("chat-box__tick--mention");
    const name = document.createElement("span");
    name.className = "chat-box__tick-name";
    name.textContent = nameOnly(entry.name);
    const words = document.createElement("span");
    words.className = "chat-box__tick-body";
    words.append(...withEmojis(bodyNodes(entry.body).flatMap((node) => (node instanceof Text ? atNodes(node.data, me) : [node]))));
    row.append(name, words);
    return row;
  }

  /** The typing box as tall as its words, up to the few lines its style allows. */
  private fitInput(): void {
    const { input } = this;
    input.style.height = "";
    if (!input.value || input.scrollHeight <= input.clientHeight) return;
    input.style.height = `${input.scrollHeight + input.offsetHeight - input.clientHeight}px`;
  }

  private scrollToEnd(): void {
    this.cancelScrollSoon();
    this.lines.scrollTop = this.lines.scrollHeight;
    this.atEnd = true;
  }

  /**
   * Scrolls to the newest line in the next frame, with the browser's own
   * layout of that frame, rather than now, in the middle of a chat message.
   * Several lines in one frame scroll once.
   */
  private scrollToEndSoon(): void {
    if (this.scrollFrame !== null) return;
    if (typeof requestAnimationFrame !== "function") {
      this.scrollToEnd();
      return;
    }
    this.scrollFrame = requestAnimationFrame(() => {
      this.scrollFrame = null;
      // A finger came down on the lines since the line came in: it waits for the finger to lift.
      if (this.open && this.touchY !== null) {
        this.followOnLift = true;
        return;
      }
      this.scrollToEnd();
    });
  }

  private cancelScrollSoon(): void {
    if (this.scrollFrame === null) return;
    cancelAnimationFrame(this.scrollFrame);
    this.scrollFrame = null;
  }
}
