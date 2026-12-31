import type { DominionView, EventView, Mr2WelcomeStatus, RookiePassStatus } from "@/api/events";
import { CRYSTAL_ICON } from "@/game/events/crystals";
import { calendarDays, payingClaimableTiers, sortEvents, type CountdownTimes } from "@/game/events/eventsModel";
import { FIRST_OPEN_ART } from "@/game/maproom/takeover";
import { frostChainOf } from "@/game/raid/frostChain";
import { handToRoom } from "@/game/wasteland/roomEntry";
import type { WeekendRun } from "@/game/weekend";
import { waveFeed, type WaveCardSpot, type WaveFeedState } from "@/game/waves/waveFeed";
import { startWaveWords } from "@/game/waves/waveText";
import { callNextWave } from "@/game/yard/plugins/waves";
import { MAIN_YARD } from "@/game/yard/ownYards";
import { STARTER_KIT_SUMMARIES } from "@/game/yard/starterKits";
import { el } from "@/ui/dom";
import { formatCountdown } from "@/ui/format";
import { calendarKey, EventCards, nextText, rewardBadge, tierKey, type EventsPanelView } from "@/ui/events/EventsPanel";
import {
  DOMINION_IDENTITY_TEXT,
  DOMINION_REGISTER_KEY,
  DOMINION_TITLE,
  dominionCard,
  dominionPracticeButton,
  dominionPrepareButton,
  dominionRefusal,
  dominionRegisterButton,
  dominionStatusText,
  dominionTime,
  dominionWorldButton,
  enterDominionPractice,
  enterDominionWorld,
  prepareDominionYard,
} from "@/ui/events/dominionCard";
import { mr2WelcomeCard, WELCOME_TITLE, welcomeDaysText, welcomeLeftText, welcomeStartsText } from "@/ui/events/mr2WelcomeCard";
import { passDay, passDaysOf } from "@/ui/events/passTimeline";
import { ROOKIE_CLAIM_KEY, ROOKIE_TITLE, rookieNextText, rookiePassCard } from "@/ui/events/rookiePassCard";
import { WEEKEND_ICON, weekendAmount, weekendCheckinBlock } from "@/ui/events/weekendUi";
import { eventsArt } from "@/ui/events/eventsArt";
import { gameIcon } from "@/ui/gameIcon";
import { harderMark } from "@/ui/waves/harderMark";
import { YARD_GATE_EVERY } from "@/ui/waves/WaveScreens";
import { closeBigView, openBig, openBigView, type BigView } from "../bigView";
import { CLAIM_ALL, needsOwnButton } from "../claimAll";
import { registerBoardTab, type BoardContext, type BoardTab, type ClaimAllOffer, type PosterSpec } from "../contract";
import {
  posterBody,
  posterButton,
  posterHead,
  posterIcon,
  posterPicture,
  progressBar,
  refusalLine,
} from "../poster";
import {
  eventsSource,
  onEventsChange,
  setEventsBoardCloser,
  setEventsBoardHandler,
  tickRoot,
  type EventsBoardRequest,
  type EventsSource,
} from "./eventsSource";
import { countdownLine, eventArt, eventThumb, featureBand, glassCard, paintedArt, paintedBand, paintedPoster, posterLettering, utcDay } from "./posterArt";
import { artUrl } from "@/artUrl";

/**
 * The Notice Board's Events tab (beta 12, owner 14 Dec 2026): the Events page
 * redone as posters. Each poster shows its event in pictures and numbers and
 * carries the one press that matters now (claim today's treat, a ladder tier,
 * check in, start the next wave, go to Map Room 2, pick a clear's prize);
 * "View" opens it big with the page's whole card and all its buttons.
 *
 * - The data and the actions are the events plugin's (`plugins/events.ts`),
 *   through {@link eventsSource}: the same reads, claims and refusals as the
 *   page, so nothing here talks to the server.
 * - A poster is NEW while its key is unseen: the event itself, then each new
 *   treat, tier or check-in day; Brukkarg War's (and every wave event's)
 *   poster takes the place of its intro pop-up, the weekend's of its pop-up.
 * - Countdowns move with the plugin's tick ({@link tickRoot}); the board
 *   redraws only when the data changes.
 *
 * Posters, in order: an event clear's prize waiting, the wave events (painted
 * when their art exists), the weekend, the Frontier Pass, every other event on
 * now or with a claim still open, then Coming up.
 */

/** The tab's context, kept from its first `posters()` call (one per own yard). */
let boardCtx: BoardContext | null = null;
let stopFollowing: (() => void) | null = null;
/** When the tab last asked the plugin for a fresh read. */
let lastRead = 0;
/** A fresh read at most this often while the tab is open (the plugin also reads when the list goes stale). */
const READ_EVERY_MS = 60_000;

/** The event's whole card for the big view, one set per tab (their prize track choices stay). */
let cards: { source: EventsSource; cards: EventCards } | null = null;
const cardsFor = (source: EventsSource): EventCards => {
  if (cards?.source !== source) cards = { source, cards: new EventCards(source.options) };
  return cards.cards;
};

/** The big view's kind and id, so a redraw keeps it in step with the data. */
let bigFor: { id: string; refresh(): void } | null = null;

type ListView = Extract<EventsPanelView, { kind: "list" }>;

/* ── Small parts ───────────────────────────────────────────────────────── */

const eventTimes = (event: EventView): CountdownTimes => ({
  status: event.status,
  startsAt: event.startsAt,
  endsAt: event.endsAt,
  claimUntil: event.claimUntil,
});

/** "View" on a poster: opens it big. */
const viewButton = (open: () => void): HTMLButtonElement => {
  const button = posterButton("View", open, "ghost");
  button.classList.add("nb-btn--view");
  return button;
};

