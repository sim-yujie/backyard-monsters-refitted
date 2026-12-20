import { describe, expect, it } from "vitest";
import type { BaseLoadResponse, BuildingDataMap } from "@/api/types";
import { AttackSession } from "@/game/attack/AttackSession";
import { baiterTarget, emptyArmy, withChampion, type TestChampion } from "./baiterSession";

/**
 * A player's own Krampus (G7) in a Baiter test fight (owner, 20 Dec 2026,
 * patch 12.4: "Show him now, with his crystal unlocks capped by level like
 * the others"). The fight rules gate his abilities by his power level, his
 * crystal count (`champions.ts` `krampusAbilities`), so the Baiter's pick
 * must reach the engine whole: at level 4 with 2 unlocks he fights with
 * Frostbite (a tower freeze) and Ice Shards (his shots at a flyer), and
 * without Blizzard Stomp.
 */

/** A Champion Cage with a caged Fomor (a flyer) to shoot at, a Town Hall and a Cannon Tower to freeze. */
const BUILDINGS: BuildingDataMap = {
  "1": { id: 1, t: 114, l: 1, X: 0, Y: 0 },
  "2": { id: 2, t: 14, l: 10, X: 400, Y: 400 },
  "3": { id: 3, t: 20, l: 10, X: 200, Y: 100 },
};

const yardSave = (): BaseLoadResponse =>
  ({
    error: 0,
    baseid: "3510",
    currenttime: 1_700_000_000,
    buildingdata: structuredClone(BUILDINGS),
    buildinghealthdata: {},
    resources: { r1: 1000, r2: 0, r3: 0, r4: 0 },
    academy: {},
    champion: [{ t: 3, l: 6, pl: 1, hp: 200_000, fb: 0, ft: 0, fd: 0, status: 0, s: "defensive" }],
  }) as unknown as BaseLoadResponse;

interface Seen {
  /** The cannon froze (Frostbite). */
  readonly froze: boolean;
  /** His hits on a flyer (Ice Shards: he reaches a flyer only with them). */
  readonly flyerHits: number;
  /** His stomps (Blizzard Stomp). */
  readonly stomps: number;
}

/** A Baiter test of the own yard with only `pick` in the army, played for `seconds`. */
const baiterFight = (pick: TestChampion, seconds: number, seed = 3): Seen => {
  const save = yardSave();
  const army = withChampion(emptyArmy(save), pick);
  const champion = army.champions[0]!;
  const session = new AttackSession({
    target: baiterTarget({ save, army, baiterLevel: 3 }),
    seed,
    clockFromFirstDrop: true,
  });
  session.appendFling({ x: 250, y: 250, monsters: {}, champion: { t: champion.t, l: champion.l } });
  let froze = false;
  let flyerHits = 0;
  let stomps = 0;
  const flyers = new Set<number>();
  let krampus = -1;
  for (let frame = 0; frame < seconds * 4 && !session.ended; frame += 1) {
    const battle = session.battle()!;
    const before = battle.tick;
    session.advance(0.25);
    for (const creep of battle.creeps()) {
      if (creep.flying) flyers.add(creep.id);
      if (creep.monsterId === "G7" && !creep.friendly) krampus = creep.id; // the attacker: `friendly` is the yard's side
    }
    if (battle.frozenTowers().includes(3)) froze = true;
    for (const event of battle.recentEvents(before)) {
      if (event.kind === "quake") stomps += 1;
      if (event.kind === "hit" && event.creepId === krampus && flyers.has(event.creepTargetId)) flyerHits += 1;
    }
  }
  return { froze, flyerHits, stomps };
};

describe("a player's own Krampus in a Baiter test fight (patch 12.4)", { timeout: 60_000 }, () => {
  it("reaches the fight with the unlocks his level allows: level 4 keeps 2 of 3", () => {
    const save = yardSave();
    expect(withChampion(emptyArmy(save), { t: 7, l: 4, pl: 3, s: "offensive" }).champions).toEqual([
      { t: 7, l: 4, pl: 2, s: "offensive" },
    ]);
  });

  it("fights at level 4 with 2 unlocks with Frostbite and Ice Shards, and no Blizzard Stomp", () => {
    const seen = [1, 2, 3, 4].map((seed) => baiterFight({ t: 7, l: 4, pl: 2, s: "offensive" }, 40, seed));
    expect(seen.some((one) => one.froze)).toBe(true);
    expect(seen.some((one) => one.flyerHits > 0)).toBe(true);
    expect(seen.every((one) => one.stomps === 0)).toBe(true);
  });

  it("has none of them with no unlock, no shards with one, and stomps only with all three (level 5)", () => {
    const none = [1, 2, 3, 4].map((seed) => baiterFight({ t: 7, l: 4, pl: 0, s: "offensive" }, 40, seed));
    expect(none.some((one) => one.froze || one.flyerHits > 0 || one.stomps > 0)).toBe(false);
    const one = [1, 2, 3, 4].map((seed) => baiterFight({ t: 7, l: 3, pl: 1, s: "offensive" }, 40, seed));
    expect(one.some((fight) => fight.froze)).toBe(true);
    expect(one.every((fight) => fight.flyerHits === 0 && fight.stomps === 0)).toBe(true);
    const all = baiterFight({ t: 7, l: 5, pl: 3, s: "offensive" }, 40);
    expect(all.stomps).toBeGreaterThan(0);
  });
});
