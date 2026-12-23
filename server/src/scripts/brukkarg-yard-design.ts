/**
 * Designs Brukkarg War's four tribe yards, 901-904 (beta 12, brukkarg-play;
 * owner 12 Dec 2026: "rework the 4 guessed layouts so each feels like a
 * real Brukkarg fortress at its Town Hall level"), and writes them to
 * `game-data/tribes/events/brukkarg.ts`.
 *
 *   bun src/scripts/brukkarg-yard-design.ts            # writes the data file
 *   bun src/scripts/brukkarg-yard-design.ts --dry      # prints a summary only
 *
 * Every yard holds what its Town Hall allows (`buildingCosts.ts` quantity),
 * each building at the level its Town Hall reaches unless {@link YARDS} caps
 * it, laid out the way players build a fortress: the Town Hall in the
 * middle with the Champion Cage and the Monster Bunkers beside it, the
 * towers in a band around them, wall rings (one to three, by yard) and the
 * harvesters, silos and the rest outside. The bunkers hold Brukkarg monsters
 * and the cage a champion. Yards 903 and 904 have Root Towers, Brukkarg's
 * own; which yard's Teslas are Twin and Lasers Burning, and how strong its mist
 * is, stands in the combat rules (`BRUKKARG_YARD_POWERS`). Deterministic: the same specs give the same yard.
 */
import { writeFileSync } from "node:fs";

import { COSTS } from "../game-data/buildingCosts.js";
import { footprintOf } from "../game-data/buildingFootprints.js";
import { ROOT_TOWER_TYPE, capacity, championByType, championStat } from "../game-rules/combat/index.js";
import { MONSTER_PROPS } from "../game-rules/combat/combatStatsData.js";

/** One yard's design. */
export interface YardSpec {
  readonly baseid: string;
  readonly hall: number;
  /** The yard's `level` (its place in the run, 1-4). */
  readonly level: number;
  readonly resources: Readonly<Record<"r1" | "r2" | "r3" | "r4", number>>;
  /** Wall rings: Chebyshev half-sizes in yard units, inner first. */
  readonly rings: readonly number[];
  /** Walls from the outer ring to the inner one along the axes (four compartments). */
  readonly cross: boolean;
  /** The towers' band: Chebyshev distance from the middle. */
  readonly towerBand: readonly [number, number];
  /** Per-type level caps under the Town Hall's own (type → level). */
  readonly caps?: Readonly<Record<number, number>>;
  /** Per-type counts under the Town Hall's own (type → count). */
  readonly counts?: Readonly<Record<number, number>>;
  /**
   * Brukkarg's Root Towers (owner, 23 Dec 2026, beta 13): how many, at which
   * level. Placed last on ground left free in the towers' band, so nothing
   * else in the yard moves.
   */
  readonly rootTowers?: { readonly count: number; readonly level: number };
  /** The wall blocks' level. */
  readonly wallLevel: number;
  /** Each bunker's monsters, by share of its room: the first bunkers get the first mixes. */
  readonly bunkers: readonly Readonly<Record<string, number>>[];
  /** The academy the yard's monsters fight at (monster → level, rank). */
  readonly academy: Readonly<Record<string, readonly [level: number, rank: number]>>;
  /** The caged champion: type (1 Gorgo, 2 Drull, 3 Fomor), level, power level. */
  readonly champion: { readonly t: number; readonly l: number; readonly pl: number };
}

const BUILD_KINDS = new Set(["resource", "special", "tower", "cage"]);
/** Never in a tribe yard: the Observatory (an alliance building), the Town Hall (placed first). */
const LEFT_OUT = new Set([14, 150]);
const TOWER_TYPES = new Set([20, 21, 23, 25, 115, 118, 129, 132, 136]);
const CORE_TYPES = [114, 22, 119];
const SPURTZ_TYPE = 136;

/** The level a type reaches at Town Hall `hall`: every cost step whose Town Hall need is met. */
export const maxLevelAt = (type: number, hall: number): number => {
  const costs = COSTS[type]?.costs ?? [];
  let level = 0;
  for (const step of costs) {
    const needs = step[5].find((need) => need[0] === 14);
    if (needs && needs[2] > hall) break;
    level += 1;
  }
  return Math.max(1, level);
};

