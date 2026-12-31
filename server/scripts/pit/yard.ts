import { footprintOf } from "../../src/game-data/buildingFootprints.js";
import { INFERNO_COSTS } from "../../src/game-data/buildingCosts.js";
import { housingSpace } from "../../src/game-data/monsterCatalogue.js";
import { closeWallGaps } from "../../src/services/inferno/wallGaps.js";
import { yardSize } from "../../src/services/yardplanner/layoutGeometry.js";
import { hallFor, LAST_FLOOR, roomOf, rowFor, shareOf, type Mix } from "./table.js";

/**
 * A pit floor (Moloch's Pit, the Inferno gauntlet) as the yard makers write
 * it, and the rules every one must keep. No building-count limits (owner, 29
 * Dec 2026): Moloch may stand more towers, walls and traps than a player.
 */

export type PitBuilding = readonly [type: number, level: number, x: number, y: number];

export interface PitYard {
  readonly floor: number;
  /** The Under Hall level, which caps every other building's level. */
  readonly hall: number;
  /** The floor's one clear idea, in a few plain words. */
  readonly idea: string;
  /** What the attacker has to do differently because of it. */
  readonly answer: string;
  readonly seed: number;
  /** The monsters the Compounds send out, id to count. */
  readonly monsters: Readonly<Record<string, number>>;
  /** Those monsters' levels. */
  readonly academy: Readonly<Record<string, number>>;
  readonly buildings: readonly PitBuilding[];
}

export const HALL = 14;
export const WALL = 17;
export const TRAP = 24;
export const COMPOUND = 128;
/** The four resource buildings. */
export const HARVESTERS: readonly number[] = [1, 2, 3, 4];
/** Sharpshooter, Quake, Blast and Magma Tower. */
export const TOWERS: readonly number[] = [21, 129, 130, 132];
export const NAMES: Readonly<Record<number, string>> = {
  1: "Bone Cruncher", 2: "Coal Extractor", 3: "Sulfur Swirler", 4: "Magma Pump", 6: "Resource Pod", 8: "Strongbox",
  9: "Monster Juicer", 10: "Yard Planner", 12: "General Store", 13: "Incubator", 14: "Under Hall", 16: "Incubator Control Centre", 17: "Block",
  21: "Sharpshooter", 24: "Booby Trap", 26: "Infernal Academy", 116: "Infernal Lab", 128: "Compound", 129: "Quake Tower",
  130: "Blast Tower", 132: "Magma Tower",
};
/** The plot the pit's yards stand on: every Inferno "More Yardage" step (`ENL` 5), 1620 x 1300. */
export const PLOT_STEPS = 5;

/** What keeps a floor light enough for a phone: today's fullest player yard has 318 buildings. */
export const MOST = { buildings: 420, walls: 320, towers: 32, traps: 60, compounds: 3 } as const;

const boxOf = ([t, , x, y]: PitBuilding) => {
  const { w, h } = footprintOf(t, "inferno");
  return { x0: x, y0: y, x1: x + w, y1: y + h };
};

/** The highest level of `type` an Under Hall at `hall` allows; 0 when it does not allow the building at all. */
export const levelCap = (type: number, hall: number): number => {
  let cap = 0;
  for (const step of INFERNO_COSTS[type]?.costs ?? []) {
    const needs = step[5].filter(([t]) => t === HALL).reduce((most, [, , level]) => Math.max(most, level), 0);
    if (needs > hall) break;
    cap++;
  }
  return cap;
};

/** How many of `type` an Under Hall at `hall` lets a player build. */
export const countAt = (type: number, hall: number): number => (levelCap(type, hall) ? (INFERNO_COSTS[type]?.quantity[hall] ?? 0) : 0);

/** What every yard has at least one of, once its Under Hall allows it (owner, 29 Dec 2026: "a full town"). Never a Map Room. */
export const TOWN: readonly number[] = [1, 2, 3, 4, 6, 8, 9, 10, 12, 13, 16, 26, 116];

