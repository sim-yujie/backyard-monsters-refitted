import type { BotCheckAnswer, BotCheckChallenge, BotCheckTap } from "@/api/botCheck";
import type { CheckReplay } from "./checkRecorder";

/**
 * The in-game check's clock and state (#273).
 *
 * The server asks for a check when it sees bot-like play
 * (`server/src/services/user/botPatterns.ts`), and while one waits the
 * player counts as away and can be attacked. The client learns of it from
 * `checkPending` on the presence ping's answer (every 30 seconds) and on every
 * real action's answer (`api/http.ts` `onAnswer`), then asks for the check
 * and shows it. A right answer (every copy of the monster tapped) clears it;
 * a wrong one gets a new check; three wrong in a row get a 10-minute wait, and
 * the next check after it.
 *
 * Only on game screens: every screen past sign-in holds the watch, as it
 * holds the presence ping. It takes priority over the "Still there?" and
 * "Stay protected?" prompts (`App.ts`): a tap on "Stay protected" protects
 * nothing while a check waits.
 */

/** What the card shows. */
export type BotCheckView =
  | {
      readonly kind: "challenge";
      readonly challenge: BotCheckChallenge;
      /** The last answer was wrong: this is a new check. */
      readonly retry: boolean;
    }
  /** Too many wrong answers: the next check at `until`, a {@link BotCheckWatchOptions.now} time. */
  | { readonly kind: "wait"; readonly until: number };

/** How long after a failed request the watch asks again. */
export const RETRY_MS = 15_000;

/**
 * How long a request may take before the watch gives up on it: one that never
 * settles must not keep the watch from ever asking again (live bug, 15 Dec 2026).
 */
export const REQUEST_TIMEOUT_MS = 20_000;

export interface BotCheckWatchOptions {
  /** Asks the server for the check waiting. */
  readonly fetch: () => Promise<BotCheckAnswer>;
  /** Sends one answer: the taps on the picture. */
  readonly answer: (challenge: string, taps: readonly BotCheckTap[], replay?: CheckReplay) => Promise<BotCheckAnswer>;
  readonly onShow: (view: BotCheckView) => void;
  /** Solved, cleared, or nothing on screen to show it on. */
  readonly onHide: () => void;
  /** Who is signed in; a new account forgets the old one's check. */
  readonly account?: () => string | null;
  /**
   * Which sign-in this is (`authGeneration`): it moves on with every sign-in,
   * which starts a stopped watch again ({@link BotCheckWatch.stop}).
   */
  readonly signIn?: () => number;
  /** Milliseconds; `Date.now` by default. */
  readonly now?: () => number;
}

