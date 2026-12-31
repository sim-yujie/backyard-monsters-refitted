import { discordLink } from "@/game/discord/discordLink";
import { openDiscordLinkHere } from "@/ui/discord/DiscordLinkDialog";
import { classicLook } from "@/game/classicLook";
import { CRYSTAL_ICON } from "@/game/events/crystals";
import { crystalArt } from "@/ui/events/crystalArt";
import { PRESENT_HUNT_KIND, PUMPKIN_HUNT_KIND, TURKEY_HUNT_KIND } from "@/game/events/pumpkinHunt";
import type {
  DominionView,
  EventReward,
  EventView,
  LadderView,
  Mr2WelcomeStatus,
  RookiePassStatus,
  StarterChecklistStatus,
} from "@/api/events";
import {
  calendarDays,
  claimableTiers,
  countdownText,
  krallenPenaltyText,
  krallenPrizeText,
  leadsPage,
  rewardText,
  shortAmount,
  shortDate,
  sortEvents,
  type CalendarDayView,
  type CountdownTimes,
} from "@/game/events/eventsModel";
import { championPortrait, showPortrait } from "@/game/portraits";
import { brukkargPicture } from "@/game/maproom/tribeAvatars";
import { KRALLEN_AURA_LEVEL, krallenAuraTimes } from "@/game/yard/krallenAura";
import { artUrl } from "@/artUrl";

/** The Krallen picture the aura reward shows: her level 3 icon, as before the 15 Nov 2026 rebalance. */
const AURA_PICTURE_LEVEL = 3;
import { ArtState, resolveArt } from "@/game/yard/buildingArt";
import { typeName } from "@/game/yard/planner/summary";
import type { WeekendCheckin, WeekendRun } from "@/game/weekend";
import { AMOUNT_CHANGE_SIGNS } from "@/ui/amountChange";
import { formatAmount, formatCountdown } from "@/ui/format";
import { gameIcon, type GameIconName } from "@/ui/gameIcon";
import { centreWindow, type CentreWindow } from "@/ui/centreWindow";
import { Panel } from "@/ui/Panel";
import { resourceIcon, RESOURCE_KEYS, type ResourceRealm } from "@/ui/resourceIcon";
import { eventsArt } from "./eventsArt";
import { mr2WelcomeCard, paintWelcomeReward, paintWelcomeTimeline, welcomeDaysText, welcomeStartsText } from "./mr2WelcomeCard";
import { ROOKIE_CLAIM_KEY, rookiePassCard, tickRookieCard } from "./rookiePassCard";
import { starterChecklistCard } from "./starterChecklist";
import { tickCheckin, WEEKEND_ICON, weekendAmount, weekendCheckinBlock } from "./weekendUi";
import "./events.css";
import { el } from "@/ui/dom";
import {
  DOMINION_REGISTER_KEY, dominionCard, enterDominionPractice, enterDominionWorld, prepareDominionYard, tickDominion,
} from "./dominionCard";

/**
 * The Events page: every event on now with its banner, a countdown to its
 * end and its daily login calendar (14 days, one claim per UTC day), its
 * collection ladder when it has one, then "Coming up" with a countdown to
 * each start.
 *
 * A view only: the plugin (`game/yard/plugins/events.ts`) reads the list,
 * claims, and calls {@link EventsPanel.tick} every second so the countdowns
 * run on the server's clock.
 *
 * The ladder is drawn from the list's `ladder` (server `events.ts`): an event
 * that gets one (the pumpkin hunt) shows it here with no change to this file.
 * An event that pays Krallen (the monthly Krallen Hunt) draws its one tier as
 * a progress bar toward the goal instead, with the prize for this player's
 * Krallen level, why they cannot take part yet, and the claim. Such an event
 * stays listed after its end while its reward can still be claimed.
 * Anything else an event needs on the page goes in the slot
 * `.events-card__extra[data-event=<id>]` through {@link EVENT_EXTRAS}.
 */

/** What an event's own feature can add to its card, keyed by event kind. */
export type EventExtra = (event: EventView) => HTMLElement | null;
export const EVENT_EXTRAS = new Map<string, EventExtra>();

/** A claim's key: `calendar:<event>` or `tier:<event>:<index>`. */
export const calendarKey = (event: string): string => `calendar:${event}`;
export const tierKey = (event: string, tier: number): string => `tier:${event}:${tier}`;

export type EventsPanelView =
  | { readonly kind: "loading" }
  | { readonly kind: "error"; readonly message: string }
  | {
      readonly kind: "list";
      readonly events: readonly EventView[];
      /** Server time, unix s. */
      readonly now: number;
      /** The claim waiting on the server, by key. */
      readonly claiming: string | null;
      /** A refusal to show under its claim. */
      readonly refusal: { readonly key: string; readonly message: string } | null;
      /** The player's "New to Map Room 2" card (`ui/events/mr2WelcomeCard.ts`), first on the page; null for none. */
      readonly mr2Welcome?: Mr2WelcomeStatus | null;
      /** A new player's Rookie Pass (`ui/events/rookiePassCard.ts`), at the very top; null for none. */
      readonly rookiePass?: RookiePassStatus | null;
      readonly dominion?: DominionView | null;
      /**
       * A new player's starter checklist steps when it shows on this page
       * (`ui/events/starterChecklist.ts`, placement "events"), under the Rookie Pass.
       */
      readonly checklist?: StarterChecklistStatus["steps"] | null;
      /** The weekend event (`game/weekend.ts`): its card while it runs, else the next one under "Coming up". */
      readonly weekend?: EventsWeekend | null;
      /** Battle event clears whose prize waits for the pick (`game/events/clearPicks.ts`): the strip on top. */
      readonly clearsWaiting?: number;
    };

/**
 * The weekend event as the page shows it (owner, 13 Nov 2026: in Events,
 * not a banner on the yard): `on` the run going now, `next` the coming one.
 */
export interface EventsWeekend {
  readonly on: WeekendRun | null;
  readonly next: WeekendRun | null;
  /** The player's check-in for `on` (owner, 13 Nov 2026: 50 Glimmers a day), or null when not known. */
  readonly checkin?: WeekendCheckin | null;
  /** A check-in is on its way. */
  readonly checkingIn?: boolean;
  /** Why the last check-in failed. */
  readonly checkinError?: string | null;
}

export interface EventsPanelOptions {
  onClaimCalendar(event: EventView): void;
  onClaimTier(event: EventView, tier: number): void;
  onRetry(): void;
  onClose(): void;
  /** The "New to Map Room 2" card's Go to Map Room 2. */
  onGoToMapRoom2?(): void;
  /** The Rookie Pass card's Claim. */
  onClaimRookie?(): void;
  onRegisterDominion?(startsAt: number): void;
  /** The Notice Board's Claim All on its Events tab. */
  onClaimAll?(): void;
  /** The starter checklist's "Join the Discord" (the link opens the invite). */
  onChecklistDiscord?(): void;
  /** The weekend card pressed: its pop-up (`openWeekendPopup`). */
  onOpenWeekend?(run: WeekendRun): void;
  /** The weekend card's Check in. */
  onCheckInWeekend?(): void;
  /**
   * Monster Madness crystals the player holds (`game/events/crystals.ts`),
   * and Spend: the card shows a line with both when given.
   */
  crystals?(): number;
  onSpendCrystals?(): void;
  /**
   * Whether an owned champion can take a crystal now (`canTakeCrystal`);
   * without one the line says the crystals are saved, with an Abilities
   * button in place of Spend (owner, 29 Nov 2026). Spend when not given.
   */
  canSpendCrystals?(): boolean;
  /** The "prize waiting" strip's Pick: the clear's pick pop-up (`ClearPrizePopup.ts`). */
  onOpenClearPick?(): void;
}

/** A decoration's name, as the yard names it. */
const decorationName = (type: number): string => typeName(type);

