import { setRadioTowerOn } from "@/game/radio/radioTower";
import { discordLink, onDiscordLink, setDiscordLink } from "@/game/discord/discordLink";
import { openDiscordLinkHere } from "@/ui/discord/DiscordLinkDialog";
import { canTakeCrystal, crystalsHeld } from "@/game/events/crystals";
import { showCrystalEarned } from "@/ui/monsters/CrystalAbilities";
import { pickClearPrizeIn } from "@/api/eventClears";
import {
  cannonOffer,
  onClearPickRequest,
  setClears,
  takeClearPickRequest,
  waitingClears,
} from "@/game/events/clearPicks";
import { openClearPick } from "@/ui/events/ClearPrizePopup";
import { ApiError } from "@/api/http";
import { takeDominionPlace } from "@/app/dominionReturn";
import { setDominionDoor } from "@/game/yard/dominionDoor";
import {
  DOMINION_REGISTER_KEY,
  enterDominionPractice,
  enterDominionWorld,
  prepareDominionYard,
} from "@/ui/events/dominionCard";
import { quietLogin } from "@/game/quietLogin";
import { setBoardLink, setStarterChecklistFeed } from "@/game/noticeBoard/boardLinks";
import { whenScreenFree } from "@/game/noticeBoard/startupGate";
import { boardTakesOver, noticeBoardOn } from "@/ui/noticeBoard/contract";
import {
  closeEventsBoard,
  eventsChanged,
  requestEventsBoard,
  setEventsSource,
  tickEventsBoard,
} from "@/ui/noticeBoard/events/eventsSource";
import {
  eventsActions,
  eventsApi,
  type DominionView,
  type EventsActions,
  type EventsApi,
  type EventView,
  type Mr2WelcomeStatus,
  type RookiePassStatus,
  type StarterChecklistStatus,
} from "@/api/events";
import { ROOKIE_CLAIM_KEY } from "@/ui/events/rookiePassCard";
import {
  checklistPlacement,
  liveSteps,
  readChecklistFolded,
  saveChecklistFolded,
  starterChecklistCard,
} from "@/ui/events/starterChecklist";
import { guideRunning } from "@/game/announcements/announcementQueue";
import {
  claimableCount,
  claimableTiers,
  grantedKorathText,
  grantedKrallenText,
  isOver,
  offBarRewards,
  serverClock,
  type ServerClock,
} from "@/game/events/eventsModel";
import { setEventsFeed } from "@/game/events/eventsFeed";
import { onWaveCardRequest, onWaveFeed, snoozeWaveMark, waveMarkDue, type WaveCardSpot } from "@/game/waves/waveFeed";
import { onHuntCount, withHuntCount } from "@/game/events/pumpkinHunt";
import { currentSeason, seasonFor, setSeason } from "@/game/season";
import {
  announcedWeekend,
  checkinWaiting,
  currentWeekend,
  onWeekendChange,
  readCheckin,
  runningWeekend,
  setWeekendCheckin,
  weekendCheckin,
  type WeekendRun,
} from "@/game/weekend";
import { checkInWeekendMessage } from "@/api/weekend";
import { CLAIM_ALL, claimedAllLine, sendClaimAll } from "@/ui/noticeBoard/claimAll";
import { latestRelease, localSeen, markSeen, whatsNewDecision } from "@/game/events/whatsNew";
import { gameIcon } from "@/ui/gameIcon";
import {
  calendarKey,
  claimedLine,
  EventsPanel,
  readyLine,
  tierKey,
  type EventsPanelOptions,
  type EventsPanelView,
  type EventsWeekend,
} from "@/ui/events/EventsPanel";
import { openWeekendPopup } from "@/ui/events/weekendUi";
import { modalLayer, openWhatsNew } from "@/ui/events/WhatsNewDialog";
import "@/ui/events/pumpkinHuntHint";
import "@/ui/events/presentHuntHint";
import "@/ui/waves/waveEventCard";
import { dockButton } from "@/ui/yard/YardDock";
import { YARD_PLUGINS, type YardMounts, type YardPlugin } from "../yardPlugins";
import { screenBusy } from "./announcements";
import { ReadBackoff } from "@/game/readBackoff";

/** "View yards" (a wave opened a Brukkarg yard) lands on the Next yard box and its Attack. */
const YARD_SPOT = ".yard-next";

