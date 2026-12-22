import type { Scene, SceneContext } from "@/app/SceneManager";
import { SceneName } from "@/app/sceneName";
import { goDominion } from "@/app/dominionRoute";
import { setOwnYardTarget, MAIN_YARD } from "@/game/yard/ownYards";
import { dominionPlay, dominionPractice, dominionPrepare } from "@/api/dominion";
import type { PracticeAction, PracticeView } from "@/api/dominionTypes";
import { ApiError } from "@/api/http";
import { buildsAtOnce } from "@/game/yard/buildCatalogue";
import { Notices } from "@/ui/maproom/Notices";
import { logout } from "@/api/auth";
import { keepDominionPlace } from "@/app/dominionReturn";
import { RepeatPlanMemory } from "@/game/autoAttack/repeatPlanMemory";
import type { MoveMode } from "@/game/maproom/transferPlan";
import { attackRefusal } from "./attackAccess";
import { beforeEventAttack } from "./eventMoves";
import { attacksText, markAttacksSeen, unseenAttacks } from "./seenAttacks";
import { Panels } from "./Panels";
import { EventYard } from "./EventYard";

interface Season {
  startsAt: number;
  world: number;
}

export const openDominionPractice = () => new Dominion("practice", dominionPractice).open();
export const openPreparation = (startsAt: number) =>
  new Dominion("preparation", (action, revision) => dominionPrepare(startsAt, action, revision)).open();
export const openDominionWorld = (season: Season) =>
  new Dominion("shared", (action, revision, options) => dominionPlay(season.startsAt, action, revision, options), season).open();

/** The server's answer to an order made on an older view of the world. A refusal with a reason of its own is final. */
const isStale = (error: unknown): boolean =>
  error instanceof ApiError && error.serverStatus === 409 &&
  !(error.details?.data as { reason?: unknown } | undefined)?.reason && /refresh|changed/i.test(error.message);

/** Orders whose answer has no yard in it: the yard on screen stays. */
const keepsYard = ({ kind }: PracticeAction): boolean =>
  kind === "champion" || kind === "hatch" || kind.startsWith("hatch-") || kind === "repeat-plan" || kind === "smart-move" || kind === "move-monsters";

/** The placement bar already says what became of a wall or trap, and a Repeat and the Juicer have windows of their own. */
const alreadySaid = (action: PracticeAction): boolean =>
  action.kind === "repeat" || action.kind === "juice" ||
  action.kind === "walls" || (action.kind === "build" && buildsAtOnce(action.type, "outpost"));

/** A visit owns the event state. Its individual screens use the game's normal scene lifecycle. */
export class Dominion {
  state!: PracticeView;
  readonly panels: Panels;
  private notices?: Notices;
  private context: SceneContext | undefined;
  private ticket = 0;
  private changed: ((action: PracticeAction) => void) | undefined;
  private receivedAt = performance.now();
  /** What each camp would repeat, remembered between map visits. */
  private readonly repeatPlans = new RepeatPlanMemory();
  private entering = false;
  private refreshing = false;
  private afterRefresh: (() => void) | undefined;
  busy = false;
  /** The outpost just taken over, until the player arrives there. */
  private taken: number | null = null;
  /** Settles when the order now with the server is answered. */
  private answered: Promise<void> = Promise.resolve();
  /** Orders waiting their turn, see {@link order}. Never rejects. */
  private queue: Promise<unknown> = Promise.resolve();
  private queued = 0;
  constructor(
    readonly mode: "shared" | "preparation" | "practice",
    private readonly request: typeof dominionPractice,
    private readonly season?: Season,
  ) {
    this.panels = new Panels(mode, () => this.state, this.command, this.replay,
      this.now);
  }

  /** The event's clock, which in practice is not the real time. */
  now = (): number => this.state.now + Math.floor((performance.now() - this.receivedAt) / 1000);