interface Placed {
  X: number;
  Y: number;
  t: number;
  l: number;
  id: number;
  m?: Record<string, number>;
}

/** A yard being laid out: what stands where, at 5-unit steps. */
class Plot {
  readonly placed: Placed[] = [];
  private readonly rects: { x0: number; y0: number; x1: number; y1: number; wall: boolean }[] = [];
  private nextId = 0;

  fits(x: number, y: number, w: number, h: number, gap: number): boolean {
    return !this.rects.some((r) => x < r.x1 + gap && x + w + gap > r.x0 && y < r.y1 + gap && y + h + gap > r.y0);
  }

  put(type: number, level: number, x: number, y: number, extra: Partial<Placed> = {}): Placed {
    const { w, h } = footprintOf(type);
    this.rects.push({ x0: x, y0: y, x1: x + w, y1: y + h, wall: type === 17 });
    const one: Placed = { X: x, Y: y, t: type, l: level, id: this.nextId++, ...extra };
    this.placed.push(one);
    return one;
  }

  /**
   * The free spot nearest (`tx`, `ty`) for a building of this type whose
   * middle keeps a Chebyshev distance in `band`, searched outwards on a
   * 10-unit grid; null when none.
   */
  near(type: number, tx: number, ty: number, band: readonly [number, number], gap = 10): [number, number] | null {
    const { w, h } = footprintOf(type);
    let best: [number, number] | null = null;
    let bestDistance = Infinity;
    for (let r = 0; r <= 900; r += 10) {
      if (best && r > Math.sqrt(bestDistance) + 10) break;
      for (let dx = -r; dx <= r; dx += 10) {
        for (const dy of Math.abs(dx) === r ? range(-r, r, 10) : [-r, r]) {
          const x = Math.round((tx + dx - w / 2) / 10) * 10;
          const y = Math.round((ty + dy - h / 2) / 10) * 10;
          const reach = Math.max(Math.abs(x + w / 2), Math.abs(y + h / 2));
          if (reach < band[0] || reach > band[1]) continue;
          if (!this.fits(x, y, w, h, gap)) continue;
          const distance = (x + w / 2 - tx) ** 2 + (y + h / 2 - ty) ** 2;
          if (distance < bestDistance) {
            best = [x, y];
            bestDistance = distance;
          }
        }
      }
    }
    return best;
  }
}

const range = (from: number, to: number, step: number): number[] => {
  const out: number[] = [];
  for (let at = from; at <= to; at += step) out.push(at);
  return out;
};

/** The wall cells of a square ring of Chebyshev half-size `half`, 20 units each, and the cross walls from `from` out. */
const ringCells = (half: number): [number, number][] => {
  const cells: [number, number][] = [];
  for (let at = -half; at < half; at += 20) {
    cells.push([at, -half], [half - 20, at], [half - 20 - (at + half), half - 20], [-half, half - 20 - (at + half)]);
  }
  return cells;
};

const crossCells = (from: number, to: number): [number, number][] => {
  const cells: [number, number][] = [];
  for (let at = from; at < to; at += 20) cells.push([-10, -at - 20], [-10, at], [at, -10], [-at - 20, -10]);
  return cells;
};

/** The buildings a yard holds at its Town Hall, as `[type, level]`, towers and core first. */
export const buildingsFor = (spec: YardSpec): [number, number][] => {
  const out: [number, number][] = [];
  for (const [key, cost] of Object.entries(COSTS)) {
    const type = Number(key);
    if (!BUILD_KINDS.has(cost.kind) || LEFT_OUT.has(type)) continue;
    const allowed = cost.quantity[spec.hall] ?? 0;
    const count = Math.min(allowed, spec.counts?.[type] ?? allowed);
    const level = Math.min(maxLevelAt(type, spec.hall), spec.caps?.[type] ?? Infinity);
    for (let n = 0; n < count; n += 1) out.push([type, level]);
  }
  // The Spurtz Cannon is not a building a yard buys; a Brukkarg fortress may still hold its own.
  for (let n = 0; n < (spec.counts?.[SPURTZ_TYPE] ?? 0); n += 1) out.push([SPURTZ_TYPE, spec.caps?.[SPURTZ_TYPE] ?? 1]);
  return out;
};

