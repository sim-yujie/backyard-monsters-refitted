import type { CalendarView, EventReward, EventView, GrantedReward, LadderView } from "@/api/events";
import { krallenAuraTimes } from "@/game/yard/krallenAura";
import { formatAmount, formatCompact, formatCountdown } from "@/ui/format";

/**
 * What the Events page shows, worked out from `GET /bm/events` (server
 * `services/events/eventViews.ts`). Pure, so the page and its tests share it.
 *
 * Every countdown runs on the server's clock: the list carries the server's
 * `now`, and {@link serverClock} keeps the gap to the device's clock, so a
 * phone set a day wrong still counts to the real end.
 */

/** Billions and trillions, biggest first: {@link shortAmount} names them so, never "1100M". */
const BIG_UNITS: readonly (readonly [number, string])[] = [
  [1_000_000_000_000, "T"],
  [1_000_000_000, "B"],
];

/**
 * A figure for a small tile: "10K" for 10,000, "12.5K" for 12,500, "20" for
 * 20, and past a billion "1B", "1.1B", "12.5B" (owner, 15 Dec 2026: a weekly
 * quest's 1.1B Goo read "1100M"), "2.5T": one decimal at most, rounded down.
 */
export const shortAmount = (value: number): string => {
  for (const [unit, sign] of BIG_UNITS) {
    if (value >= unit) return `${Math.floor(value / (unit / 10)) / 10}${sign}`;
  }
  if (value >= 1_000 && value < 1_000_000 && value % 1_000 === 0) return `${value / 1_000}K`;
  if (value >= 1_000_000 && value % 1_000_000 === 0) return `${value / 1_000_000}M`;
  return formatCompact(value);
};

/** The state of one calendar day. */
export type DayState =
  /** Paid already. */
  | "claimed"
  /** Claimable now. */
  | "today"
  /** The next one, claimable once the UTC day turns. */
  | "tomorrow"
  /** Further ahead. */
  | "locked";

export interface CalendarDayView {
  /** 1-based. */
  readonly day: number;
  readonly rewards: readonly EventReward[];
  readonly state: DayState;
}

/** Each calendar day with its state. */
export const calendarDays = (calendar: CalendarView): CalendarDayView[] =>
  calendar.days.map((rewards, index) => {
    const day = index + 1;
    let state: DayState = "locked";
    if (index < calendar.claimed) state = "claimed";
    else if (index === calendar.claimed) state = calendar.canClaim ? "today" : calendar.nextAt !== null ? "tomorrow" : "locked";
    return { day, rewards, state };
  });

/** The ladder tiers the player can claim now, by index. */
export const claimableTiers = (ladder: LadderView): number[] =>
  ladder.tiers.flatMap((tier, index) => (!tier.claimed && ladder.counter >= tier.need ? [index] : []));

/** Whether the event pays Krallen and the player's is at the top already: its level goal pays nothing more. */
export const krallenMaxed = (event: Pick<EventView, "krallen">): boolean =>
  event.krallen !== null && event.krallen.level >= event.krallen.maxLevel;

/**
 * The tiers the player can claim now that would pay something: a Krallen at
 * the top takes no level from the hunt, though its 3x mark still pays her aura;
 * the aura waits for her (the server refuses it without a Krallen, `needsKrallen`).
 */
export const payingClaimableTiers = (event: Pick<EventView, "krallen" | "ladder">): number[] => {
  const ladder = event.ladder;
  if (!ladder) return [];
  const maxed = krallenMaxed(event);
  return claimableTiers(ladder).filter((index) => {
    const rewards = ladder.tiers[index]?.rewards ?? [];
    if (maxed && rewards.every((reward) => reward.kind === "krallen")) return false;
    return !(auraWaitsForKrallen(event) && rewards.some((reward) => reward.kind === "krallenAura"));
  });
};

/** Whether the hunt's 3x mark waits for Krallen: the player has none yet. */
export const auraWaitsForKrallen = (event: Pick<EventView, "krallen">): boolean =>
  event.krallen !== null && event.krallen.level === 0;

/** How many rewards wait to be claimed across the events that are on, or over with claims still open. */
export const claimableCount = (events: readonly EventView[]): number =>
  events
    .filter((event) => event.status !== "upcoming")
    .reduce((sum, event) => sum + (event.calendar?.canClaim ? 1 : 0) + payingClaimableTiers(event).length, 0);

/** The device's clock moved onto the server's: `now()` in unix seconds. */
export interface ServerClock {
  now(): number;
}

/** A clock on the server's time, from the `now` it sent and the device's time then (ms). */
export const serverClock = (serverNow: number, deviceNowMs: number, read: () => number = Date.now): ServerClock => {
  const offset = serverNow - deviceNowMs / 1000;
  return { now: () => read() / 1000 + offset };
};

/** The times a countdown reads. */
export type CountdownTimes = Pick<EventView, "status" | "startsAt" | "endsAt"> & {
  readonly claimUntil?: number | null;
};

