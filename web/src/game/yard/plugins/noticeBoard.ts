import { setText } from "@/ui/setText";
import {
  noticeBoardActions,
  type NoticeBoardActions,
  type NoticeBoardMarks,
  type NoticeBoardView,
} from "@/api/noticeBoard";
import type { NotificationsApi } from "@/api/notifications";
import { questsActions, type QuestPeriod, type QuestsActions, type QuestsReport, type QuestsView } from "@/api/quests";
import { guideRunning } from "@/game/announcements/announcementQueue";
import type { EventReward } from "@/api/events";
import { offBarRewards } from "@/game/events/eventsModel";
import { BoardAlerts } from "@/game/noticeBoard/alerts";
import { mainYardRunner } from "@/game/noticeBoard/mainYardRunner";
import { grantedRewards } from "@/game/quests/questsModel";
import { holdForBoard, releaseBoardHold, setBoardOpen } from "@/game/noticeBoard/startupGate";
import { quietLogin } from "@/game/quietLogin";
import { YardChangeReason, type YardActionResult, type YardChange } from "@/game/yard/YardStore";
import { claimedLine } from "@/ui/events/EventsPanel";
import { el, refusalText } from "@/ui/dom";
import {
  boardTabs,
  noticeBoardOn,
  tabCount,
  onBoardTabsChange,
  type BoardContext,
  type BoardTabId,
  type ClaimOutcome,
} from "@/ui/noticeBoard/contract";
import { CLAIM_ALL, claimedAllLine, sendClaimAll } from "@/ui/noticeBoard/claimAll";
import { NoticeBoard } from "@/ui/noticeBoard/NoticeBoard";
import { registerPlaceholderTabs } from "@/ui/noticeBoard/placeholderTabs";
import {
  bonusClaimKey,
  LOGIN_CLAIM,
  questClaimKey,
  registerTodayTab,
  resetTodayFlip,
  swapClaimKey,
  tickCountdowns,
} from "@/ui/noticeBoard/todayTab";
import { isPhoneLayout } from "@/ui/phoneLayout";
import { dockButton } from "@/ui/yard/YardDock";
import { YARD_PLUGINS, type YardMounts, type YardPlugin } from "../yardPlugins";
import { screenBusyExceptBoard } from "./announcements";

/**
 * Own-yard plugin for the Notice Board (beta 12, owner 14 Dec 2026): its
 * button in the Events button's spot (top right), the board's
 * {@link BoardContext}, and when the board opens by itself.
 *
 * - **Button.** Always there on the own main yard (hidden only while Bob's
 *   guided start runs). Its red number counts the NEW posters on every tab
 *   and the unread alerts (the bell's count, which moved here on 15 Dec
 *   2026); while there are any it glows. A new alert never opens the board.
 * - **Opens by itself** once per UTC day, on the first visit of the day
 *   (the server's `autoOpen`), once nothing else has the screen. New posters
 *   later that day only make the button glow. Never during the guided start,
 *   never in the visit it ended in, and the server answers `autoOpen` false
 *   on the day it ended, so a new player's first board by itself comes on
 *   their next day; until then the button glows.
 * - **One startup queue.** Until it has decided, and while it is open, the
 *   board holds the screen (`game/noticeBoard/startupGate.ts`), so the
 *   pop-ups that stay wait for it.
 * - A test server's quiet login: it never opens by itself and holds nothing.
 *
 * - **Outposts and the Inferno** (owner, 15 Dec 2026: the bell's alerts had
 *   to stay in reach there; "Yes appear in inferno too"): the button is there
 *   too, with its count and glow, and opens on Today. Its routes and the
 *   claims still act on the main yard (`game/noticeBoard/mainYardRunner.ts`);
 *   it never opens by itself there and holds nothing. Leaving the yard
 *   unmounts it (`destroy`).
 */

/** How often it checks whether the screen is free to open by itself. */
export const OPEN_LOOK_MS = 500;
/** How often the button recounts NEW posters while the board is shut. */
export const RECOUNT_MS = 5_000;
/** Seen keys wait this long, so one tab's posters go to the server in one call. */
export const SEEN_SEND_MS = 400;
/** While the board is open its quest countdowns move on this often. */
export const TICK_MS = 1_000;
/** A read after the day (or the week) turned that came back still stale waits this long before the next. */
export const STALE_RETRY_MS = 30_000;

const QUESTS_NOTICE = "quests";

