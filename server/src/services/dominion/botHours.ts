import { createHmac, randomBytes } from "node:crypto";
import { dominionEndsAt, DAY, HOUR } from "./rules.js";
import { isHuman, type World } from "./world.js";

/**
 * When bots play. Each seat keeps the same waking hours all season, about 16
 * a day, and the seats are spread around the clock like players in different
 * time zones. Once a day, at an uneven moment while awake, a bot fights and
 * gives its orders. It looks in again later in the same visit to load the
 * monsters that have hatched.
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
const SHORTEST_BREAK = 25 * MINUTE;
const LONGEST_BREAK = 65 * MINUTE;

export interface BotVisit {
  readonly slot: number;
  readonly at: number;
  /** The day's battle and orders, or only a look in to load bunkers. */
  readonly kind: "turn" | "load";
}

/** A fixed number in [0, 1) that cannot be worked out without the world's secret. */
const chance = (secret: string, ...what: (string | number)[]): number =>
  createHmac("sha256", secret).update(what.join(":")).digest().readUInt32BE(0) / 2 ** 32;

/** When this seat wakes, in seconds after the event day begins, and for how long. The same every day. */
export const wakingHours = (w: World, slot: number): { from: number; length: number } => {
  const secret = w.botSecret!;
  const order = w.seats.map((_, seat) => seat)
    .sort((a, b) => chance(secret, "zone", a) - chance(secret, "zone", b) || a - b);
  const zone = (order.indexOf(slot) + chance(secret, "wake", slot)) / w.seats.length;
  return {
    from: Math.floor(zone * DAY),
    length: Math.floor(SHORTEST_WAKING + chance(secret, "awake", slot) * (LONGEST_WAKING - SHORTEST_WAKING)),
  };
};

/** Two visits a day. The first day is the one already under way when the season starts. */
export const botVisit = (w: World, slot: number, visit: number): BotVisit => {
  const secret = w.botSecret!;
  const day = Math.floor(visit / 2);
  const { from, length } = wakingHours(w, slot);
  const wakes = w.startsAt + (day - 1) * DAY + from;
  const turn = wakes + Math.floor(chance(secret, "turn", slot, day) * (length - LONGEST_BREAK));
  if (visit % 2 === 0) return { slot, at: turn, kind: "turn" };
  const pause = SHORTEST_BREAK + chance(secret, "break", slot, day) * (LONGEST_BREAK - SHORTEST_BREAK);
  return { slot, at: turn + Math.floor(pause), kind: "load" };
};

const nextVisit = (w: World): BotVisit | undefined => w.seats
  .flatMap((seat, slot) => isHuman(w, slot) ? [] : [botVisit(w, slot, seat.visits ?? 0)])
  .sort((a, b) => a.at - b.at || a.slot - b.slot)[0];

const plan = (w: World): void => {
  w.nextBotAt = nextVisit(w)?.at ?? dominionEndsAt(w.startsAt);
};

/** Give a new world, or one saved before bots kept hours, its secret and first visits. Nothing is made up for the past. */
export function startBotHours(w: World): void {
  if (w.botSecret) return;
  w.botSecret = randomBytes(16).toString("hex");
  const after = Math.max(w.now + 1, w.startsAt + OPENING_SECONDS);
  w.seats.forEach((seat, slot) => {
    if (isHuman(w, slot)) return;
    seat.visits = 0;
    while (botVisit(w, slot, seat.visits).at < after) seat.visits++;
  });
  plan(w);
}

/** Take the visit that is due, if any. It counts as done, whatever comes of it. */
export function takeBotVisit(w: World): BotVisit | undefined {
  const visit = nextVisit(w);
  const due = visit && visit.at <= w.now ? visit : undefined;
  if (due) w.seats[due.slot]!.visits = (w.seats[due.slot]!.visits ?? 0) + 1;
  plan(w);
  return due;
}
