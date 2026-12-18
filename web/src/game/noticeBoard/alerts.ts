import { notificationsApi, type GameNotification, type NotificationsApi } from "@/api/notifications";
import { onNotificationSettingsChanged } from "@/api/notificationSettings";
import type { CompletedJob } from "@/api/types";
import { friendsStore, type FriendsStore } from "@/game/friends/friendsStore";

/**
 * The player's alerts (#257, the old bell's list) as the Notice Board's
 * Today tab shows them (owner, 15 Dec 2026: one Alerts poster on Today, the
 * unread count on the board's button, the bell gone from More's fan): what
 * the yard's catch-up finished, attacks while away, achievements and friends'
 * doings, the last 20 none older than 7 days, newest first.
 *
 * The unread count comes with every yard answer and the yard's load
 * (`notifications`, handed in through {@link BoardAlerts.setSaveCount}), so
 * nothing polls. Reading the list, marking one read and Mark all read each
 * bring the server's own count back; the next yard answer with a different
 * count than the last takes over again. Turning a category off or on in
 * Settings asks for the count (and the list, once read) again at once.
 *
 * A model only: the board's door owns one and the Today tab draws it.
 */

export interface BoardAlertsOptions {
  /** The count or the list changed: the board redraws, the button recounts. */
  readonly changed: () => void;
  /** The routes, for a test. */
  readonly api?: NotificationsApi;
  /** The friends list a `friend` alert refreshes (#370), for a test. */
  readonly friends?: Pick<FriendsStore, "nudge">;
}

export class BoardAlerts {
  private readonly options: BoardAlertsOptions;
  private readonly api: NotificationsApi;
  private readonly friends: Pick<FriendsStore, "nudge">;
  private shown: GameNotification[] | null = null;
  private loadFailed = false;
  private count = 0;
  private saveCount: number | null = null;
  /** Bumped by every fetch and mark, so an answer that arrives late is dropped. */
  private generation = 0;
  private destroyed = false;
  private readonly stopSettings: () => void;

  constructor(options: BoardAlertsOptions) {
    this.options = options;
    this.api = options.api ?? notificationsApi;
    this.friends = options.friends ?? friendsStore;
    this.stopSettings = onNotificationSettingsChanged(() => void this.settingsChanged());
  }

  /** The list as last read, newest first; null before the first read. */
  get list(): readonly GameNotification[] | null {
    return this.shown;
  }

  /** The last read failed (and nothing was read before it). */
  get failed(): boolean {
    return this.loadFailed;
  }

  /** How many are unread: the board button's number. */
  get unread(): number {
    return this.count;
  }

  /** The count the latest yard answer carried; a new one takes over. */
  setSaveCount(count: number | undefined): void {
    if (typeof count !== "number" || !Number.isFinite(count)) return;
    const next = Math.max(0, Math.floor(count));
    if (next === this.saveCount) return;
    // A rise may be a friend's request or help (#370): the friends list follows.
    if (this.saveCount !== null && next > this.saveCount) this.friends.nudge();
    this.saveCount = next;
    this.setCount(next);
  }

  /**
   * What the catch-up finished in a yard answer. The server wrote it into the
   * list (all but hatches), so a list already read is read again.
   */
  jobsFinished(completed: readonly CompletedJob[]): void {
    if (this.shown !== null && completed.some((job) => job.kind !== "hatch")) void this.load();
  }

  /** Reads the list and its count. */
  async load(): Promise<void> {
    if (this.destroyed) return;
    const generation = ++this.generation;
    try {
      const { notifications, unread } = await this.api.list();
      if (this.destroyed || generation !== this.generation) return;
      this.shown = [...notifications];
      this.loadFailed = false;
      this.count = unread;
      if (notifications.some((one) => one.kind === "friend" && !one.read)) this.friends.nudge();
    } catch {
      if (this.destroyed || generation !== this.generation) return;
      this.loadFailed = this.shown === null;
    }
    this.options.changed();
  }

  /**
   * Marks one alert read, several (a merged row stands for them), or all of
   * them, at once on the poster and then on the server.
   */
  async markRead(id: number | readonly number[] | "all"): Promise<void> {
    if (this.destroyed || this.shown === null) return;
    const ids: ReadonlySet<number> | "all" = id === "all" ? "all" : new Set(typeof id === "number" ? [id] : id);
    const marks = (one: GameNotification): boolean => ids === "all" || ids.has(one.id);
    const before = this.shown;
    this.shown = before.map((one) => (marks(one) ? { ...one, read: true } : one));
    const dropped = before.filter((one) => !one.read && marks(one)).length;
    this.setCount(ids === "all" ? 0 : Math.max(0, this.count - dropped));
    // A fetch already on its way would show the row unread again.
    const generation = ++this.generation;
    try {
      let unread = this.count;
      if (ids === "all") unread = await this.api.readAll();
      // One after the other, so the last answer's count has them all read.
      else for (const one of ids) unread = await this.api.read(one);
      if (!this.destroyed && generation === this.generation) this.setCount(unread);
    } catch {
      // The dot stays off; the next read brings the server's own state.
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.stopSettings();
  }

  private setCount(count: number): void {
    this.count = Math.max(0, Math.floor(Number.isFinite(count) ? count : 0));
    this.options.changed();
  }

  /** A category turned off or on: the server's count, and its list once read. */
  private async settingsChanged(): Promise<void> {
    if (this.destroyed) return;
    if (this.shown !== null) {
      await this.load();
      return;
    }
    const generation = ++this.generation;
    try {
      const unread = await this.api.unread();
      if (this.destroyed || generation !== this.generation) return;
      // The next yard answer carries the same count; it changes nothing then.
      this.saveCount = unread;
      this.setCount(unread);
    } catch {
      // The next yard answer brings the count.
    }
  }
}