/** A row of buttons at a poster's foot. */
const footRow = (...buttons: (HTMLElement | null)[]): HTMLElement => {
  const row = el("div", "nb-ev__foot");
  for (const button of buttons) if (button) row.append(button);
  return row;
};

/** A body whose countdowns the plugin's tick moves on. */
const tickingBody = (extraClass: string): HTMLElement => {
  const body = posterBody(extraClass);
  tickRoot(body);
  return body;
};

/** Leaves the board for a window or a scene the press opens. */
const leaveBoard = (ctx: BoardContext, then: () => void): void => {
  closeBigView();
  ctx.close();
  then();
};

/* ── The big view ──────────────────────────────────────────────────────── */

/** An event's whole Events-page card, big, with its painted picture when it has one. */
const openEventBig = (ctx: BoardContext, source: EventsSource, event: EventView, focus?: string): BigView | null => {
  const art = paintedPoster(event);
  const content = (): HTMLElement => {
    const view = source.view();
    const live = view.kind === "list" ? view.events.find((one) => one.id === event.id) : undefined;
    const box = el("div", "nb-big__card");
    if (view.kind !== "list" || !live) {
      box.append(el("p", "nb-poster__line", "This event is over."));
      return box;
    }
    box.append(cardsFor(source).activeCard(live, view));
    // Frostmaw's card is only his words (no calendar, no ladder): his steps so far under them.
    if (live.kind === "frostmaw") box.append(frostBigPart(ctx, view.now));
    tickRoot(box);
    return box;
  };
  const big = openBigView({
    ctx,
    kind: "event",
    title: event.title,
    art: art ?? eventArt(event),
    lettering: posterLettering(event.title),
    content,
    onClose: () => {
      if (bigFor?.id === event.id) bigFor = null;
    },
  });
  if (!big) return null;
  bigFor = { id: event.id, refresh: () => big.refresh() };
  if (focus) revealIn(big, focus);
  return big;
};

/** Scrolls the big view to its first `selector` (a wave's Start, a yard's Attack); the yards come a moment later. */
const revealIn = (big: BigView, selector: string): void => {
  let tries = 0;
  const look = (): void => {
    if (!big.isOpen) return;
    const target = big.content.querySelector<HTMLElement>(selector);
    if (target) target.scrollIntoView?.({ block: "nearest" });
    else if (++tries < 40) window.setTimeout(look, 100);
  };
  look();
};

/** The Frontier Pass big: the page's own card, its timeline and help. */
const openWelcomeBig = (ctx: BoardContext, source: EventsSource): void => {
  const content = (): HTMLElement => {
    const view = source.view();
    const box = el("div", "nb-big__card");
    const status = view.kind === "list" ? (view.mr2Welcome ?? null) : null;
    if (!status || view.kind !== "list") box.append(el("p", "nb-poster__line", "The Frontier Pass is over."));
    else box.append(mr2WelcomeCard(status, view.now, () => source.options.onGoToMapRoom2?.()));
    tickRoot(box);
    return box;
  };
  const big = openBigView({ ctx, kind: "pass", title: WELCOME_TITLE, art: null, content });
  if (big) bigFor = { id: "mr2-welcome", refresh: () => big.refresh() };
};

/* ── The posters ───────────────────────────────────────────────────────── */

/** A battle event clear's prize waiting for the pick: the Spurtz Cannon's next tier or a crystal. */
const prizePoster = (source: EventsSource, waiting: number): PosterSpec => ({
  id: "clear-prize",
  kind: "prize",
  title: waiting > 1 ? `Event prize ×${waiting}` : "Event prize",
  newKey: `clear:${waiting}`,
  build: () => {
    const body = posterBody("nb-ev nb-prize");
    const art = el("div", "nb-prize__art");
    const crystal = posterPicture(artUrl(`${import.meta.env.BASE_URL}${CRYSTAL_ICON.slice(1)}`), "nb-prize__crystal");
    art.append(gameIcon("gift", { size: 32, decorative: true, className: "nb-prize__gift" }), crystal);
    if (waiting > 1) art.append(el("span", "nb-prize__count", `×${waiting}`));
    body.append(
      posterHead("Event prize", "Cannon or crystal"),
      art,
      footRow(posterButton("Pick", () => source.options.onOpenClearPick?.())),
    );
    return body;
  },
});

/** The wave feed's state for `event`, when the feed is on it. */
const feedFor = (event: EventView, feed: WaveFeedState = waveFeed()): (WaveFeedState & { status: NonNullable<WaveFeedState["status"]> }) | null =>
  feed.status && feed.status.run === event.id ? { ...feed, status: feed.status } : null;

/** Whether an event has waves (Brukkarg War, the Wild Monster Invasions). */
const isWaveEvent = (event: EventView): boolean =>
  event.kind === "wave" || (event.kind === "yards" && event.id.startsWith("brukwar-")) || feedFor(event) !== null;

/**
 * A wave event: its painted poster (Brukkarg War) or its banner on paper,
 * the waves won on a bar, the yards opened (one per 5 waves on Brukkarg War),
 * the time left and "Start wave N", which leaves the board for the fight.
 */
