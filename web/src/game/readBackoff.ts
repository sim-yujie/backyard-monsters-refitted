/**
 * How soon a panel's own re-read may go again after one that did not help
 * (beta 10, server fix 1, 29 Nov 2026).
 *
 * The quests and events doors re-read their list once it goes stale (a day or
 * an event turned over), checking every second. When that read failed (the
 * server down, a refused request) or came back still stale, the next second
 * asked again, and again, for as long as the tab stayed open: one tab made
 * about two requests a second for hours. Now each read that does not help
 * doubles the wait before the next automatic one, from
 * {@link READ_BACKOFF_FIRST_MS} up to {@link READ_BACKOFF_MAX_MS}; one that
 * helps starts over. A read the player asks for (opening the window, Try
 * again) is not held back.
 */

export const READ_BACKOFF_FIRST_MS = 5_000;
export const READ_BACKOFF_MAX_MS = 5 * 60_000;

export class ReadBackoff {
  private misses = 0;
  private nextAt = -Infinity;

  constructor(private readonly now: () => number = () => Date.now()) {}

  /** Whether an automatic re-read may go now. */
  ready(): boolean {
    return this.now() >= this.nextAt;
  }

  /** A read failed, or left the list as stale as it was: the next one waits longer. */
  missed(): void {
    const wait = Math.min(READ_BACKOFF_MAX_MS, READ_BACKOFF_FIRST_MS * 2 ** this.misses);
    this.misses++;
    this.nextAt = this.now() + wait;
  }

  /** A read brought a fresh list: the next stale one may re-read at once. */
  helped(): void {
    this.misses = 0;
    this.nextAt = -Infinity;
  }
}