/**
 * Own-yard plugin for events (server `game-data/events/events.ts`): the
 * Events button at the top right with a badge for rewards waiting, the Events
 * page, and the "What's new" cards' one pop-up after an update.
 *
 * - **Button.** Shown only while an event is on or coming up. The badge
 *   counts today's calendar treat and any ladder tier reached. A wave event
 *   adds a crossed-swords mark on the other corner while a wave can be
 *   started (`game/waves/waveFeed.ts`); opening the page rests it until the
 *   next day, and a page opened for a wave starts at the top, where the
 *   invasion's card is (neon, 27 Nov 2026).
 * - **Clock.** Countdowns run on the server's clock (`serverClock`); the list
 *   is read again when an event starts or ends, or the next day's treat
 *   opens, and whenever the page opens.
 * - **Claims** go through the yard store's queue, which merges what they pay
 *   (resources, Shiny, store items) into the HUD; a notice says what came.
 * - **Ready.** A picked pumpkin that reaches a ladder tier says so in a
 *   notice whose Claim button opens the page, and the page opens scrolled to
 *   the first Claim (bug report #10: the ladder sits under the calendar,
 *   below the fold on a phone).
 * - **What's new.** The first read also says which release's cards the
 *   player has seen; the newest pops up once (`game/events/whatsNew.ts`).
 * - **Weekend event** (`game/weekend.ts`, owner 13 Nov 2026: in Events, not
 *   a banner on the yard): its card while it runs, else the next one under
 *   Coming up. The button shows while one runs or is announced, so its card
 *   can always be reached. The weekend plugin keeps its pop-up and refresh.
 *
 * - **Event clear prizes** (owner, 30 Nov 2026, `game/events/clearPicks.ts`):
 *   a battle event clear's prize waits for the player's pick, the Spurtz
 *   Cannon's next tier or a crystal. It counts on the badge, keeps the button
 *   shown, sits in a strip on top of the page, and its pick pop-up opens each
 *   time the page opens, and once a battle that cleared a run asks for it.
 *
 * Main yard only: the claims refuse on an outpost.
 */

const EVENTS_NOTICE = "events";
/** Its own key: a notice with a button cannot reuse one shown without. */
const READY_NOTICE = "events-ready";

/** How often the page's countdowns and the list's freshness are checked. */
const TICK_MS = 1_000;
/** A computer's screen, as the centred windows count it (ui.css). */
const COMPUTER_QUERY = "(min-width: 620.02px) and (min-height: 500.02px)";

/**
 * The button's picture: the painted festive calendar with its gold star and
 * rosette (`ui/gameIcon.ts`, art-samples/events-icons), which suits every
 * event, where the Halloween pumpkin did not (owner, 8 Nov).
 */
const buttonArt = (): HTMLImageElement => {
  const image = gameIcon("event", { size: 32, decorative: true, className: "events-door__art" });
  image.sizes = "36px";
  return image;
};

export class EventsDoor {
  readonly button: HTMLButtonElement;
  private readonly badge: HTMLElement;
  private readonly mounts: YardMounts;
  private readonly api: EventsApi;
  private readonly actions: EventsActions;
  private panel: EventsPanel | null = null;
  private events: readonly EventView[] | null = null;
  private dominion: DominionView | null = null;
  /** The "New to Map Room 2" card, or null. */
  private welcome: Mr2WelcomeStatus | null = null;
  /** The Frontier Pass was read before its first reset: read again once it starts. */
  private welcomeAhead = false;
  /** A new player's Rookie Pass (`ui/events/rookiePassCard.ts`), or null. */
  private rookie: RookiePassStatus | null = null;
  /** A new player's starter checklist (`ui/events/starterChecklist.ts`), or null. */
  private checklist: StarterChecklistStatus | null = null;
  /** "Join the Discord" was tapped here: ticked before the server's answer. */
  private discordTapped = false;
  /** The checklist's card on the yard (placement "yard"), or null. */
  private checklistCard: HTMLElement | null = null;
  /** The yard card folded to its one line (remembered on the device). */
  private checklistFolded = readChecklistFolded();
  /** Stops following the store for the checklist's live ticks. */
  private readonly unwatchStore: () => void;
  /** Bob's guide was running at the last store change. */
  private guideWasRunning: boolean;
  private clock: ServerClock | null = null;
  private loadFailed: string | null = null;
  private claiming: string | null = null;
  private refusal: { key: string; message: string } | null = null;
  private loading: Promise<void> | null = null;
  /** Holds back the stale re-read after one that failed or did not help (`readBackoff.ts`). */
  private readonly backoff = new ReadBackoff();
  private timer: number | null = null;
  private destroyed = false;
  private whatsNewChecked = false;
  /** Stops waiting for a free screen to show "What's new". */
  private stopWhatsNew: (() => void) | null = null;
  /** The page was just opened: scroll it to the first Claim once the list shows. */
  private scrollToClaim = false;
  /** The page was opened for a wave (the swords mark): scroll it to the invasion's card once the list shows. */
  private scrollToWave = false;
  /** Where {@link scrollToWave} lands on the card. */
  private waveSpot: WaveCardSpot = "wave";
  /** Stops following the yard hunts' counts: pumpkins, turkeys, presents (`game/events/pumpkinHunt.ts`). */
  private readonly unwatchHunts: () => void;
  /** Stops following the weekend event. */
  private readonly unwatchWeekend: () => void;
  private readonly unwatchDiscord: () => void;
  /** Stops following the wave event (its card and the swords mark). */
  private readonly unwatchWaves: () => void;
  /** The swords mark: a wave can be started. */
  private readonly waveMark: HTMLElement;
  /** The weekend runs the page last drew, so a start or end at midnight redraws it. */
  private weekendDrawn = "";
  /** The weekend pop-up opened from its card, one at a time. */
  private weekendPopupOpen = false;
  /** The weekend check-in being sent from the card. */
  private checkingIn = false;
  /** Why the card's last check-in failed. */
  private checkinError: string | null = null;
  /** Checks in for today's weekend Glimmers (`api/weekend.ts`). */
  private readonly checkIn: () => Promise<string | null>;
  /** The clear pick pop-up, one at a time. */
  private clearPopup: { close(): void } | null = null;
  /** Stops following the battles' pick requests. */
  private readonly unwatchClearRequests: () => void;