/** Where a floor's towers and resource buildings are not the healthy mix its row asks for. */
const unhealthy = (yard: PitYard, types: readonly number[], mix: Mix): string[] => {
  const out: string[] = [];
  const count = (type: number) => yard.buildings.filter(([t]) => t === type).length;
  const towers = TOWERS.reduce((sum, type) => sum + count(type), 0);
  const fields = HARVESTERS.map(count);
  const resources = fields.reduce((sum, n) => sum + n, 0);
  if (towers > mix.towers) out.push(`${towers} towers, the table says at most ${mix.towers}`);
  if (towers >= resources) out.push(`${towers} towers and ${resources} resource buildings: there must be fewer towers`);
  if (resources !== mix.resources) out.push(`${resources} resource buildings, the table says ${mix.resources}`);
  if (Math.max(...fields) - Math.min(...fields) > 1) out.push(`${fields.join(", ")} resource buildings of the four types: spread them evenly`);
  for (const type of TOWERS) if (count(type) > Math.ceil(towers * shareOf(type, types))) out.push(`${count(type)} of ${towers} towers are ${NAMES[type]}s, at most ${Math.round(shareOf(type, types) * 100)}%`);
  return out;
};

/** Where a floor is not what its row in the table says, in plain words. */
export const offTheTable = (yard: PitYard): string[] => {
  const row = rowFor(yard.floor);
  const out: string[] = [];
  const list = (all: readonly number[]) => [...all].sort((a, b) => b - a).join(" and ") || "none";
  const levels = (test: (t: number) => boolean) => yard.buildings.filter(([t]) => test(t)).map(([, l]) => l);
  const only = (what: string, all: readonly number[], level: number) => {
    const wrong = [...new Set(all.filter((one) => one !== level))];
    if (wrong.length) out.push(`${what} of level ${list(wrong)}, the table says ${level}`);
  };
  only("towers", levels((t) => TOWERS.includes(t)), row.towerLevel);
  only("defenders", Object.keys(yard.monsters).map((id) => yard.academy[id] ?? 0), row.monsterLevel);
  for (const type of TOWERS) {
    const stands = levels((t) => t === type).length > 0;
    if (stands !== row.towers.includes(type)) out.push(`${stands ? "a" : "no"} ${NAMES[type]}, the table says ${stands ? "none" : "at least one"}`);
  }
  const compounds = levels((t) => t === COMPOUND);
  if (list(compounds) !== list(row.compounds)) out.push(`Compounds of level ${list(compounds)}, the table says ${list(row.compounds)}`);
  if (row.mix) out.push(...unhealthy(yard, row.towers, row.mix));
  return out;
};

/** The wall blocks missing from accidental gaps: holes of one or two blocks, and blocks meeting only at a corner. */
export const wallHoles = (buildings: readonly PitBuilding[]): PitBuilding[] => {
  const spots = new Set(buildings.filter(([t]) => t === WALL).map(([, , x, y]) => `${x},${y}`));
  // By spot, not by count: `closeWallGaps` pays for a block it adds with a loose one it takes away. Without the traps,
  // because it only finds a new place for one on the small plot.
  return closeWallGaps(buildings.filter(([t]) => t !== TRAP)).filter(([t, , x, y]) => t === WALL && !spots.has(`${x},${y}`)) as PitBuilding[];
};

/**
 * Whether the walls make four matching arms that all bend the same way: a
 * quarter turn leaves them as they are, a mirror does not. That shape reads as
 * a swastika whatever it was meant to be, so no floor may have it (owner, 30 Dec 2026).
 */
export const fourArmsOneWay = (buildings: readonly PitBuilding[]): boolean => {
  const walls = buildings.filter(([t]) => t === WALL).map(([, , x, y]) => [x, y] as const);
  if (!walls.length) return false;
  const middle = (all: number[]) => (Math.min(...all) + Math.max(...all)) / 2;
  const cx = middle(walls.map(([x]) => x));
  const cy = middle(walls.map(([, y]) => y));
  const spots = walls.map(([x, y]) => [x - cx, y - cy] as const);
  // The share of blocks that land on (or a block beside) another block.
  const kept = (move: (x: number, y: number) => readonly [number, number]) =>
    spots.filter(([x, y]) => {
      const [mx, my] = move(x, y);
      return spots.some(([ox, oy]) => Math.abs(ox - mx) <= 20 && Math.abs(oy - my) <= 20);
    }).length / spots.length;
  const mirrored = Math.max(kept((x, y) => [-x, y]), kept((x, y) => [x, -y]), kept((x, y) => [y, x]), kept((x, y) => [-y, -x]));
  return kept((x, y) => [-y, x]) > 0.75 && mirrored < 0.85;
};

