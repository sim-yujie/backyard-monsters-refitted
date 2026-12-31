import type { NoticeBoardView } from "@/api/noticeBoard";
import type { GameNotification } from "@/api/notifications";
import type { QuestPeriod, QuestsView } from "@/api/quests";
import type { YardMounts } from "@/game/yard/yardPlugins";
import type { GameIconName } from "@/ui/gameIcon";

/**
 * The Notice Board's contract (beta 12): how a tab plugs into the board.
 * KEEP STABLE: the Events and News tabs (helper nb-posters) are built on it.
 * A change here is announced to the lead.
 *
 * The board (`NoticeBoard.ts`, look A: a cork board with pinned paper
 * posters) owns the frame, the wooden tab signs, the close button, the
 * desktop grid and the phone swipe. A tab only says which posters it has
 * ({@link BoardTab.posters}); the board lays them out, pins them, tilts them
 * and puts the NEW rosette on each poster whose {@link PosterSpec.newKey} the
 * player has not seen. The same list counts the tab's NEW number on its sign
 * and the board button's badge and glow, so `posters()` must be cheap: build
 * nothing until {@link PosterSpec.build} is called.
 *
 * Tabs register themselves ({@link registerBoardTab}); a later registration
 * of the same id replaces the earlier one, so the real Events and News tabs
 * replace the placeholders just by being imported after them.
 */

export type BoardTabId = "today" | "events" | "news";

/** The tabs in their order on the board. */
export const BOARD_TAB_IDS: readonly BoardTabId[] = ["today", "events", "news"];

/**
 * The login pop-ups the board takes over (owner, 14 Dec 2026): each stops
 * opening by itself only while a registered tab lists it in
 * {@link BoardTab.takesOver} (its poster is on the board). Until then the
 * pop-up still opens as before, after the board has closed, so nothing is
 * lost while a tab is not built yet. See {@link boardTakesOver}.
 */
export type LoginPopupId =
  /** The daily login card's pop-up (gone with the Quests window, 15 Dec 2026: the Daily Shiny poster is the card). */
  | "loginCard"
  /** The weekend pop-up (`plugins/weekend.ts`). */
  | "weekend"
  /** Brukkarg War's wave intro (`plugins/waves.ts`). */
  | "waveIntro"
  /** "What's new" at login (`plugins/events.ts`); it stays in the Account menu. */
  | "whatsNew"
  /** The owner's announcements (`plugins/announcements.ts`); News keeps the list. */
  | "announcements";

/** How big a poster is on the desktop board (a 3 x 2 grid); phones show one poster at a time whatever its size. */
export type PosterSize = "normal" | "wide" | "tall" | "big";

/** One poster a tab puts on the board. */
export interface PosterSpec {
  /** Unique within the tab and stable: the slot's class (`nb__slot--<id>`) and the tests' handle. */
  readonly id: string;
  /**
   * The poster's kind: its paper colour and its CSS (`nb-poster--<kind>`).
   * The board knows `claim`, `quests`, `weekly`, `alerts`, `note`;
   * a new kind brings its own CSS (`--nb-sheet` sets the paper colour).
   */
  readonly kind: string;
  /** The words a screen reader and the slot's label use. */
  readonly title: string;
  readonly size?: PosterSize;
  /**
   * What makes it NEW: a key the player has not seen yet shows the NEW
   * rosette and counts on the tab's sign and the button. Make it change when
   * the poster has something new (`login:2026-12-14`, `event:42`,
   * `away:defence:981`); null or absent: never NEW.
   */
  readonly newKey?: string | null;
  /** A painted poster (full-bleed art, a white border) rather than paper. */
  readonly painted?: boolean;
  /** Builds the poster's content (the paper, pin, tilt and rosette are the board's). Use the helpers in `poster.ts`. */
  build(ctx: BoardContext): HTMLElement;
}

/** One tab of the board. */
export interface BoardTab {
  readonly id: BoardTabId;
  /** The word on the wooden sign. */
  readonly label: string;
  readonly icon: GameIconName;
  /** The posters to show now, in order (desktop: reading order; phones: swipe order). Cheap: no DOM. */
  posters(ctx: BoardContext): readonly PosterSpec[];
  /**
   * A small line under the posters, on the board's frame, or null (added 15
   * Dec 2026 for Today's "First steps 0/4", which brings up the yard's
   * checklist card). Not a poster: never NEW, no dot on phones.
   */
  strip?(ctx: BoardContext): HTMLElement | null;
  /**
   * What else counts on the tab's sign and the board button besides its NEW
   * posters (added 15 Dec 2026: Today's unread alerts), or absent for none.
   */
  count?(ctx: BoardContext): number;
  /**
   * The tab's Claim All (added 31 Dec 2026: one button per tab), or null when
   * it has none. The board shows the button in its strip from two rewards up.
   */
  claimAll?(ctx: BoardContext): ClaimAllOffer | null;
  /** The login pop-ups this tab replaces with its posters ({@link LoginPopupId}). */
  readonly takesOver?: readonly LoginPopupId[];
  /** The line on an empty tab. */
  readonly emptyLine?: string;
}

/**
 * The player's alerts (the old bell's list, `game/noticeBoard/alerts.ts`),
 * added 15 Dec 2026 for Today's Alerts poster.
 */
