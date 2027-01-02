import { KRALLEN_TYPE } from "../../game-data/events/eventRewards.js";
import { championByType, flingRoomAt } from "../../game-rules/combat/index.js";
import { CHAMPION_STATUS, statusOf } from "../yard/champion.js";
import { HOME_FLINGER } from "./armies.js";
import { attacksFor, type BookEntry } from "./botBook.js";
import { chance, spreadOf } from "./botHours.js";
import { campTarget, type BotTarget } from "./botTargets.js";
import { switchChampion } from "./economy.js";
import { spendDominionAction } from "./rules.js";
import type { World } from "./world.js";

/**
 * What kind of player each bot is. It follows from the world's secret and the
 * seat, so it stays the same all season and is stored nowhere.
 */
export interface BotMind {
  /** From 0 to 1. Decides which attacks it copied and how well it judges a yard. */
  readonly skill: number;
  /** How many outposts it can look after well about day 4. It is fewer before and up to three times as many by the end. Past that it would rather build better ones. */
  readonly land: number;
  /** The best Starter Kit it saves up for. */
  readonly kit: number;
}

/** A few strong players, most of them average, and a few weaker ones. */
const STRONG = 0.2;
const WEAK = 0.2;

const minds = new WeakMap<World, Map<number, BotMind>>();

export const mindOf = (w: World, slot: number): BotMind => {
  let known = minds.get(w);
  if (!known) minds.set(w, known = new Map());
  let mind = known.get(slot);
  if (!mind) {
    const place = spreadOf(w, slot, "skill");
    const within = chance(w, "talent", slot);
    const skill = place < STRONG ? 0.88 + 0.12 * within : place >= 1 - WEAK ? 0.15 + 0.2 * within : 0.45 + 0.3 * within;
    mind = {
      skill,
      land: Math.round(6 + 10 * skill + 10 * chance(w, "land", slot)),
      kit: skill > 0.4 || chance(w, "kit", slot) > 0.5 ? 3 : 2,
    };
    known.set(slot, mind);
  }
  return mind;
};

/** The regular champion the seat has out. Krallen is always out as well. */
const regularChampion = (w: World, slot: number): number | undefined =>
  w.seats[slot]!.economy.champion.find((row) => row.t !== KRALLEN_TYPE && statusOf(row) === CHAMPION_STATUS.ACTIVE)?.t;

/** An attack this seat could make with a full army: its champion is out, and the home Flinger can carry it. */
const suits = (champion: number | undefined, room: number) => ({ needs, room: biggest }: BookEntry): boolean =>
  biggest <= room && needs.champions.every((type) => type === KRALLEN_TYPE || type === champion);

/**
 * The attacks this player knows for a yard, the ones it uses most first. A
 * strong player copied from the top of the book and a weaker one from further
 * down. If its own are not ready it tries the next ones, so a player who lost
 * an army still has something to attack with.
 */
export const knownAttacks = (w: World, slot: number, target: BotTarget): readonly BookEntry[] => {
  const entries = attacksFor(target).filter(suits(regularChampion(w, slot), flingRoomAt(HOME_FLINGER)));
  const { skill } = mindOf(w, slot);
  const habit = Math.min(0.95, Math.max(0, (1 - skill) * 0.8 + (chance(w, "habit", slot, target) - 0.5) * 0.3)) * entries.length;
  return entries.map((entry, rank) => ({ entry, off: Math.abs(rank - habit) }))
    .sort((a, b) => a.off - b.off).map(({ entry }) => entry);
};

/** The camps every player meets, to compare champions on. */
const SAMPLE: readonly BotTarget[] = [campTarget(1, 41), campTarget(11, 38), campTarget(21, 39), campTarget(31, 40)];

/** The champion this player likes to fight with: the strongest know which one does best, and the others take what many people use. */
const favouriteChampion = (w: World, slot: number): number | undefined => {
  const counts = new Map<number, number>();
  for (const target of SAMPLE) {
    const entries = attacksFor(target);
    entries.forEach(({ needs }, rank) => {
      const type = needs.champions.find((champion) => champion !== KRALLEN_TYPE);
      if (type === undefined || !championByType(type)) return;
      // For the strong only the top counts.
      const weight = mindOf(w, slot).skill > 0.85 ? Math.max(0, 1 - rank / (entries.length * 0.2)) : 1;
      counts.set(type, (counts.get(type) ?? 0) + weight);
    });
  }
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  let pick = chance(w, "champion", slot) * total;
  for (const [type, count] of [...counts].sort(([a], [b]) => a - b)) {
    pick -= count;
    if (pick < 0) return type;
  }
  return undefined;
};

/** Use one of the season's champion switches, as a player can once a day, if another champion is out. */
export const pickChampion = (w: World, slot: number): void => {
  const seat = w.seats[slot]!;
  const favourite = favouriteChampion(w, slot);
  if (favourite === undefined || favourite === regularChampion(w, slot) || !seat.economy.champion.some(({ t }) => t === favourite)) return;
  const change = spendDominionAction(w.startsAt, w.now, "switch-champion", seat.usage);
  if (!change.ok) return;
  switchChampion(seat.economy, favourite);
  seat.usage = change.usage;
};
