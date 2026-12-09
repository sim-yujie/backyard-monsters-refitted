import type { BuildingClass, EngineBuilding, EngineYard } from "./yard.js";

export const UNTARGETED_CLASSES: ReadonlySet<BuildingClass> = new Set<BuildingClass>([
  "mushroom", "wall", "trap", "enemy", "decoration", "cage",
]);

export interface EndFacts {
  readonly totalHealth: number;
  readonly totalMaxHealth: number;
  readonly standingBuildings: number;
  readonly attackers: number;
}

/** Session policy only; the engine's countdown/retreat `over()` stays independent. */
export const sessionEnd = (
  facts: EndFacts, over: boolean, acted: boolean, nothingToSend: boolean,
  raid = false, playbackEnded = false,
): "destroyed" | "exhausted" | "expired" | undefined => {
  if (!acted) return over ? "expired" : undefined;
  if (raid) return over || playbackEnded ? "expired" : undefined;
  const damage = facts.totalMaxHealth <= 0
    ? 0 : 100 - (100 / facts.totalMaxHealth) * facts.totalHealth;
  if (damage >= 100 || facts.standingBuildings === 0) return "destroyed";
  if (facts.attackers === 0 && nothingToSend) return "exhausted";
  return over || playbackEnded ? "expired" : undefined;
};

/** Project exactly what healthMap() followed by healthOf()/isSpent() observes. */
export const createEndFacts = (yard: EngineYard) => {
  const facts = { totalHealth: 0, totalMaxHealth: 0, standingBuildings: 0, attackers: 0 };
  const rows = new Map<EngineBuilding, { hp: number; max: number; standing: number }>();
  const project = (b: EngineBuilding, row: { hp: number; max: number; standing: number }) => {
    const ceiling = b.reportedMaxHp ?? b.maxHp;
    const hp = b.fired ? 0 : b.hp < b.maxHp ? Math.max(0, Math.trunc(b.hp)) : ceiling;
    const trap = b.type === 24 || b.type === 117 || b.type === 166;
    const spent = (trap || b.type === 53) && hp === 0;
    const wall = b.type === 17 || b.type === 18 || b.type === 165;
    const counts = b.type !== 7 && !wall && ceiling > 0 && !spent;
    row.hp = counts ? hp : 0;
    row.max = counts ? ceiling : 0;
    row.standing = !UNTARGETED_CLASSES.has(b.kind) && hp > 0 ? 1 : 0;
  };
  let bound = 0;
  for (const b of yard.buildings) {
    const row = { hp: 0, max: 0, standing: 0 };
    project(b, row);
    rows.set(b, row);
    bound += Math.max(b.maxHp, b.reportedMaxHp ?? b.maxHp);
  }
  // All projected damaged HP is integral. Use incremental sums only when
  // every ceiling and their upper bound are safe integers. Unusual synthetic
  // yards retain the original ordered IEEE sums on mutation, never on query.
  const integral = Number.isSafeInteger(bound) && yard.buildings.every(b =>
    Number.isSafeInteger(b.maxHp) && Number.isSafeInteger(b.reportedMaxHp ?? b.maxHp));
  const sum = () => {
    facts.totalHealth = facts.totalMaxHealth = facts.standingBuildings = 0;
    for (const b of yard.buildings) {
      const row = rows.get(b)!;
      facts.totalHealth += row.hp;
      facts.totalMaxHealth += row.max;
      facts.standingBuildings += row.standing;
    }
  };
  sum();
  return {
    facts,
    changed(b: EngineBuilding) {
      const row = rows.get(b)!;
      facts.totalHealth -= row.hp;
      facts.totalMaxHealth -= row.max;
      facts.standingBuildings -= row.standing;
      project(b, row);
      facts.totalHealth += row.hp;
      facts.totalMaxHealth += row.max;
      facts.standingBuildings += row.standing;
      if (!integral) sum();
    },
  };
};
