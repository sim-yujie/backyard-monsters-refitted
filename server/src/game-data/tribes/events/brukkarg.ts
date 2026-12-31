/*
 * Brukkarg War's yards. 901-904 stand as Refitted laid them out (owner, 24 Dec
 * 2026, beta 13; `brukkargLayouts.ts`), with this game's own loot, bunker
 * monsters, caged champions and Strangler Vines ({@link FORTRESSES}); beta 12's
 * drawn-by-script fortresses are gone. 905 is the player's own yard, 916-918
 * other players'.
 */
import type { SaveData } from "../../../types/EntityData.js";
import { capacity, championByType, championStat, ROOT_TOWER_TYPE } from "../../../game-rules/combat/index.js";
import { MONSTER_PROPS } from "../../../game-rules/combat/combatStatsData.js";
import { COSTS } from "../../buildingCosts.js";
import { BRUKKARG_LAYOUTS } from "./brukkargLayouts.js";
import { baseDefaults } from "./eventBaseDefaults.js";

export const brukkargCopyBase: SaveData = {
  ...baseDefaults,
  baseid: "905",
  wmid: 905,
  level: 0,
  buildingdata: {},
};

/**
 * The three bonus yards (owner, 24 Dec 2026, beta 13), empty until a player
 * first attacks one: each is then filled with a copy of another player's yard
 * (`services/events/yards/bonusYardCopy.ts`). Not generated.
 */
export const brukkargBonusBases: SaveData[] = [916, 917, 918].map((id) => ({
  ...baseDefaults,
  baseid: String(id),
  wmid: id,
  level: 0,
  buildingdata: {},
}));

/** One of the four fortresses: its layout's own yard id, and what the layout does not say. */
export interface Fortress {
  readonly baseid: string;
  /** Its place in the run, 1-4. */
  readonly level: number;
  readonly resources: Readonly<Record<"r1" | "r2" | "r3" | "r4", number>>;
  /**
   * The highest level a type fights at (type → level), under the layout's own;
   * a yard with none keeps every level, and its Fortify, as Refitted has them.
   */
  readonly caps?: Readonly<Record<number, number>>;
  /** Each bunker's monsters, by share of its room: the first bunkers get the first mixes. */
  readonly bunkers: readonly Readonly<Record<string, number>>[];
  /** What the yard's monsters fight at (monster → level, rank). */
  readonly academy: Readonly<Record<string, readonly [level: number, rank: number]>>;
  /** The caged champion: type (1 Gorgo, 2 Drull, 3 Fomor), level, power level. */
  readonly champion: { readonly t: number; readonly l: number; readonly pl: number };
  /** A Champion Cage where the layout has none: without one its champion never comes out. */
  readonly cage?: readonly [x: number, y: number];
  /** Its Strangler Vines: their level, and ground the layout leaves free. */
  /**
   * Its Booby Traps, few (owner, 31 Dec 2026: "just to teach players the
   * mechanics"), on ground the layout leaves free where simulated attacks from
   * every side walked, near towers that shoot whoever is held.
   */
  readonly traps: readonly (readonly [x: number, y: number])[];
  readonly vines?: { readonly level: number; readonly at: readonly (readonly [x: number, y: number])[] };
}