  constructor(
    mounts: YardMounts,
    api: EventsApi = eventsApi,
    actions: EventsActions = eventsActions(mounts.store, api),
    checkIn: () => Promise<string | null> = () => checkInWeekendMessage(mounts.store),
  ) {
    this.mounts = mounts;
    this.api = api;
    this.actions = actions;
    this.checkIn = checkIn;
    const { element, disc } = dockButton("events", "Events", buttonArt(), () => this.toggle());
    this.button = element;
    this.button.classList.add("events-door");
    this.button.hidden = true;
    this.button.setAttribute("aria-expanded", "false");
    // A find picked in any yard hunt (a pumpkin, a turkey, a present): its
    // ladder and the badge move at once, not at the next read (B10-12).
    this.unwatchHunts = onHuntCount((count, kind) => {
      if (!this.events) return;
      const before = this.events;
      this.events = withHuntCount(this.events, kind, count);
      this.refresh();
      this.noteTierReady(before, this.events, kind);
    });
    this.unwatchWeekend = onWeekendChange(() => this.refresh());
    this.unwatchDiscord = onDiscordLink(() => {
      // Connected once, the step stays ticked, as on the server, also after disconnecting.
      if (discordLink()?.linked) this.discordTapped = true;
      this.refresh();
    });
    this.badge = document.createElement("span");
    this.badge.className = "yard-dock__badge events-badge";
    this.badge.hidden = true;
    this.waveMark = document.createElement("span");
    this.waveMark.className = "events-door__wave";
    this.waveMark.hidden = true;
    this.waveMark.append(gameIcon("swords", { size: 16, decorative: true }));
    disc.append(this.badge, this.waveMark);
    const unwatchFeed = onWaveFeed(() => this.refresh());
    // Brukkarg War's intro, "View event": the page opens on the event's card.
    const unwatchCard = onWaveCardRequest((spot) => this.openAtWave(spot));
    this.unwatchWaves = () => {
      unwatchFeed();
      unwatchCard();
    };
    // A battle that cleared a run: read the list again, which then opens the pick.
    this.unwatchClearRequests = onClearPickRequest(() => void this.load());
    mounts.dock.element.append(element);
    // A Town Hall 2 or a Hatchery built ticks the checklist at once.
    // (Test stand-ins for the store may have no subscribe.)
    // Bob's guide ending starts the Rookie Pass and the checklist: read the list again then.
    this.guideWasRunning = guideRunning(mounts.store.save?.onboarding?.guide.state);
    this.unwatchStore =
      typeof mounts.store.subscribe === "function" ? mounts.store.subscribe(() => this.onStore()) : () => {};
    this.timer = window.setInterval(() => this.tick(), TICK_MS);
    // The Notice Board's way to this page (its Events tab, until the posters land).
    setBoardLink("eventsPage", () => {
      if (!this.panel) this.toggle();
    });
    // The Notice Board's Today tab shows a small "First steps 0/4" line that
    // brings up this card (owner, 15 Dec 2026: the checklist lives on the yard only).
    setStarterChecklistFeed({
      steps: () => (guideRunning(this.mounts.store.save?.onboarding?.guide.state) ? null : this.checklistSteps()),
      open: () => this.showChecklist(),
    });
    // The Notice Board's Events tab (beta 12): the same view and actions as the page.
    setEventsSource({
      view: () => this.view(),
      options: { ...this.pageActions(), onClose: () => undefined },
      load: () => this.load(),
    });
  }

  /** What the Events page and the Notice Board's Events tab do on a press. */
  private pageActions(): Omit<EventsPanelOptions, "onClose"> {
    return {
      onClaimCalendar: (event) => void this.claimCalendar(event),
      onClaimTier: (event, tier) => void this.claimTier(event, tier),
      onClaimRookie: () => void this.claimRookie(),
      onRegisterDominion: (startsAt) => void this.registerDominion(startsAt),
      onClaimAll: () => void this.claimAll(),
      onChecklistDiscord: () => void this.tapDiscord(),
      onRetry: () => void this.load(),
      onGoToMapRoom2: () => {
        this.panel?.close();
        closeEventsBoard();
        this.mounts.scene.openMap();
      },
      onOpenWeekend: (run) => this.openWeekend(run),
      crystals: () => crystalsHeld(this.mounts.store.save.rewards),
      onSpendCrystals: () => this.openAbilities(),
      canSpendCrystals: () => canTakeCrystal(this.mounts.store.save),
      onOpenClearPick: () => this.openClearPick(),
      onCheckInWeekend: () => void this.checkInWeekend(),
    };
  }