  private screen(make: () => Scene | Promise<Scene>, battle = false) {
    goDominion(() => {
      let scene: Scene | undefined;
      return {
        enter: async ctx => {
          this.context = ctx;
          this.notices = new Notices();
          this.notices.mount(ctx.overlay.content);
          try {
            scene = await make();
            if (this.context !== ctx) return;
            await scene.enter?.({ ...ctx, goTo: name => {
              if (this.context !== ctx) return;
              if (name === SceneName.DOMINION && battle && !this.state.yard?.mine) this.map();
              else if (name === SceneName.DOMINION) this.yardOrMap();
              else ctx.goTo(name);
            } });
          } catch (err) {
            if (this.context !== ctx) return;
            this.warn(err);
            const close = document.createElement("button");
            close.className = "btn btn--primary dm-return";
            close.textContent = "Return to Main Yard";
            close.onclick = this.leave;
            ctx.overlay.content.append(close);
          }
        },
        update: delta => scene?.update?.(delta),
        resize: (w, h) => scene?.resize?.(w, h),
        exit: () => {
          ++this.ticket;
          this.afterRefresh = undefined;
          this.context = undefined;
          this.changed = undefined;
          this.panels.close();
          scene?.exit?.();
          this.notices?.destroy();
        },
      };
    }, battle);
  }

  open() {
    this.screen(async () => {
      this.state = await this.request({ kind: this.mode === "practice" ? "setup" : "open" }, 0);
      this.receivedAt = performance.now();
      if (this.mode === "practice") keepDominionPlace("practice");
      else if (this.season && this.state.now < this.state.endsAt) keepDominionPlace({ startsAt: this.season.startsAt });
      this.announceAttacks();
      return new EventYard(this);
    });
  }

  get unseen(): number { return unseenAttacks(this.state, this.mode === "practice").length; }

  showActivity = () => {
    markAttacksSeen(this.state, this.mode === "practice");
    this.notices?.clear("dominion-attacked");
    this.panels.show("activity");
    this.changed?.({ kind: "refresh" });
  };

  private toldAt = 0;
  /** Say it on screen when the player was attacked or lost an outpost, once per event. */
  private announceAttacks() {
    const news = unseenAttacks(this.state, this.mode === "practice").filter(entry => entry.at > this.toldAt);
    if (!news.length) return;
    this.toldAt = this.state.now;
    this.notices?.show("dominion-attacked", attacksText(news), {
      level: "warning", timeoutMs: 12_000, actionLabel: "Show", onAction: this.showActivity,
    });
  }

  signOut = () => {
    keepDominionPlace(null);
    logout();
    this.context?.goTo(SceneName.LOGIN);
  };

  leave = () => {
    if (this.afterOrders(this.leave)) return;
    keepDominionPlace(null);
    setOwnYardTarget(MAIN_YARD);
    this.context?.goTo(SceneName.YARD);
  };

  onChange(handler: (action: PracticeAction) => void) { this.changed = handler; }

  warn = (err: unknown) => {
    if (!(err instanceof ApiError)) console.error("Dominion", err);
    this.notices?.show("dominion", err instanceof ApiError ? err.message : "Could not load the event. Try again.", {
      level: "warning", timeoutMs: 6500,
    });
  };

  setNoticeInset(bottom: number) {
    this.notices?.setTopInset(Math.ceil(bottom) + 5);
  }

  notify(message: string) {
    this.notices?.show("dominion", message, { level: "info", timeoutMs: 4000 });
  }