/** Fills a bunker of `level` with a mix (monster → share), by housing size. */
const garrison = (level: number, mix: Readonly<Record<string, number>>): Record<string, number> => {
  const room = capacity(22, level);
  const out: Record<string, number> = {};
  for (const [id, share] of Object.entries(mix)) {
    const size = MONSTER_PROPS[id]?.props.cStorage?.[0] ?? 10;
    const count = Math.floor((room * share) / size);
    if (count > 0) out[id] = count;
  }
  return out;
};

/** Lays one yard out. */
export const designYard = (spec: YardSpec) => {
  const plot = new Plot();
  const hall = plot.put(14, spec.hall, -65, -65);
  void hall;
  const all = buildingsFor(spec);
  const inner = spec.rings[0] ?? 200;
  const outer = spec.rings[spec.rings.length - 1] ?? 400;

  // The core: cage, bunkers and chamber around the Town Hall, inside the inner ring.
  const core = all.filter(([type]) => CORE_TYPES.includes(type));
  const coreBand: [number, number] = [0, inner - 30];
  let bunkerIndex = 0;
  core.forEach(([type, level], index) => {
    const angle = (index / core.length) * Math.PI * 2 + Math.PI / 4;
    const at = plot.near(type, Math.cos(angle) * 150, Math.sin(angle) * 150, coreBand, 10) ?? plot.near(type, 0, 0, [0, outer - 30], 10);
    if (!at) throw new Error(`no room for ${type} in the core of ${spec.baseid}`);
    const extra = type === 22 ? { m: garrison(level, spec.bunkers[bunkerIndex++ % spec.bunkers.length] ?? {}) } : {};
    plot.put(type, level, at[0], at[1], extra);
  });

  // The towers: spread evenly round a band, types interleaved.
  const towers = all.filter(([type]) => TOWER_TYPES.has(type));
  const byType = new Map<number, [number, number][]>();
  for (const tower of towers) byType.set(tower[0], [...(byType.get(tower[0]) ?? []), tower]);
  const interleaved: [number, number][] = [];
  while ([...byType.values()].some((list) => list.length > 0)) {
    for (const list of byType.values()) if (list.length > 0) interleaved.push(list.shift()!);
  }
  const [bandIn, bandOut] = spec.towerBand;
  interleaved.forEach(([type, level], index) => {
    const angle = (index / interleaved.length) * Math.PI * 2;
    const radius = index % 2 === 0 ? bandIn + 60 : bandOut - 50;
    const at = plot.near(type, Math.cos(angle) * radius, Math.sin(angle) * radius, [bandIn, bandOut], 10);
    if (!at) throw new Error(`no room for tower ${type} in ${spec.baseid}`);
    plot.put(type, level, at[0], at[1]);
  });

  // The walls: each ring, and the cross walls between the outer and inner ones.
  const wallsAllowed = Math.min(COSTS[17]!.quantity[spec.hall] ?? 0, spec.counts?.[17] ?? Infinity);
  let walls = 0;
  const cells = [...spec.rings.flatMap(ringCells), ...(spec.cross ? crossCells(inner, outer - 20) : [])];
  for (const [x, y] of cells) {
    if (walls >= wallsAllowed) break;
    if (!plot.fits(x, y, 20, 20, 0)) continue;
    plot.put(17, spec.wallLevel, x, y);
    walls += 1;
  }

  // Everything else outside the outer ring, round the yard, harvesters by type in their own arcs.
  const rest = all.filter(([type]) => !TOWER_TYPES.has(type) && !CORE_TYPES.includes(type));
  rest.sort((a, b) => a[0] - b[0]);
  rest.forEach(([type, level], index) => {
    const angle = (index / rest.length) * Math.PI * 2 + 0.3;
    const radius = outer + 140;
    const at = plot.near(type, Math.cos(angle) * radius, Math.sin(angle) * radius, [outer + 30, 900], 10);
    if (!at) throw new Error(`no room for ${type} in ${spec.baseid}`);
    plot.put(type, level, at[0], at[1]);
  });

  // The Root Towers: evenly round the middle of the towers' band, off the axes.
  const roots = spec.rootTowers;
  for (let index = 0; roots && index < roots.count; index += 1) {
    const angle = (index / roots.count) * Math.PI * 2 + Math.PI / 4;
    const radius = (bandIn + bandOut) / 2;
    const at = plot.near(ROOT_TOWER_TYPE, Math.cos(angle) * radius, Math.sin(angle) * radius, spec.towerBand, 0);
    if (!at) throw new Error(`no room for a Root Tower in ${spec.baseid}`);
    plot.put(ROOT_TOWER_TYPE, roots.level, at[0], at[1]);
  }

  const champ = championByType(spec.champion.t)!;
  const champion = [
    { t: spec.champion.t, l: spec.champion.l, pl: spec.champion.pl, fb: 0, hp: championStat(champ, "health", spec.champion.l), status: 0 },
  ];
  const academy = Object.fromEntries(
    Object.entries(spec.academy).map(([id, [level, rank]]) => [id, rank > 0 ? { level, powerup: rank } : { level }])
  );
  const buildingdata = Object.fromEntries(plot.placed.map((one) => [String(one.id), one]));
  return { buildingdata, champion, academy, walls };
};