const wavePoster = (ctx: BoardContext, source: EventsSource, event: EventView, view: ListView): PosterSpec => {
  const feed = feedFor(event);
  const ready = feed !== null && feed.status.next !== null && !feed.busy && !feed.blocked;
  const painted = paintedPoster(event) !== null;
  return {
    id: `event-${event.id}`,
    kind: painted ? "wave-painted" : "wave",
    title: event.title,
    size: "big",
    painted,
    newKey: ready ? `wave:${event.id}:${utcDay(view.now)}` : `event:${event.id}`,
    build: () => {
      const body = tickingBody(`nb-ev nb-wave${painted ? " nb-painted" : ""}`);
      const art = painted ? paintedPoster(event) : null;
      if (art) {
        const picture = posterPicture(art, "nb-painted__img");
        picture.addEventListener("click", () => openEventBig(ctx, source, event));
        body.append(picture, posterLettering(event.title));
      } else {
        body.append(eventArt(event, "nb-ev__banner"), posterHead(event.title));
      }
      const foot = el("div", painted ? "nb-painted__foot" : "nb-wave__foot");
      if (feed) {
        const status = feed.status;
        const waves = el("div", "nb-wave__waves");
        const won = Math.min(status.beaten, status.firstBonusWave - 1 || status.waves);
        const of = status.firstBonusWave - 1 || status.waves;
        waves.append(posterIcon("swords", 16), el("span", "nb-wave__count", `${won}/${of}`), progressBar(won, of));
        if (status.harder) waves.append(harderMark());
        foot.append(waves);
      }
      const row = el("div", "nb-painted__row");
      const gate = feed ? YARD_GATE_EVERY[feed.status.event] : undefined;
      if (feed && gate) {
        const yards = el("div", "nb-wave__yards");
        const open = Math.min(5, Math.floor(feed.status.beaten / gate));
        yards.setAttribute("aria-label", `${open} of 5 yards open`);
        yards.append(posterIcon("outpost", 16));
        for (let i = 0; i < 5; i += 1) yards.append(el("span", `nb-wave__yard${i < open ? " nb-wave__yard--open" : ""}`));
        row.append(yards);
      }
      row.append(countdownLine(eventTimes(event), view.now));
      foot.append(row);
      const buttons: HTMLElement[] = [];
      if (feed && feed.status.next !== null) {
        const words = startWaveWords(feed.status.next, feed.status.firstBonusWave);
        const start = posterButton(feed.busy ? "Starting…" : words, () => leaveBoard(ctx, callNextWave), "primary", posterIcon("swords", 24));
        start.classList.add("nb-wave__start");
        start.disabled = feed.busy || feed.blocked;
        if (feed.blocked) start.title = "Finish the wild raid on your yard first";
        buttons.push(start);
      } else if (event.kind === "yards") {
        buttons.push(posterButton("View yards", () => openEventBig(ctx, source, event, ".yard-next")));
      }
      buttons.push(viewButton(() => openEventBig(ctx, source, event)));
      foot.append(footRow(...buttons));
      body.append(foot);
      return body;
    },
  };
};

/** The weekend's times for a countdown. */
const weekendTimes = (run: WeekendRun, status: "active" | "upcoming"): CountdownTimes => ({
  status,
  startsAt: run.startsAt,
  endsAt: run.endsAt,
});

/** The weekend event: its painted icon stamped with the amount, its line, the time left and the daily check-in. */
const weekendPoster = (source: EventsSource, view: ListView): PosterSpec | null => {
  const weekend = view.weekend;
  const run = weekend?.on ?? null;
  if (!weekend || !run) return null;
  const checkin = weekend.checkin ?? null;
  const waiting = checkin !== null && !checkin.claimedToday && checkin.day > 0;
  return {
    id: "weekend",
    kind: "weekend",
    title: run.title,
    newKey: waiting ? `weekend:${run.key}:checkin:${checkin.day}` : `weekend:${run.key}`,
    build: () => {
      const body = tickingBody(`nb-ev nb-weekend nb-weekend--${run.id}`);
      const art = paintedArt("weekend");
      const icon = gameIcon(WEEKEND_ICON[run.id], { size: 32, decorative: true, className: "nb-ev__band-icon" });
      icon.sizes = "96px";
      const band = art ? paintedBand(art) : featureBand("weekend", icon, weekendAmount(run));
      if (art) band.append(el("span", "nb-weekend__pct nb-ev__band-stamp", weekendAmount(run)));
      band.addEventListener("click", () => source.options.onOpenWeekend?.(run));
      const onCheckIn = source.options.onCheckInWeekend;
      const gift = el("p", "nb-weekend__gift");
      gift.append(posterIcon("gift", 24), el("span", "", "Daily check-in gift"));
      body.append(
        band,
        posterHead(run.title),
        el("p", "nb-weekend__line", run.line),
        countdownLine(weekendTimes(run, "active"), view.now),
        gift,
        weekendCheckinBlock({
          checkin,
          now: view.now,
          onCheckIn: onCheckIn ? () => onCheckIn() : null,
          busy: weekend.checkingIn === true,
          error: weekend.checkinError ?? null,
          amount: run.checkinCoins,
        }),
        footRow(viewButton(() => source.options.onOpenWeekend?.(run))),
      );
      return glassCard(body, band);
    },
  };
};

const KIT_PICTURE = STARTER_KIT_SUMMARIES.find((kit) => kit.id === 1)?.thumbnail ?? "";

/** One of the Frontier Pass's two daily rewards: its picture, what it is, its price and how many are left. */
const passReward = (picture: string, name: string, price: string, left: number, sets: number, today: boolean): HTMLElement => {
  const tile = el("div", `nb-pass__reward${today ? " nb-pass__reward--ready" : " nb-pass__reward--used"}`);
  const pic = el("span", "nb-pass__pic");
  if (picture) pic.append(posterPicture(picture, "nb-pass__img"));
  tile.append(pic, el("span", "nb-pass__name", name), el("span", "nb-pass__price", price), el("span", "nb-pass__left", welcomeLeftText(left, sets)));
  if (!today) tile.append(posterIcon("time", 16));
  return tile;
};