/** A store buff's length on its badge: "7d" for Sharper Tools, "12h" for Production Overdrive. */
const SHOP_ITEM_SHORT: Readonly<Record<string, string>> = { BST: "7d", POD: "12h", EXH: "24h" };

/**
 * A store buff's painted icon (`ui/gameIcon.ts`, art-samples/events-icons):
 * Production Overdrive the flaming cog, any other the wrench and hammer.
 */
const SHOP_ITEM_ICON: Readonly<Record<string, GameIconName>> = { POD: "overdrive" };

/** A reward's painted icon, 24 px, its word left to the badge's own words. */
const rewardIcon = (name: GameIconName): HTMLImageElement =>
  gameIcon(name, { size: 24, decorative: true, className: "events-reward__icon" });

/**
 * A decoration's picture taller than this times its width (the Scarecrow,
 * 48 x 72) is drawn taller, so it reads as big as a squat one (the D.A.V.E.
 * Pumpkin, 48 x 64) rather than as a thin sliver.
 */
const TALL_ART = 1.3;

/** The words for a list of rewards: "10,000 Twigs, 10,000 Pebbles + 25 Shiny". */
export const rewardsText = (rewards: readonly EventReward[]): string =>
  rewards.map((reward) => rewardText(reward, decorationName)).join(" + ");

/**
 * A claim's notice: "Day 3 claimed" and the rewards as the panel's own
 * pictures and short figures, "[twig][pebble] +1K", the resources and Shiny
 * green with a plus as gains (owner, 28 Oct); the full words ("Day 3
 * claimed, gained 1,000 Twigs + 1,000 Pebbles") on hover and for a screen
 * reader. `realm` draws the resources as that realm's whatever the screen's
 * is (the Notice Board's claims in the Inferno pay the surface's).
 */
export const claimedLine = (title: string, rewards: readonly EventReward[], realm?: ResourceRealm): HTMLElement => {
  const words = rewards.length > 0 ? `${title}, gained ${rewardsText(rewards)}` : title;
  const line = el("span", "events-claimed");
  line.setAttribute("role", "img");
  line.setAttribute("aria-label", words);
  line.title = words;
  line.append(el("span", "events-claimed__title", title), ...rewards.map((reward) => rewardBadge(reward, true, realm)));
  return line;
};

/**
 * Each yard hunt's find as its Claim notice names and shows it: the pumpkin
 * line icon, and the present the Christmas card's track and Claim already
 * show (`events.css`). The turkey hunt has no small picture: its count alone.
 */
const HUNT_FINDS: Readonly<Record<string, { readonly plural: string; readonly picture: () => Element | null }>> = {
  [PUMPKIN_HUNT_KIND]: { plural: "pumpkins", picture: () => eventsArt("pumpkin", 18) },
  [TURKEY_HUNT_KIND]: { plural: "turkeys", picture: () => null },
  [PRESENT_HUNT_KIND]: { plural: "presents", picture: () => el("span", "events-ready__present") },
};

/**
 * The notice when a find picked in a yard hunt reaches a ladder tier (bug
 * report #10: a player picked pumpkins and never found the claim): the count
 * as the hunt's picture and a figure, "[pumpkin] 10", then the tier's rewards
 * waiting; the full words on hover and for a screen reader. The notice's own
 * button opens the Events page.
 *
 * @param kind - The hunt's event kind; the pumpkin hunt's when not given.
 */
export const readyLine = (need: number, rewards: readonly EventReward[], kind: string = PUMPKIN_HUNT_KIND): HTMLElement => {
  const find = HUNT_FINDS[kind] ?? HUNT_FINDS[PUMPKIN_HUNT_KIND]!;
  const words = `${formatAmount(need)} ${find.plural}: ${rewardsText(rewards)} to claim in Events`;
  const line = el("span", "events-claimed events-ready");
  line.setAttribute("role", "img");
  line.setAttribute("aria-label", words);
  line.title = words;
  const count = el("span", "events-reward");
  const picture = find.picture();
  if (picture) count.append(picture);
  count.append(el("span", "events-reward__figure", shortAmount(need)));
  line.append(count, ...rewards.map((reward) => rewardBadge(reward)));
  return line;
};

/**
 * A small picture for one reward, and its short figure. A reward `gained`
 * (claimed, not on offer) signs its resources and Shiny "+10K", in green;
 * `realm` draws its resources as that realm's ({@link claimedLine}).
 */
export const rewardBadge = (reward: EventReward, gained = false, realm?: ResourceRealm): HTMLElement => {
  const badge = el("span", `events-reward events-reward--${reward.kind}`);
  const pictures = el("span", "events-reward__pictures");
  let figure = "";
  switch (reward.kind) {
    case "resources": {
      const amounts = RESOURCE_KEYS.flatMap((key) => {
        const amount = reward.amounts[key] ?? 0;
        return amount > 0 ? [[key, amount] as const] : [];
      });
      for (const [key] of amounts) pictures.append(resourceIcon(key, { decorative: true, ...(realm && { realm }) }));
      // Three or four piles side by side spill out of a phone's day tile: a 2 x 2 block instead.
      if (amounts.length > 2) pictures.classList.add("events-reward__pictures--block");
      if (amounts.length === 2) pictures.classList.add("events-reward__pictures--pair");
      const values = [...new Set(amounts.map(([, amount]) => amount))];
      figure = values.map((amount) => shortAmount(amount)).join("/");
      break;
    }
    case "shiny":
      pictures.append(resourceIcon("shiny", { decorative: true }));
      figure = shortAmount(reward.amount);
      break;
    case "speedup":
      pictures.append(rewardIcon("speedup"));
      figure = `${reward.item === "SP3" ? "-2h" : "-1h"}${reward.count > 1 ? ` x${reward.count}` : ""}`;
      break;
    case "shopItem":
      pictures.append(rewardIcon(SHOP_ITEM_ICON[reward.item] ?? "tools"));
      figure = SHOP_ITEM_SHORT[reward.item] ?? "";
      break;
    case "krallen":
      pictures.append(krallenPicture(1, "icon", "events-reward__image"));
      break;
    case "krallenAura":
      // Flash's green glow round a looting monster (`LootingMultiplier.as:29`).
      pictures.append(krallenPicture(AURA_PICTURE_LEVEL, "icon", "events-reward__image events-reward__image--aura"));
      figure = "Aura";
      break;
    case "korath": {
      // Flash's own Monster Madness prize pictures (upstream `events/wotc/wotc_reward<n>.png`).
      const power = Math.min(Math.max(Math.floor(reward.power), 1), KORATH_POWER_SHORT.length);
      const image = el("img", "events-reward__image events-reward__image--korath");
      image.src = artUrl(`/events/korath-power-${power}.png`);
      image.alt = "";
      image.decoding = "async";
      pictures.append(image);
      figure = KORATH_POWER_SHORT[power - 1]!;
      break;
    }
    case "crystal": {
      // A Monster Madness crystal: it unlocks a champion's next ability.
      const image = el("img", "events-reward__image events-reward__image--crystal");
      image.src = artUrl(`${import.meta.env.BASE_URL}${CRYSTAL_ICON.slice(1)}`);
      image.alt = "";
      image.decoding = "async";
      pictures.append(image);
      figure = reward.count > 1 ? `Crystal x${reward.count}` : "Crystal";
      break;
    }
    case "eventClear": {
      // The clear's pick: the cannon's next tier or a crystal (owner, 30 Nov 2026).
      const image = el("img", "events-reward__image events-reward__image--crystal");
      image.src = artUrl(`${import.meta.env.BASE_URL}${CRYSTAL_ICON.slice(1)}`);
      image.alt = "";
      image.decoding = "async";
      pictures.append(gameIcon("gift", { size: 24, decorative: true, className: "events-reward__icon" }), image);
      figure = "Pick";
      break;
    }
    case "eventCoins":
      pictures.append(rewardIcon("eventcoin"));
      figure = shortAmount(reward.amount);
      break;
    case "decoration": {
      const art = resolveArt(reward.type, 1, ArtState.DEFAULT);
      if (art) {
        const image = el("img", "events-reward__image");
        image.src = art.top.url;
        image.alt = "";
        image.decoding = "async";
        image.addEventListener(
          "load",
          () => image.classList.toggle("events-reward__image--tall", image.naturalHeight > image.naturalWidth * TALL_ART),
          { once: true },
        );
        pictures.append(image);
      } else {
        pictures.append(eventsArt("gift", 20));
      }
      // Its name, like every other tile's figure ("Acorn"); the count too when there are more.
      figure = reward.count > 1 ? `${decorationName(reward.type)} x${reward.count}` : decorationName(reward.type);
      break;
    }
  }
  badge.append(pictures);
  const amount = reward.kind === "resources" || reward.kind === "shiny" || reward.kind === "eventCoins";
  if (gained && amount && figure) {
    badge.classList.add("events-reward--gain");
    figure = `${AMOUNT_CHANGE_SIGNS.gain}${figure}`;
  }
  if (figure) badge.append(el("span", "events-reward__figure", figure));
  return badge;
};

