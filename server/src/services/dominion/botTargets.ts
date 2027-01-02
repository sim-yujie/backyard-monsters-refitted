import { kitBuildings, starterKit } from "../yard/starterKit.js";
import type { BuildingDataMap } from "../../types/BuildingData.js";
import { MR2_CAMP_WMIDS } from "../base/autoAttack/attackPlan.js";
import type { DominionBattleDefender } from "./battle.js";
import { practiceCamp, practiceCampSave } from "./layout.js";

/**
 * The yards the bots' attacks are practised on. Camps are the same in every
 * world, by tribe and level. Most outposts are one of the three Starter Kits,
 * and "kit:0" is one with only its core. Bots never attack a main yard.
 */
export type BotTarget = `camp:${number}:${number}` | `kit:${number}`;

export const campTarget = (wmid: number, level: number): BotTarget => `camp:${wmid}:${level}`;
/** Yards nobody has saved attacks for. Attacks on camps are tried on them instead. */
export const KIT_TARGETS: readonly BotTarget[] = ["kit:0", "kit:1", "kit:2", "kit:3"];

const CORE = { "1": { t: 112, id: 1, X: -65, Y: -65, x: -65, y: -65, l: 1 } } satisfies BuildingDataMap;

export const kitYard = (kit: number): BuildingDataMap =>
  kit ? kitBuildings(starterKit(kit)!, "shiny", structuredClone(CORE)).buildingdata : structuredClone(CORE);

/** Far more than one battle can take, so the yard's stock never limits what an attack is worth. */
const PLENTY = { r1: 1e8, r2: 1e8, r3: 1e8, r4: 1e8 };

/** The yard to practise on, without its ground. Null for a name that is no yard here. */
export const practiceTarget = (target: BotTarget): Omit<DominionBattleDefender, "height" | "land" | "champion"> & { kind: "outpost" | "wild" } | null => {
  const [kind, first, second] = target.split(":");
  if (kind === "kit") {
    const kit = Number(first);
    return kit === 0 || starterKit(kit) ? { kind: "outpost", buildingdata: kitYard(kit), buildinghealthdata: {}, resources: PLENTY } : null;
  }
  const wmid = Number(first);
  const level = Number(second);
  if (kind !== "camp" || !MR2_CAMP_WMIDS.has(wmid) || !Number.isSafeInteger(level)) return null;
  const seed = (wmid - 1) / 10 + 1;
  const { academy, resources } = practiceCampSave(seed, level);
  return { kind: "wild", buildingdata: practiceCamp(seed, level), buildinghealthdata: {}, academy, resources: resources as typeof PLENTY };
};