/** The Frontier Pass (`mr2WelcomeCard.ts`): today's two rewards, the days left, and Go to Map Room 2. */
const welcomePoster = (ctx: BoardContext, source: EventsSource, status: Mr2WelcomeStatus, view: ListView): PosterSpec => {
  const ahead = view.now < status.startsAt;
  const usable = status.takeover || status.kit;
  return {
    id: "frontier-pass",
    kind: "pass",
    title: WELCOME_TITLE,
    newKey: usable ? `pass:mr2:${status.startsAt}:${utcDay(view.now)}` : `pass:mr2:${status.startsAt}`,
    build: () => {
      const body = tickingBody("nb-ev nb-pass");
      const days = el("span", "", ahead ? welcomeStartsText(status.startsAt, view.now) : welcomeDaysText(status.endsAt, view.now));
      if (ahead) days.dataset["welcomeStarts"] = String(status.startsAt);
      else days.dataset["welcomeEnds"] = String(status.endsAt);
      const time = el("span", "nb-time");
      time.append(posterIcon("time", 16), days);
      const rewards = el("div", "nb-pass__rewards");
      rewards.append(
        passReward(FIRST_OPEN_ART, "Camp takeover", "10%", status.takeoverLeft, status.sets, status.takeover),
        passReward(KIT_PICTURE, "Starter kit", "Free", status.kitLeft, status.sets, status.kit),
      );
      body.append(
        posterHead(WELCOME_TITLE),
        rewards,
        time,
        footRow(
          usable ? posterButton("Go to Map Room 2", () => source.options.onGoToMapRoom2?.()) : null,
          viewButton(() => openWelcomeBig(ctx, source)),
        ),
      );
      return body;
    },
  };
};

/** The Rookie Pass big: the Events page's own card, its timeline and help. */
const openRookieBig = (ctx: BoardContext, source: EventsSource): void => {
  const content = (): HTMLElement => {
    const view = source.view();
    const box = el("div", "nb-big__card");
    const status = view.kind === "list" ? (view.rookiePass ?? null) : null;
    if (!status || view.kind !== "list") box.append(el("p", "nb-poster__line", "The Rookie Pass is over."));
    else {
      box.append(
        rookiePassCard(status, view.now, {
          claiming: view.claiming === ROOKIE_CLAIM_KEY,
          refusal: view.refusal?.key === ROOKIE_CLAIM_KEY ? view.refusal.message : null,
          onClaim: () => source.options.onClaimRookie?.(),
        }),
      );
    }
    tickRoot(box);
    return box;
  };
  const big = openBigView({ ctx, kind: "rookie", title: ROOKIE_TITLE, art: paintedArt("rookie"), content });
  if (big) bigFor = { id: "rookie-pass", refresh: () => big.refresh() };
};

/**
 * A new player's Rookie Pass (owner, 14 Dec 2026): a free -1h building
 * speed-up a day for 10 days (7 in all). The stopwatch stamped "-1h", the
 * coupons left, the days as dots (a stopwatch where one was claimed) and
 * Claim, which is the page's own claim.
 */
const rookiePoster = (ctx: BoardContext, source: EventsSource, status: RookiePassStatus, view: ListView): PosterSpec => ({
  id: "rookie-pass",
  kind: "rookie",
  title: ROOKIE_TITLE,
  newKey: status.ready ? `rookie:${status.startsAt}:${utcDay(view.now)}` : `rookie:${status.startsAt}`,
  build: () => {
    const body = tickingBody("nb-ev nb-rookie");
    const art = paintedArt("rookie");
    const icon = gameIcon("speedup", { size: 32, decorative: true, className: "nb-ev__band-icon" });
    icon.sizes = "96px";
    const stamp = art ? paintedBand(art) : featureBand("rookie", icon, "-1h");
    if (art) stamp.append(el("span", "nb-weekend__pct nb-ev__band-stamp", "-1h"));
    stamp.addEventListener("click", () => openRookieBig(ctx, source));
    const left = el("span", "nb-rookie__left");
    left.append(posterIcon("speedup", 24), el("span", "", `×${status.left}`));
    left.setAttribute("aria-label", `${status.left} of ${status.sets} speed-ups left`);
    const days = el("ol", "nb-treat__days nb-rookie__days");
    const claimed = passDaysOf(status.startsAt, status.claims, status.days);
    const today = passDay(status.startsAt, view.now, status.days);
    days.setAttribute("aria-label", `${status.sets - status.left} of ${status.sets} speed-ups claimed`);
    for (let day = 1; day <= status.days; day += 1) {
      const state = claimed.has(day) ? "claimed" : day === today ? (status.ready ? "today" : "tomorrow") : day < today ? "missed" : "locked";
      days.append(el("li", `nb-treat__day nb-treat__day--${state}`));
    }
    const time = el("span", "", welcomeDaysText(status.endsAt, view.now));
    time.dataset["welcomeEnds"] = String(status.endsAt);
    const chip = el("span", "nb-time");
    chip.append(posterIcon("time", 16), time);
    const row = el("div", "nb-rookie__row");
    row.append(left, chip);
    body.append(stamp, posterHead(ROOKIE_TITLE, "A free speed-up a day"), row, days);
    const buttons: (HTMLElement | null)[] = [];
    if (status.ready) {
      const claim = posterButton("Claim -1h speed-up", () => source.options.onClaimRookie?.(), "primary", posterIcon("speedup", 24));
      claim.dataset["claim"] = ROOKIE_CLAIM_KEY;
      claim.disabled = view.claiming !== null;
      if (view.claiming === ROOKIE_CLAIM_KEY) claim.classList.add("nb-btn--busy");
      buttons.push(claim);
    } else if (status.left > 0) {
      const next = el("span", "", rookieNextText(status.nextDayAt, view.now));
      next.dataset["rookieNext"] = String(status.nextDayAt);
      const note = el("p", "nb-treat__note");
      note.append(posterIcon("time", 16), next);
      body.append(note);
    }
    buttons.push(viewButton(() => openRookieBig(ctx, source)));
    if (view.refusal?.key === ROOKIE_CLAIM_KEY) body.append(refusalLine(view.refusal.message));
    body.append(footRow(...buttons));
    return glassCard(body, stamp);
  },
});

