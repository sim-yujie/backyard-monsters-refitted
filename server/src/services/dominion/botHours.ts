import { createHmac, randomBytes } from "node:crypto";
import { DAILY_ATTACKS, DAY, dominionEndsAt, HOUR } from "./rules.js";
import { isHuman, type Seat, type World } from "./world.js";

/**
 * When bots play. Each seat keeps the same waking hours all season, about 16
 * a day, and the seats are spread around the clock like players in different
 * time zones. While awake it sits down for a few sessions a day, uneven in
 * length and in the time between them, and uses the day's attacks in them one
 * visit at a time.
 *
 * Every time follows from the world's secret, the seat and the visit's number.
 * Only the number of finished visits is stored, so a restart, a late tick or a
 * second server always reaches the same visits in the same order.
 */

const MINUTE = 60;
/** Nobody has an army ready before this. */
const OPENING_SECONDS = 10 * MINUTE;
const SHORTEST_WAKING = 15 * HOUR;
const LONGEST_WAKING = 17 * HOUR;
/**
 * Well over twice the day's attacks. Many visits pass while a battle goes on, or find no
 * army ready, and a player who comes back then still uses the whole day.
 */
export const DAILY_VISITS = 2.4 * DAILY_ATTACKS;
const FEWEST_SESSIONS = 6;
const MOST_SESSIONS = 10;
/** Time from one attack to the next within a session. */
const SHORTEST_PAUSE = 45;
const LONGEST_PAUSE = 240;

export interface BotVisit {
  readonly slot: number;
  readonly at: number;
  /** Set when the bot comes back for the outcome of an attack. */
  readonly errand?: NonNullable<Seat["errand"]>;
}

/** A fixed number in [0, 1) that cannot be worked out without the world's secret. */
export const chance = (w: Pick<World, "botSecret">, ...what: (string | number)[]): number =>
  createHmac("sha256", w.botSecret!).update(what.join(":")).digest().readUInt32BE(0) / 2 ** 32;

/** The seat's place among all seats, from 0 to just under 1, drawn by the secret. Evenly spread over the world. */
export const spreadOf = (w: World, slot: number, what: string): number => {
  const mine = chance(w, what, slot);
  const before = w.seats.reduce((count, _, seat) => {
    const other = chance(w, what, seat);
    return count + Number(other < mine || (other === mine && seat < slot));
  }, 0);
  return before / w.seats.length;
};

/** When this seat wakes, in seconds after the event day begins, and for how long. The same every day. */
export const wakingHours = (w: World, slot: number): { from: number; length: number } => ({
  from: Math.floor((spreadOf(w, slot, "zone") + chance(w, "wake", slot) / w.seats.length) * DAY),
  length: Math.floor(SHORTEST_WAKING + chance(w, "awake", slot) * (LONGEST_WAKING - SHORTEST_WAKING)),
});

/** Uneven parts that add up to `total`. */
const shares = (total: number, weights: readonly number[]): number[] => {
  const all = weights.reduce((a, b) => a + b, 0);
  let given = 0;
  let sum = 0;
  return weights.map((weight) => {
    sum += weight;
    const part = Math.round((sum / all) * total) - given;
    given += part;
    return part;
  });
};