  /** Reads the list (one read at a time). */
  load(): Promise<void> {
    this.loading ??= this.read().finally(() => (this.loading = null));
    return this.loading;
  }

  private async read(): Promise<void> {
    let serverSeen: string | null = null;
    try {
      const body = await this.api.list();
      if (this.destroyed) return;
      this.clock = serverClock(body.now, Date.now());
      this.events = body.events;
      setEventsFeed(body.events, this.clock);
      this.welcome = body.mr2Welcome ?? null;
      this.dominion = body.dominion ?? null;
      this.openDominion();
      if (this.dominion?.phase !== "registration" && this.refusal?.key === DOMINION_REGISTER_KEY) this.refusal = null;
      this.rookie = body.rookiePass ?? null;
      this.checklist = body.starterChecklist ?? null;
      setDiscordLink(body.discordLink ?? null);
      setRadioTowerOn(body.radioTower === true);
      setClears(body.clears);
      this.welcomeAhead = this.welcome !== null && body.now < this.welcome.startsAt;
      // An event that started since the yard loaded dresses it now. The yard's
      // own load already chose among overlapping events (a forced one first),
      // so a season whose event is still on is kept rather than replaced by
      // whichever comes first in this list.
      const activeKinds = body.events.filter((event) => event.status === "active").map((event) => event.kind);
      if (!activeKinds.includes(currentSeason())) setSeason(seasonFor(activeKinds));
      this.loadFailed = null;
      serverSeen = body.whatsNewSeen;
      if (this.stale(this.now)) this.backoff.missed();
      else this.backoff.helped();
    } catch {
      if (this.destroyed) return;
      this.loadFailed = "Could not load the events. Check your connection and try again.";
      this.backoff.missed();
    }
    this.refresh();
    this.checkWhatsNew(serverSeen);
    // A battle just cleared a run: its pick, now the list has it.
    if (takeClearPickRequest()) this.openClearPick();
  }

  /**
   * The oldest waiting clear's pick pop-up (`ui/events/ClearPrizePopup.ts`),
   * if one waits and none is open. Its Next prize opens the next one.
   */
  openClearPick(): void {
    if (this.clearPopup || this.destroyed) return;
    const waiting = waitingClears();
    const clear = waiting[0];
    if (!clear) return;
    const store = this.mounts.store;
    this.clearPopup = openClearPick({
      container: this.mounts.overlay.modal,
      clear,
      waiting: waiting.length,
      offer: cannonOffer(store.save.rewards, store.yard.buildings),
      crystals: crystalsHeld(store.save.rewards),
      canSpend: canTakeCrystal(store.save),
      onPick: async (prize, target) => {
        const result = await pickClearPrizeIn(store, clear.run, prize, target);
        // Two tabs, or a yard that changed under the page: read the list again.
        if (!result.ok) {
          if (result.refusal.reason === "noClear") void this.load();
          return { ok: false, message: result.refusal.message };
        }
        setClears(result.report.clears);
        this.refresh();
        return { ok: true, report: result.report };
      },
      onBuild: (type) => {
        this.panel?.close();
        closeEventsBoard();
        this.mounts.scene.openBuildMenu(type);
      },
      onSpend: () => this.openAbilities(),
      onNext: () => this.openClearPick(),
      onClose: () => {
        this.clearPopup = null;
      },
    });
  }

  /** The "What's new" pop-up, once per visit at most. */
  private checkWhatsNew(serverSeen: string | null): void {
    if (this.whatsNewChecked) return;
    this.whatsNewChecked = true;
    // A test server's quiet login: shut, and nothing marked seen.
    if (quietLogin()) return;
    const latest = latestRelease();
    const decision = whatsNewDecision(latest, serverSeen, localSeen(), this.mounts.store.save.onboarding?.guide.state);
    if (!latest || decision === "none") return;
    // The Notice Board's News tab has it as a poster (beta 12): no pop-up, and the poster marks it seen.
    if (decision === "show" && boardTakesOver("whatsNew")) return;
    void markSeen(latest.version);
    if (decision !== "show") return;
    // It takes its turn with the other pop-ups now, after the board (it used to open over them).
    this.stopWhatsNew?.();
    this.stopWhatsNew = whenScreenFree(
      () => screenBusy(this.mounts),
      () => {
        this.stopWhatsNew = null;
        if (!this.destroyed) openWhatsNew({ container: modalLayer() });
      },
    );
  }