/** Korath's powers' short names for a reward tile, 1 Burn to 3 Fists of Doom. */
const KORATH_POWER_SHORT = ["Burn", "Fire", "Fists"] as const;

/** Ladders drawn with one bar across every goal (Monster Madness: points in the millions, three far-apart goals). */
const GOAL_BAR_KINDS: ReadonlySet<string> = new Set(["monster-madness"]);

/**
 * Ladders drawn as one prize track and one dock (owner, 28 Nov 2026, on
 * Christmas's presents: "each row is too chunky and a lot of empty space";
 * neon's direction A, as the Wild Monster Invasion card): the goals evenly
 * spaced along one bar with each goal's main prize over it, then one row for
 * the chosen goal with all its prizes and its Claim. Christmas only for now;
 * the live Thanksgiving card keeps its rows.
 */
const TRACK_KINDS: ReadonlySet<string> = new Set(["christmas"]);

/**
 * Where the track's fill ends for `counter`, in percent: the goals stand
 * evenly spaced (goal i of n at (i + 1) / n), and the fill runs straight
 * between them, so 25 / 50 / 150 / 200 do not crowd into the bar's first
 * quarter.
 */
export const trackShare = (counter: number, needs: readonly number[]): number => {
  const count = needs.length;
  if (count === 0) return 0;
  let below = 0;
  for (let index = 0; index < count; index++) {
    const need = needs[index]!;
    const at = ((index + 1) / count) * 100;
    if (counter < need) {
      const from = index === 0 ? 0 : (index / count) * 100;
      const share = need > below ? Math.max(0, counter - below) / (need - below) : 1;
      return from + (at - from) * share;
    }
    below = need;
  }
  return 100;
};

/** The goal the dock opens on: the first ready to claim, else the next to reach, else the last. */
export const trackFocus = (ladder: LadderView): number => {
  const ready = claimableTiers(ladder);
  if (ready.length > 0) return ready[0]!;
  const next = ladder.tiers.findIndex((tier) => !tier.claimed && ladder.counter < tier.need);
  return next >= 0 ? next : ladder.tiers.length - 1;
};

/** The prize a goal shows on the track: a decoration first, then Shiny, then Glimmers, else its first. */
export const heroReward = (rewards: readonly EventReward[]): EventReward | undefined =>
  rewards.find((reward) => reward.kind === "decoration") ??
  rewards.find((reward) => reward.kind === "shiny") ??
  rewards.find((reward) => reward.kind === "eventCoins") ??
  rewards[0];

/**
 * One bar from 0 to the top goal, filled to the player's points, with a tick
 * at each goal (green once reached) and its figure under it. `minimum`, when
 * above 0, adds the Krallen Hunt's half-goal mark (red until reached,
 * owner 13 Nov 2026): below it at the end, she loses a level.
 */
export const goalsBar = (ladder: LadderView, minimum = 0): HTMLElement => {
  const top = Math.max(1, ...ladder.tiers.map((tier) => tier.need));
  const reached = Math.min(ladder.counter, top);
  const share = (value: number): string => `${Math.round((value / top) * 1000) / 10}%`;
  const wrap = el("div", "events-goals");
  const bar = el("div", "events-goals__bar");
  bar.setAttribute("role", "progressbar");
  bar.setAttribute("aria-label", ladder.label);
  bar.setAttribute("aria-valuemin", "0");
  bar.setAttribute("aria-valuemax", String(top));
  bar.setAttribute("aria-valuenow", String(reached));
  bar.setAttribute("aria-valuetext", `${formatAmount(ladder.counter)} of ${formatAmount(top)}`);
  const fill = el("span", "events-goals__fill");
  fill.style.width = share(reached);
  bar.append(fill);
  const marks = el("div", "events-goals__marks");
  if (minimum > 0 && minimum < top) {
    // First among the figures, so the top goal stays the last one.
    const safe = ladder.counter >= minimum;
    const tick = el("span", `events-goals__tick events-goals__tick--min${safe ? " events-goals__tick--done" : ""}`);
    tick.style.left = share(minimum);
    bar.append(tick);
    const label = el("span", `events-goals__mark events-goals__mark--min${safe ? " events-goals__mark--done" : ""}`, shortAmount(minimum));
    label.style.left = share(minimum);
    marks.append(label);
  }
  for (const tier of ladder.tiers) {
    const done = ladder.counter >= tier.need;
    const tick = el("span", `events-goals__tick${done ? " events-goals__tick--done" : ""}`);
    tick.style.left = share(tier.need);
    bar.append(tick);
    const label = el("span", `events-goals__mark${done ? " events-goals__mark--done" : ""}`, shortAmount(tier.need));
    label.style.left = share(tier.need);
    marks.append(label);
  }
  wrap.append(bar, marks);
  return wrap;
};

/**
 * The Krallen Hunt's minimum on its card (owner, 13 Nov 2026): while the hunt
 * runs and the loot is below it, what the end will cost ("Below 75M: −1
 * level", or at level 1 "Below 45M: Krallen leaves"); once a hunt's end took
 * a level, what it took ("Krallen lost a level: 3 → 2", "Krallen left").
 * Nothing otherwise, and never for a player without her at the hunt's start.
 */
export const krallenMinimumLine = (
  event: Pick<EventView, "status">,
  counter: number,
  krallen: NonNullable<EventView["krallen"]>,
): HTMLElement | null => {
  const penalty = krallen.penalty ?? null;
  const minimum = krallen.minimum ?? 0;
  let words: string;
  if (penalty) words = krallenPenaltyText(penalty);
  else if (event.status === "active" && minimum > 0 && counter < minimum) {
    const loses = (krallen.startLevel ?? krallen.level) <= 1 ? "Krallen leaves" : `${AMOUNT_CHANGE_SIGNS.loss}1 level`;
    words = `Below ${shortAmount(minimum)}: ${loses}`;
  } else return null;
  const line = el("p", `events-krallen__minimum${penalty ? " events-krallen__minimum--taken" : ""}`);
  line.setAttribute("role", "status");
  line.append(
    krallenPicture(Math.max(1, penalty ? penalty.from : krallen.level), "icon", "events-krallen__minimum-icon"),
    el("span", "events-krallen__minimum-arrow", "▼"),
    el("span", "", words),
  );
  return line;
};

/** Krallen's portrait at a level. */
const krallenPicture = (level: number, size: "card" | "icon", className: string): HTMLImageElement => {
  const image = el("img", className);
  showPortrait(image, championPortrait("G5", level, size));
  image.alt = "";
  image.decoding = "async";
  return image;
};

/** The event's banner picture; nothing when it has none or the file is missing. */
const banner = (event: EventView): HTMLElement[] => {
  if (!event.banner) return [];
  const classic = classicLook() && Boolean(event.bannerClassic);
  const band = el("div", `events-card__banner events-card__banner--${event.kind}${classic ? " events-card__banner--classic" : ""}`);
  const image = el("img", "events-card__banner-image");
  // The server names the banner by its path on the page (`/events/...`).
  image.src = artUrl(classic ? event.bannerClassic! : event.banner);
  image.alt = "";
  image.decoding = "async";
  image.addEventListener("error", () => band.remove(), { once: true });
  band.append(image);
  return [band];
};

