import type { TurnstileReport, TurnstileStatus } from "@/api/playTurnstile";
import type { TurnstileApi } from "@/app/scenes/turnstile";

/**
 * The invisible Cloudflare Turnstile check while the game is open (owner,
 * 12 Dec 2026, decisions 16-17). RECORD ONLY: the player sees nothing and
 * nothing is blocked; the server counts each result for the Suspicious play
 * report (`server/src/services/user/playTurnstile.ts`).
 *
 * {@link FIRST_RUN_MS} after the first game screen opens (so Cloudflare's
 * script never slows the game's own load), then every {@link EVERY_MS} while
 * the game stays open, it:
 * 1. asks the server whether the dashboard switch is on; off, it does nothing
 *    more (no script, no widget);
 * 2. with no site key in the build, tells the server so (`no-site-key`);
 * 3. loads Cloudflare's script once, runs the invisible widget (action
 *    {@link ACTION}) for a fresh one-use token, and sends it. A widget that
 *    errors, a script that will not load or no token within
 *    {@link TOKEN_TIMEOUT_MS} is sent as no token with a short reason, which
 *    the server counts as missing.
 *
 * Any failure here is swallowed: the game never notices.
 */

export const FIRST_RUN_MS = 20_000;
export const EVERY_MS = 30 * 60 * 1000;
export const TOKEN_TIMEOUT_MS = 60_000;
/** The server checks a token was made for this action. */
export const ACTION = "play";

export interface PlayTurnstileOptions {
  /** The build's invisible-widget site key; empty for none. */
  readonly siteKey: string;
  readonly status: () => Promise<TurnstileStatus>;
  readonly report: (report: TurnstileReport) => Promise<unknown>;
  /** Loads Cloudflare's script once (`app/scenes/turnstile.ts`). */
  readonly load: () => Promise<TurnstileApi>;
  /** Where the widget is put; a hidden box on the page by default. */
  readonly host?: () => HTMLElement;
}

/** A box for the invisible widget: on the page (Cloudflare needs that) but taking no room. */
const hiddenBox = (): HTMLElement => {
  const box = document.createElement("div");
  box.className = "play-turnstile";
  box.setAttribute("aria-hidden", "true");
  box.style.cssText = "position:fixed;left:0;top:0;width:0;height:0;overflow:hidden;pointer-events:none;";
  document.body.append(box);
  return box;
};

export class PlayTurnstile {
  private started = false;
  private stopped = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private api: TurnstileApi | null = null;
  private widgetId: string | null = null;
  private box: HTMLElement | null = null;
  /** The run waiting for a token, if any. */
  private waiting: ((outcome: TurnstileReport) => void) | null = null;

  constructor(private readonly options: PlayTurnstileOptions) {}

  /** A game screen opened: the first one starts the schedule. The release does nothing (screens come and go). */
  hold(): () => void {
    if (!this.started && !this.stopped) {
      this.started = true;
      this.schedule(FIRST_RUN_MS);
    }
    return () => {};
  }

  /** Signed out or disconnected: no more runs, the widget gone. A later hold starts again. */
  stop(): void {
    this.started = false;
    this.clear();
    this.finish({ reason: "stopped" });
    if (this.api && this.widgetId !== null) {
      try {
        this.api.remove(this.widgetId);
      } catch {
        // Gone already.
      }
    }
    this.widgetId = null;
    this.box?.remove();
    this.box = null;
  }

  /** For good: the page is going. */
  destroy(): void {
    this.stop();
    this.stopped = true;
  }

  /** One run now (tests, and the timer). */
  async run(): Promise<void> {
    if (this.running || this.stopped) return;
    this.running = true;
    try {
      const status = await this.options.status();
      if (status.on !== true) return;
      if (!this.options.siteKey) {
        await this.options.report({ reason: "no-site-key" });
        return;
      }
      let api: TurnstileApi;
      try {
        api = this.api ?? (await this.options.load());
        this.api = api;
      } catch {
        await this.options.report({ reason: "script-not-loaded" });
        return;
      }
      const outcome = await this.token(api);
      if (outcome.reason === "stopped") return;
      await this.options.report(outcome);
    } catch {
      // Record only: a failed request is not the game's business.
    } finally {
      this.running = false;
    }
  }

  /** A fresh token from the invisible widget, or a reason there is none. */
  private token(api: TurnstileApi): Promise<TurnstileReport> {
    return new Promise<TurnstileReport>((resolve) => {
      const timeout = setTimeout(() => this.finish({ reason: "timeout" }), TOKEN_TIMEOUT_MS);
      this.waiting = (outcome) => {
        clearTimeout(timeout);
        resolve(outcome);
      };
      try {
        if (this.widgetId === null) {
          this.box ??= this.options.host?.() ?? hiddenBox();
          this.widgetId =
            api.render(this.box, {
              sitekey: this.options.siteKey,
              action: ACTION,
              "refresh-expired": "manual",
              callback: (token) => this.finish(token ? { token } : { reason: "empty-token" }),
              "error-callback": (code) => this.finish({ reason: `error-${String(code ?? "unknown").slice(0, 16)}` }),
            }) ?? null;
          if (this.widgetId === null) this.finish({ reason: "not-rendered" });
        } else {
          // A token is used once: the widget runs again for a fresh one.
          api.reset(this.widgetId);
        }
      } catch {
        this.finish({ reason: "render-failed" });
      }
    });
  }

  /** Hands the waiting run its outcome, once; a token with no run waiting (a late refresh) is dropped. */
  private finish(outcome: TurnstileReport): void {
    const waiting = this.waiting;
    this.waiting = null;
    waiting?.(outcome);
  }

  private schedule(ms: number): void {
    this.clear();
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.run().finally(() => {
        if (this.started && !this.stopped) this.schedule(EVERY_MS);
      });
    }, ms);
  }

  private clear(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}