  /** Opens the Events page on the wave event's card (or scrolls an open page there); `yard`: on its Next yard box. */
  openAtWave(spot: WaveCardSpot = "wave"): void {
    // The Notice Board shows the event's poster instead (beta 12).
    if (!this.panel && requestEventsBoard({ kind: "wave", spot })) return;
    if (!this.panel) this.toggle();
    this.scrollToClaim = false;
    this.scrollToWave = true;
    this.waveSpot = spot;
    this.render();
  }

  /**
   * Opens or shuts the Events page. Opened from its button it starts at the
   * top on a computer, where the Frontier Pass leads the page; a phone and
   * `atClaim` (a "Claim" notice) still scroll to the first Claim, which on a
   * phone sits below the fold (bug report #10).
   */
  toggle(atClaim = false): void {
    if (this.panel) {
      this.panel.close();
      return;
    }
    this.panel = new EventsPanel({
      ...this.pageActions(),
      onClose: () => {
        this.panel = null;
        this.refusal = null;
        this.scrollToClaim = false;
        this.scrollToWave = false;
        this.button.setAttribute("aria-expanded", "false");
      },
    }).mount(this.mounts.overlay.content);
    this.button.setAttribute("aria-expanded", "true");
    // Opened for a wave (the swords mark): the page opens on the invasion's card.
    const forWave = !atClaim && waveMarkDue(this.now);
    if (forWave) snoozeWaveMark(this.now);
    this.scrollToWave = forWave;
    // A clear's prize waiting: the page stays at the top, where its strip is.
    const pickWaits = waitingClears().length > 0;
    this.scrollToClaim = atClaim || (!forWave && !pickWaits && window.matchMedia?.(COMPUTER_QUERY).matches !== true);
    // refresh, not only render: the swords mark goes once the page is open.
    this.refresh();
    // A clear's prize waiting: its pick, each time the page opens (owner, 30 Nov 2026).
    void this.load().then(() => {
      if (this.panel) this.openClearPick();
    });
  }

  /** The Events page open (opened if shut), scrolled to the first Claim. */
  private openAtClaim(): void {
    this.mounts.notices.clear(READY_NOTICE);
    // The Notice Board's Events tab instead of the page (beta 12).
    if (!this.panel && requestEventsBoard({ kind: "claim" })) return;
    if (this.panel) {
      this.panel.showFirstClaim();
      return;
    }
    this.toggle(true);
  }

  /** A find of the `kind` hunt that reached a ladder tier: a notice with the tier's rewards and a Claim button. */
  private noteTierReady(before: readonly EventView[], after: readonly EventView[], kind: string): void {
    for (const event of after) {
      if (event.kind !== kind || !event.ladder) continue;
      const old = before.find((other) => other.id === event.id)?.ladder;
      const was = new Set(old ? claimableTiers(old) : []);
      const fresh = claimableTiers(event.ladder).filter((index) => !was.has(index));
      const tier = fresh.length > 0 ? event.ladder.tiers[fresh[fresh.length - 1]!] : undefined;
      if (!tier) continue;
      this.mounts.notices.show(READY_NOTICE, readyLine(tier.need, tier.rewards, kind), {
        level: "info",
        timeoutMs: 10_000,
        actionLabel: "Claim",
        onAction: () => this.openAtClaim(),
      });
      return;
    }
  }

  private get now(): number {
    return this.clock?.now() ?? Date.now() / 1000;
  }

  /** The weekend event at `now`: the run going, and the next one. */
  private weekend(now: number): EventsWeekend {
    const on = runningWeekend(now);
    const { next } = currentWeekend();
    return {
      on,
      next: !on && next && next.startsAt > now ? next : null,
      checkin: weekendCheckin(on, now),
      checkingIn: this.checkingIn,
      checkinError: this.checkinError,
    };
  }

  /**
   * What the page shows of the weekend, as a key: it redraws when this
   * changes (an event starting or ending, a new check-in day at midnight).
   */
  private weekendKey(now: number): string {
    const { on, next, checkin } = this.weekend(now);
    const told = announcedWeekend(now);
    const day = checkin ? `${checkin.day}:${checkin.claimedToday}` : "";
    return [...[on, next, told].map((run) => (run ? `${run.key}:${run.id}` : "")), day].join("|");
  }

  /** The card's Check in: today's 50 Glimmers; the "+50" and the purse come with the yard answer. */
  private async checkInWeekend(): Promise<void> {
    if (this.checkingIn) return;
    this.checkingIn = true;
    this.checkinError = null;
    this.render();
    const message = await this.checkIn();
    if (this.destroyed) return;
    this.checkingIn = false;
    this.checkinError = message;
    this.refresh();
  }

  /** The weekend's pop-up from its card. */
  private openWeekend(run: WeekendRun): void {
    if (this.weekendPopupOpen) return;
    this.weekendPopupOpen = true;
    openWeekendPopup({
      container: this.mounts.overlay.modal,
      run,
      now: this.now,
      onCheckIn: this.checkIn,
      onClose: () => {
        this.weekendPopupOpen = false;
      },
    });
  }