/** Everything wrong with a yard, in plain words; empty when it may be used. */
export const problemsOf = (yard: PitYard): string[] => {
  const out: string[] = [];
  const count = (test: (t: number) => boolean) => yard.buildings.filter(([t]) => test(t)).length;
  if (!yard.idea?.trim() || !yard.answer?.trim()) out.push("idea and answer must be filled in");
  if (count((t) => t === HALL) !== 1) out.push("a yard has exactly one Under Hall");
  if (yard.buildings.find(([t]) => t === HALL)?.[1] !== yard.hall) out.push("the Under Hall's level is not `hall`");
  if (!Number.isInteger(yard.floor) || yard.floor < 1 || yard.floor > LAST_FLOOR) out.push(`floors go from 1 to ${LAST_FLOOR}`);
  else if (yard.hall !== hallFor(yard.floor)) out.push(`floor ${yard.floor} is built like hall ${hallFor(yard.floor)}`);
  if (yard.floor >= 1 && yard.floor <= LAST_FLOOR) out.push(...offTheTable(yard));
  if (yard.buildings.length > MOST.buildings) out.push(`${yard.buildings.length} buildings, at most ${MOST.buildings}`);
  for (const [name, n, most] of [
    ["walls", count((t) => t === WALL), MOST.walls],
    ["towers", count((t) => TOWERS.includes(t)), MOST.towers],
    ["traps", count((t) => t === TRAP), MOST.traps],
    ["Compounds", count((t) => t === COMPOUND), MOST.compounds],
  ] as const)
    if (n > most) out.push(`${n} ${name}, at most ${most}`);
  const [width, height] = yardSize(PLOT_STEPS);
  yard.buildings.forEach((one, i) => {
    const [t, l, x, y] = one;
    const name = `building ${i} (${NAMES[t] ?? t} at ${x},${y})`;
    if (!NAMES[t]) return void out.push(`${name}: this type is not used in the pit`);
    if (!countAt(t, yard.hall)) return void out.push(`${name}: hall ${yard.hall} does not allow it yet`);
    if (![l, x, y].every(Number.isInteger)) out.push(`${name}: level and position must be whole numbers`);
    if (x % 5 || y % 5) out.push(`${name}: positions go in steps of 5`);
    if (l < 1 || l > levelCap(t, yard.hall)) out.push(`${name}: level ${l}, hall ${yard.hall} allows ${levelCap(t, yard.hall)}`);
    const b = boxOf(one);
    if (b.x0 < -width / 2 || b.x1 > width / 2 || b.y0 < -height / 2 || b.y1 > height / 2) out.push(`${name}: outside the plot`);
  });
  const boxes = yard.buildings.map(boxOf);
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!;
      const b = boxes[j]!;
      if (a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1) out.push(`buildings ${i} and ${j} overlap`);
    }
  if (fourArmsOneWay(yard.buildings)) out.push("the walls make four arms bent the same way, which reads as a swastika; never use this shape");
  const holes = wallHoles(yard.buildings).length;
  if (holes) out.push(`${holes} wall gaps of one or two blocks, or blocks meeting only at a corner; close them, or make an entrance at least 3 blocks (60) wide`);
  // Nothing stands by itself: a block touches another, a building has a neighbour (a wall or a building) within 3 blocks.
  const solid = boxes.filter((_, i) => yard.buildings[i]![0] !== TRAP);
  const gap = (a: (typeof boxes)[number], b: (typeof boxes)[number]) => Math.max(a.x0 - b.x1, b.x0 - a.x1, a.y0 - b.y1, b.y0 - a.y1);
  yard.buildings.forEach(([t, , x, y], i) => {
    if (t === TRAP) return;
    const near = t === WALL ? 0 : 60;
    if (!solid.some((other) => other !== boxes[i] && gap(boxes[i]!, other) <= near)) out.push(`building ${i} (${NAMES[t] ?? t} at ${x},${y}) stands alone`);
  });
  for (const type of TOWN) if (countAt(type, yard.hall) && !count((t) => t === type)) out.push(`no ${NAMES[type]}: a floor has the full town its Under Hall allows`);

  const room = roomOf(yard.buildings.filter(([t]) => t === COMPOUND).map(([, l]) => l));
  let housed = 0;
  for (const [id, n] of Object.entries(yard.monsters)) {
    if (!/^IC[1-8]$/.test(id)) {
      out.push(`${id} cannot defend the pit (IC1 to IC8 only)`);
      continue;
    }
    if (!Number.isInteger(n) || n < 1) out.push(`${id}: ${n} defenders, must be a whole number, 1 or more`);
    housed += n * housingSpace(id, 1)!;
  }
  if (housed > room) out.push(`the defenders take ${housed} space, the Compounds hold ${room}`);
  if (housed < room / 4) out.push(`the defenders take ${housed} space of ${room}: a Compound is at least a quarter full`);
  return out;
};