/** The weekend card's key in `data-event`, apart from the server's event ids. */
export const WEEKEND_CARD_ID = "weekend";

/** A weekend run's times for {@link countdown}. */
const weekendTimes = (run: WeekendRun, status: "active" | "upcoming"): CountdownTimes => ({
  status,
  startsAt: run.startsAt,
  endsAt: run.endsAt,
});

/** The event's painted icon at `side` px (the srcset fetches a sharp file). */
const weekendIcon = (run: WeekendRun, side: number, className: string): HTMLImageElement => {
  const icon = gameIcon(WEEKEND_ICON[run.id], { size: 32, decorative: true, className });
  icon.width = side;
  icon.height = side;
  icon.sizes = `${side}px`;
  return icon;
};

/** The event's name and its amber amount pill. */
const weekendHead = (run: WeekendRun): HTMLElement => {
  const head = el("span", "events-weekend__head");
  head.append(el("span", "events-weekend__title", run.title), el("span", "events-weekend__amount", weekendAmount(run)));
  return head;
};

/**
 * The weekend event while it runs: its painted icon, name, amount, one line
 * and the time left (the page's tick runs it). Pressing it opens the
 * weekend's pop-up. Under it, the daily check-in (`weekendCheckinBlock`).
 */
const weekendCard = (
  weekend: EventsWeekend & { readonly on: WeekendRun },
  now: number,
  onOpen: (run: WeekendRun) => void,
  onCheckIn: (() => void) | null,
): HTMLElement => {
  const run = weekend.on;
  const card = el("article", "events-card events-card--weekend");
  card.dataset["event"] = WEEKEND_CARD_ID;
  card.dataset["weekend"] = run.id;
  const button = el("button", "events-weekend");
  button.type = "button";
  button.title = run.line;
  const words = el("span", "events-weekend__words");
  // A span: a button holds no paragraphs.
  const left = countdown(weekendTimes(run, "active"), now, "span");
  left.classList.add("events-weekend__left");
  words.append(weekendHead(run), el("span", "events-weekend__line", run.line), left);
  button.append(weekendIcon(run, 48, "events-weekend__icon"), words);
  button.addEventListener("click", () => onOpen(run));
  card.append(
    button,
    weekendCheckinBlock({
      checkin: weekend.checkin ?? null,
      now,
      onCheckIn,
      busy: weekend.checkingIn === true,
      error: weekend.checkinError ?? null,
      amount: run.checkinCoins,
    }),
  );
  return card;
};

/** The next weekend event under "Coming up": icon, name, amount, its line, when it starts. */
const weekendUpcoming = (run: WeekendRun, now: number): HTMLElement => {
  const item = el("li", "events-upcoming__item events-upcoming__item--weekend");
  item.dataset["event"] = WEEKEND_CARD_ID;
  item.dataset["weekend"] = run.id;
  const title = el("h4", "events-upcoming__title events-weekend__upcoming");
  title.append(weekendIcon(run, 24, "events-weekend__small-icon"), weekendHead(run));
  item.append(title, el("p", "events-upcoming__text", run.line), countdown(weekendTimes(run, "upcoming"), now));
  return item;
};

/** A countdown line the panel's `tick` keeps running. */
const countdown = (event: CountdownTimes, now: number, tag: "p" | "span" = "p"): HTMLElement => {
  const line = el(tag, "events-card__countdown", countdownText(event, now));
  line.dataset["countdown"] = event.status;
  line.dataset["startsAt"] = String(event.startsAt);
  line.dataset["endsAt"] = String(event.endsAt);
  if (event.claimUntil != null) line.dataset["claimUntil"] = String(event.claimUntil);
  return line;
};

/**
 * Moves every countdown under `root` on to `now` (server time, unix s): the
 * events' ends and starts, the next treat, the weekend check-in and the
 * Frontier Pass. The Events page's and the Notice Board's Events tab's tick.
 */
export const tickEventsPage = (root: HTMLElement, now: number): void => {
  for (const line of root.querySelectorAll<HTMLElement>("[data-countdown]")) {
    const { countdown: status, startsAt, endsAt, claimUntil } = line.dataset;
    line.textContent = countdownText(
      {
        status: status === "active" || status === "ended" ? status : "upcoming",
        startsAt: Number(startsAt),
        endsAt: Number(endsAt),
        claimUntil: claimUntil === undefined ? null : Number(claimUntil),
      },
      now,
    );
  }
  for (const line of root.querySelectorAll<HTMLElement>("[data-next-at]")) {
    line.textContent = nextText(Number(line.dataset["nextAt"]) - now);
  }
  tickCheckin(root, now);
  tickRookieCard(root, now);
  tickDominion(root, now);
  for (const line of root.querySelectorAll<HTMLElement>("[data-welcome-ends]")) {
    line.textContent = welcomeDaysText(Number(line.dataset["welcomeEnds"]), now);
  }
  for (const line of root.querySelectorAll<HTMLElement>("[data-welcome-starts]")) {
    line.textContent = welcomeStartsText(Number(line.dataset["welcomeStarts"]), now);
  }
  for (const line of root.querySelectorAll<HTMLElement>("[data-welcome-start]")) paintWelcomeTimeline(line, now);
  // A Frontier Pass reward used today is back at the daily reset.
  for (const row of root.querySelectorAll<HTMLElement>(".events-welcome__reward[data-back-at]")) paintWelcomeReward(row, now);
};

export class EventsPanel {
  readonly element: HTMLElement;
  private readonly panel: Panel;
  private readonly options: EventsPanelOptions;
  /** Each event's card. */
  private readonly cards: EventCards;

  /** Its place in the middle of the screen, one window at a time (`ui/centreWindow.ts`). */
  private readonly centre: CentreWindow;

  constructor(options: EventsPanelOptions) {
    this.options = options;
    this.cards = new EventCards(options);
    this.panel = new Panel({
      title: "Events",
      className: "events-panel kit win-events",
      closeOnEscape: true,
      onClose: () => {
        this.centre.closed();
        options.onClose();
      },
    });
    this.element = this.panel.element;
    this.centre = centreWindow(this.element, () => this.close());
    this.render({ kind: "loading" });
  }

  mount(container: HTMLElement): this {
    this.panel.mount(container);
    this.centre.opened();
    return this;
  }

  close(): void {
    this.panel.close();
  }

  /** Moves every countdown on to `now` (server time, unix s). */
  tick(now: number): void {
    tickEventsPage(this.element, now);
  }

  /**
   * Scrolls the page so the first Claim button that can be pressed is in
   * view, and says whether there was one. On a phone the pumpkin ladder sits
   * under the 14 calendar days, below the fold (bug report #10).
   */
  showFirstClaim(): boolean {
    const claim = this.element.querySelector<HTMLElement>("button[data-claim]:not(:disabled)");
    if (!claim) return false;
    claim.scrollIntoView?.({ block: "nearest" });
    return true;
  }

  /**
   * Scrolls the first card of kind `kind` into view, if it is not already (the wave event's, opened for a wave),
   * then its first `action` (Start wave or the Next yard box; `.yard-next` alone for "View yards").
   */
  showCard(kind: string, action = ".wave-card__start, .yard-next"): boolean {
    const card = this.element.querySelector<HTMLElement>(`.events-card--${kind}`);
    if (!card) return false;
    card.scrollIntoView?.({ block: "nearest" });
    // Its button in sight too: Brukkarg War's Start or Attack sits under the banner, the score and both tracks,
    // and its yard part arrives a moment later (astra r2: on a short screen it opened with the action out of sight).
    // The page may be drawn again meanwhile: the card is found afresh each try.
    let tries = 0;
    const reveal = (): void => {
      const now = this.element.querySelector<HTMLElement>(`.events-card--${kind}`) ?? card;
      const target = now.querySelector<HTMLElement>(action);
      if (target) target.scrollIntoView?.({ block: "nearest" });
      else if (++tries < 40) window.setTimeout(reveal, 100);
    };
    reveal();
    return true;
  }

