import { getAuthToken } from "@/api/http";
import { modReportsApi, type ModReportsApi, type ModStatus } from "@/api/modReports";
import { make } from "@/ui/friends/rows";
import { ReportsWindow } from "./ReportsWindow";
import { setModStatus } from "./modStatus";
import { artUrl } from "../../artUrl";

/**
 * The moderators' way into Reports (owner, 12 Nov 2026): a button in the
 * More menu's fan (`data-dock="reports"`), the mock-up's monster with shield
 * and sword, with how many players have something open on its badge. Only a
 * moderator sees it: mail answers who is one, once per session, with one
 * `GET /mod/status` fallback if it cannot. Moderators read the
 * count when the yard opens and every two minutes while the game is in view.
 */

export interface ReportsDoorOptions {
  /** Where the window shows: the overlay's modal layer. */
  readonly container: HTMLElement;
  /** Before the window opens: the scene closes what else docks there. */
  readonly onOpen?: () => void;
  /** The routes, for a test. */
  readonly api?: ModReportsApi;
  /** How often the count is read again; 0 for never (a test). */
  readonly pollMs?: number;
  /** The first live mail answer's staff flag; missing or failed falls back once per session. */
  readonly role?: Promise<boolean | undefined> | undefined;
}

export const REPORTS_DOOR_TEXT = {
  label: "Reports",
  title: "Reports: chat lines players reported and the word filter caught",
  picture: artUrl("/assets/popups/military.png"),
} as const;

/** The badge caps here, so it stays one small disc. */
const BADGE_MAX = 99;

export const REPORTS_POLL_MS = 120_000;

/** The real API object is shared across yard visits; test APIs have their own session. */
const sessionStatus = new WeakMap<ModReportsApi, { token: string | null; answer: Promise<ModStatus | undefined> }>();

export class ReportsDoor {
  readonly button: HTMLButtonElement;

  private readonly options: ReportsDoorOptions;
  private readonly api: ModReportsApi;
  private readonly badge: HTMLElement;
  private window: ReportsWindow | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private destroyed = false;
  private moderator = false;
  private readonly ready: Promise<void>;
  private asking = false;
  private cancelWait: (() => void) | null = null;

  constructor(options: ReportsDoorOptions) {
    this.options = options;
    this.api = options.api ?? modReportsApi;
    this.button = make("button", "yard-dock__button yard-dock__button--reports");
    this.button.type = "button";
    this.button.dataset["dock"] = "reports";
    this.button.setAttribute("aria-label", REPORTS_DOOR_TEXT.label);
    this.button.setAttribute("aria-haspopup", "dialog");
    this.button.title = REPORTS_DOOR_TEXT.title;
    const disc = make("span", "yard-dock__disc");
    const picture = make("img", "yard-dock__picture");
    picture.src = REPORTS_DOOR_TEXT.picture;
    picture.alt = "";
    picture.decoding = "async";
    picture.draggable = false;
    this.badge = make("span", "yard-dock__badge reports-door__badge");
    this.badge.hidden = true;
    disc.append(picture, this.badge);
    this.button.append(disc, make("span", "yard-dock__label", REPORTS_DOOR_TEXT.label));
    this.button.addEventListener("click", () => this.toggle());
    this.button.hidden = true;

    this.ready = this.initialise();
    const pollMs = options.pollMs ?? REPORTS_POLL_MS;
    if (pollMs > 0) {
      this.timer = setInterval(() => {
        if (typeof document !== "undefined" && document.hidden) return;
        void this.refresh();
      }, pollMs);
    }
  }

  get isOpen(): boolean {
    return this.window !== null;
  }

  private async initialise(): Promise<void> {
    let role: boolean | undefined;
    try { role = await this.options.role; } catch { /* Fall back once below. */ }
    if (this.destroyed) return;
    if (role !== undefined) {
      this.moderator = role;
      setModStatus({ moderator: role });
      if (role) await this.readCount();
      return;
    }
    // An unknown role needs one fallback, but its count can wait until the tab is shown.
    if (document.hidden) {
      await new Promise<void>((resolve) => {
        const done = (): void => {
          document.removeEventListener("visibilitychange", shown);
          this.cancelWait = null;
          resolve();
        };
        const shown = (): void => { if (!document.hidden) done(); };
        this.cancelWait = done;
        document.addEventListener("visibilitychange", shown);
      });
      if (this.destroyed) return;
    }
    const token = getAuthToken();
    const held = sessionStatus.get(this.api);
    let first = held?.token === token ? held.answer : undefined;
    const alreadyAsked = first !== undefined;
    if (!first) {
      first = this.api.status().catch(() => undefined);
      sessionStatus.set(this.api, { token, answer: first });
    }
    const status = await first;
    if (this.destroyed || !status) return;
    this.applyStatus(status);
    if (alreadyAsked && status.moderator) await this.readCount();
  }

  /** Only known moderators refresh the count, while the game is in view. */
  async refresh(): Promise<void> {
    await this.ready;
    if (this.moderator) await this.readCount();
  }

  private async readCount(): Promise<void> {
    if (this.destroyed || document.hidden || this.asking) return;
    this.asking = true;
    try {
      this.applyStatus(await this.api.status());
    } catch {
      // A known moderator's count can wait until the next round.
    } finally {
      this.asking = false;
    }
  }

  private applyStatus(status: ModStatus): void {
    if (this.destroyed) return;
    this.moderator = status.moderator;
    setModStatus(status);
    this.button.hidden = !status.moderator;
    this.setCount(status.moderator ? status.open : 0);
    if (!status.moderator) this.close();
  }

  private setCount(count: number): void {
    this.badge.hidden = count <= 0;
    this.badge.textContent = count > BADGE_MAX ? `${BADGE_MAX}+` : String(count);
    this.button.setAttribute("aria-label", count > 0 ? `${REPORTS_DOOR_TEXT.label}: ${count} open` : REPORTS_DOOR_TEXT.label);
  }

  toggle(): void {
    if (this.window) this.close();
    else this.open();
  }

  open(): void {
    if (this.window || this.button.hidden) return;
    this.options.onOpen?.();
    this.window = new ReportsWindow({
      ...(this.options.api ? { api: this.options.api } : {}),
      onChanged: () => void this.refresh(),
      onClose: () => {
        this.window = null;
        this.button.setAttribute("aria-expanded", "false");
        void this.refresh();
      },
    }).mount(this.options.container);
    this.button.setAttribute("aria-expanded", "true");
  }

  close(): void {
    this.window?.close();
  }

  destroy(): void {
    this.destroyed = true;
    this.cancelWait?.();
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.close();
    this.button.remove();
  }
}