/** Frostmaw's five steps, one a day: the storm, the watcher, then three frost raids (the last Krampus's). */
const FROST_STEPS: readonly string[] = ["Snowstorm", "Watcher", "Frost raid", "Frost raid", "Krampus"];
/** Their names under the dots, short. */
const FROST_STEP_SHORT: readonly string[] = ["Storm", "Watcher", "Raid", "Raid", "Krampus"];

/**
 * Frostmaw (kind `frostmaw`, beta 12): his poster while his frost window is
 * on (the server lists each window as an event, `frostmawEvents.ts`). The
 * player's own story so far: the five steps as dots, the next one's time,
 * and once the Frozen Rift has opened, the way into the Frozen Wasteland (as
 * the rift on the yard does).
 */
/**
 * The player's Frostmaw story so far, for his poster and his big view: the
 * five steps as dots, then the next one and its time, or once the Frozen
 * Rift has opened the way into the Frozen Wasteland.
 */
const frostStory = (ctx: BoardContext, now: number): { readonly steps: HTMLElement; readonly next: HTMLElement | null; readonly wasteland: HTMLButtonElement | null } => {
  const chain = frostChainOf(ctx.mounts.store.save);
  const step = Math.max(0, Math.min(FROST_STEPS.length, chain?.step ?? 0));
  const steps = el("ol", "nb-frost__steps");
  steps.setAttribute("aria-label", `${step} of ${FROST_STEPS.length} steps done`);
  FROST_STEPS.forEach((name, index) => {
    const state = index < step ? "done" : index === step ? "next" : "later";
    const item = el("li", `nb-frost__step nb-frost__step--${state}`);
    item.title = name;
    item.append(posterIcon(index < 2 ? "time" : "swords", 16), el("span", "nb-frost__step-name", FROST_STEP_SHORT[index] ?? name));
    steps.append(item);
  });
  if (chain?.rift === true) {
    const wasteland = posterButton("Frozen Wasteland", () =>
      leaveBoard(ctx, () => {
        handToRoom({ save: ctx.mounts.store.save, notice: null, owner: null });
        ctx.mounts.scene.openWasteland();
      }),
    );
    return { steps, next: null, wasteland };
  }
  const next = el("p", "nb-frost__next");
  next.append(el("strong", "", step < FROST_STEPS.length ? `Next: ${FROST_STEPS[step]}` : "The Frozen Rift is opening"));
  if (chain?.nextAt != null && chain.nextAt > now) next.append(el("span", "", nextStepText(chain.nextAt - now)));
  return { steps, next, wasteland: null };
};

/** Frostmaw's story in his big view, under the page's card. */
const frostBigPart = (ctx: BoardContext, now: number): HTMLElement => {
  const story = frostStory(ctx, now);
  const part = el("section", "nb-frost nb-frost--big");
  part.append(story.steps);
  if (story.next) part.append(story.next);
  if (story.wasteland) part.append(footRow(story.wasteland));
  return part;
};

const frostmawPoster = (ctx: BoardContext, source: EventsSource, event: EventView, view: ListView): PosterSpec => {
  const chain = frostChainOf(ctx.mounts.store.save);
  const step = Math.max(0, Math.min(FROST_STEPS.length, chain?.step ?? 0));
  const rift = chain?.rift === true;
  return {
    id: `event-${event.id}`,
    kind: "frostmaw",
    title: event.title,
    newKey: `event:${event.id}:${rift ? "rift" : `step${step}`}`,
    build: () => {
      const body = tickingBody("nb-ev nb-frost");
      const art = eventArt(event, "nb-ev__banner");
      art.addEventListener("click", () => openEventBig(ctx, source, event));
      body.append(art, posterHead(event.title), countdownLine(eventTimes(event), view.now));
      const story = frostStory(ctx, view.now);
      body.append(story.steps);
      if (story.next) body.append(story.next);
      body.append(story.wasteland ? footRow(story.wasteland, viewButton(() => openEventBig(ctx, source, event))) : footRow(viewButton(() => openEventBig(ctx, source, event))));
      return glassCard(body, art);
    },
  };
};

const nextStepText = (seconds: number): string => ` in ${formatCountdown(seconds)}`;

/** The calendar part: today's treat and its Claim, or when the next one opens; the days as dots. */
const treatPart = (source: EventsSource, event: EventView, view: ListView): HTMLElement | null => {
  const calendar = event.calendar;
  if (!calendar) return null;
  const part = el("section", "nb-treat");
  const days = calendarDays(calendar);
  const today = days.find((day) => day.state === "today");
  const key = calendarKey(event.id);
  if (today) {
    const prize = el("div", "nb-treat__prize");
    prize.append(...today.rewards.map((reward) => rewardBadge(reward)));
    const claim = posterButton(`Claim day ${today.day}`, () => source.options.onClaimCalendar(event));
    claim.dataset["claim"] = key;
    claim.disabled = view.claiming !== null;
    if (view.claiming === key) claim.classList.add("nb-btn--busy");
    part.append(prize, claim);
  } else {
    const note = el("p", "nb-treat__note");
    if (calendar.claimed >= days.length) note.append(el("span", "", "Every treat claimed"));
    else if (calendar.nextAt !== null) {
      const next = el("span", "", nextText(calendar.nextAt - view.now));
      next.dataset["nextAt"] = String(calendar.nextAt);
      note.append(posterIcon("time", 16), next);
    }
    part.append(note);
  }
  if (view.refusal?.key === key) part.append(refusalLine(view.refusal.message));
  const dots = el("ol", "nb-treat__days");
  dots.setAttribute("aria-label", `${calendar.claimed} of ${days.length} treats claimed`);
  for (const day of days) dots.append(el("li", `nb-treat__day nb-treat__day--${day.state}`));
  part.append(dots);
  return part;
};