  render(view: EventsPanelView): void {
    if (view.kind === "loading") {
      this.panel.setContent(el("p", "events-status", "Loading events…"));
      return;
    }
    if (view.kind === "error") {
      const retry = el("button", "btn events-status__retry", "Try again");
      retry.type = "button";
      retry.addEventListener("click", () => this.options.onRetry());
      const box = el("div", "events-status");
      box.append(el("p", "events-status__text", view.message), retry);
      this.panel.setContent(box);
      return;
    }

    // On a computer the page is wide (owner, 9 Nov: windows open in the
    // middle now, events.css): the Frontier Pass across the top, the events
    // on now in the wide main column, Coming up in a column at the side. On a
    // phone, or a narrow window, one under the other in that order.
    const { active, upcoming } = sortEvents(view.events);
    const page = el("div", "events-page");
    // A battle event clear's prize waiting: first, above everything (owner, 30 Nov 2026).
    if ((view.clearsWaiting ?? 0) > 0 && this.options.onOpenClearPick) page.append(this.cards.clearStrip(view.clearsWaiting!));
    // A new player's Rookie Pass leads the page (owner, 14 Dec 2026), the starter checklist under it.
    const rookie = view.rookiePass ?? null;
    if (rookie) {
      page.append(
        rookiePassCard(rookie, view.now, {
          claiming: view.claiming === ROOKIE_CLAIM_KEY,
          refusal: view.refusal?.key === ROOKIE_CLAIM_KEY ? view.refusal.message : null,
          onClaim: () => this.options.onClaimRookie?.(),
        }),
      );
    }
    if (view.checklist) {
      // The checklist is a self-contained block (starterChecklist.ts); this page frames it as a card.
      const frame = el("article", "events-card events-card--checklist");
      frame.append(
        starterChecklistCard(view.checklist, {
          placement: "events",
          onDiscord: () => this.options.onChecklistDiscord?.(),
          ...(discordLink()?.available && { onConnectDiscord: () => void openDiscordLinkHere() }),
        }),
      );
      page.append(frame);
    }
    const welcome = view.mr2Welcome ?? null;
    if (welcome) page.append(mr2WelcomeCard(welcome, view.now, () => this.options.onGoToMapRoom2?.()));
    const dominion = view.dominion;
    if (dominion) page.append(dominionCard(dominion, view.now, {
      claiming: view.claiming === DOMINION_REGISTER_KEY,
      refusal: view.refusal?.key === DOMINION_REGISTER_KEY ? view.refusal.message : null,
      onRegister: this.options.onRegisterDominion ? () => this.options.onRegisterDominion?.(dominion.startsAt) : null,
      onPractice: () => enterDominionPractice(() => this.close()),
      onPlay: () => enterDominionWorld(() => this.close(), dominion),
      onPrepare: () => prepareDominionYard(() => this.close(), dominion.startsAt),
    }));
    // The weekend event first while it runs: short, and over in two days.
    // When none runs, the next one goes in Coming up in its place by start.
    const weekendOn = view.weekend?.on ?? null;
    const weekendNext = weekendOn ? null : (view.weekend?.next ?? null);
    const main = el("div", "events-page__main");
    // Christmas leads even the weekend event while it is on (owner, 28 Nov 2026: "First, while Christmas is on").
    const leading = active.filter(leadsPage);
    for (const event of leading) main.append(this.cards.activeCard(event, view));
    if (weekendOn && view.weekend) {
      const onCheckIn = this.options.onCheckInWeekend;
      main.append(
        weekendCard(
          { ...view.weekend, on: weekendOn },
          view.now,
          (run) => this.options.onOpenWeekend?.(run),
          onCheckIn ? () => onCheckIn() : null,
        ),
      );
    }
    for (const event of active) if (!leading.includes(event)) main.append(this.cards.activeCard(event, view));
    if (main.childElementCount === 0 && !welcome && !rookie && !dominion) main.append(el("p", "events-status", "No event is on right now."));
    if (main.childElementCount > 0) page.append(main);
    if (upcoming.length > 0 || weekendNext) {
      const section = el("section", "events-upcoming");
      const list = el("ul", "events-upcoming__list");
      let weekendLeft = weekendNext;
      for (const event of upcoming) {
        if (weekendLeft && weekendLeft.startsAt <= event.startsAt) {
          list.append(weekendUpcoming(weekendLeft, view.now));
          weekendLeft = null;
        }
        const item = el("li", "events-upcoming__item");
        item.dataset["event"] = event.id;
        item.append(
          el("h4", "events-upcoming__title", event.title),
          el("p", "events-upcoming__text", event.text),
          countdown(event, view.now),
        );
        list.append(item);
      }
      if (weekendLeft) list.append(weekendUpcoming(weekendLeft, view.now));
      section.append(el("h3", "events-section__title", "Coming up"), list);
      page.append(section);
      // The side column only beside events that are on.
      if (main.childElementCount > 0) page.classList.add("events-page--side");
    }
    // This page's long event words fold to three lines (the Notice Board's big view keeps them whole).
    for (const text of page.querySelectorAll<HTMLElement>(".events-card__text")) foldText(text);
    // Keep the scroll where it was: a claim re-renders the whole page.
    const scroll = this.panel.body.scrollTop;
    this.panel.setContent(page);
    this.panel.body.scrollTop = scroll;
  }
}

/**
 * An event's words, three lines at most in the Events page (window roll-out
 * batch 9, kit-doors.css: the banner, countdown and bars say most of it);
 * a tap or Enter opens the rest and closes it again. The Notice Board's big
 * view (no `.win-events`) shows them whole, as before.
 */
const foldText = (text: HTMLElement): void => {
  text.classList.add("events-card__text--fold");
  text.tabIndex = 0;
  text.setAttribute("role", "button");
  text.setAttribute("aria-expanded", "false");
  const toggle = (): void => {
    const open = text.getAttribute("aria-expanded") !== "true";
    text.setAttribute("aria-expanded", String(open));
  };
  text.addEventListener("click", toggle);
  text.addEventListener("keydown", (event: KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    toggle();
  });
};

/**
 * The cards of the Events page, one event at a time: its banner, countdown,
 * daily treats, ladder or prize track and its own part ({@link EVENT_EXTRAS}),
 * plus the clear strip. Shared by the Events page and the Notice Board's
 * Events tab, whose big view shows one event's whole card (beta 12).
 */
export class EventCards {
  private readonly options: EventsPanelOptions;
  /** A prize track's goal the player tapped, by event id (`trackLadder`); kept across redraws until claimed. */
  private readonly trackChoice = new Map<string, number>();

  constructor(options: EventsPanelOptions) {
    this.options = options;
  }

  activeCard(event: EventView, view: Extract<EventsPanelView, { kind: "list" }>): HTMLElement {
    const ended = event.status === "ended" ? " events-card--ended" : "";
    const card = el("article", `events-card events-card--${event.kind}${ended}`);
    card.dataset["event"] = event.id;
    const head = el("div", "events-card__head");
    head.append(el("h3", "events-card__title", event.title), countdown(event, view.now));
    const text = el("p", "events-card__text", event.text);
    if (event.id.startsWith("brukwar-")) {
      // Brukkarg War's boss beside its title and words (beta 12, astra r0: whose event this is).
      const face = el("img", "events-card__boss");
      face.src = brukkargPicture();
      face.alt = "";
      face.decoding = "async";
      face.addEventListener("error", () => face.remove(), { once: true });
      const words = el("div", "events-card__boss-words");
      words.append(head, text);
      const intro = el("div", "events-card__boss-row");
      intro.append(face, words);
      card.append(...banner(event), intro);
    } else card.append(...banner(event), head, text);
    if (event.calendar) card.append(this.calendar(event, view));
    // The collection ladder's place (the pumpkin hunt): drawn when the event has one.
    if (event.ladder && event.krallen) card.append(this.krallenHunt(event, event.ladder, event.krallen, view));
    else if (event.ladder) card.append(this.ladder(event, event.ladder, view));
    const extra = el("div", "events-card__extra");
    extra.dataset["event"] = event.id;
    const own = EVENT_EXTRAS.get(event.kind)?.(event);
    if (own) extra.append(own);
    // A prize track's hint (where the presents come from) under its title, above its bar (neon round 1).
    const trackHead = card.querySelector(".events-ladder--track > .events-calendar__head");
    if (trackHead) trackHead.after(extra);
    else card.append(extra);
    return card;
  }