  private view(): EventsPanelView {
    if (this.events) {
      return {
        kind: "list",
        events: this.events,
        now: this.now,
        claiming: this.claiming,
        refusal: this.refusal,
        mr2Welcome: this.welcome,
        rookiePass: this.rookie,
        dominion: this.dominion,
        checklist: checklistPlacement() === "events" ? this.checklistSteps() : null,
        weekend: this.weekend(this.now),
        clearsWaiting: waitingClears().length,
      };
    }
    if (this.loadFailed) return { kind: "error", message: this.loadFailed };
    return { kind: "loading" };
  }

  private render(): void {
    this.weekendDrawn = this.weekendKey(this.now);
    const view = this.view();
    this.panel?.render(view);
    eventsChanged();
    if (this.scrollToWave && view.kind === "list") {
      this.scrollToWave = false;
      const action = this.waveSpot === "yard" ? YARD_SPOT : undefined;
      this.waveSpot = "wave";
      // Brukkarg War's waves start from its yard card.
      if (!this.panel?.showCard("wave", action)) this.panel?.showCard("yards", action);
    }
    if (this.scrollToClaim && view.kind === "list") {
      this.scrollToClaim = false;
      this.panel?.showFirstClaim();
    }
  }

  private refresh(): void {
    const events = this.events ?? [];
    const now = this.now;
    const weekendOut = runningWeekend(now) !== null || announcedWeekend(now) !== null;
    const picks = waitingClears().length;
    const checklistHere = this.checklist !== null && checklistPlacement() === "events";
    // The Notice Board's button has its spot (beta 12); the page opens from the board.
    this.button.hidden =
      noticeBoardOn() ||
      (events.length === 0 && this.welcome === null && this.rookie === null && this.dominion === null && !checklistHere && !weekendOut && picks === 0);
    // A weekend check-in waiting counts as one more thing to claim; so does each
    // clear's prize to pick, and the Rookie Pass's coupon of the day (owner, 14 Dec 2026: a badge, no pop-up).
    const rookieReady = this.rookie?.ready === true && now < this.rookie.nextDayAt ? 1 : 0;
    const count = claimableCount(events) + (checkinWaiting(now) ? 1 : 0) + picks + rookieReady;
    this.badge.hidden = count === 0;
    this.badge.textContent = count > 99 ? "99+" : String(count);
    const wave = waveMarkDue(now);
    this.waveMark.hidden = !wave;
    const parts = [
      ...(count > 0 ? [count === 1 ? "1 reward to claim" : `${count} rewards to claim`] : []),
      ...(wave ? ["a wave is ready"] : []),
    ];
    const words = parts.join(", ");
    this.button.setAttribute("aria-label", words ? `Events. ${words}` : "Events");
    this.button.title = words ? `Events: ${words}` : "Events: what is on and coming up";
    this.render();
    this.drawChecklist();
  }

  /** A store change: the guide just ended (read the list again for the pass), or the yard changed (the checklist). */
  private onStore(): void {
    const running = guideRunning(this.mounts.store.save?.onboarding?.guide.state);
    const ended = this.guideWasRunning && !running;
    this.guideWasRunning = running;
    if (ended) void this.load();
    this.drawChecklist();
  }

  /** The checklist's steps with the yard's own facts on top, or null when there is none. */
  private checklistSteps(): StarterChecklistStatus["steps"] | null {
    if (!this.checklist || this.now >= this.checklist.endsAt) return null;
    const steps = liveSteps(this.checklist, this.mounts.store.yard.buildings, this.discordTapped);
    return steps.every((step) => step.done) ? null : steps;
  }

  /**
   * The checklist's card on the yard (placement "yard"): by the HUD, folded
   * to one line or open, hidden while Bob's guide runs. Redrawn on every
   * store change, so a step ticks as soon as the yard has it.
   */
  private drawChecklist(): void {
    if (this.destroyed) return;
    const steps = checklistPlacement() === "yard" ? this.checklistSteps() : null;
    const hidden = steps === null || guideRunning(this.mounts.store.save?.onboarding?.guide.state);
    const key = hidden ? "" : JSON.stringify([steps, this.checklistFolded, discordLink()?.available === true]);
    if ((this.checklistCard?.dataset["key"] ?? "") === key) return;
    this.checklistCard?.remove();
    this.checklistCard = null;
    if (hidden || !steps) return;
    const card = starterChecklistCard(steps, {
      placement: "yard",
      folded: this.checklistFolded,
      onFold: (folded) => {
        this.checklistFolded = folded;
        saveChecklistFolded(folded);
        this.drawChecklist();
      },
      onDiscord: () => void this.tapDiscord(),
      ...(discordLink()?.available && { onConnectDiscord: () => void openDiscordLinkHere() }),
    });
    card.dataset["key"] = key;
    this.mounts.overlay.content.append(card);
    this.checklistCard = card;
  }