/** The ladder part: the counter toward the next tier, that tier's prizes, and Claim when one is ready. */
const ladderPart = (source: EventsSource, event: EventView, view: ListView): HTMLElement | null => {
  const ladder = event.ladder;
  if (!ladder || ladder.tiers.length === 0) return null;
  const part = el("section", "nb-ladder");
  const paying = payingClaimableTiers(event);
  const readyIndex = paying[0];
  const nextIndex = readyIndex ?? ladder.tiers.findIndex((tier) => !tier.claimed);
  const done = nextIndex < 0;
  const tier = done ? ladder.tiers[ladder.tiers.length - 1]! : ladder.tiers[nextIndex]!;
  const head = el("div", "nb-ladder__head");
  head.append(
    el("span", "nb-ladder__label", ladder.label),
    el("span", "nb-ladder__count", `${Math.min(ladder.counter, tier.need).toLocaleString()} / ${tier.need.toLocaleString()}`),
  );
  const claimed = ladder.tiers.filter((one) => one.claimed).length;
  const steps = el("span", "nb-ladder__steps");
  steps.append(posterIcon("gift", 16), el("span", "", `${claimed}/${ladder.tiers.length}`));
  steps.setAttribute("aria-label", `${claimed} of ${ladder.tiers.length} prizes claimed`);
  head.append(steps);
  part.append(head, progressBar(ladder.counter, tier.need));
  const prize = el("div", "nb-ladder__prize");
  if (!done) prize.append(...tier.rewards.map((reward) => rewardBadge(reward)));
  part.append(prize);
  if (readyIndex !== undefined) {
    const key = tierKey(event.id, readyIndex);
    const claim = posterButton("Claim", () => source.options.onClaimTier(event, readyIndex));
    claim.dataset["claim"] = key;
    claim.disabled = view.claiming !== null;
    if (view.claiming === key) claim.classList.add("nb-btn--busy");
    prize.append(claim);
    if (view.refusal?.key === key) part.append(refusalLine(view.refusal.message));
  }
  if (event.locked !== null) {
    const lock = el("p", "nb-ladder__locked");
    lock.append(eventsArt("lock", 16, "nb-ladder__lock"), el("span", "", event.locked));
    part.append(lock);
  }
  return part;
};

/**
 * Any other event on now (or over with a claim open): its banner or a
 * template picture, the time left, today's treat and the ladder's next prize
 * with their Claims, and View for the whole card. A new event the game has
 * never heard of still gets a decent poster this way.
 */
const eventPoster = (ctx: BoardContext, source: EventsSource, event: EventView, view: ListView): PosterSpec => {
  const treatReady = event.calendar?.canClaim === true;
  const tiers = payingClaimableTiers(event);
  const painted = paintedPoster(event) !== null;
  const parts = [`event:${event.id}`];
  if (treatReady) parts.push(`treat:${event.calendar!.claimed + 1}`);
  if (tiers.length > 0) parts.push(`tier:${tiers.join(".")}`);
  return {
    id: `event-${event.id}`,
    kind: "event",
    title: event.title,
    size: "normal",
    newKey: parts.join(":"),
    build: () => {
      const body = tickingBody(`nb-ev nb-event nb-event--${event.kind}`);
      const art = eventArt(event, "nb-ev__banner");
      art.addEventListener("click", () => openEventBig(ctx, source, event));
      body.append(art, posterHead(event.title), countdownLine(eventTimes(event), view.now));
      const treat = treatPart(source, event, view);
      if (treat) body.append(treat);
      const ladder = ladderPart(source, event, view);
      if (ladder) body.append(ladder);
      if (!treat && !ladder) body.append(el("p", "nb-event__text", event.text));
      body.append(footRow(viewButton(() => openEventBig(ctx, source, event))));
      if (painted) body.classList.add("nb-event--has-art");
      return glassCard(body, art);
    },
  };
};

/** One coming event (or weekend) for Coming up: its big picture (when it is next) and its row's square one. */
interface Coming {
  readonly key: string;
  readonly title: string;
  readonly times: CountdownTimes;
  readonly art: () => HTMLElement;
  readonly thumb: () => HTMLElement;
}

/** The coming weekend's picture: its painting (the running weekend's), else its icon on green, with the amount. */
const comingWeekendArt = (next: WeekendRun, className: string): HTMLElement => {
  const painted = paintedArt("weekend");
  const box = painted ? paintedBand(painted, className) : el("span", `${className} nb-soon__art--icon`);
  box.classList.add(`nb-weekend--${next.id}`);
  if (!painted) {
    const icon = gameIcon(WEEKEND_ICON[next.id], { size: 32, decorative: true, className: "nb-soon__icon" });
    icon.sizes = "96px";
    box.append(icon);
  }
  box.append(el("span", "nb-weekend__pct nb-ev__band-stamp", weekendAmount(next)));
  return box;
};

/**
 * Coming up: the next event big with its picture (a painting when it has one)
 * and a SOON stamp in the corner, the ones after it as rows with a square
 * picture each (owner, 17 Dec 2026).
 */