  private calendar(event: EventView, view: Extract<EventsPanelView, { kind: "list" }>): HTMLElement {
    const calendar = event.calendar!;
    const section = el("section", "events-calendar");
    const total = calendar.days.length;
    const title = el("div", "events-calendar__head");
    title.append(
      el("h4", "events-section__title", "Daily treats"),
      el("span", "events-calendar__count", `${calendar.claimed} / ${total} claimed`),
    );
    const grid = el("ol", "events-calendar__grid");
    const days = calendarDays(calendar);
    for (const day of days) grid.append(this.dayTile(day));
    section.append(title);

    const key = calendarKey(event.id);
    const today = days.find((day) => day.state === "today");
    if (today) {
      const button = el("button", "btn btn--primary events-claim");
      button.type = "button";
      button.dataset["claim"] = key;
      // The rewards as pictures and figures, "[twig][pebble] 10K [glimmer] 15", not
      // words, so a phone's button keeps to two lines (tester, 9 Nov); the words
      // on hover and for a screen reader.
      const what = el("span", "events-claim__what");
      what.append(...today.rewards.map((reward) => rewardBadge(reward)));
      const words = `Claim day ${today.day}: ${rewardsText(today.rewards)}`;
      button.setAttribute("aria-label", words);
      button.title = words;
      button.append(el("span", "events-claim__label", `Claim day ${today.day}`), what);
      button.disabled = view.claiming !== null;
      if (view.claiming === key) button.classList.add("events-claim--busy");
      button.addEventListener("click", () => this.options.onClaimCalendar(event));
      section.append(button);
    } else if (calendar.claimed >= total) {
      section.append(el("p", "events-calendar__note", "Every treat claimed. See you next event!"));
    } else if (calendar.nextAt !== null) {
      const note = el("p", "events-calendar__note", nextText(calendar.nextAt - view.now));
      note.dataset["nextAt"] = String(calendar.nextAt);
      section.append(note);
    }
    if (view.refusal?.key === key) section.append(refusalNote(view.refusal.message));
    // The claim first, the days under it: on a short screen the button must not hide below the fold.
    section.append(grid);
    return section;
  }

  private dayTile(day: CalendarDayView): HTMLElement {
    const tile = el("li", `events-day events-day--${day.state}`);
    tile.dataset["day"] = String(day.day);
    const words = rewardsText(day.rewards);
    const status =
      day.state === "claimed"
        ? "claimed"
        : day.state === "today"
          ? "ready to claim"
          : day.state === "tomorrow"
            ? "opens tomorrow"
            : "not open yet";
    tile.title = `Day ${day.day}: ${words}`;
    tile.setAttribute("aria-label", `Day ${day.day}, ${status}: ${words}`);
    const label = el("span", "events-day__label", `Day ${day.day}`);
    const rewards = el("span", "events-day__rewards");
    for (const reward of day.rewards) rewards.append(rewardBadge(reward));
    tile.append(label, rewards);
    if (day.state === "claimed") tile.append(eventsArt("tick", 18, "events-day__mark"));
    return tile;
  }

  private ladder(event: EventView, ladder: LadderView, view: Extract<EventsPanelView, { kind: "list" }>): HTMLElement {
    if (TRACK_KINDS.has(event.kind) && ladder.tiers.length > 0) return this.trackLadder(event, ladder, view);
    const goalBar = GOAL_BAR_KINDS.has(event.kind);
    const section = el("section", `events-ladder${goalBar ? ` events-ladder--goals events-ladder--${event.kind}` : ""}`);
    const head = el("div", "events-calendar__head");
    head.append(
      el("h4", "events-section__title", ladder.label),
      el("span", "events-calendar__count", shortAmount(ladder.counter)),
    );
    const list = el("ol", "events-ladder__list");
    const ready = new Set(claimableTiers(ladder));
    ladder.tiers.forEach((tier, index) => {
      const key = tierKey(event.id, index);
      const row = el("li", `events-tier${tier.claimed ? " events-tier--claimed" : ready.has(index) ? " events-tier--ready" : ""}`);
      row.dataset["tier"] = String(index);
      const need = el("span", "events-tier__need", `${shortAmount(Math.min(ladder.counter, tier.need))} / ${shortAmount(tier.need)}`);
      const rewards = el("span", "events-tier__rewards");
      // Glimmers in a column of their own at the row's right, the same place on
      // every tier however wide the rewards before them (tester, 9 Nov).
      const coins = el("span", "events-tier__coins");
      for (const reward of tier.rewards) (reward.kind === "eventCoins" ? coins : rewards).append(rewardBadge(reward));
      rewards.title = rewardsText(tier.rewards);
      row.append(need, rewards);
      if (coins.childElementCount > 0) row.append(coins);
      // The tick, lock or Claim in one fixed-width slot, so the Glimmers column does not shift with it.
      const end = el("span", "events-tier__end");
      if (tier.claimed) {
        end.append(eventsArt("tick", 18, "events-tier__mark"));
      } else if (ready.has(index)) {
        const button = el("button", "btn btn--primary events-tier__claim", "Claim");
        button.type = "button";
        button.dataset["claim"] = key;
        button.disabled = view.claiming !== null;
        button.addEventListener("click", () => this.options.onClaimTier(event, index));
        end.append(button);
      } else {
        end.append(eventsArt("lock", 18, "events-tier__mark"));
      }
      row.append(end);
      list.append(row);
      if (view.refusal?.key === key) list.append(refusalNote(view.refusal.message));
    });
    // Why the player cannot take part ("Upgrade your Map Room to level 2 to take part."),
    // first, before a counter they cannot raise (neon, 27 Nov).
    if (event.locked !== null) {
      const note = el("p", "events-ladder__locked");
      note.append(eventsArt("lock", 18, "events-ladder__lock"), el("span", "", event.locked));
      section.append(note);
    }
    section.append(head);
    if (goalBar) section.append(goalsBar(ladder));
    section.append(list);
    if (event.kind === "monster-madness" && this.options.crystals) section.append(this.crystalLine());
    return section;
  }

  /** The prizes of battle event clears waiting for the pick, and Pick. */
  clearStrip(waiting: number): HTMLElement {
    const strip = el("div", "events-clear-strip");
    const art = el("span", "events-clear-strip__art");
    const crystal = el("img", "events-clear-strip__crystal");
    crystal.src = artUrl(`${import.meta.env.BASE_URL}${CRYSTAL_ICON.slice(1)}`);
    crystal.alt = "";
    art.append(gameIcon("gift", { size: 32, decorative: true, className: "events-clear-strip__gift" }), crystal);
    const words = el("span", "events-clear-strip__words");
    // "Event prize ×2" on one line, what it is under it on a phone (neon r2).
    const line = el("span", "events-clear-strip__line");
    line.append(el("strong", "events-clear-strip__title", "Event prize"));
    if (waiting > 1) line.append(el("span", "events-clear-strip__count", `×${waiting}`));
    words.append(line, el("span", "events-clear-strip__sub", "Cannon or crystal"));
    const pick = el("button", "btn btn--primary events-clear-strip__pick", "Pick ›");
    pick.type = "button";
    pick.addEventListener("click", () => this.options.onOpenClearPick?.());
    strip.append(art, words, pick);
    return strip;
  }

