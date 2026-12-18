import { VISUAL_MEMORY_TICKS, type Battle, type BattleVisualEvent } from "@/game/combat/rules";

/** An attacker's death as the engine told it (`recordDeath`). */
export type AttackerDeath = Extract<BattleVisualEvent, { kind: "death" }>;

/**
 * Live bug #110 (18 Dec 2026): how each attacker that has gone off the field
 * went, kept for the whole battle.
 *
 * The engine keeps its deaths only {@link VISUAL_MEMORY_TICKS} ticks
 * (`recentEvents`), and the attack screen reads them once a frame. When the
 * battle runs further than that between two drawn frames (a stalled phone, a
 * tab or app switch), a monster or champion that died in the gap left no
 * death to read, and the screen walked it off with its last health bar as if
 * it had retreated. This record keeps every attacker's death, read off the
 * engine at least every {@link HARVEST_TICKS} ticks, so an attacker gone with
 * no death here left the field alive, however long the gap.
 *
 * Every attacker death the engine has goes out as a death event: each of the
 * engine's kills (`hurt`, the Bolt and Spurtz bursts, the explosions) calls
 * `recordDeath`, and a raised zombie is a new creep with its own id.
 *
 * Drawing only. It lives here, outside `combat/rules/`, so the rules files and
 * the combat rules version (`MANIFEST.json`) are untouched: the battle is
 * stepped exactly as before (a `runTo` cut into shorter `runTo`s steps the
 * same ticks), and nothing of it goes into the state, the checkpoint or the
 * digest.
 */
export interface AttackerDepartures {
  /** The attacker's death, however long ago; undefined for one alive or that left the field alive. */
  deathOf(creepId: number): AttackerDeath | undefined;
}

/** How far the battle may run between two reads: well inside the events' memory. */
const HARVEST_TICKS = Math.floor(VISUAL_MEMORY_TICKS / 2);

const records = new WeakMap<Battle, AttackerDepartures>();

/**
 * The battle with its attackers' departures kept ({@link AttackerDepartures},
 * read back through {@link departuresOf}): the same battle, whose `step`,
 * `runTo` and `apply` also read the deaths off before the engine forgets them.
 */
export const keepDepartures = (battle: Battle): Battle => {
  const deaths = new Map<number, AttackerDeath>();
  let readTo = -1;
  const harvest = (): void => {
    // One tick back: an event applied at the tick last read may have added a death at that tick.
    for (const event of battle.recentEvents(readTo - 1)) {
      if (event.kind === "death" && !event.friendly) deaths.set(event.creepId, event);
    }
    readTo = battle.tick;
  };
  const kept: Battle = Object.create(battle) as Battle;
  kept.step = () => {
    battle.step();
    if (battle.tick - readTo >= HARVEST_TICKS) harvest();
  };
  kept.runTo = (target: number) => {
    while (battle.tick < target && !battle.over()) {
      battle.runTo(Math.min(target, battle.tick + HARVEST_TICKS));
      harvest();
    }
  };
  kept.apply = (event) => {
    battle.apply(event);
    harvest();
  };
  records.set(kept, {
    deathOf: (creepId) => {
      harvest();
      return deaths.get(creepId);
    },
  });
  return kept;
};

/** The departures a battle keeps ({@link keepDepartures}); null for one that keeps none (a test's stand-in). */
export const departuresOf = (battle: Battle): AttackerDepartures | null => records.get(battle) ?? null;