/* ── Too close to a player's yard? ──────────────────────────────────── */

const TURNS: readonly ((x: number, y: number) => readonly [number, number])[] = [
  (x, y) => [x, y], (x, y) => [-x, y], (x, y) => [x, -y], (x, y) => [-x, -y],
  (x, y) => [y, x], (x, y) => [-y, x], (x, y) => [y, -x], (x, y) => [-y, -x],
];

/** Middles of the buildings, measured from the Under Hall's middle. */
const fromHall = (buildings: readonly PitBuilding[]) => {
  const middle = (b: PitBuilding) => {
    const { x0, y0, x1, y1 } = boxOf(b);
    return [(x0 + x1) / 2, (y0 + y1) / 2] as const;
  };
  const hall = buildings.find(([t]) => t === HALL);
  const [hx, hy] = hall ? middle(hall) : [0, 0];
  return buildings.filter(([t]) => t !== HALL && t !== TRAP).map((b) => ({ t: b[0], x: middle(b)[0] - hx, y: middle(b)[1] - hy }));
};

type Spot = { readonly t: number; readonly x: number; readonly y: number };

/** The share of `a` that has one of `b`, of the same type, on the same spot. */
const shared = (a: readonly Spot[], b: readonly Spot[], near: number): number => {
  if (!a.length || !b.length) return 0;
  const cells = new Map<string, Spot[]>();
  const cell = (v: number) => Math.floor(v / 50);
  for (const q of b) {
    const key = `${q.t}:${cell(q.x)}:${cell(q.y)}`;
    const held = cells.get(key);
    if (held) held.push(q);
    else cells.set(key, [q]);
  }
  const met = (p: Spot): boolean => {
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        if (cells.get(`${p.t}:${cell(p.x) + i}:${cell(p.y) + j}`)?.some((q) => Math.abs(q.x - p.x) <= near && Math.abs(q.y - p.y) <= near)) return true;
    return false;
  };
  return a.filter(met).length / a.length;
};

/**
 * How alike two yards are, 0 to 1, measured from the Under Hall and turned and
 * mirrored every way: the share of buildings, and of walls, of the same type
 * on the same spot in both. The smaller share of the two yards counts, so a
 * yard full of walls is not like every other.
 */
export const likeness = (one: readonly PitBuilding[], other: readonly PitBuilding[]): { buildings: number; walls: number } => {
  const a = fromHall(one);
  const b = fromHall(other);
  let best = { buildings: 0, walls: 0 };
  for (const turn of TURNS) {
    const turned = b.map(({ t, x, y }) => ({ t, x: turn(x, y)[0], y: turn(x, y)[1] }));
    const share = (walls: boolean) => {
      const mine = a.filter((p) => (p.t === WALL) === walls);
      const theirs = turned.filter((p) => (p.t === WALL) === walls);
      const near = walls ? 7 : 25;
      return Math.min(shared(mine, theirs, near), shared(theirs, mine, near));
    };
    const now = { buildings: share(false), walls: share(true) };
    if (now.buildings + now.walls > best.buildings + best.walls) best = now;
  }
  return best;
};

/** Above this share a floor counts as a copy. Two different players' yards are below it. */
export const TOO_ALIKE = 0.5;

/** The yard from above as text, one character per 20 units (walls #, traps ^, towers S Q B M, hall H, Compound C, the rest o). */
export const mapOf = (yard: PitYard): string => {
  const [width, height] = yardSize(PLOT_STEPS);
  const rows = Array.from({ length: height / 20 }, () => Array<string>(width / 20).fill("."));
  const letter: Record<number, string> = { [WALL]: "#", [TRAP]: "^", [HALL]: "H", [COMPOUND]: "C", 21: "S", 129: "Q", 130: "B", 132: "M" };
  for (const one of yard.buildings) {
    const { x0, y0, x1, y1 } = boxOf(one);
    // The cells whose middle it covers.
    for (let y = Math.ceil((y0 + height / 2) / 20 - 0.5); y < (y1 + height / 2) / 20 - 0.5; y++)
      for (let x = Math.ceil((x0 + width / 2) / 20 - 0.5); x < (x1 + width / 2) / 20 - 0.5; x++) if (rows[y]?.[x]) rows[y]![x] = letter[one[0]] ?? "o";
  }
  return rows.map((row) => row.join("")).join("\n");
};