/**
 * What of a claim's rewards the top bar cannot show: an item, a speed-up, a
 * decoration, a champion. Resources, Shiny and Glimmers float on the bar
 * (owner, 13 Nov 2026, as the Quests window had it), except in the Inferno,
 * whose bar shows its own resources: there the main yard's resources a claim
 * paid are on the notice too (Notice Board in the Inferno, 15 Dec 2026).
 */
export const offBarClaimRewards = (granted: readonly EventReward[], inferno: boolean): EventReward[] =>
  granted.filter((reward) => offBarRewards([reward]).length > 0 || (inferno && reward.kind === "resources"));

/**
 * A claim's notice, only for what the top bar cannot show
 * ({@link offBarClaimRewards}); the row flips to claimed. Every reward is the
 * main yard's, so its resources are drawn as the surface's in the Inferno too.
 */
const offBarLine = (key: string, report: QuestsReport, inferno: boolean): HTMLElement | null => {
  const rewards = offBarClaimRewards(grantedRewards(report.granted ?? []), inferno);
  if (rewards.length === 0) return null;
  const title = key === LOGIN_CLAIM ? `Day ${report.day ?? ""} claimed` : key.startsWith("bonus:") ? "Bonus claimed" : "Quest claimed";
  return claimedLine(title, rewards, "surface");
};

/** The button's picture: a tiny cork board on its post with three pinned notes. */
const boardArt = (): HTMLElement => {
  const art = el("span", "nb-door__art");
  const board = el("span", "nb-door__board");
  for (let i = 0; i < 3; i += 1) board.append(el("span", `nb-door__note nb-door__note--${i}`));
  art.append(el("span", "nb-door__post"), board);
  return art;
};

declare global {
  interface Window {
    /** Dev and test hooks: open the board on a tab, hold a phone swipe part way. */
    __noticeBoard?: {
      open(tab?: BoardTabId): void;
      close(): void;
      tab(tab: BoardTabId): void;
      midSwipe(fraction: number): void;
      goTo(index: number): void;
      isOpen(): boolean;
      newCount(): number;
    };
  }
}

export interface NoticeBoardDeps {
  readonly actions?: NoticeBoardActions;
  readonly quests?: QuestsActions;
  /** The alerts' routes, for a test. */
  readonly notifications?: NotificationsApi;
  /** Whether something other than the board has the screen. */
  readonly busy?: () => boolean;
}

export class NoticeBoardDoor implements BoardContext {
  readonly mounts: YardMounts;
  readonly button: HTMLButtonElement;
  /** The player's alerts (the old bell's list), on Today's Alerts poster; the unread count on the button. */
  readonly alerts: BoardAlerts;
  private readonly badge: HTMLElement;
  private readonly actions: NoticeBoardActions;
  private readonly questActions: QuestsActions;
  private readonly busy: () => boolean;
  private board: NoticeBoard | null = null;
  private boardView: NoticeBoardView | null = null;
  private questsView: QuestsView | null = null;
  /** Keys seen, as the server last said plus what this tab has marked since. */
  private readonly seen = new Set<string>();
  /** The keys that were seen when the board opened: NEW marks stay up until it closes. */
  private seenAtOpen: ReadonlySet<string> | null = null;
  private readonly unsent = new Set<string>();
  private seenTimer: ReturnType<typeof setTimeout> | null = null;
  private openTimer: ReturnType<typeof setTimeout> | null = null;
  /** The countdowns' tick while the board is open. */
  private ticker: ReturnType<typeof setInterval> | null = null;
  /** When the quests were last read because the day or the week had turned (ms), so a stale answer is not asked again every second. */
  private staleReadAt = 0;
  /** The yard answers' `questsClaimable` the board last read again for, so one count reads once. */
  private claimableRead: number | null = null;
  private sending: string | null = null;
  private loading: Promise<void> | null = null;
  private destroyed = false;
  /** The guided start ran in this visit: the board does not open by itself in it. */
  private guidedThisVisit: boolean;
  private readonly stops: (() => void)[] = [];

