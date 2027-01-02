import { expect, test } from "bun:test";

import { botVisit, DAILY_VISITS, returnAfter, startBotHours, takeBotVisit, wakingHours, type BotVisit } from "./botHours.js";
import { settleSharedWorld } from "./play.js";
import { DAILY_ATTACKS, DAY, dominionEndsAt, HOUR } from "./rules.js";
import { newWorld, type World } from "./world.js";

const START = 1_900_000_000;
const END = dominionEndsAt(START);

const shared = (secret: string, bots = 15): World => {
  const world = newWorld(START, Array.from({ length: bots + 1 }, (_, slot) => ({ alias: `Seat ${slot}`, bot: slot > 0 })));
  world.botSecret = secret;
  world.seats.forEach((seat, slot) => {
    if (!slot) return;
    seat.visits = 0;
    while (botVisit(world, slot, seat.visits).at < START + 600) seat.visits++;
  });
  world.nextBotAt = Math.min(...world.seats.flatMap((seat, slot) => slot ? [botVisit(world, slot, seat.visits!).at] : []));
  return world;
};

const season = (world: World): BotVisit[] => {
  const visits: BotVisit[] = [];
  while (world.nextBotAt < END) {
    world.now = world.nextBotAt;
    visits.push(takeBotVisit(world)!);
  }
  return visits;
};

test.each(["one", "two", "three"])("bots play at uneven times, only while awake (secret %s)", (secret) => {
  const world = shared(secret);
  const visits = season(world);
  // Enough visits for every attack of the day, on every day.
  expect(DAILY_VISITS).toBeGreaterThanOrEqual(DAILY_ATTACKS);
  for (let slot = 1; slot <= 15; slot++) for (let day = 0; day < 14; day++) {
    expect(visits.filter((visit) => visit.slot === slot && Math.floor((visit.at - START) / DAY) === day)).toHaveLength(DAILY_VISITS);
  }
  expect(visits[0]!.at).toBeGreaterThanOrEqual(START + 600);
  expect(visits.at(-1)!.at).toBeLessThan(END);

  for (let slot = 1; slot <= 15; slot++) {
    const { from, length } = wakingHours(world, slot);
    expect(length).toBeGreaterThanOrEqual(15 * HOUR);
    expect(length).toBeLessThanOrEqual(17 * HOUR);
    for (const { at } of visits.filter((visit) => visit.slot === slot)) {
      expect((at - START - from + DAY) % DAY).toBeLessThan(length);
    }
    // Sessions with breaks between them, never at a fixed beat.
    const times = visits.filter((visit) => visit.slot === slot).map(({ at }) => at);
    const gaps = times.slice(1).map((at, index) => at - times[index]!);
    expect(new Set(gaps.filter((gap) => gap < 300)).size).toBeGreaterThan(100);
    const breaks = gaps.filter((gap) => gap > 20 * 60);
    expect(breaks.length).toBeGreaterThanOrEqual(14 * 3);
    expect(breaks.length).toBeLessThanOrEqual(14 * 12);
  }
  // Somebody is awake at every hour, and nobody shares one bedtime.
  const wakes = Array.from({ length: 15 }, (_, index) => wakingHours(world, index + 1).from);
  expect(Math.max(...wakes) - Math.min(...wakes)).toBeGreaterThan(18 * HOUR);
  // The order of play changes from one day to the next.
  const orders = [3, 4, 5, 6].map((day) => visits
    .filter(({ at }) => at >= START + day * DAY && at < START + (day + 1) * DAY).map(({ slot }) => slot).join());
  expect(new Set(orders).size).toBe(orders.length);
});

test("the times depend on the secret, and every world draws its own", () => {
  expect(season(shared("one"))).toEqual(season(shared("one")));
  expect(season(shared("one"))).not.toEqual(season(shared("two")));
  expect(newWorld(START).botSecret).not.toBe(newWorld(START).botSecret);
}, 60_000);

test("restarts and one long catch-up reach the same visits as a steady clock", async () => {
  const until = START + 2 * DAY;
  const steady = shared("restart", 3);
  let restarted = structuredClone(steady);
  const jump = structuredClone(steady);
  for (let now = START; now <= until; now += HOUR) {
    // Every hour the world is stored and read back, and a second server ticks late with an older clock.
    await settleSharedWorld(restarted, now);
    restarted = JSON.parse(JSON.stringify(restarted)) as World;
    await settleSharedWorld(restarted, now - 90);
  }
  await settleSharedWorld(jump, until);
  const done = (world: World) => ({
    visits: world.seats.map(({ visits }) => visits), now: world.now,
  });
  expect(done(restarted)).toEqual(done(jump));
  const expected = season(steady).filter(({ at }) => at < until);
  // Besides the day's visits, a bot comes back for the outcome of each attack on an outpost.
  expect(jump.turn).toBeGreaterThanOrEqual(expected.length);
  expect(jump.nextBotAt).toBeGreaterThan(until);
}, 60_000);

test("a bot comes back once for an attack that has ended, and its other visits stay where they were", () => {
  const world = shared("errand");
  const slot = 1;
  const next = world.nextBotAt;
  const settlesAt = next - 200;
  returnAfter(world, slot, settlesAt, 77, 40);
  expect(world.nextBotAt).toBeGreaterThan(settlesAt);
  expect(world.nextBotAt).toBeLessThan(settlesAt + 60);
  const { visits } = world.seats[slot]!;
  world.now = world.nextBotAt;
  expect(takeBotVisit(world)).toMatchObject({ slot, errand: { cell: 77, least: 40 } });
  expect(world.seats[slot]!.errand).toBeUndefined();
  expect(world.seats[slot]!.visits).toBe(visits);
  expect(world.nextBotAt).toBe(next);
});

test("a visit is never taken before its time", () => {
  const world = shared("early");
  const next = world.nextBotAt;
  world.now = next - 1;
  world.nextBotAt = world.now;
  expect(takeBotVisit(world)).toBeUndefined();
  expect(world.nextBotAt).toBe(next);
});

test("a world saved with the old rota picks up hours from now on, without replaying the past", async () => {
  const world = newWorld(START, Array.from({ length: 4 }, (_, slot) => ({ alias: `Seat ${slot}`, bot: slot > 0 })));
  delete world.botSecret;
  delete world.botHours;
  for (const seat of world.seats) delete seat.visits;
  world.now = world.elapsedAt = START + 5 * DAY;
  world.nextBotAt = world.now + 60;
  world.turn = 15;
  await settleSharedWorld(world, world.now + 1);
  expect(world.turn).toBe(15);
  expect(world.botSecret).toBeDefined();
  expect(world.nextBotAt).toBeGreaterThan(world.now);
  expect(world.nextBotAt).toBeLessThan(world.now + 2 * DAY);
  const { botSecret, nextBotAt } = world;
  startBotHours(world);
  expect({ botSecret: world.botSecret, nextBotAt: world.nextBotAt }).toEqual({ botSecret, nextBotAt });
});