/** Beta 12's numbers, tuned on real armies (`scripts/yard-attack-sim.ts`), on Refitted's layouts. */
export const FORTRESSES: readonly Fortress[] = [
  {
    baseid: "901",
    level: 1,
    resources: { r1: 4_000_000, r2: 4_000_000, r3: 3_000_000, r4: 2_000_000 },
    caps: { 17: 1, 20: 3, 21: 3, 22: 1, 23: 1, 25: 1, 115: 1, 118: 1, 129: 1, 132: 1 },
    bunkers: [{ C7: 1 }, { C4: 1 }],
    academy: { C4: [3, 0], C7: [3, 0] },
    // Not a Gorgo: his 40,000 health at level 1 held 901 against a TH6 army in playtest.
    champion: { t: 2, l: 1, pl: 0 },
    traps: [[-590, -50], [-230, -520], [240, -300], [290, 190], [-270, 220], [560, 40], [-380, 140], [40, 430]],
  },
  {
    baseid: "902",
    level: 2,
    resources: { r1: 6_000_000, r2: 6_000_000, r3: 5_000_000, r4: 4_000_000 },
    caps: { 17: 2, 20: 4, 21: 4, 22: 2, 23: 2, 25: 2, 115: 2, 118: 1, 129: 2, 132: 2 },
    bunkers: [{ C4: 1 }, { C7: 0.5, C5: 0.5 }, { C4: 1 }],
    academy: { C4: [4, 1], C5: [3, 0], C7: [4, 0] },
    champion: { t: 3, l: 1, pl: 0 },
    traps: [[-80, -510], [400, 230], [-170, -510], [220, 340], [-270, -470], [10, -470], [480, 150], [-370, -260]],
  },
  {
    baseid: "903",
    level: 3,
    resources: { r1: 8_000_000, r2: 8_000_000, r3: 7_000_000, r4: 6_000_000 },
    caps: { 17: 2, 20: 4, 21: 4, 22: 2, 23: 2, 25: 2, 115: 2, 118: 1, 129: 2, 132: 2, 136: 1 },
    bunkers: [{ C5: 1 }, { C12: 0.5, C4: 0.5 }, { C9: 1 }],
    academy: { C4: [5, 1], C5: [5, 2], C9: [4, 1], C12: [3, 1] },
    champion: { t: 3, l: 2, pl: 0 },
    traps: [[190, 390], [320, 120], [-10, -310], [-180, 130], [-320, -260], [380, 260], [270, 450], [60, -190]],
    cage: [-85, 455],
    vines: { level: 2, at: [[-295, 215], [215, 215]] },
  },
  {
    baseid: "904",
    level: 4,
    resources: { r1: 12_000_000, r2: 12_000_000, r3: 10_000_000, r4: 8_000_000 },
    caps: { 17: 3, 20: 5, 21: 5, 22: 2, 23: 3, 25: 3, 115: 3, 118: 1, 129: 2, 132: 2, 136: 1 },
    bunkers: [{ C12: 1 }, { C5: 0.5, C14: 0.5 }, { C12: 1 }, { C9: 0.5, C4: 0.5 }],
    academy: { C4: [6, 2], C5: [6, 2], C9: [5, 2], C12: [6, 3], C14: [4, 1] },
    champion: { t: 3, l: 2, pl: 1 },
    traps: [[-560, 50], [460, -50], [-40, 520], [-360, -590], [330, -340], [40, -560], [330, 350], [270, -280], [-350, 90], [280, -500]],
    vines: { level: 3, at: [[250, 140], [-335, 140], [-225, -400]] },
  },
];

const BUNKER = 22;
const CAGE = 114;
const BOOBY_TRAP = 24;

/** Fills a bunker of `level` with a mix (monster → share), by housing size. */
const garrison = (level: number, mix: Readonly<Record<string, number>>): Record<string, number> =>
  Object.fromEntries(
    Object.entries(mix)
      .map(([id, share]) => [id, Math.floor((capacity(BUNKER, level) * share) / (MONSTER_PROPS[id]?.props.cStorage?.[0] ?? 10))] as const)
      .filter(([, count]) => count > 0)
  );

/** The yard a player attacks: the layout, manned. */
export const manned = (fortress: Fortress): SaveData => {
  const { baseid, caps, resources: loot, champion: caged, vines, traps } = fortress;
  let bunker = 0;
  const buildings = BRUKKARG_LAYOUTS[baseid]!.map(([t, own, X, Y, fort], id) => {
    // Refitted's Monster Housing goes past this game's last level.
    const l = Math.min(own, caps?.[t] ?? own, Math.max(1, COSTS[t]?.costs.length ?? own));
    return {
      X, Y, t, l, id,
      ...(fort && !caps ? { fort } : {}),
      ...(t === BUNKER ? { m: garrison(l, fortress.bunkers[bunker++ % fortress.bunkers.length]!) } : {}),
    };
  });
  const added = [
    ...(fortress.cage ? [{ at: fortress.cage, t: CAGE, l: 1 }] : []),
    ...(vines?.at ?? []).map((at) => ({ at, t: ROOT_TOWER_TYPE, l: vines!.level })),
    // Last, so no other building's id moves.
    ...traps.map((at) => ({ at, t: BOOBY_TRAP, l: 1 })),
  ].map(({ at: [X, Y], t, l }, index) => ({ X, Y, t, l, id: buildings.length + index }));
  const stats = championByType(caged.t)!;
  return {
    ...baseDefaults,
    baseid,
    wmid: Number(baseid),
    level: fortress.level,
    resources: { ...loot, r1max: loot.r1, r2max: loot.r2, r3max: loot.r3, r4max: loot.r4 },
    champion: [{ ...caged, fb: 0, hp: championStat(stats, "health", caged.l), status: 0 }],
    academy: Object.fromEntries(
      Object.entries(fortress.academy).map(([id, [level, rank]]) => [id, rank > 0 ? { level, powerup: rank } : { level }])
    ),
    buildingdata: Object.fromEntries([...buildings, ...added].map((one) => [String(one.id), one])),
  } as unknown as SaveData;
};

/**
 * The Brukkarg War bases, in the order the player attacks them. Their ids sit
 * above every other wild monster id and below 1000, where player base ids begin.
 */
export const brukkargBases: SaveData[] = FORTRESSES.map(manned);