  constructor(mounts: YardMounts, deps: NoticeBoardDeps = {}) {
    this.mounts = mounts;
    // On an outpost they go to the main yard, without the outpost's store merging the answer.
    this.actions = deps.actions ?? noticeBoardActions(mainYardRunner(mounts.store, { refreshAfter: false }));
    this.questActions = deps.quests ?? questsActions(mainYardRunner(mounts.store, { refreshAfter: true }));
    this.busy = deps.busy ?? (() => screenBusyExceptBoard(mounts));
    const { element, disc } = dockButton("board", "Notice Board", boardArt(), () => this.toggle());
    this.button = element;
    this.button.classList.add("events-door", "nb-door");
    this.button.setAttribute("aria-expanded", "false");
    this.badge = el("span", "yard-dock__badge events-badge nb-door__badge");
    this.badge.hidden = true;
    disc.append(this.badge);
    mounts.dock.element.append(element);
    this.alerts = new BoardAlerts({ changed: () => this.changed(), ...(deps.notifications && { api: deps.notifications }) });
    this.alerts.setSaveCount(mounts.store.save.notifications);
    this.guidedThisVisit = this.guiding();
    this.button.hidden = this.guidedThisVisit;
    this.stops.push(onBoardTabsChange(() => this.changed()));
    this.stops.push(mounts.store.subscribe((change) => this.storeChanged(change)));
    // Other tabs' feeds (events, news) move on their own: recount now and then.
    const recount = window.setInterval(() => {
      if (!this.board) this.refreshButton();
    }, RECOUNT_MS);
    this.stops.push(() => window.clearInterval(recount));
    this.refreshButton();
  }

  /* ── BoardContext ───────────────────────────────────────────────────── */

  get view(): NoticeBoardView | null {
    return this.boardView;
  }

  get quests(): QuestsView | null {
    return this.questsView;
  }

  now(): number {
    return this.mounts.store.now();
  }

  phone(): boolean {
    return isPhoneLayout();
  }

  isNew(key: string | null | undefined): boolean {
    if (typeof key !== "string" || key === "") return false;
    return !(this.seenAtOpen ?? this.seen).has(key);
  }

  markSeen(keys: readonly string[]): void {
    let added = false;
    for (const key of keys) {
      if (this.seen.has(key)) continue;
      this.seen.add(key);
      this.unsent.add(key);
      added = true;
    }
    if (!added) return;
    this.refreshButton();
    if (this.seenTimer === null) this.seenTimer = setTimeout(() => this.sendSeen(), SEEN_SEND_MS);
  }

  claiming(): string | null {
    return this.sending;
  }

  claimLogin(): Promise<ClaimOutcome> {
    return this.claim(LOGIN_CLAIM, () => this.questActions.claimLogin());
  }

  claimQuest(period: QuestPeriod, slot: number): Promise<ClaimOutcome> {
    return this.claim(questClaimKey(slot, period), () => this.questActions.claim(period, slot));
  }

  claimBonus(period: QuestPeriod): Promise<ClaimOutcome> {
    return this.claim(bonusClaimKey(period), () => this.questActions.claimBonus(period));
  }

  /** Today's Claim All: one request, the "won't fit" question if it is needed, one notice. */
  async claimAll(): Promise<void> {
    if (this.sending !== null) return;
    this.sending = CLAIM_ALL;
    this.changed();
    const result = await sendClaimAll(this.mounts.overlay.modal, (fit) => this.questActions.claimAll(fit));
    this.sending = null;
    if (this.destroyed) return;
    if (result?.ok) {
      this.questsView = result.report.quests;
      this.mounts.notices.show(QUESTS_NOTICE, claimedAllLine(result.report.claimed?.length ?? 0, result.report.granted ?? []), {
        level: "info",
        timeoutMs: 6_000,
      });
    } else if (result) {
      this.mounts.notices.show(QUESTS_NOTICE, refusalText(result.refusal), { timeoutMs: 6_000 });
      // Claimed in another tab, or a new day: draw what is true now.
      void this.load();
    }
    this.changed();
  }

  swapQuest(slot: number): Promise<ClaimOutcome> {
    return this.claim(swapClaimKey(slot), () => this.questActions.swap(slot));
  }

  open(tab?: BoardTabId, auto = false): void {
    if (this.destroyed || !noticeBoardOn()) return;
    if (this.board) {
      if (tab) this.board.show(tab);
      return;
    }
    this.seenAtOpen = new Set(this.seen);
    setBoardOpen(true);
    releaseBoardHold();
    this.button.setAttribute("aria-expanded", "true");
    this.board = new NoticeBoard({
      container: this.mounts.overlay.modal,
      ctx: this,
      ...(tab && { tab }),
      onClose: () => this.closed(),
    });
    void this.actions.opened(auto).then((result) => {
      if (result.ok) this.takeMarks(result.report.board);
    });
    // Opened by hand: read again, so a claim or an attack since shows.
    if (!auto) void this.load();
    // The alerts are read each time it opens, as the bell's list was.
    void this.alerts.load();
    this.ticker = setInterval(() => this.tick(), TICK_MS);
  }