  /** The board's "First steps" line: the yard card unfolds and glows for a moment, its head focused. */
  private showChecklist(): void {
    if (this.destroyed) return;
    if (this.checklistFolded) {
      this.checklistFolded = false;
      saveChecklistFolded(false);
    }
    this.drawChecklist();
    const card = this.checklistCard;
    if (!card) return;
    card.classList.remove("checklist--spot");
    void card.offsetWidth; // restarts the glow when tapped twice
    card.classList.add("checklist--spot");
    card.addEventListener("animationend", () => card.classList.remove("checklist--spot"), { once: true });
    card.querySelector<HTMLElement>(".checklist__head")?.focus({ preventScroll: true });
  }

  /** "Join the Discord": the link opened the invite; the step ticks here at once, then on the server. */
  private async tapDiscord(): Promise<void> {
    this.discordTapped = true;
    this.refresh();
    const result = await this.actions.tapChecklistDiscord?.();
    if (this.destroyed || !result?.ok) return;
    this.checklist = result.report.starterChecklist;
    this.refresh();
  }

  /** The Rookie Pass's Claim: today's free -1 h coupon; the yard's count comes with the answer. */
  private async claimRookie(): Promise<void> {
    if (this.claiming !== null || !this.actions.claimRookie) return;
    this.claiming = ROOKIE_CLAIM_KEY;
    this.refusal = null;
    this.render();
    const result = await this.actions.claimRookie();
    if (this.destroyed) return;
    this.claiming = null;
    if (result.ok) {
      this.rookie = result.report.rookiePass;
      this.mounts.notices.show(EVENTS_NOTICE, claimedLine("Claimed", [{ kind: "speedup", item: "SP2", count: 1 }]), {
        level: "info",
        timeoutMs: 5_000,
      });
    } else {
      this.refusal = { key: ROOKIE_CLAIM_KEY, message: result.refusal.message };
    }
    this.refresh();
    await this.load();
  }

  /** The event's row in the yards list, and the way back in after a reload. */
  private openDominion(): void {
    const view = this.dominion;
    const leave = (): void => undefined;
    const entered = view !== null && view.registered && view.world !== null && !view.unplayed;
    if (view?.registered && view.phase === "registration") {
      setDominionDoor({ label: "Prepare Dominion Yard", open: () => prepareDominionYard(leave, view.startsAt) });
    } else if (entered && view.phase !== "results") {
      setDominionDoor({ label: "Dominion Yard", open: () => enterDominionWorld(leave, view) });
    } else {
      setDominionDoor(null);
    }
    const place = takeDominionPlace();
    if (place === "practice") {
      if (view?.practice) enterDominionPractice(leave);
    } else if (place && entered && view.startsAt === place.startsAt) {
      enterDominionWorld(leave, view);
    }
  }

  private async registerDominion(startsAt: number): Promise<void> {
    const view = this.dominion;
    if (this.claiming !== null || !this.api.registerDominion || view?.phase !== "registration" ||
        view.registered || view.startsAt !== startsAt) return;
    this.claiming = DOMINION_REGISTER_KEY;
    this.refusal = null;
    this.render();
    try {
      const report = await this.api.registerDominion(startsAt);
      // Wait for an overlapping list read before updating the registration.
      await this.loading;
      if (this.destroyed) return;
      if (this.dominion?.startsAt === startsAt && this.dominion.phase === "registration") {
        this.dominion = report.dominion;
        this.clock = serverClock(report.now, Date.now());
      }
    } catch (error) {
      if (this.destroyed) return;
      this.refusal = {
        key: DOMINION_REGISTER_KEY,
        message: error instanceof ApiError ? error.message : "Could not register. Check your connection and try again.",
      };
    }
    this.claiming = null;
    this.refresh();
    await this.load();
  }

  /** The Notice Board's Claim All on its Events tab: one request, the "won't fit" question if needed, one notice. */
  private async claimAll(): Promise<void> {
    const send = this.actions.claimAll;
    if (this.claiming !== null || this.checkingIn || !send) return;
    this.claiming = CLAIM_ALL;
    this.refusal = null;
    this.render();
    const result = await sendClaimAll(this.mounts.overlay.modal, send);
    if (this.destroyed) return;
    this.claiming = null;
    if (result?.ok) {
      const { claimed, granted, rewards, checkin } = result.report;
      // Crystals land in the yard's prizes, which no yard answer carries.
      if (rewards) this.mounts.store.mergeWrite({ rewards });
      const checkedIn = readCheckin(checkin);
      if (checkedIn) setWeekendCheckin(checkedIn);
      this.mounts.notices.show(EVENTS_NOTICE, claimedAllLine(claimed.length, granted), { level: "info", timeoutMs: 6_000 });
    } else if (result) {
      this.mounts.notices.show(EVENTS_NOTICE, result.refusal.message, { timeoutMs: 6_000 });
    }
    this.refresh();
    if (result) await this.load();
  }