/** The seconds after the day begins at which a seat makes its visits. The day's attacks end with the event day, so a night in the middle splits it. */
const planDay = (w: World, slot: number, day: number): number[] => {
  const { from, length } = wakingHours(w, slot);
  const open = day === 0 ? OPENING_SECONDS : 0;
  // Awake from midnight if yesterday's waking hours run over, and again from this seat's morning.
  const awake = ([[0, from + length - DAY], [from, Math.min(DAY, from + length)]] as const)
    .map(([start, end]) => [Math.max(start, open), end] as const).filter(([start, end]) => end - start > 30 * MINUTE);
  const total = awake.reduce((sum, [start, end]) => sum + end - start, 0);
  const sessions = FEWEST_SESSIONS + Math.floor(chance(w, "sessions", slot, day) * (MOST_SESSIONS - FEWEST_SESSIONS + 1));
  const sizes = shares(DAILY_VISITS, Array.from({ length: sessions }, (_, index) => 0.5 + chance(w, "size", slot, day, index)));
  const times: number[] = [];
  let visit = 0;
  sizes.forEach((size, index) => {
    const pauses = Array.from({ length: size }, () =>
      SHORTEST_PAUSE + Math.floor(chance(w, "pause", slot, day, visit++) ** 2 * (LONGEST_PAUSE - SHORTEST_PAUSE)));
    const lasts = pauses.reduce((a, b) => a + b, 0);
    // Each session has its own part of the waking time, and begins anywhere it still fits.
    const part = total / sessions;
    let begin = (index + chance(w, "begin", slot, day, index) * Math.max(0, 1 - lasts / part)) * part;
    let at = 0;
    for (const [start, end] of awake) {
      at = start + begin;
      if (at < end) break;
      begin -= end - start;
    }
    for (const pause of pauses) {
      // A session that would run into the night goes on in the morning.
      const over = awake.find(([start, end]) => at >= start && at < end);
      if (!over) at = awake.find(([start]) => start > at)?.[0] ?? at;
      times.push(Math.floor(at));
      at += pause;
    }
  });
  const last = awake.at(-1)![1];
  return times.sort((a, b) => a - b).map((at) => Math.min(at, last - 1, DAY - 1));
};

/** Worked out once a day for each seat, not at every visit. */
const days = new Map<string, readonly number[]>();
const MOST_DAYS = 512;

const dayOf = (w: World, slot: number, day: number): readonly number[] => {
  const key = [w.botSecret, w.seats.length, slot, day].join(":");
  let times = days.get(key);
  if (!times) {
    times = planDay(w, slot, day);
    if (days.size >= MOST_DAYS) days.delete(days.keys().next().value!);
    days.set(key, times);
  }
  return times;
};

/** Visits are numbered through the season, {@link DAILY_VISITS} to an event day. */
export const botVisit = (w: World, slot: number, visit: number): BotVisit => {
  const day = Math.floor(visit / DAILY_VISITS);
  return { slot, at: w.startsAt + day * DAY + dayOf(w, slot, day)[visit % DAILY_VISITS]! };
};

const nextVisit = (w: World): BotVisit | undefined => w.seats
  .flatMap((seat, slot): BotVisit[] => isHuman(w, slot) ? [] : [
    botVisit(w, slot, seat.visits ?? 0), ...(seat.errand ? [{ slot, at: seat.errand.at, errand: seat.errand }] : []),
  ])
  .sort((a, b) => a.at - b.at || a.slot - b.slot)[0];

const plan = (w: World): void => {
  w.nextBotAt = nextVisit(w)?.at ?? dominionEndsAt(w.startsAt);
};

/** Which rules `Seat.visits` was counted under. */
const HOURS_VERSION = 3;

/** Give a new world, or one saved under earlier hours, its secret and first visits. Nothing is made up for the past. */
export function startBotHours(w: World): void {
  if (w.botHours === HOURS_VERSION) return;
  w.botHours = HOURS_VERSION;
  w.botSecret ??= randomBytes(16).toString("hex");
  const after = w.now + 1;
  const today = Math.max(0, Math.floor((w.now - w.startsAt) / DAY)) * DAILY_VISITS;
  w.seats.forEach((seat, slot) => {
    if (isHuman(w, slot)) return;
    seat.visits = today;
    while (botVisit(w, slot, seat.visits).at < after) seat.visits++;
  });
  plan(w);
}

/** Come back once an attack has ended, in time for the takeover. */
export const returnAfter = (w: World, slot: number, settlesAt: number, cell: number, least: number): void => {
  const at = settlesAt + 4 + Math.floor(chance(w, "return", slot, settlesAt) * 50);
  w.seats[slot]!.errand = { at, cell, least };
  plan(w);
};

/** Take the visit that is due, if any. It counts as done, whatever comes of it. */
export function takeBotVisit(w: World): BotVisit | undefined {
  const visit = nextVisit(w);
  const due = visit && visit.at <= w.now ? visit : undefined;
  if (due?.errand) delete w.seats[due.slot]!.errand;
  else if (due) w.seats[due.slot]!.visits = (w.seats[due.slot]!.visits ?? 0) + 1;
  plan(w);
  return due;
}
