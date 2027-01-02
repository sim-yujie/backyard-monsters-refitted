import type { BuildingDataMap } from "../../types/BuildingData.js";
import { isTower, isTrap } from "../../game-rules/combat/index.js";
import { outpostPoints } from "../maproom/v2/outpostPoints.js";
import { kitYard, type BotTarget } from "./botTargets.js";
import { practiceHome } from "./layout.js";
import type { PracticeYard } from "./practiceTypes.js";
import { DOMINION_HOME_SEED, inspectYard, type Site, type World } from "./world.js";

/**
 * What a player learns about a rival's yard by looking inside before an
 * attack. It reads only the scouting view, which hides traps, bunkers and
 * exact levels and says nothing about the owner's stock.
 */
export interface Scouted {
  readonly yard: PracticeYard;
  /** The yard in the book it looks most like. */
  readonly target: BotTarget;
  /** How alike the two are, from 0 to 1. */
  readonly likeness: number;
  /** The points the outpost seems to be worth to its owner. */
  readonly points: number;
}

const BLOCK = 17;
const spot = ({ t, X, Y, x, y }: BuildingDataMap[string]): string => [t, Number(X ?? x), Number(Y ?? y)].join(":");

/** The buildings that decide a battle. Walls and traps move all the time. */
const mainParts = (yard: BuildingDataMap): BuildingDataMap[string][] =>
  Object.values(yard).filter(({ t }) => t !== BLOCK && !isTrap(Number(t)));

const models = new Map<BotTarget, { spots: ReadonlySet<string>; towers: number }>();
const modelOf = (target: BotTarget) => {
  let model = models.get(target);
  if (!model) {
    const parts = mainParts(target === "main" ? practiceHome(DOMINION_HOME_SEED) : kitYard(Number(target.split(":")[1])));
    models.set(target, model = { spots: new Set(parts.map(spot)), towers: parts.filter(({ t }) => isTower(Number(t))).length });
  }
  return model;
};

/** Half for the same buildings in the same places, half for about as many towers. */
const likenessTo = (target: BotTarget, parts: readonly BuildingDataMap[string][]): number => {
  const { spots, towers } = modelOf(target);
  const same = parts.filter((building) => spots.has(spot(building))).length;
  const here = parts.filter(({ t }) => isTower(Number(t))).length;
  return 0.5 * (same / Math.max(1, spots.size, parts.length)) + 0.5 * (Math.min(towers, here) + 1) / (Math.max(towers, here) + 1);
};

export const scout = (w: World, slot: number, site: Site): Scouted => {
  const yard = inspectYard(w, site, slot);
  const parts = mainParts(yard.buildingdata);
  const candidates: BotTarget[] = site.kind === "main" ? ["main"] : ["kit:0", "kit:1", "kit:2", "kit:3"];
  const [best] = candidates.map((target) => ({ target, likeness: likenessTo(target, parts) })).sort((a, b) => b.likeness - a.likeness);
  return { yard, ...best!, points: site.kind === "main" ? 0 : outpostPoints(yard.buildingdata) };
};