const comingPoster = (view: ListView, upcoming: readonly EventView[]): PosterSpec | null => {
  const items: Coming[] = upcoming.map((event) => ({
    key: event.id,
    title: event.title,
    times: eventTimes(event),
    art: () => eventArt(event, "nb-soon__art"),
    thumb: () => eventThumb(event),
  }));
  const next = view.weekend?.on ? null : (view.weekend?.next ?? null);
  if (next) {
    items.push({
      key: `weekend-${next.key}`,
      title: next.title,
      times: weekendTimes(next, "upcoming"),
      art: () => comingWeekendArt(next, "nb-soon__art"),
      thumb: () => comingWeekendArt(next, "nb-soon__art nb-ev__band--thumb"),
    });
  }
  if (items.length === 0) return null;
  items.sort((a, b) => a.times.startsAt - b.times.startsAt);
  const [first, ...rest] = items as [Coming, ...Coming[]];
  return {
    id: "coming-up",
    kind: "soon",
    title: "Coming up",
    newKey: `soon:${first.key}`,
    build: () => {
      const body = tickingBody("nb-ev nb-soon");
      const lead = el("div", "nb-soon__lead");
      const art = el("div", "nb-soon__pic");
      // "Starts in 1d 0h" says it: no SOON stamp over the picture (rule 9).
      art.append(first.art());
      const words = el("div", "nb-soon__words");
      words.append(el("h4", "nb-soon__title", first.title), countdownLine(first.times, view.now));
      lead.append(art, words);
      body.append(posterHead("Coming up"), lead);
      if (rest.length > 0) {
        const list = el("ul", "nb-soon__list");
        for (const item of rest) {
          const row = el("li", "nb-soon__row");
          row.append(item.thumb(), el("span", "nb-soon__name", item.title), countdownLine(item.times, view.now));
          list.append(row);
        }
        body.append(list);
      }
      return body;
    },
  };
};

/** While the list loads, or when it could not. */
const statusPoster = (source: EventsSource, view: Exclude<EventsPanelView, ListView>): PosterSpec => ({
  id: "events-status",
  kind: "note",
  title: "Events",
  build: () => {
    const body = posterBody("nb-ev");
    body.append(posterHead("Events"));
    if (view.kind === "loading") body.append(el("p", "nb-poster__line", "Loading events…"));
    else body.append(el("p", "nb-poster__line", view.message), footRow(posterButton("Try again", () => source.options.onRetry())));
    return body;
  },
});

/**
 * On an outpost or in the Inferno (owner, 15 Dec 2026: the board's button is
 * there too): the events run from the main yard (their claims, waves and map
 * rooms are the main yard's), so the tab is one poster that goes there.
 */
const mainYardPoster: PosterSpec = {
  id: "events-main-yard",
  kind: "note",
  title: "Events",
  build: (ctx) => {
    const body = posterBody("nb-ev nb-ev--away");
    const art = el("div", "nb-link__art");
    art.append(posterIcon("event", 32));
    body.append(
      posterHead("Events", "On your main yard"),
      art,
      posterButton("Go to main yard", () => {
        ctx.close();
        ctx.mounts.scene.openYard(MAIN_YARD);
      }),
    );
    return body;
  },
};

const dominionArt = (): string => paintedArt("dominion")!;

const dominionActions = (ctx: BoardContext, source: EventsSource, view: ListView, dominion: DominionView) => ({
  claiming: view.claiming === DOMINION_REGISTER_KEY,
  refusal: view.refusal?.key === DOMINION_REGISTER_KEY ? view.refusal.message : null,
  onRegister: source.options.onRegisterDominion ? () => source.options.onRegisterDominion?.(dominion.startsAt) : null,
  onPractice: () => enterDominionPractice(() => leaveBoard(ctx, () => undefined)),
  onPlay: () => enterDominionWorld(() => leaveBoard(ctx, () => undefined), dominion),
  onPrepare: () => prepareDominionYard(() => leaveBoard(ctx, () => undefined), dominion.startsAt),
});

const openDominionBig = (ctx: BoardContext, source: EventsSource): void => {
  const content = (): HTMLElement => {
    const view = source.view();
    const box = el("div", "nb-big__card");
    if (view.kind === "list" && view.dominion) {
      box.append(dominionCard(view.dominion, view.now, dominionActions(ctx, source, view, view.dominion)));
    } else {
      box.append(el("p", "nb-poster__line", "This season is unavailable."));
    }
    tickRoot(box);
    return box;
  };
  const big = openBigView({
    ctx,
    kind: "event",
    title: DOMINION_TITLE,
    art: dominionArt(),
    content,
    onClose: () => {
      if (bigFor?.id === "monster-dominion") bigFor = null;
    },
  });
  if (big) bigFor = { id: "monster-dominion", refresh: () => big.refresh() };
};

const dominionPoster = (ctx: BoardContext, source: EventsSource, view: ListView, dominion: DominionView): PosterSpec => ({
  id: "monster-dominion",
  kind: "event",
  title: DOMINION_TITLE,
  newKey: `dominion:${dominion.startsAt}${dominion.phase === "results" ? ":results" : ""}`,
  build: () => {
    const body = tickingBody("nb-ev nb-dominion");
    const actions = dominionActions(ctx, source, view, dominion);
    const art = paintedBand(dominionArt());
    const open = () => openDominionBig(ctx, source);
    art.addEventListener("click", open);
    body.append(art, posterHead(DOMINION_TITLE, "14-day free-for-all"), el("p", "nb-poster__line", dominionStatusText(dominion)));
    if (dominion.phase === "registration" && dominion.registrationOpen !== false) body.append(el("p", "nb-poster__sub", DOMINION_IDENTITY_TEXT));
    const time = dominionTime(dominion, view.now);
    if (time) body.append(time);
    const refusal = dominionRefusal(actions.refusal);
    if (refusal) body.append(refusal);
    const register = dominionRegisterButton(dominion, actions);
    register?.classList.add("nb-btn");
    const play = dominionWorldButton(dominion, actions);
    play?.classList.add("nb-btn");
    const prepare = dominionPrepareButton(dominion, actions);
    prepare?.classList.add("nb-btn");
    const practice = dominionPracticeButton(dominion, actions);
    practice?.classList.add("nb-btn");
    if ((play || prepare || register) && practice) practice.classList.replace("btn--primary", "btn--ghost");
    const info = posterButton(dominion.phase === "registration" ? "Rules" : "View", open, "ghost");
    info.classList.add("nb-btn--view");
    body.append(footRow(play, prepare, register, practice, info));
    return glassCard(body, art);
  },
});