  /** Monster Madness's crystals: how many are held, and Spend (the Champion tab's Abilities). */
  private crystalLine(): HTMLElement {
    const held = this.options.crystals?.() ?? 0;
    const line = el("div", "events-crystals");
    // The moving crystal (still on Low Quality or with less motion).
    const icon = crystalArt("events-crystals__icon");
    const words = el("span", "events-crystals__words");
    const spendable = held > 0 && (this.options.canSpendCrystals?.() ?? true);
    const named = held === 1 ? "crystal" : "crystals";
    words.append(
      el("strong", "events-crystals__count", String(held)),
      document.createTextNode(
        held === 0 ? " crystals: pick one when you clear" : spendable ? ` ${named} ready to spend` : ` ${named} saved`,
      ),
    );
    const spend = el(
      "button",
      `btn ${spendable ? "btn--primary" : "btn--outline"} events-crystals__spend`,
      spendable ? "Spend ›" : "Abilities ›",
    );
    spend.type = "button";
    spend.addEventListener("click", () => this.options.onSpendCrystals?.());
    line.append(icon, words, spend);
    return line;
  }

  /**
   * A ladder as one track and one dock ({@link TRACK_KINDS}): the goals along
   * the bar, each with its main prize over it (grey until reached, lit gold
   * when ready, ticked once claimed); tapping one shows it in the dock under
   * the bar with all its prizes and its Claim, or how many are still to find.
   * The dock opens on {@link trackFocus}; after a claim it moves on to the
   * next one ready, so several are claimed with taps in one place.
   */
  private trackLadder(event: EventView, ladder: LadderView, view: Extract<EventsPanelView, { kind: "list" }>): HTMLElement {
    const section = el("section", `events-ladder events-ladder--track events-ladder--${event.kind}`);
    const needs = ladder.tiers.map((tier) => tier.need);
    const top = Math.max(...needs);
    const head = el("div", "events-calendar__head");
    head.append(
      el("h4", "events-section__title", ladder.label),
      el("span", "events-calendar__count", `${shortAmount(Math.min(ladder.counter, top))} / ${shortAmount(top)}`),
    );
    const ready = claimableTiers(ladder);
    const readySet = new Set(ready);
    const chosen = this.trackChoice.get(event.id);
    // A goal picked by a tap stays picked until it is claimed; then the dock moves on.
    let focus = chosen !== undefined && chosen < ladder.tiers.length && !ladder.tiers[chosen]!.claimed ? chosen : trackFocus(ladder);

    const track = el("div", "events-track");
    track.setAttribute("role", "group");
    track.setAttribute("aria-label", ladder.label);
    const bar = el("div", "events-track__bar");
    bar.setAttribute("role", "progressbar");
    bar.setAttribute("aria-label", ladder.label);
    bar.setAttribute("aria-valuemin", "0");
    bar.setAttribute("aria-valuemax", String(top));
    bar.setAttribute("aria-valuenow", String(Math.min(ladder.counter, top)));
    bar.setAttribute("aria-valuetext", `${formatAmount(ladder.counter)} of ${formatAmount(top)}`);
    const fill = el("span", "events-track__fill");
    fill.style.width = `${Math.round(trackShare(ladder.counter, needs) * 10) / 10}%`;
    bar.append(fill);
    track.append(bar);

    const nodes: HTMLButtonElement[] = [];
    ladder.tiers.forEach((tier, index) => {
      const state = tier.claimed ? "claimed" : readySet.has(index) ? "ready" : "locked";
      const node = el("button", `events-track__node events-track__node--${state}`);
      node.type = "button";
      node.dataset["tier"] = String(index);
      node.style.left = `${((index + 1) / ladder.tiers.length) * 100}%`;
      const status = tier.claimed ? "claimed" : readySet.has(index) ? "ready to claim" : "locked";
      node.setAttribute("aria-label", `${formatAmount(tier.need)}: ${rewardsText(tier.rewards)}, ${status}`);
      node.title = rewardsText(tier.rewards);
      const prize = el("span", "events-track__prize");
      const hero = heroReward(tier.rewards);
      if (hero) prize.append(rewardBadge(hero));
      // The prize's state on its tile's corner too (neon round 1): "!" when ready, a lock until reached.
      if (state === "ready") prize.append(el("span", "events-track__badge events-track__badge--ready", "!"));
      if (state === "locked") {
        const badge = el("span", "events-track__badge events-track__badge--locked");
        badge.append(eventsArt("lock", 10, "events-track__lock"));
        prize.append(badge);
      }
      const pip = el("span", "events-track__pip");
      if (tier.claimed) pip.append(eventsArt("tick", 14, "events-track__tick"));
      node.append(prize, pip, el("span", "events-track__need", shortAmount(tier.need)));
      node.addEventListener("click", () => {
        this.trackChoice.set(event.id, index);
        focus = index;
        paint();
      });
      nodes.push(node);
      track.append(node);
    });

    const dock = el("div", "events-track__dock");
    const refusal = el("div", "events-track__refusal");
    const paint = (): void => {
      const tier = ladder.tiers[focus]!;
      const key = tierKey(event.id, focus);
      const isReady = readySet.has(focus);
      for (const node of nodes) {
        const on = Number(node.dataset["tier"]) === focus;
        node.classList.toggle("events-track__node--focus", on);
        node.setAttribute("aria-pressed", String(on));
      }
      dock.className = `events-track__dock events-track__dock--${tier.claimed ? "claimed" : isReady ? "ready" : "locked"}`;
      dock.dataset["tier"] = String(focus);
      // Where the dock's pointer stands: under the goal it shows (neon round 1).
      dock.style.setProperty("--at", String((focus + 1) / ladder.tiers.length));
      const goal = el("span", "events-track__goal");
      goal.append(el("span", "events-track__goal-need", shortAmount(tier.need)));
      goal.setAttribute("aria-label", `${formatAmount(tier.need)} ${ladder.label.toLowerCase()}`);
      const chips = el("span", "events-track__chips");
      chips.title = rewardsText(tier.rewards);
      for (const reward of tier.rewards) chips.append(rewardBadge(reward));
      const end = el("span", "events-track__end");
      if (tier.claimed) {
        end.append(eventsArt("tick", 18, "events-tier__mark"), el("span", "events-track__state", "Claimed"));
      } else if (isReady) {
        // "Claim 50": it takes this goal only, even with more ready (neon round 2).
        // "Claim [present] 50": the present beside the number, as in the dock's pill (neon round 3).
        const button = el("button", "btn btn--primary events-track__claim", "Claim ");
        button.append(el("span", "events-track__claim-need", shortAmount(tier.need)));
        button.type = "button";
        button.dataset["claim"] = key;
        button.disabled = view.claiming !== null;
        button.setAttribute("aria-label", `Claim ${formatAmount(tier.need)}: ${rewardsText(tier.rewards)}`);
        button.addEventListener("click", () => this.options.onClaimTier(event, focus));
        // More than one waiting: how many, beside the button, so the player knows Claim takes one and to tap again.
        if (ready.length > 1) end.append(el("span", "events-track__more", `${ready.length} ready`));
        end.append(button);
      } else {
        end.append(
          eventsArt("lock", 16, "events-tier__mark"),
          el("span", "events-track__state", `${shortAmount(Math.max(0, tier.need - ladder.counter))} left`),
        );
      }
      dock.replaceChildren(goal, chips, end);
      refusal.replaceChildren(...(view.refusal?.key === key ? [refusalNote(view.refusal.message)] : []));
    };
    paint();
    section.append(head, track, dock, refusal);
    return section;
  }