/**
 * The four Brukkarg fortresses. Town Halls 6, 7, 8 and 10 as upstream's
 * rebuild had them; levels and bunkers tuned with `scripts/yard-attack-sim.ts`.
 */
export const YARDS: readonly YardSpec[] = [
  {
    baseid: "901",
    hall: 6,
    level: 1,
    resources: { r1: 4_000_000, r2: 4_000_000, r3: 3_000_000, r4: 2_000_000 },
    rings: [400],
    cross: false,
    towerBand: [150, 380],
    caps: { 20: 3, 21: 3, 23: 1, 25: 1, 115: 1, 118: 1, 129: 1, 132: 1, 22: 1 },
    counts: { 20: 4, 21: 4, 23: 2, 25: 2, 115: 1, 118: 1, 129: 2, 132: 1 },
    wallLevel: 1,
    bunkers: [{ C7: 1 }, { C4: 1 }],
    academy: { C4: [3, 0], C7: [3, 0] },
    // Not a Gorgo: his 40,000 health at level 1 held 901 against a TH6 army in playtest.
    champion: { t: 2, l: 1, pl: 0 },
  },
  {
    baseid: "902",
    hall: 7,
    level: 2,
    resources: { r1: 6_000_000, r2: 6_000_000, r3: 5_000_000, r4: 4_000_000 },
    rings: [230, 470],
    cross: false,
    towerBand: [250, 450],
    caps: { 20: 4, 21: 4, 23: 2, 25: 2, 115: 2, 118: 1, 129: 2, 132: 2, 22: 2 },
    counts: { 20: 5, 21: 5, 23: 2, 25: 2, 115: 2, 118: 2, 129: 3, 132: 2 },
    wallLevel: 2,
    bunkers: [{ C4: 1 }, { C7: 0.5, C5: 0.5 }, { C4: 1 }],
    academy: { C4: [4, 1], C5: [3, 0], C7: [4, 0] },
    champion: { t: 3, l: 1, pl: 0 },
  },
  {
    baseid: "903",
    hall: 8,
    level: 3,
    resources: { r1: 8_000_000, r2: 8_000_000, r3: 7_000_000, r4: 6_000_000 },
    rings: [240, 490],
    cross: true,
    towerBand: [260, 470],
    caps: { 20: 4, 21: 4, 23: 2, 25: 2, 115: 2, 118: 1, 129: 2, 132: 2, 22: 2, [SPURTZ_TYPE]: 1 },
    counts: { 20: 4, 21: 4, 129: 2, [SPURTZ_TYPE]: 1 },
    rootTowers: { count: 2, level: 2 },
    wallLevel: 2,
    bunkers: [{ C5: 1 }, { C12: 0.5, C4: 0.5 }, { C5: 1 }, { C9: 1 }],
    academy: { C4: [5, 1], C5: [5, 2], C9: [4, 1], C12: [3, 1] },
    champion: { t: 3, l: 2, pl: 0 },
  },
  {
    baseid: "904",
    hall: 10,
    level: 4,
    resources: { r1: 12_000_000, r2: 12_000_000, r3: 10_000_000, r4: 8_000_000 },
    rings: [230, 560],
    cross: true,
    towerBand: [250, 540],
    caps: { 20: 5, 21: 5, 23: 3, 25: 3, 115: 3, 118: 1, 129: 2, 132: 2, 22: 2, [SPURTZ_TYPE]: 1 },
    counts: { 20: 6, 21: 6, 115: 2, 118: 2, 129: 4, 132: 2, [SPURTZ_TYPE]: 1 },
    rootTowers: { count: 3, level: 3 },
    wallLevel: 3,
    bunkers: [{ C12: 1 }, { C5: 0.5, C14: 0.5 }, { C12: 1 }, { C9: 0.5, C4: 0.5 }],
    academy: { C4: [6, 2], C5: [6, 2], C9: [5, 2], C12: [6, 3], C14: [4, 1] },
    champion: { t: 3, l: 2, pl: 1 },
  },
];