/** Every poster of the tab, in order. */
export const eventPosters = (ctx: BoardContext, source: EventsSource): PosterSpec[] => {
  const view = source.view();
  if (view.kind !== "list") return [statusPoster(source, view)];
  const { active, upcoming } = sortEvents(view.events);
  const posters: PosterSpec[] = [];
  const waiting = view.clearsWaiting ?? 0;
  if (waiting > 0 && source.options.onOpenClearPick) posters.push(prizePoster(source, waiting));
  if (view.dominion) posters.push(dominionPoster(ctx, source, view, view.dominion));
  const waves = active.filter(isWaveEvent);
  for (const event of waves) posters.push(wavePoster(ctx, source, event, view));
  const weekend = weekendPoster(source, view);
  if (weekend) posters.push(weekend);
  if (view.rookiePass) posters.push(rookiePoster(ctx, source, view.rookiePass, view));
  if (view.mr2Welcome) posters.push(welcomePoster(ctx, source, view.mr2Welcome, view));
  for (const event of active) {
    if (waves.includes(event)) continue;
    posters.push(event.kind === "frostmaw" ? frostmawPoster(ctx, source, event, view) : eventPoster(ctx, source, event, view));
  }
  const coming = comingPoster(view, upcoming);
  if (coming) posters.push(coming);
  return posters;
};

/* ── The tab ───────────────────────────────────────────────────────────── */

/** Shows the Events tab for the plugin, and the wave event big when asked for it. */
const answer = (request: EventsBoardRequest): boolean => {
  const ctx = boardCtx;
  const source = eventsSource();
  if (!ctx || !source) return false;
  ctx.open("events");
  if (request.kind !== "wave") return true;
  const view = source.view();
  const event = view.kind === "list" ? view.events.find((one) => one.status !== "upcoming" && isWaveEvent(one)) : undefined;
  if (event) openEventBig(ctx, source, event, waveSpot(request.spot));
  return true;
};

const waveSpot = (spot: WaveCardSpot): string => (spot === "yard" ? ".yard-next" : ".wave-card__start, .yard-next");

/** Takes the board's context the first time the board asks for the posters, and follows the plugin's data from then on. */
const follow = (ctx: BoardContext): void => {
  if (boardCtx === ctx) return;
  stopFollowing?.();
  boardCtx = ctx;
  setEventsBoardHandler(answer);
  setEventsBoardCloser(() => {
    closeBigView();
    ctx.close();
  });
  stopFollowing = onEventsChange(() => {
    ctx.changed();
    // The big view's card follows a claim or a fresh read.
    if (bigFor && openBig()) bigFor.refresh();
  });
};

/** Whether the board is open on the Events tab. */
const showingEvents = (ctx: BoardContext): boolean =>
  ctx.mounts.overlay.modal.querySelector('.nb[data-tab="events"]') !== null;

/** How many rewards the tab's Claim All would take: calendar days, ladder tiers, the weekend check-in, the Rookie coupon. */
export const eventsReady = (view: Extract<EventsPanelView, { kind: "list" }>): number => {
  const events = view.events.filter((event) => event.status !== "upcoming");
  const days = events.filter(
    ({ calendar }) => calendar?.canClaim === true && !needsOwnButton(calendar.days[calendar.claimed] ?? []),
  ).length;
  const tiers = events.reduce(
    (sum, event) =>
      sum + payingClaimableTiers(event).filter((index) => !needsOwnButton(event.ladder?.tiers[index]?.rewards ?? [])).length,
    0,
  );
  const checkin = view.weekend?.checkin && !view.weekend.checkin.claimedToday ? 1 : 0;
  const rookie = view.rookiePass?.ready === true && view.now < view.rookiePass.nextDayAt ? 1 : 0;
  return days + tiers + checkin + rookie;
};

const eventsClaimAll = (): ClaimAllOffer | null => {
  const source = eventsSource();
  const view = source?.view();
  const press = source?.options.onClaimAll;
  if (view?.kind !== "list" || !press) return null;
  return {
    ready: eventsReady(view),
    sending: view.claiming === CLAIM_ALL,
    disabled: view.claiming !== null || view.weekend?.checkingIn === true,
    press,
  };
};

export const eventsTab: BoardTab = {
  id: "events",
  label: "Events",
  icon: "event",
  takesOver: ["weekend", "waveIntro"],
  emptyLine: "No event is on right now. Check back soon!",
  claimAll: eventsClaimAll,
  posters: (ctx) => {
    follow(ctx);
    const source = eventsSource();
    if (!source) return ctx.mounts.store.kind !== "main" ? [mainYardPoster] : [];
    // Opened on Events: a fresh read, as the page did when it opened (not more than once a minute).
    if (showingEvents(ctx) && Date.now() - lastRead > READ_EVERY_MS) {
      lastRead = Date.now();
      void source.load();
    }
    return eventPosters(ctx, source);
  },
};

/** Puts the real Events tab on the board (in place of the placeholder). */
export const registerEventsTab = (): void => registerBoardTab(eventsTab);

/** Forgets the board's context, for tests and when the yard goes. */
export const resetEventsTab = (): void => {
  stopFollowing?.();
  stopFollowing = null;
  boardCtx = null;
  bigFor = null;
  cards = null;
  lastRead = 0;
  setEventsBoardHandler(null);
  setEventsBoardCloser(null);
};