  command = async (action: PracticeAction): Promise<PracticeView> => {
    if (this.busy) throw new ApiError("Please wait for the previous order.", { status: 409 });
    const current = this.ticket;
    const prev = this.state;
    this.busy = true;
    let done!: () => void;
    this.answered = new Promise(resolve => { done = resolve; });
    this.refreshing = action.kind === "refresh";
    try {
      const order = action.kind === "advance" && prev.yard ? { ...action, inspect: prev.yard.id } : action;
      const navigation = action.kind === "refresh" || action.kind === "begin-attack" || action.kind === "scout";
      const next = navigation
        ? await this.request(order, prev.revision, { signal: AbortSignal.timeout(12_000) })
        : await this.request(order, prev.revision);
      if (current !== this.ticket) return next;
      if (this.season && next.startsAt !== this.season.startsAt) throw Error("Unexpected Dominion season");
      // Army-only responses have no inspected yard, or the outpost run from home. Keep the current building window open.
      if (next.yard?.id !== prev.yard?.id && keepsYard(order)) next.yard = prev.yard;
      if (!["refresh", "scout", "repeat-plan", "smart-move"].includes(action.kind)) this.repeatPlans.forgetAll();
      this.receivedAt = performance.now();
      this.state = next;
      this.busy = false;
      if (action.kind === "reset") this.toldAt = 0;
      this.changed?.(action);
      this.announceAttacks();
      if (next.message && action.kind !== "refresh" && !alreadySaid(action)) this.notify(next.message);
      if (action.kind === "reset") this.yardOrMap();
      if (action.kind === "advance" && !this.changed) this.map();
      return next;
    } catch (err) {
      if (current === this.ticket && err instanceof ApiError && err.serverStatus === 404) this.closed();
      if (current === this.ticket && isStale(err) && !prev.preparing) {
        const refresh: PracticeAction = prev.yard ? { kind: "refresh", inspect: prev.yard.id } : { kind: "refresh" };
        const fresh = await this.request(refresh, 0, { signal: AbortSignal.timeout(12_000) });
        if (current === this.ticket) {
          this.receivedAt = performance.now();
          this.state = fresh;
          this.changed?.(refresh);
          this.announceAttacks();
        }
      }
      throw err;
    } finally {
      this.busy = false;
      this.refreshing = false;
      const resume = this.afterRefresh;
      this.afterRefresh = undefined;
      if (current === this.ticket) resume?.();
      done();
    }
  };

  /**
   * An order made while another is with the server waits its turn instead of
   * being refused, so walls can be put down as fast as the player clicks. One
   * refused only because the world moved on is sent again on the new state.
   * `check` runs when its turn comes: a reason stops it before it is sent.
   */
  order = (action: PracticeAction, check?: () => string | null): Promise<PracticeView> => {
    const { ticket } = this;
    this.queued++;
    const sent = this.queue.then(() => this.inTurn(action, ticket, check)).finally(() => { this.queued--; });
    this.queue = sent.catch(() => undefined);
    return sent;
  };

  private async inTurn(action: PracticeAction, ticket: number, check?: () => string | null): Promise<PracticeView> {
    for (let tries = 1; ; tries++) {
      while (this.busy) await this.answered;
      const reason = ticket === this.ticket ? check?.() : "You left this yard before the order was sent.";
      if (reason) throw new ApiError(reason, { status: 409 });
      try {
        return await this.command(action);
      } catch (error) {
        if (tries >= 4 || !isStale(error)) throw error;
      }
    }
  }

  /** Leaving a screen waits for the orders already made on it. */
  private afterOrders(run: () => void): boolean {
    if (!this.queued) return false;
    const { ticket } = this;
    void this.queue.then(() => { if (ticket === this.ticket) run(); });
    return true;
  }

  /** The event was switched off, or its season replaced, while the player was in it. */
  private closed() {
    const { ticket } = this;
    window.setTimeout(() => { if (ticket === this.ticket) this.leave(); }, 5000);
  }

  run = (action: PracticeAction) => { if (!this.busy) void this.command(action).catch(this.warn); };

  /** Whether this is the player's first look at an outpost they just took over. */
  arrived(cell: number): boolean {
    const first = this.taken === cell;
    this.taken = null;
    return first;
  }

  private yardOrMap = () => {
    if (this.state.yard) this.screen(() => new EventYard(this));
    else this.map();
  };

  scout = (cell: number) => {
    if (this.afterOrders(() => this.scout(cell))) return;
    if (this.refreshing) {
      this.afterRefresh ??= () => this.scout(cell);
      return;
    }
    if (this.busy || this.state.preparing) return;
    const current = this.ticket;
    void this.command({ kind: "scout", cell }).then(() => {
      if (current === this.ticket) this.yardOrMap();
    }).catch(this.warn);
  };