  /** Every second: the page's countdowns, and a fresh read when the list has gone stale. */
  private tick(): void {
    if (this.loading) return;
    const now = this.now;
    // The weekend announced, starting or ending (Friday, Saturday or Monday
    // midnight): the button and the page follow without a fresh read.
    if (this.weekendKey(now) !== this.weekendDrawn) {
      this.refresh();
      return;
    }
    if (!this.events) return;
    // After a read that failed or came back still stale, the next waits
    // longer (`readBackoff.ts`): a tab that cannot reach the server does not
    // ask every second.
    if (this.stale(now)) {
      if (this.backoff.ready()) void this.load();
      return;
    }
    this.panel?.tick(now);
    tickEventsBoard(now);
  }

  /** Whether the list has gone stale: an event or the welcome over or begun, or a calendar day turned. */
  private stale(now: number): boolean {
    const events = this.events;
    if (!events) return false;
    return (
      (this.welcome !== null && (now >= this.welcome.endsAt || (this.welcomeAhead && now >= this.welcome.startsAt))) ||
      // The Rookie Pass's day turned: today's claim closed and the next opened.
      (this.rookie !== null && now >= this.rookie.nextDayAt) ||
      (this.checklist !== null && now >= this.checklist.endsAt) ||
      (this.dominion?.nextAt != null && now >= this.dominion.nextAt) ||
      events.some((event) => isOver(event, now) || (event.calendar?.nextAt != null && now >= event.calendar.nextAt))
    );
  }

  private async claimCalendar(event: EventView): Promise<void> {
    if (this.claiming !== null) return;
    this.claiming = calendarKey(event.id);
    this.refusal = null;
    this.render();
    const result = await this.actions.claimCalendar(event.id);
    if (this.destroyed) return;
    this.claiming = null;
    if (result.ok) {
      // The card flips to claimed and the bar floats what landed: only a
      // reward the bar cannot show still raises a notice (owner, 13 Nov 2026).
      const day = offBarRewards(event.calendar?.days[result.report.day - 1] ?? []);
      if (day.length > 0) {
        this.mounts.notices.show(EVENTS_NOTICE, claimedLine(`Day ${result.report.day} claimed`, day), {
          level: "info",
          timeoutMs: 5_000,
        });
      }
    } else {
      this.refusal = { key: calendarKey(event.id), message: result.refusal.message };
    }
    this.render();
    await this.load();
  }

  /** The Champion tab's Abilities view, where crystals are spent. */
  private openAbilities(): void {
    this.panel?.close();
    closeEventsBoard();
    this.mounts.scene.openMonsters("champion", { view: "abilities" });
  }

  private async claimTier(event: EventView, tier: number): Promise<void> {
    if (this.claiming !== null) return;
    const key = tierKey(event.id, tier);
    this.claiming = key;
    this.refusal = null;
    this.render();
    const result = await this.actions.claimTier(event.id, tier);
    if (this.destroyed) return;
    this.claiming = null;
    if (result.ok) {
      // A crystal or a Korath power lands in the yard's prizes, which the
      // page keeps itself (no yard answer carries them).
      if (result.report.rewards) this.mounts.store.mergeWrite({ rewards: result.report.rewards });
      // A clear's crystal: the proper pop-up, with Spend now (owner, 27 Nov 2026).
      const crystal = result.report.granted.find((one) => one.kind === "crystal");
      if (crystal && crystal.kind === "crystal") {
        showCrystalEarned(
          this.mounts.overlay.content,
          crystal.held,
          () => this.openAbilities(),
          1,
          canTakeCrystal(this.mounts.store.save),
        );
        this.render();
        await this.load();
        return;
      }
      // Champions' news stays; resources and Glimmers float on the bar, and
      // the tier flips to claimed (owner, 13 Nov 2026).
      const rewards = offBarRewards(event.ladder?.tiers[tier]?.rewards ?? []);
      const words =
        grantedKrallenText(result.report.granted) ??
        grantedKorathText(result.report.granted) ??
        (rewards.length > 0 ? claimedLine("Claimed", rewards) : null);
      if (words !== null) {
        this.mounts.notices.show(EVENTS_NOTICE, words, {
          level: "info",
          timeoutMs: 5_000,
        });
      }
    } else {
      this.refusal = { key, message: result.refusal.message };
    }
    this.render();
    await this.load();
  }

  destroy(): void {
    this.destroyed = true;
    this.stopWhatsNew?.();
    setBoardLink("eventsPage", null);
    setEventsSource(null);
    setDominionDoor(null);
    setStarterChecklistFeed(null);
    this.unwatchHunts();
    this.unwatchWeekend();
    this.unwatchDiscord();
    this.unwatchWaves();
    this.unwatchClearRequests();
    this.unwatchStore();
    this.checklistCard?.remove();
    this.clearPopup?.close();
    if (this.timer !== null) window.clearInterval(this.timer);
    this.panel?.close();
    this.button.remove();
  }
}

export const eventsPlugin: YardPlugin = (mounts) => {
  if (mounts.store.kind !== "main") return;
  const door = new EventsDoor(mounts);
  void door.load();
  return () => door.destroy();
};

YARD_PLUGINS.push(eventsPlugin);
