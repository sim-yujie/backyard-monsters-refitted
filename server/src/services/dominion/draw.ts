import { randomInt } from "node:crypto";
import { shuffle } from "../../utils/shuffle.js";

export const TARGET_WORLD_SIZE = 16;
const ALIAS_DESCRIPTORS = [
  "Amber", "Ashen", "Bronze", "Cinder", "Copper", "Flint", "Frost", "Granite", "Indigo", "Iron",
  "Jade", "Moss", "Ochre", "Pewter", "Quartz", "Ruby", "Sable", "Silver", "Slate", "Umber",
];
const ALIAS_ANIMALS = [
  "Badger", "Beetle", "Bison", "Condor", "Cricket", "Ferret", "Finch", "Gecko", "Heron", "Jackal",
  "Lynx", "Mantis", "Marmot", "Moth", "Newt", "Otter", "Raven", "Tortoise", "Viper", "Wren",
];
const ALIAS_NAMES = ALIAS_DESCRIPTORS.flatMap((word) => ALIAS_ANIMALS.map((animal) => `${word} ${animal}`));

export interface DominionEntrant {
  readonly entryId: number;
  /** Server-confirmed group, with every unlinked entrant in their own group. */
  readonly groupKey: string | null;
}

export interface DominionAssignment {
  /** Null for a practice seat that has no account to register. */
  readonly entryId: number | null;
  readonly world: number;
  readonly alias: string;
}

/** A [0, 1) source for drawing worlds and reordering entrants. */
const drawRandom = (): number => randomInt(2 ** 32) / 2 ** 32;

/** Fresh unique names across the draw, with suffixes only after the first full set. */
const drawAliases = (count: number): string[] => {
  const names: string[] = [];
  for (let start = 0; start < count; start += ALIAS_NAMES.length) {
    const batch = start / ALIAS_NAMES.length + 1;
    for (const name of shuffle(ALIAS_NAMES, drawRandom).slice(0, count - start)) {
      names.push(batch === 1 ? name : `${name} ${batch}`);
    }
  }
  return shuffle(names, drawRandom);
};

/**
 * Draw once per season and store the assignments. Entry IDs are for server
 * storage. A player's browser only needs aliases in its own world.
 *
 * Dealing all entrants in a linked group consecutively around the worlds
 * guarantees separation. Continue from the same position for the next group
 * so every world gets an equal share, plus or minus one entrant.
 */
export const drawWorlds = (entrants: readonly DominionEntrant[], fillWithPracticeBots = false): DominionAssignment[] => {
  if (entrants.length === 0) return [];

  const groups: number[][] = [];
  const linked = new Map<string, number[]>();
  const seen = new Set<number>();
  let largestGroup = 1;
  for (const { entryId, groupKey } of entrants) {
    if (seen.has(entryId)) throw new Error("Duplicate Monster Dominion entrant");
    seen.add(entryId);

    if (groupKey === null) {
      groups.push([entryId]);
      continue;
    }

    let group = linked.get(groupKey);
    if (!group) {
      group = [];
      linked.set(groupKey, group);
      groups.push(group);
    }
    group.push(entryId);
    largestGroup = Math.max(largestGroup, group.length);
  }

  const worldCount = Math.max(largestGroup, Math.ceil(entrants.length / TARGET_WORLD_SIZE));
  const worlds = shuffle(Array.from({ length: worldCount }, (_, index) => index + 1), drawRandom);
  const ordered = shuffle(groups, drawRandom).flatMap((group) => shuffle(group, drawRandom));

  // Practice seats use the room count chosen for real entrants.
  const seatCount = fillWithPracticeBots ? Math.max(ordered.length, worldCount * TARGET_WORLD_SIZE) : ordered.length;
  const aliases = drawAliases(seatCount);
  const assignments = Array.from({ length: seatCount }, (_, index) => ({
    entryId: ordered[index] ?? null,
    world: worlds[index % worldCount]!,
    alias: aliases[index]!,
  }));
  return shuffle(assignments, drawRandom);
};