  map = () => { if (!this.afterOrders(this.map)) this.openMap(); };

  /** Open the map in move mode: monsters out of this own yard, or in to it. */
  moveMonsters = (cell: number, mode: MoveMode) => {
    if (!this.afterOrders(() => this.moveMonsters(cell, mode))) this.openMap(undefined, { cell, mode });
  };

  private openMap(message?: string, move?: { cell: number; mode: MoveMode }) {
    if (this.state.preparing) return;
    this.screen(async () => {
      // Once on the map there is no inspected yard to return to or refresh.
      this.state = { ...this.state, yard: null };
      const { createWorldMap } = await import("./WorldMap");
      if (message) this.notices?.show("dominion", message, { level: "warning", timeoutMs: 8000 });
      return createWorldMap(this.state, {
        scout: this.scout, attack: this.attack, home: () => this.scout(this.state.home), leave: this.leave,
        signOut: this.signOut, unseen: () => this.unseen,
        // An order on its way brings the news itself.
        refresh: () => this.busy ? Promise.resolve(this.state) : this.command({ kind: "refresh" }),
        now: this.now,
        ...(move && { move }),
        moveMonsters: pairs => this.order({ kind: "move-monsters", pairs }),
        repeatPlans: this.repeatPlans,
        repeatPlan: async cell => (await this.order({ kind: "repeat-plan", cell })).repeatPlan!,
        repeat: (cell, shown) => this.order({ kind: "repeat", cell, ...shown }),
        watch: this.replay,
        capture: async cell => {
          const next = await this.command({ kind: "capture", cell });
          this.taken = cell;
          return next;
        },
        practice: this.mode === "practice",
        standings: () => this.panels.show("standings"),
        activity: this.showActivity,
        ...(this.mode === "practice" && { clock: () => this.panels.show("clock") }),
      });
    });
  }

  attack = (cell: number) => {
    if (this.refreshing) {
      // A background poll must not consume a tap. Recheck the same tile on the new snapshot.
      this.afterRefresh ??= () => this.attack(cell);
      this.notify("Checking the target…");
      return;
    }
    if (this.busy) return this.notify("Please wait for the previous order.");
    const site = this.state.cells.find(s => s.id === cell) ?? (this.state.yard?.id === cell ? this.state.yard : undefined);
    const reason = attackRefusal(this.state, site);
    if (reason) return this.notify(reason);
    const modal = this.context?.overlay.modal;
    // An open battle goes on as it was entered.
    if (!modal || this.state.attack) return this.battle(cell);
    if (this.entering) return;
    this.entering = true;
    const { ticket } = this;
    void beforeEventAttack(modal, this.state, this.state.cells.find(s => s.id === cell) ?? site!, this.now, {
      smartMove: id => this.order({ kind: "smart-move", cell: id }),
      moveAndAttack: (id, moves, shields) => this.order({ kind: "begin-attack", cell: id, moves, shields }),
    }).then(answer => {
      if (!answer || ticket !== this.ticket) return;
      if (typeof answer === "string") this.notify(answer);
      else this.battle(cell, answer.shields);
    }).catch(this.warn).finally(() => { this.entering = false; });
  };

  private battle(cell: number, shields?: "keep") {
    this.screen(async () => {
      const { createDominionAttack } = await import("./LiveAttack");
      return createDominionAttack({
        view: this.state, cell, ...(shields && { shields }), returnScene: SceneName.DOMINION,
        onUnavailable: message => this.openMap(message),
        // Opening an attack needs the same stale-view recovery as other map orders.
        // Checkpoints keep their own revision and must also work on pagehide.
        request: (action, revision, options) => action.kind === "begin-attack"
          ? this.command(action) : this.request(action, revision, options),
        onView: updated => { this.state = updated; this.receivedAt = performance.now(); },
        onCapture: () => { this.taken = cell; },
      });
    }, true);
  }

  replay = (battle = this.state.lastBattle) => {
    if (!battle) return;
    this.screen(async () => (await import("./LiveAttack")).createDominionReplay({ battle, returnScene: SceneName.DOMINION }), true);
  };
}