  close(): void {
    this.board?.close();
  }

  changed(): void {
    if (this.destroyed) return;
    this.refreshButton();
    this.board?.update();
  }

  /* ── The rest ───────────────────────────────────────────────────────── */

  toggle(): void {
    if (this.board) this.close();
    else this.open();
  }

  get isOpen(): boolean {
    return this.board !== null;
  }

  /** The board's tab, for the dev hooks. */
  get shown(): NoticeBoard | null {
    return this.board;
  }

  /**
   * The first read on mount, then the decision: open by itself now (once the
   * screen is free) or not at all this visit. Holds the screen until then,
   * except during the guided start, a quiet login, on an outpost or in the
   * Inferno (where it never opens by itself).
   */
  start(): void {
    const mayOpen = this.mounts.store.kind === "main" && !this.guidedThisVisit && !quietLogin() && noticeBoardOn();
    if (mayOpen) holdForBoard();
    void this.load().then(() => {
      if (this.destroyed) return;
      if (!mayOpen || this.guiding() || !this.boardView?.autoOpen) {
        releaseBoardHold();
        return;
      }
      this.openWhenFree();
    });
  }

  /**
   * Reads the board (one read at a time). `loading` is set before the read
   * starts: the main yard's store tells its listeners about the read as it
   * queues it, before `run()` returns, and `storeChanged` calling here then
   * must find this read, not start another (beta 12: an endless loop,
   * "Maximum call stack size exceeded").
   */
  load(): Promise<void> {
    if (this.loading) return this.loading;
    let settle!: { resolve: () => void; reject: (reason: unknown) => void };
    const loading = new Promise<void>((resolve, reject) => (settle = { resolve, reject }));
    this.loading = loading;
    this.read()
      .finally(() => (this.loading = null))
      .then(settle.resolve, settle.reject);
    return loading;
  }

  private async read(): Promise<void> {
    const result = await this.actions.state();
    if (this.destroyed || !result.ok) return;
    this.questsView = result.report.quests;
    this.take(result.report.board);
  }

  /** Takes the server's board read: its seen keys join ours. */
  private take(view: NoticeBoardView): void {
    this.boardView = view;
    for (const key of view.seen) this.seen.add(key);
    this.changed();
  }

  /** Takes the record `opened` and `seen` answer: the rest of the read stays. */
  private takeMarks(marks: NoticeBoardMarks): void {
    if (this.boardView) this.boardView = { ...this.boardView, ...marks };
    for (const key of marks.seen) this.seen.add(key);
    this.refreshButton();
  }

  private openWhenFree(): void {
    this.openTimer = null;
    if (this.destroyed || this.board) return;
    if (this.guiding()) {
      releaseBoardHold();
      return;
    }
    if (this.busy()) {
      holdForBoard();
      this.openTimer = setTimeout(() => this.openWhenFree(), OPEN_LOOK_MS);
      return;
    }
    this.open(undefined, true);
  }

  private async claim(
    key: string,
    send: () => Promise<YardActionResult<QuestsReport>>,
  ): Promise<ClaimOutcome> {
    if (this.sending !== null) return null;
    this.sending = key;
    this.changed();
    const result = await send();
    this.sending = null;
    if (this.destroyed) return null;
    if (result.ok) {
      this.questsView = result.report.quests;
      const line = offBarLine(key, result.report, this.mounts.store.kind === "inferno");
      if (line) this.mounts.notices.show(QUESTS_NOTICE, line, { level: "info", timeoutMs: 5_000 });
      this.changed();
      return null;
    }
    this.changed();
    return refusalText(result.refusal);
  }

  private sendSeen(): void {
    this.seenTimer = null;
    if (this.unsent.size === 0 || this.destroyed) return;
    const keys = [...this.unsent];
    this.unsent.clear();
    void this.actions.seen(keys).then((result) => {
      if (!result.ok) for (const key of keys) this.unsent.add(key);
      else if (!this.destroyed) this.takeMarks(result.report.board);
    });
  }