/** "25 Nov": a day, in the player's own words for it. */
export const shortDate = (unixSeconds: number): string =>
  new Date(unixSeconds * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" });

/** When an ended event's claims close: its `claimUntil`, or its end without one. */
const claimsCloseAt = (event: CountdownTimes): number => event.claimUntil ?? event.endsAt;

/**
 * "Ends in 3d 4h" for an event on now, "Starts in 5d 2h" for one coming up,
 * "Ended: claim by 8 Dec (6d 2h left)" for one over with a reward still to claim.
 */
export const countdownText = (event: CountdownTimes, now: number): string => {
  if (event.status === "active") return `Ends in ${formatCountdown(event.endsAt - now)}`;
  if (event.status === "upcoming") return `Starts in ${formatCountdown(event.startsAt - now)}`;
  const until = claimsCloseAt(event);
  return `Ended: claim by ${shortDate(until)} (${formatCountdown(until - now)} left)`;
};

/** Whether the event's window (or an ended one's claim time) has run out at `now` (the list is then stale). */
export const isOver = (event: CountdownTimes, now: number): boolean =>
  event.status === "active"
    ? now >= event.endsAt
    : event.status === "upcoming"
      ? now >= event.startsAt
      : now >= claimsCloseAt(event);

/** The store buffs an event can give, by item code (server `game-data/store/storeItems.ts`). */
export const SHOP_ITEM_NAMES: Readonly<Record<string, string>> = {
  BST: "Sharper Tools",
  POD: "Production Overdrive",
  EXH: "Housing Expansion",
};

/** How long each buff runs once switched on, for the reward's text. */
export const SHOP_ITEM_DURATIONS: Readonly<Record<string, string>> = {
  BST: "7 days",
  POD: "12 hours",
  EXH: "24 hours",
};

/** The free speed-ups, by item code. */
export const SPEEDUP_NAMES: Readonly<Record<string, string>> = {
  SP2: "1-hour speed-up",
  SP3: "2-hour speed-up",
};

const RESOURCE_WORDS = { r1: "Twigs", r2: "Pebbles", r3: "Putty", r4: "Goo" } as const;

/** One reward in words: "10,000 Twigs", "25 Shiny", "2x 1-hour speed-up". */
export const rewardText = (reward: EventReward, decorationName: (type: number) => string): string => {
  switch (reward.kind) {
    case "resources":
      return (Object.keys(RESOURCE_WORDS) as (keyof typeof RESOURCE_WORDS)[])
        .filter((key) => (reward.amounts[key] ?? 0) > 0)
        .map((key) => `${formatAmount(reward.amounts[key])} ${RESOURCE_WORDS[key]}`)
        .join(", ");
    case "shiny":
      return `${formatAmount(reward.amount)} Shiny`;
    case "shopItem": {
      const name = SHOP_ITEM_NAMES[reward.item] ?? reward.item;
      const duration = SHOP_ITEM_DURATIONS[reward.item];
      return duration ? `${name} (${duration})` : name;
    }
    case "speedup": {
      const name = SPEEDUP_NAMES[reward.item] ?? "Speed-up";
      return reward.count === 1 ? name : `${reward.count}x ${name}`;
    }
    case "decoration": {
      const name = decorationName(reward.type);
      return reward.count === 1 ? name : `${reward.count}x ${name}`;
    }
    case "krallen":
      return "Krallen";
    case "krallenAura":
      return "Krallen's loot aura";
    case "korath":
      return `Korath's ${korathPowerName(reward.power)}`;
    case "crystal":
      return reward.count === 1 ? "A crystal" : `${reward.count} crystals`;
    case "eventClear":
      return "A Spurtz Cannon, a better cannon (Gold, then Black) or a crystal";
    case "eventCoins":
      return `${formatAmount(reward.amount)} ${reward.amount === 1 ? "Glimmer" : "Glimmers"}`;
  }
};

/**
 * The Krallen Hunt's prize for this player, in words: what reaching the goal
 * pays, from her level now (0 for none) and the top an event raises her to.
 */
export const krallenPrizeText = (krallen: { level: number; maxLevel: number }): string =>
  krallen.level <= 0
    ? "Win Krallen, a champion of your own"
    : krallen.level >= krallen.maxLevel
      ? `Your Krallen is already level ${krallen.maxLevel}, the highest. Thanks for hunting!`
      : `Krallen level ${krallen.level} → ${krallen.level + 1}`;

/**
 * What a Krallen Hunt's end took (owner, 13 Nov 2026: below half the goal she
 * loses a level, a level 1 Krallen leaves): "Krallen lost a level: 3 → 2",
 * or "Krallen left".
 */
export const krallenPenaltyText = (penalty: { from: number; to: number }): string => {
  if (penalty.to <= 0) return "Krallen left";
  const lost = penalty.from - penalty.to;
  return `Krallen lost ${lost > 1 ? `${lost} levels` : "a level"}: ${penalty.from} → ${penalty.to}`;
};

/**
 * The yard's one-time notice of the penalties a load took (the load's
 * `krallenpenalty`, oldest first), from the first one's level to where she
 * stands now: several hunts missed read "Krallen lost 2 levels: 3 → 1".
 */
export const krallenPenaltyNotice = (penalties: readonly { from: number; to: number }[]): string | null => {
  if (penalties.length === 0) return null;
  return krallenPenaltyText({ from: penalties[0]!.from, to: penalties[penalties.length - 1]!.to });
};

/**
 * What a paid claim gave, for the notice: "Krallen joined your yard!",
 * "Krallen is now level 3!", and her loot aura ({@link grantedAuraText}).
 */
export const grantedKrallenText = (granted: readonly GrantedReward[]): string | null => {
  const aura = grantedAuraText(granted);
  const krallen = granted.find((one) => one.kind === "krallen");
  if (!krallen || krallen.kind !== "krallen") return aura;
  const words = !krallen.raised
    ? `Your Krallen is already level ${krallen.level}, the highest.`
    : krallen.level === 1
      ? "Krallen joined your yard!"
      : `Krallen is now level ${krallen.level}!`;
  return aura === null ? words : `${words} ${aura}`;
};

/**
 * Her loot aura, for the notice (owner, 15 Nov 2026: say it is on now):
 * "Loot aura on until 1 Jan: nearby monsters loot up to x1.4." at her level;
 * without her, that she comes first (the server refuses that claim,
 * `needsKrallen`, so it should not be seen).
 */
export const grantedAuraText = (granted: readonly GrantedReward[]): string | null => {
  const aura = granted.find((one) => one.kind === "krallenAura");
  if (!aura || aura.kind !== "krallenAura") return null;
  if (!aura.hasKrallen) return "Claim Krallen first, then her loot aura.";
  return `Loot aura on until ${shortDate(aura.until)}: nearby monsters loot up to x${krallenAuraTimes(aura.level)}.`;
};

/**
 * What a claim's notice still names: the rewards nothing else shows. Resources,
 * Shiny and Glimmers float on the top bar as they land, so a claim of only
 * those raises no notice (owner, 13 Nov 2026). Krallen's loot aura has its own
 * line ({@link grantedAuraText}, "Loot aura on until ...", 15 Nov 2026), not a
 * "Claimed" one. Champions (Krallen, Korath), items, speed-ups and decorations stay.
 */
const SHOWN_ELSEWHERE: ReadonlySet<EventReward["kind"]> = new Set(["resources", "shiny", "eventCoins", "krallenAura"]);

export const offBarRewards = (rewards: readonly EventReward[]): EventReward[] =>
  rewards.filter((reward) => !SHOWN_ELSEWHERE.has(reward.kind));

/** Korath's powers by level (Flash `KorathReward.as`): 1 Burn, 2 Breath of Fire, 3 Fists of Doom. */
const KORATH_POWER_NAMES = ["Burn", "Breath of Fire", "Fists of Doom"] as const;

/** A Korath power's name: "Breath of Fire". */
export const korathPowerName = (power: number): string =>
  KORATH_POWER_NAMES[Math.min(Math.max(Math.floor(power), 1), KORATH_POWER_NAMES.length) - 1]!;

/**
 * What a paid claim gave Korath, for the notice: "Korath learned Breath of
 * Fire!", "Breath of Fire waits for your Korath." when the player has none yet,
 * or "Korath already knows Fists of Doom." when the power held was that high.
 */
export const grantedKorathText = (granted: readonly GrantedReward[]): string | null => {
  const korath = granted.find((one) => one.kind === "korath");
  if (!korath || korath.kind !== "korath") return null;
  const name = korathPowerName(korath.power);
  if (!korath.raised) return `Korath already knows ${name}.`;
  return korath.hasKorath ? `Korath learned ${name}!` : `${name} waits for your Korath.`;
};

/**
 * The Christmas card while Christmas is on (owner, 28 Nov 2026: "First, while
 * Christmas is on"): it leads the page, above the weekend event and a wave
 * event too. "On" is the server's own `active` (from its start up to its end);
 * over with presents still to claim, or coming up, it sits where any event
 * would.
 */
export const leadsPage = (event: EventView): boolean => event.status === "active" && event.kind === "christmas";

/**
 * 0 for Christmas while it is on, 1 for an event the dashboard started (a wave
 * event, or a Brukkarg yard event), which the page puts next among the events on.
 */
const pageRank = (event: EventView): number =>
  leadsPage(event) ? 0 : event.kind === "wave" || event.kind === "yards" ? 1 : 2;

/**
 * The events to list: the ones on now first, then the ones over with a reward
 * still to claim, then what is coming up soonest first.
 */
export const sortEvents = (events: readonly EventView[]): { active: EventView[]; upcoming: EventView[] } => ({
  active: [
    // Christmas first while it is on (owner, 28 Nov 2026), then a wave event (owner, 27 Nov 2026: its
    // waves start from its card), then by end.
    ...events.filter((event) => event.status === "active").sort((a, b) => pageRank(a) - pageRank(b) || a.endsAt - b.endsAt),
    ...events.filter((event) => event.status === "ended").sort((a, b) => a.endsAt - b.endsAt),
  ],
  upcoming: events.filter((event) => event.status === "upcoming").sort((a, b) => a.startsAt - b.startsAt),
});