  /** The Krallen Hunt: the prize, then the bar toward the goal and the claim, or why the player cannot take part. */
  private krallenHunt(
    event: EventView,
    ladder: LadderView,
    krallen: NonNullable<EventView["krallen"]>,
    view: Extract<EventsPanelView, { kind: "list" }>,
  ): HTMLElement {
    const section = el("section", "events-krallen");
    const tier = ladder.tiers[0];
    const maxed = krallen.level >= krallen.maxLevel;

    const prize = el("div", `events-krallen__prize${maxed ? " events-krallen__prize--maxed" : ""}`);
    const words = el("div", "events-krallen__words");
    // Claimed this month: the line says what the next hunt pays.
    const prizeText = tier?.claimed && !maxed ? `Next hunt: ${krallenPrizeText(krallen)}` : krallenPrizeText(krallen);
    words.append(el("h4", "events-section__title", "The prize"), el("p", "events-krallen__prize-text", prizeText));
    // Her level now, when the prize line does not already say it in other words.
    if (krallen.level > 0 && !maxed) words.append(el("p", "events-krallen__level", `Your Krallen is level ${krallen.level}`));
    prize.append(krallenPicture(Math.max(1, krallen.level), "card", "events-krallen__portrait"), words);
    section.append(prize);

    if (event.locked !== null) {
      const note = el("p", "events-krallen__locked");
      note.append(eventsArt("lock", 18, "events-krallen__lock"), el("span", "", event.locked));
      section.append(note);
      return section;
    }
    if (!tier) return section;

    const auraIndex = ladder.tiers.findIndex((one) => one.rewards.some((reward) => reward.kind === "krallenAura"));
    const auraTier = auraIndex >= 0 ? ladder.tiers[auraIndex] : undefined;
    const progress = el("div", "events-krallen__progress");
    const head = el("div", "events-calendar__head");
    // Toward the next mark not yet reached; past the last, the last.
    const target = ladder.tiers.map((one) => one.need).find((need) => ladder.counter < need) ?? Math.max(...ladder.tiers.map((one) => one.need));
    head.append(
      el("h4", "events-section__title", ladder.label),
      el("span", "events-calendar__count", `${shortAmount(Math.min(ladder.counter, target))} / ${shortAmount(target)}`),
    );
    progress.append(head);
    if (auraTier) {
      // Both marks on one bar: the goal, and 3x it for her loot aura.
      progress.append(goalsBar(ladder, krallen.minimum ?? 0));
    } else {
      const reached = Math.min(ladder.counter, tier.need);
      const share = tier.need > 0 ? reached / tier.need : 1;
      const bar = el("div", "events-krallen__bar");
      bar.setAttribute("role", "progressbar");
      bar.setAttribute("aria-label", ladder.label);
      bar.setAttribute("aria-valuemin", "0");
      bar.setAttribute("aria-valuemax", String(tier.need));
      bar.setAttribute("aria-valuenow", String(reached));
      bar.setAttribute("aria-valuetext", `${formatAmount(ladder.counter)} of ${formatAmount(tier.need)}`);
      const fill = el("span", "events-krallen__fill");
      fill.style.width = `${Math.round(share * 1000) / 10}%`;
      bar.append(fill);
      progress.append(bar);
    }
    section.append(progress);
    const minimumLine = krallenMinimumLine(event, ladder.counter, krallen);
    if (minimumLine) section.append(minimumLine);

    const key = tierKey(event.id, 0);
    if (tier.claimed) {
      const done = el("p", "events-krallen__done");
      // While the 3x mark is still open this hunt, the next hunt's date waits.
      const doneText = auraTier && !auraTier.claimed ? "Prize claimed." : "Prize claimed. The next hunt starts on the 15th.";
      done.append(eventsArt("tick", 18, "events-krallen__tick"), el("span", "", doneText));
      section.append(done);
    } else if (ladder.counter >= tier.need && !maxed) {
      const button = el("button", "btn btn--primary events-claim events-krallen__claim");
      button.type = "button";
      button.dataset["claim"] = key;
      button.append(
        el("span", "events-claim__label", krallen.level > 0 ? `Raise Krallen to level ${krallen.level + 1}` : "Claim Krallen"),
        el("span", "events-claim__what", "Goal reached!"),
      );
      button.disabled = view.claiming !== null;
      if (view.claiming === key) button.classList.add("events-claim--busy");
      button.addEventListener("click", () => this.options.onClaimTier(event, 0));
      section.append(button);
    }
    if (view.refusal?.key === key) section.append(refusalNote(view.refusal.message));
    if (auraTier) section.append(this.krallenAura(event, ladder, auraIndex, krallen, view));
    return section;
  }

  /**
   * The hunt's 3x mark (owner, 13 Nov 2026; every level from 15 Nov): loot
   * 3x the goal, the amount shown, for Krallen's loot aura until the end of
   * next month's hunt, how much more her neighbours loot at her level, and
   * its claim. Without a Krallen the goal's Krallen comes first (the server
   * refuses the aura without her, `needsKrallen`), so the row says so once
   * the 3x is reached; while an aura runs, until when.
   */
  private krallenAura(
    event: EventView,
    ladder: LadderView,
    index: number,
    krallen: NonNullable<EventView["krallen"]>,
    view: Extract<EventsPanelView, { kind: "list" }>,
  ): HTMLElement {
    const tier = ladder.tiers[index]!;
    const first = ladder.tiers[0];
    // Her level once this hunt's first mark has raised her.
    const after = first && !first.claimed ? Math.min(krallen.level + 1, krallen.maxLevel) : krallen.level;
    const shown = Math.max(after, KRALLEN_AURA_LEVEL);
    const until = krallen.auraUntil ?? 0;
    const running = until > view.now;
    const row = el("div", `events-krallen__aura${running && krallen.level >= KRALLEN_AURA_LEVEL ? " events-krallen__aura--on" : ""}`);
    // When this mark's aura would run out: its reward's own `until`.
    const reward = tier.rewards.find((one) => one.kind === "krallenAura");
    const wins = reward && reward.kind === "krallenAura" ? reward.until : 0;
    const reached = ladder.counter >= tier.need;
    const waits = !tier.claimed && reached && krallen.level <= 0;

    const picture = krallenPicture(shown, "icon", "events-krallen__aura-picture");
    const words = el("div", "events-krallen__aura-words");
    words.append(
      el("span", "events-krallen__aura-need", `Loot ${shortAmount(tier.need)} (3x goal)`),
      el(
        "span",
        "events-krallen__aura-what",
        tier.claimed || wins <= 0 ? "Krallen's loot aura" : `Krallen's loot aura until ${shortDate(wins)}`,
      ),
      el("span", "events-krallen__aura-note", `Nearby monsters loot up to x${krallenAuraTimes(shown)}`),
    );
    if (waits) {
      words.append(el("span", "events-krallen__aura-note events-krallen__aura-note--first", "Claim Krallen first"));
    }
    if (running) {
      words.append(el("span", "events-krallen__aura-note events-krallen__aura-note--on", `On until ${shortDate(until)}`));
    }
    row.append(picture, words);

    const key = tierKey(event.id, index);
    const end = el("div", "events-tier__end");
    if (tier.claimed) {
      end.append(eventsArt("tick", 18, "events-tier__mark"));
    } else if (reached && event.locked === null && krallen.level > 0) {
      const button = el("button", "btn btn--primary events-tier__claim", "Claim");
      button.type = "button";
      button.dataset["claim"] = key;
      button.disabled = view.claiming !== null;
      if (view.claiming === key) button.classList.add("events-claim--busy");
      button.addEventListener("click", () => this.options.onClaimTier(event, index));
      end.append(button);
    } else {
      end.append(eventsArt("lock", 18, "events-tier__mark"));
    }
    row.append(end);

    const wrap = el("div", "events-krallen__aura-wrap");
    wrap.append(row);
    if (view.refusal?.key === key) wrap.append(refusalNote(view.refusal.message));
    return wrap;
  }
}

/** "Next treat in 5h 3m". */
export const nextText = (seconds: number): string =>
  seconds > 0 ? `Next treat in ${formatCountdown(seconds)}` : "Next treat is ready: reopen Events";

const refusalNote = (message: string): HTMLElement => {
  const note = el("p", "events-refusal", message);
  note.setAttribute("role", "alert");
  return note;
};