  /** Each second while open: the countdowns, and a fresh read once the day or the week has turned. */
  private tick(): void {
    const board = this.board;
    if (!board) return;
    const now = this.now();
    tickCountdowns(board.element, now);
    const quests = this.questsView;
    const stale = quests !== null && (now >= quests.nextDayAt || now >= quests.nextWeekAt);
    if (stale && !this.loading && Date.now() - this.staleReadAt >= STALE_RETRY_MS) {
      this.staleReadAt = Date.now();
      void this.load();
    }
  }

  /**
   * The yard moved on: the guided start may have ended, the alerts' count
   * and what the catch-up finished, and a quest finished somewhere in the
   * game (the answer's `questsClaimable` above what the board shows): the
   * board reads again, so its poster turns NEW and the button glows.
   */
  private storeChanged(change: YardChange): void {
    this.followGuide();
    if (this.destroyed) return;
    const save = this.mounts.store.save;
    this.alerts.setSaveCount(save.notifications);
    if (change.reason !== YardChangeReason.AWAY && change.completed.length > 0) this.alerts.jobsFinished(change.completed);
    const claimable = Number(save.questsClaimable);
    if (!Number.isFinite(claimable) || !this.questsView || this.sending !== null) return;
    if (claimable <= this.questsView.claimable) {
      this.claimableRead = null;
      return;
    }
    // One read per count: should the board's read come back below it, the
    // next change does not send it to read again, and the next one, ...
    if (claimable === this.claimableRead) return;
    this.claimableRead = claimable;
    void this.load();
  }

  private closed(): void {
    // A quest card left turned over is on its front at the next open.
    resetTodayFlip();
    if (this.ticker !== null) clearInterval(this.ticker);
    this.ticker = null;
    this.board = null;
    this.seenAtOpen = null;
    setBoardOpen(false);
    this.button.setAttribute("aria-expanded", "false");
    if (this.seenTimer !== null) {
      clearTimeout(this.seenTimer);
      this.sendSeen();
    }
    this.refreshButton();
  }

  private guiding(): boolean {
    return guideRunning(this.mounts.store.save.onboarding?.guide.state);
  }

  /** The guided start ended in this visit: the button comes out, glowing; the board waits for the next day. */
  private followGuide(): void {
    if (!this.button.hidden || this.guiding() || this.destroyed) return;
    this.button.hidden = false;
    void this.load();
  }

  /** The NEW posters on every tab, and the unread alerts. */
  newTotal(): number {
    return boardTabs().reduce((sum, tab) => sum + tabCount(tab, this), 0);
  }

  private refreshButton(): void {
    // A yard that has gone counts nothing: counting makes the tabs follow it again.
    if (this.destroyed) return;
    const count = this.board ? 0 : this.newTotal();
    this.badge.hidden = count === 0;
    setText(this.badge, count > 99 ? "99+" : String(count));
    this.button.classList.toggle("nb-door--glow", count > 0);
    this.button.setAttribute("aria-label", count > 0 ? `Notice Board. ${count} new` : "Notice Board");
    this.button.title = count > 0 ? `Notice Board: ${count} new` : "Notice Board";
  }

  destroy(): void {
    this.destroyed = true;
    for (const stop of this.stops) stop();
    if (this.openTimer !== null) clearTimeout(this.openTimer);
    if (this.ticker !== null) clearInterval(this.ticker);
    this.alerts.destroy();
    if (this.seenTimer !== null) {
      clearTimeout(this.seenTimer);
      this.sendSeen();
    }
    releaseBoardHold();
    this.board?.close();
    this.button.remove();
  }
}

/** The default tabs: Today, and placeholders for Events and News until their real tabs register. */
registerPlaceholderTabs();
registerTodayTab();

export const noticeBoardPlugin: YardPlugin = (mounts) => {
  // Every own yard: the main yard, its outposts and the Inferno (owner, 15 Dec 2026).
  if (!noticeBoardOn()) return;
  const door = new NoticeBoardDoor(mounts);
  door.start();
  window.__noticeBoard = {
    open: (tab) => door.open(tab),
    close: () => door.close(),
    tab: (tab) => door.shown?.show(tab),
    midSwipe: (fraction) => door.shown?.midSwipe(fraction),
    goTo: (index) => door.shown?.goTo(index),
    isOpen: () => door.isOpen,
    newCount: () => door.newTotal(),
  };
  return () => {
    door.destroy();
    delete window.__noticeBoard;
  };
};

YARD_PLUGINS.push(noticeBoardPlugin);