export interface AlertsFeed {
  /** Newest first, the last 20 of 7 days; null before the first read. */
  readonly list: readonly GameNotification[] | null;
  /** The first read failed. */
  readonly failed: boolean;
  /** How many are unread: on the Today sign and the board button. */
  readonly unread: number;
  /** Reads the list again. */
  load(): Promise<void>;
  /** Marks one read, several (a merged row), or all of them. */
  markRead(id: number | readonly number[] | "all"): Promise<void>;
}

/** A tab's Claim All as the board draws it (`claimAll.ts`). */
export interface ClaimAllOffer {
  /** How many rewards one press would take. */
  readonly ready: number;
  /** This press is being sent. */
  readonly sending: boolean;
  /** Any claim of the tab is being sent. */
  readonly disabled: boolean;
  readonly press: () => void;
}

/** The result of a claim made from a poster: null when it worked, else the refusal's words. */
export type ClaimOutcome = string | null;

/**
 * What a tab gets: the board's data, the claims, NEW marks, and the yard.
 * One context lives as long as the own main yard (the board button's
 * plugin); the board shell hands the same one to every tab.
 */
export interface BoardContext {
  /** The own main yard's mounts: the store, the scene (open a window, focus a building), the overlay, the notices. */
  readonly mounts: YardMounts;
  /** The board's last read (`noticeboard/state`); null before the first answer. */
  readonly view: NoticeBoardView | null;
  /** Today's login card and quests: the board's read, then each claim's answer. Null before the first answer. */
  readonly quests: QuestsView | null;
  /** The server's clock, unix seconds. */
  now(): number;
  /** The phone layout (`ui/phoneLayout.ts`) is on: one poster at a time, swiped. */
  phone(): boolean;
  /**
   * Whether a poster key is NEW. While the board is open this answers as it
   * did when the board opened, so a rosette stays until the board closes even
   * after the key has been marked seen.
   */
  isNew(key: string | null | undefined): boolean;
  /** Marks poster keys seen (sent to the server; the button's count follows at once). The board marks the shown tab's keys itself. */
  markSeen(keys: readonly string[]): void;
  /** The key of the claim being sent (`login`, `daily:0`, `weekly:1`, `bonus:daily`, `swap:2`, `all`), or null. */
  claiming(): string | null;
  /** Today's login card day. */
  claimLogin(): Promise<ClaimOutcome>;
  /** One finished quest. */
  claimQuest(period: QuestPeriod, slot: number): Promise<ClaimOutcome>;
  /** The all-done bonus. */
  claimBonus(period: QuestPeriod): Promise<ClaimOutcome>;
  /** Everything ready on the Today tab in one go (added 31 Dec 2026); it asks first when some would not fit. */
  claimAll(): Promise<void>;
  /** Swaps a daily quest for another: the one free swap a day (added 15 Dec 2026). */
  swapQuest(slot: number): Promise<ClaimOutcome>;
  /** The player's alerts (added 15 Dec 2026). */
  readonly alerts: AlertsFeed;
  /** Opens the board (on a tab), as the button does. */
  open(tab?: BoardTabId): void;
  /** Closes the board, if open. */
  close(): void;
  /** A tab's own data changed: redraws the open board and recounts the button. */
  changed(): void;
}

/* ── The registry ─────────────────────────────────────────────────────── */

const tabs = new Map<BoardTabId, BoardTab>();
const listeners = new Set<() => void>();

/** Puts a tab on the board, replacing one with the same id. */
export const registerBoardTab = (tab: BoardTab): void => {
  tabs.set(tab.id, tab);
  for (const listener of [...listeners]) listener();
};

/** The registered tabs, in board order. */
export const boardTabs = (): BoardTab[] =>
  BOARD_TAB_IDS.map((id) => tabs.get(id)).filter((tab): tab is BoardTab => tab !== undefined);

export const boardTab = (id: BoardTabId): BoardTab | undefined => tabs.get(id);

/** Calls `listener` whenever a tab is registered; returns the call that stops it. */
export const onBoardTabsChange = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The tab's posters that are NEW. */
export const newPosters = (tab: BoardTab, ctx: BoardContext): PosterSpec[] =>
  tab.posters(ctx).filter((poster) => ctx.isNew(poster.newKey));

/** How many of the tab's posters are NEW. */
export const newCount = (tab: BoardTab, ctx: BoardContext): number => newPosters(tab, ctx).length;

/** The tab sign's number: its NEW posters and its own {@link BoardTab.count} (Today: unread alerts). */
export const tabCount = (tab: BoardTab, ctx: BoardContext): number => newCount(tab, ctx) + Math.max(0, tab.count?.(ctx) ?? 0);

/* ── Which login pop-ups the board takes over ─────────────────────────── */

let boardOn = true;

/** Whether the Notice Board is on (it is; tests and the kill switch turn it off). */
export const noticeBoardOn = (): boolean => boardOn;

/** Turns the board on or off (tests; a kill switch). Off: every login pop-up opens by itself as before. */
export const setNoticeBoardOn = (on: boolean): void => {
  boardOn = on;
};

/**
 * Whether a login pop-up's poster is on the board, so the pop-up must not open
 * by itself. False while no registered tab lists it (the fallback: it still
 * pops up, after the board).
 */
export const boardTakesOver = (popup: LoginPopupId): boolean =>
  boardOn && boardTabs().some((tab) => tab.takesOver?.includes(popup) === true);

/** Forgets every tab, for tests. */
export const resetBoardTabs = (): void => {
  tabs.clear();
  boardOn = true;
};
