import { readFileSync, writeFileSync } from "node:fs";

import { setBotBook, type StudiedAttack } from "../services/dominion/botBook.js";
import { startBotHours } from "../services/dominion/botHours.js";
import { playVisit } from "../services/dominion/bots.js";
import { settleSharedWorld } from "../services/dominion/play.js";
import { DAY, EVENT_DAYS, HOUR } from "../services/dominion/rules.js";
import { packWorld } from "../services/dominion/worldSave.js";
import { capOf, isHuman, newWorld, scores, SIZE, siteAt, territory, type World } from "../services/dominion/world.js";

/**
 * Plays a whole Monster Dominion season in memory, to see how the bots do
 * against each other and against people. Nothing is stored.
 *
 *   bun src/scripts/dominion-season-sim.ts --book <file> [--seed a] [--days 14] [--idle 1] [--active 1] [--out <file>]
 *
 * The book comes from `dominion-bot-book.ts --out`. Without one the bots use
 * their plain armies. Idle people never come back after the start. Active ones
 * choose as a bot does, but play three sessions a day and up to 60 attacks.
 * Battles are random, so a seed fixes who the bots are but not every result.
 * Run several seeds at once, each in its own process.
 */

const option = (name: string, fallback = ""): string => {
  const at = process.argv.indexOf(name);
  return at < 0 ? fallback : process.argv[at + 1] ?? fallback;
};
const seed = option("--seed", "a");
const days = Number(option("--days", String(EVENT_DAYS)));
const idle = Number(option("--idle", "1"));
const active = Number(option("--active", "1"));
const bookFile = option("--book");
const book = bookFile ? JSON.parse(readFileSync(bookFile, "utf8")) as StudiedAttack[] : [];
if (book.length) setBotBook(book);

const START = 1_900_000_000;
const SEATS = 16;
type Kind = "idle" | "active" | "bot";
const kindOf = (slot: number): Kind => slot < idle ? "idle" : slot < idle + active ? "active" : "bot";

const world: World = newWorld(START, Array.from({ length: SEATS }, (_, slot) => ({ alias: `Seat ${slot}`, bot: kindOf(slot) === "bot" })));
world.botSecret = Buffer.from(seed.padEnd(16, "-")).toString("hex").slice(0, 32);
delete world.botHours;
startBotHours(world);

// Active people

const SESSIONS = [8, 13, 20];
const PER_SESSION = Number(option("--active-attacks", "60")) / SESSIONS.length;
/** They look in again about this often within a session, until they have used its attacks. */
const LOOKS_IN = 75;

// Watching

const emptyDay = () => ({
  attacks: Array<number>(SEATS).fill(0),
  on: { camp: 0, bot: 0, idle: 0, active: 0 },
  hits: Array.from({ length: SEATS }, () => ({ main: 0, outpost: 0 })),
  lost: Array<number>(SEATS).fill(0), taken: { camp: 0, outpost: 0 },
  /** Minutes their outposts were held by a battle, all of them together. */
  locked: Array<number>(SEATS).fill(0),
  failed: { camp: 0, outpost: 0, main: 0 }, turnMs: 0, turns: 0, slowestMs: 0,
});
const report: unknown[] = [];
let today = emptyDay();

const look = () => new Map(Object.values(world.sites).map((site) => [site.id, { owner: site.owner, lastHit: site.lastHit, damage: site.damage, kind: site.kind }]));
const battles = new Set<string>();
const used = () => world.seats.map(({ usage }) => usage ? usage.day * 1000 + usage.attacks : 0);