const HEADER = `/*
 * Brukkarg War's four tribe yards, 901-904, designed by
 * \`src/scripts/brukkarg-yard-design.ts\` (beta 12, brukkarg-play; owner 12 Dec
 * 2026: real Brukkarg fortresses at their Town Hall level, defending monsters,
 * champions in the cages). GENERATED: change the specs in that script and run
 * it again rather than editing this file. Beta 10's yards were upstream
 * Refitted's rebuild (main 4a900300c, PR #306); 905 is the player's own yard.
 */
import type { SaveData } from "../../../types/EntityData.js";
import { baseDefaults } from "./eventBaseDefaults.js";

export const brukkargCopyBase: SaveData = {
  ...baseDefaults,
  baseid: "905",
  wmid: 905,
  level: 0,
  buildingdata: {},
};
`;

if (import.meta.main) {
  const dry = process.argv.includes("--dry");
  const yards = YARDS.map((spec) => ({ spec, ...designYard(spec) }));
  for (const { spec, buildingdata, walls } of yards) {
    console.log(`${spec.baseid} TH${spec.hall}: ${Object.keys(buildingdata).length} buildings, ${walls} wall blocks`);
  }
  if (!dry) {
    const body = yards
      .map(({ spec, buildingdata, champion, academy }) => {
        const res = spec.resources;
        const lines = Object.entries(buildingdata).map(([id, one]) => `      "${id}": ${JSON.stringify(one)},`);
        return `  {
    ...baseDefaults,
    baseid: "${spec.baseid}",
    wmid: ${spec.baseid},
    level: ${spec.level},
    resources: ${JSON.stringify({ ...res, r1max: res.r1, r2max: res.r2, r3max: res.r3, r4max: res.r4 })},
    champion: ${JSON.stringify(champion)},
    academy: ${JSON.stringify(academy)},
    buildingdata: {
${lines.join("\n")}
    },
  },`;
      })
      .join("\n");
    const file = `${HEADER}
/**
 * The Brukkarg War bases, in the order the player attacks them.
 *
 * The client treats any wild monster base whose \`wmid\` is at or above the first event base
 * id as a Brukkarg base (TRIBES.TribeForBaseID), so these ids sit above every
 * other wild monster id. They stay below 1000, where player base ids begin.
 */
export const brukkargBases: SaveData[] = [
${body}
];
`;
    writeFileSync(new URL("../game-data/tribes/events/brukkarg.ts", import.meta.url), file);
    console.log("wrote game-data/tribes/events/brukkarg.ts");
  }
}