export class BotCheckWatch {
  private readonly fetchCheck: () => Promise<BotCheckAnswer>;
  private readonly sendAnswer: (challenge: string, taps: readonly BotCheckTap[], replay?: CheckReplay) => Promise<BotCheckAnswer>;
  private readonly onShow: (view: BotCheckView) => void;
  private readonly onHide: () => void;
  private readonly account: () => string | null;
  private readonly signIn: () => number;
  private readonly now: () => number;
  private pending = false;
  private pendingAccount: string | null = null;
  private view: BotCheckView | null = null;
  private holders = 0;
  /** The sign-in the watch was stopped in, or null: a later sign-in starts it again. */
  private stoppedIn: number | null = null;
  private shown = false;
  /** A request is out: the check's fetch, or a tap. */
  private busy = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: BotCheckWatchOptions) {
    this.fetchCheck = options.fetch;
    this.sendAnswer = options.answer;
    this.onShow = options.onShow;
    this.onHide = options.onHide;
    this.account = options.account ?? (() => null);
    this.signIn = options.signIn ?? (() => 0);
    this.now = options.now ?? Date.now;
  }

  /** Whether the card is up. */
  get showing(): boolean {
    return this.shown;
  }

  /** Whether a check waits, as far as the client knows. */
  get waiting(): boolean {
    return this.pending;
  }

  /**
   * Hears `checkPending` from any answer: true, a check waits; false, none
   * does. Answers that do not say leave it as it is.
   */
  hear(checkPending: boolean): void {
    const forgot = this.forgetOtherAccount();
    if (checkPending === this.pending && !forgot) return;
    this.pending = checkPending;
    if (!checkPending) this.view = null;
    this.update();
  }

  /**
   * The server refused an action because a check waits (`checkFirst`): the
   * client may not have heard of it yet (a check sent from the dashboard
   * since the last ping), so it waits now, and shows.
   */
  remind(): void {
    this.hear(true);
  }

  /** Holds the watch for one game screen; the returned function gives it back. */
  hold(): () => void {
    this.holders += 1;
    if (this.holders === 1) this.update();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.holders -= 1;
      if (this.holders === 0) this.update();
    };
  }

  /**
   * Sends the player's taps (Done). A failure is the caller's to show; the
   * check stays as it was.
   */
  async choose(taps: readonly BotCheckTap[], replay?: CheckReplay): Promise<void> {
    const view = this.view;
    if (view?.kind !== "challenge" || this.busy) return;
    this.busy = true;
    const account = this.account();
    try {
      const answer = await this.within(this.sendAnswer(view.challenge.id, taps, replay));
      // Signed out (and maybe in as someone else) while it was on its way.
      if (this.account() === account) this.apply(answer, true);
    } finally {
      this.busy = false;
    }
  }

  /**
   * Until the next sign-in: the idle disconnect and Daydream (which only a
   * reload leaves), and every sign-out inside the page (ban, another tab
   * signed in, the session ran out, maintenance). Signing in again in the same
   * page starts the watch again (live bug, 15 Dec 2026: a player who switched
   * accounts in one tab was refused "Solve the picture check first." with no
   * check ever shown).
   */
  stop(): void {
    this.stoppedIn = this.signIn();
    this.update();
  }

  private get stopped(): boolean {
    return this.stoppedIn !== null && this.stoppedIn === this.signIn();
  }

  /** Forgets a check heard for another account; says whether there was one to forget. */
  private forgetOtherAccount(): boolean {
    if (this.account() === this.pendingAccount) return false;
    this.pendingAccount = this.account();
    const had = this.pending || this.view !== null;
    this.pending = false;
    this.view = null;
    return had;
  }

  /** Takes in a check route's answer. */
  private apply(answer: BotCheckAnswer, tapped: boolean): void {
    if (answer.checkPending === false) {
      this.pending = false;
      this.view = null;
    } else if (answer.challenge) {
      this.pending = true;
      this.view = { kind: "challenge", challenge: answer.challenge, retry: tapped };
    } else if (typeof answer.cooldownUntil === "number") {
      this.pending = true;
      const offsetMs = typeof answer.now === "number" ? answer.now * 1000 - this.now() : 0;
      this.view = { kind: "wait", until: answer.cooldownUntil * 1000 - offsetMs };
    }
    this.pendingAccount = this.account();
    this.update();
  }

  /** Asks for the check, once, when one waits and there is a screen to show it on. */
  private load(): void {
    if (this.busy) return;
    this.busy = true;
    const account = this.account();
    this.within(this.fetchCheck())
      .then(
        (answer) => {
          this.busy = false;
          // Another account's check (a sign-out and in while it was on its
          // way) is not this one's: look again for the account signed in now.
          if (this.account() === account) this.apply(answer, false);
          else this.update();
        },
        () => {
          this.busy = false;
          this.later(RETRY_MS);
        },
      )
      .catch(() => {});
  }

  /** The request, or a failure after {@link REQUEST_TIMEOUT_MS} if it has not settled by then. */
  private within<T>(request: Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("The picture check did not answer.")), REQUEST_TIMEOUT_MS);
      request.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (error: unknown) => {
          clearTimeout(timer);
          reject(error);
        },
      );
    });
  }

  private later(ms: number): void {
    this.clear();
    this.timer = setTimeout(() => {
      this.timer = null;
      // The wait is over, or a request failed: ask again.
      if (this.view?.kind === "wait") this.view = null;
      this.update();
    }, Math.max(0, ms));
  }

  private readonly update = (): void => {
    // Never another account's check: signed out, or in as someone else.
    this.forgetOtherAccount();
    const live = this.pending && this.holders > 0 && !this.stopped;
    if (!live) {
      this.clear();
      this.setShown(null);
      return;
    }
    if (this.view === null) {
      this.load();
      return;
    }
    if (this.view.kind === "wait") this.later(this.view.until - this.now());
    else this.clear();
    this.setShown(this.view);
  };

  private setShown(view: BotCheckView | null): void {
    if (view === null) {
      if (!this.shown) return;
      this.shown = false;
      this.onHide();
      return;
    }
    this.shown = true;
    this.onShow(view);
  }

  private clear(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}