const watch = async (act: () => Promise<unknown>, timed: boolean): Promise<void> => {
  const before = look();
  const usedBefore = used();
  const begin = performance.now();
  await act();
  const took = performance.now() - begin;
  const attackers = used().flatMap((value, slot) => value > usedBefore[slot]! && value % 1000 > 0 ? [slot] : []);
  if (timed) {
    today.turnMs += took;
    today.turns++;
    today.slowestMs = Math.max(today.slowestMs, took);
  }
  for (const slot of attackers) today.attacks[slot]!++;
  for (const { combat } of world.seats) {
    if (!combat || battles.has(combat.view.id)) continue;
    battles.add(combat.view.id);
    if (combat.targetOwner !== null) today.locked[combat.targetOwner]! += ((combat.settlesAt ?? combat.view.endsAt) - world.now) / 60;
  }
  for (const site of Object.values(world.sites)) {
    const old = before.get(site.id);
    const hit = site.lastHit > (old?.lastHit ?? 0);
    const owner = old?.owner ?? null;
    if (hit) {
      today.on[owner === null ? "camp" : kindOf(owner)]++;
      if (owner !== null) today.hits[owner]![old!.kind === "main" ? "main" : "outpost"]++;
      const won = site.damage >= 90 || site.owner !== owner;
      if (!won) today.failed[old?.kind === "main" ? "main" : owner === null ? "camp" : "outpost"]++;
    }
    if (site.owner !== owner) {
      if (owner !== null) today.lost[owner]!++;
      today.taken[owner === null ? "camp" : "outpost"]++;
    }
  }
};

const visits = Array.from({ length: active }, (_, index) => idle + index).flatMap((slot) =>
  Array.from({ length: days }, (_, day) => SESSIONS.flatMap((hour, session) => Array.from({ length: PER_SESSION * 2.5 }, (_, index) =>
    ({ slot, at: START + day * DAY + hour * HOUR + index * LOOKS_IN, most: PER_SESSION * (session + 1) })))).flat()).sort((a, b) => a.at - b.at);

/** An active person's next look: back for an attack that has ended, or the next one planned. */
const nextLook = (): { slot: number; at: number; most: number } | undefined => {
  const back = world.seats.flatMap(({ errand }, slot) => errand && kindOf(slot) === "active" ? [{ slot, at: errand.at, most: 0 }] : []);
  return [...back, ...visits.slice(0, 1)].sort((a, b) => a.at - b.at)[0];
};
const lookIn = async ({ slot, most }: { slot: number; most: number }): Promise<void> => {
  const { usage, errand } = world.seats[slot]!;
  if (most) {
    visits.shift();
    if ((usage?.day === Math.floor((world.now - START) / DAY) + 1 ? usage.attacks : 0) >= most) return;
  } else if (errand) delete world.seats[slot]!.errand;
  await playVisit(world, slot);
};

for (let day = 1; day <= days; day++) {
  const end = START + day * DAY;
  while (world.now < end) {
    const planned = nextLook();
    const visit = planned && planned.at <= world.nextBotAt && planned.at < end ? planned : undefined;
    // One second past a bot's visit, which makes that visit and no other.
    const until = visit?.at ?? Math.min(end, world.nextBotAt + 1);
    await watch(() => settleSharedWorld(world, until), !visit && until < end);
    if (visit) await watch(() => lookIn(visit), false);
  }
  const standings = scores(world);
  report.push({
    day, ...today,
    seats: standings.map(({ points, outposts }, slot) => ({
      kind: kindOf(slot), points, outposts, kits: [0, 1, 2, 3].map((kit) => territory(world, slot).filter((site) => site.kit === kit).length),
      resources: Object.values(world.seats[slot]!.economy.resources).map((value) => Math.round(value / 1e5) / 10), cap: capOf(world, slot) / 1e6,
      human: isHuman(world, slot),
    })),
    camps: Array.from({ length: SIZE * SIZE }, (_, id) => siteAt(world, id)).filter((site) => site?.kind === "wild").length,
    bytes: JSON.stringify(packWorld(world)).length, sites: Object.keys(world.sites).length,
  });
  today = emptyDay();
  if (option("--out")) writeFileSync(option("--out"), JSON.stringify({ seed, report }));
  const last = report.at(-1) as { attacks: number[]; seats: { outposts: number }[]; bytes: number; turnMs: number; turns: number };
  console.log(`seed ${seed} day ${day}: ${last.attacks.join(" ")} | outposts ${last.seats.map(({ outposts }) => outposts).join(" ")} | ${Math.round(last.bytes / 1024)} KB | ${(last.turnMs / last.turns).toFixed(1)} ms`);
}
process.exit(0);
