import { COMPOUND_CAPACITY_BEFORE_NEXT } from "../../../src/game-data/buildingCosts.js";
import { footprintOf } from "../../../src/game-data/buildingFootprints.js";
import { housingSpace } from "../../../src/game-data/monsterCatalogue.js";
import { mulberry32, seedFrom } from "../../../src/game-rules/combat/rng.js";
import { yardSize } from "../../../src/services/yardplanner/layoutGeometry.js";
import {
  COMPOUND, HALL, LAST_FLOOR, MOST, PLOT_STEPS, TOWERS, TRAP, WALL, compoundsFor, countAt, defenderCap, hallFor, levelCap, wallHoles, type PitBuilding, type PitYard,
} from "../yard.js";
import { B, Board, M, Q, S, type Point, type Quarter } from "./board.js";
import type { Named } from "./ideas/index.js";

/**
 * Turns an idea's drawing into a yard: guns on its posts, the town on its
 * lines, levels and defenders. Two knobs set the difficulty, and neither moves
 * a wall, so a floor keeps its shape while it is tuned: `power` (0 to 1), and
 * `ground` (0 to 1), the share of the drawing's Quake and Blast Towers that
 * stay. Those two cannot shoot up: many of them side by side stop everyone who
 * walks and nobody who flies.
 */

const POD = 6, STRONGBOX = 8, JUICER = 9, PLANNER = 10, STORE = 12, INCUBATOR = 13, CONTROL = 16, ACADEMY = 26, LAB = 116;
const HARVESTERS = [1, 2, 3, 4] as const;

const share = (low: number, high: number, at: number): number => low + (high - low) * Math.max(0, Math.min(1, at));
const between = (low: number, high: number, at: number): number => Math.round(share(low, high, at));
const sizeOf = (type: number): number => footprintOf(type, "inferno").w;
/** Floors by size of drawing, 0 to 4. */
export const sizeFor = (floor: number): number => (floor <= 2 ? 0 : floor <= 6 ? 1 : floor <= 11 ? 2 : floor <= 17 ? 3 : 4);

/** Moloch's own mix, as shares of the Compounds' room: Balthazars against flyers from Under Hall 3. */
const GARRISON: Readonly<Record<number, Readonly<Record<string, number>>>> = {
  2: { IC1: 0.4, IC2: 0.35, IC3: 0.25 },
  3: { IC5: 0.4, IC2: 0.3, IC4: 0.3 },
  4: { IC5: 0.45, IC4: 0.3, IC3: 0.25 },
  5: { IC5: 0.4, IC7: 0.25, IC6: 0.2, IC4: 0.15 },
  6: { IC5: 0.35, IC7: 0.25, IC6: 0.25, IC8: 0.15 },
};

const levelOf = (type: number, hall: number, inBand: number): number => {
  const cap = levelCap(type, hall);
  if (type <= 4) return Math.min(cap, between(hall, hall + 2, inBand));
  if (type === POD) return Math.min(cap, between(hall, hall + 1, inBand));
  if (type === STRONGBOX || type === ACADEMY) return Math.min(cap, Math.max(1, hall - 2 + Math.round(inBand)));
  if (type === INCUBATOR) return Math.min(cap, Math.max(1, hall - 2));
  return 1;
};

/** How far a floor is inside its Under Hall's floors, 0 to 1. */
const inBandOf = (floor: number): number => {
  const same = (one: number) => hallFor(one) === hallFor(floor);
  let first = floor, last = floor;
  while (first > 1 && same(first - 1)) first--;
  while (last < LAST_FLOOR && same(last + 1)) last++;
  return (floor - first) / Math.max(1, last - first);
};

/** The town, biggest first; `more` harvesters come after it. */
const townFor = (hall: number, floor: number): number[] => {
  const one = (type: number, most: number) => Array<number>(Math.min(most, countAt(type, hall))).fill(type);
  return [
    ...one(STRONGBOX, 1), ...one(LAB, 1), ...one(CONTROL, 1), ...one(PLANNER, 1), ...one(INCUBATOR, floor < 2 ? 1 : Math.max(1, hall - 1)),
    ...one(ACADEMY, floor < 9 ? 1 : 2), ...one(JUICER, 1), ...one(STORE, 1),
  ];
};

export interface Drawn {
  readonly yard: PitYard;
  /** What found no room, in plain words: a fault of the drawing. */
  readonly faults: readonly string[];
}

export const build = ({ design, idea }: Named, floor: number, seed: number, power: number, ground = 1): Drawn => {
  const rng = mulberry32((seedFrom(`${idea.name}/${design.name}`) ^ Math.imul(seed + 1, 0x9e3779b1) ^ Math.imul(floor, 0x85ebca6b)) >>> 0);
  const hall = hallFor(floor);
  const climb = (floor - 1) / 19;
  const inBand = inBandOf(floor);
  const facing = rng.int(8);
  const crop = rng.int(4);
  const p = new Board(sizeFor(floor), floor, rng);
  design.draw(p);

  const faults: string[] = [];
  const buildings: PitBuilding[] = [];
  const boxes: (readonly [number, number, number, number])[] = [];
  const [plotX, plotY] = yardSize(PLOT_STEPS);
  const fits = (type: number, [x, y]: Point): boolean => {
    const r = sizeOf(type) / 2;
    const [cx, cy] = [x * 20, y * 20];
    if (Math.abs(cx) + r > plotX / 2 || Math.abs(cy) + r > plotY / 2) return false;
    return !boxes.some(([x0, y0, x1, y1]) => cx - r < x1 && x0 < cx + r && cy - r < y1 && y0 < cy + r);
  };
  const put = (type: number, level: number, at: Point): boolean => {
    if (!fits(type, at)) return false;
    const r = sizeOf(type) / 2;
    const [cx, cy] = [Math.round(at[0] * 20), Math.round(at[1] * 20)];
    boxes.push([cx - r, cy - r, cx + r, cy + r]);
    buildings.push([type, Math.max(1, Math.min(level, levelCap(type, hall))), cx - r, cy - r]);
    return true;
  };
  const need = (type: number, level: number, at: Point, what: string) => {
    if (!put(type, level, at)) faults.push(`no room for ${what} at ${at.join(",")}`);
  };
  /** Equally far from the middle: the same place, turned or mirrored. */
  const ring = ([x, y]: Point): number => Math.round((x * x + y * y) * 16);

  need(HALL, hall, p.hall, "the Under Hall");
  const compoundCount = Math.max(compoundsFor(hall), hall >= 5 ? 2 : 1);
  const compoundLevel = between(Math.max(1, levelCap(COMPOUND, hall) - 1), levelCap(COMPOUND, hall), power);
  let room = 0;
  p.compounds.forEach((at, i) => {
    if (i >= compoundCount) return void p.bigs.push(at);
    need(COMPOUND, compoundLevel, at, "a Compound");
    room += COMPOUND_CAPACITY_BEFORE_NEXT[compoundLevel - 1]!;
  });
  const wallLevel = between(1, levelCap(WALL, hall), climb * 0.9 + (power - 0.5) * 0.8);
  for (const at of p.walls.values()) need(WALL, wallLevel, at, "a wall");
  // The slivers where two walls nearly meet.
  for (const [, , x, y] of wallHoles(buildings)) put(WALL, wallLevel, [(x + 10) / 20, (y + 10) / 20]);

  // Guns: rank by rank, a whole ring of posts at a time, so an armed yard stays symmetric.
  const groups = new Map<string, { rank: number; order: number; posts: typeof p.posts }>();
  for (const post of p.posts) {
    const key = `${post.rank}:${ring(post.at)}`;
    const held = groups.get(key);
    if (held) held.posts.push(post);
    else groups.set(key, { rank: post.rank, order: rng.float(), posts: [post] });
  }
  const guns = Math.max(4, Math.min(MOST.towers, Math.round(share(5, 23, climb) + (power - 0.5) * share(4, 14, climb))));
  let armed = 0;
  const spare: Point[] = [];
  let walkerRings = 0;
  for (const { posts } of [...groups.values()].sort((a, b) => a.rank - b.rank || a.order - b.order)) {
    const arm = armed < guns && armed + posts.length / 2 <= guns && armed + posts.length <= MOST.towers;
    // Quake and Blast Towers cannot shoot up. Of the rings that have them, only the share `ground` keeps them.
    let swap = false;
    if (arm && posts.some(({ type }) => type === Q || type === B)) {
      swap = Math.floor((walkerRings + 1) * (1 - ground) + 0.5) > Math.floor(walkerRings * (1 - ground) + 0.5);
      walkerRings++;
    }
    for (const { at, type } of posts) {
      if (!arm) {
        spare.push(at);
        continue;
      }
      // Under Hall 2 has no Quake or Magma Tower yet.
      const drawn = swap ? (type === Q ? M : type === B ? S : type) : type;
      const kind = levelCap(drawn, hall) ? drawn : drawn === Q ? B : S;
      need(kind, 1 + Math.round((levelCap(kind, hall) - 1) * share(0, 1, power * 1.2 - 0.1 + (armed < guns / 3 ? 0.12 : -0.05))), at, "a tower");
    }
    if (arm) armed += posts.length;
  }

  // The town. Its singles stand on the big places first, then along the quarters' lines.
  const town = townFor(hall, floor);
  for (const at of p.bigs) {
    const type = town.shift() ?? POD;
    need(type, levelOf(type, hall, inBand), at, "a town building");
  }
  for (const at of p.prizes) need(POD, levelOf(POD, hall, inBand), at, "a Pod");
  const crops = new Map<number, number>();
  const kinds = new Set<number>();
  const harvest = (at: Point) => {
    const key = ring(at);
    if (!crops.has(key)) crops.set(key, HARVESTERS[(crops.size + crop) % 4]!);
    const type = crops.get(key)!;
    kinds.add(type);
    need(type, levelOf(type, hall, inBand), at, "a harvester");
  };
  let grown = 0;
  for (const at of [...p.stores, ...spare]) {
    harvest(at);
    grown++;
  }
  const pods = Math.max(p.prizes.length ? 0 : 1, between(2, 5, climb) - p.prizes.length);
  town.push(...Array<number>(Math.max(0, pods)).fill(POD));
  const fields = HARVESTERS.map((_, i) => HARVESTERS[(i + crop) % 4]!);
  town.push(...fields.filter((type) => !kinds.has(type)));
  const wanted = between(5, 14, climb);
  for (let i = 0; grown + i < wanted; i++) town.push(fields[i % 4]!);
  town.sort((a, b) => sizeOf(b) - sizeOf(a));
  const left = settle(p.quarters, town, fields, fits, (type, at) => put(type, levelOf(type, hall, inBand), at), (type) => type <= 4 && buildings.some(([t]) => t === type));
  // One more harvester, Pod or Incubator is welcome, not needed; the first of a kind is.
  const missing = left.filter((type) => !buildings.some(([t]) => t === type));
  if (missing.length) faults.push(`no room in town for buildings ${missing.join(", ")}`);

  // Mines last, wherever the drawing asks for them and nothing stands.
  const traps = [...p.traps];
  if (p.belt) traps.unshift(...beltOf(boxes, p.belt));
  const most = Math.min(MOST.traps, p.belt ? MOST.traps : Math.round(share(6, 48, climb) * share(0.7, 1.2, power)));
  let laid = 0;
  for (const at of traps) if (laid < most && put(TRAP, 1, at)) laid++;

  const monsters: Record<string, number> = {};
  for (const [id, part] of Object.entries(GARRISON[hall]!)) {
    const n = Math.floor((room * share(0.4, 1, power) * part) / housingSpace(id, 1)!);
    if (n > 0) monsters[id] = n;
  }
  const academy = Object.fromEntries(Object.keys(monsters).map((id) => [id, between(1, defenderCap(hall), power)]));
  return { yard: { floor, hall, idea: design.idea, answer: design.answer, seed, monsters, academy, buildings: turned(buildings, facing) }, faults };
};

/** Rows of houses along the quarters' lines, quarters of one rank side by side so they match. Returns what found no room. */
const settle = (quarters: readonly Quarter[], town: readonly number[], fields: readonly number[], fits: (type: number, at: Point) => boolean, put: (type: number, at: Point) => boolean, spare: (type: number) => boolean): number[] => {
  const left = [...town];
  let extra = 0;
  for (const rank of [...new Set(quarters.map((one) => one.rank))].sort((a, b) => a - b)) {
    let open = quarters.filter((one) => one.rank === rank).map((one) => ({ ...one, depth: 0 }));
    while (left.length && open.length) {
      // A last harvester or two would stand alone at the end of an empty line: leave them out.
      if (left.length < 2 * open.length && left.every(spare)) return [];
      // Deal one house at a time to each quarter until its row is full.
      const rows = open.map(() => [] as number[]);
      const long = (row: readonly number[]) => row.reduce((sum, type) => sum + sizeOf(type) + 10, -10);
      const roomIn = (i: number) => (Math.abs(open[i]!.to[0] - open[i]!.from[0]) + Math.abs(open[i]!.to[1] - open[i]!.from[1])) * 20;
      const full = open.map(() => false);
      while (left.length && full.includes(false))
        for (let i = 0; i < open.length && left.length; i++) {
          if (full[i]) continue;
          if (long([...rows[i]!, left[0]!]) > roomIn(i)) full[i] = true;
          else rows[i]!.push(left.shift()!);
        }
      // The last row of matching quarters matches too, with a harvester or two more.
      const even = Math.max(...rows.map((row) => row.length));
      if (!left.length) for (const [i, row] of rows.entries()) while (row.length < even && extra < 4 && long([...row, 1]) <= roomIn(i)) row.push(fields[extra++ % 4]!);
      open = open.filter((one, i) => {
        const row = rows[i]!;
        if (!row.length) return false;
        // The biggest in the middle.
        const line: number[] = [];
        row.forEach((type, k) => (k % 2 ? line.unshift(type) : line.push(type)));
        const along: Point = [Math.sign(one.to[0] - one.from[0]), Math.sign(one.to[1] - one.from[1])];
        let at = -long(line) / 2;
        at = Math.round(at / 5) * 5;
        let kept = true;
        for (const type of line) {
          const s = sizeOf(type);
          const a = (at + s / 2) / 20;
          const d = (one.depth + s / 2) / 20;
          const mid: Point = [(one.from[0] + one.to[0]) / 2, (one.from[1] + one.to[1]) / 2];
          const spot = one.put([mid[0] + along[0] * a + one.out[0] * d, mid[1] + along[1] * a + one.out[1] * d]);
          if (!fits(type, spot) || !put(type, spot)) {
            left.unshift(type);
            kept = false;
          }
          at += s + 10;
        }
        one.depth += Math.max(...line.map(sizeOf)) + 10;
        return kept;
      });
      left.sort((a, b) => sizeOf(b) - sizeOf(a));
    }
  }
  return left;
};

/** Mines every second block round everything that stands, `lines` deep; a thinner belt first, then the ones between. */
const beltOf = (boxes: readonly (readonly [number, number, number, number])[], lines: number): Point[] => {
  const reach = Math.ceil(Math.max(...boxes.map(([x0, , x1]) => Math.max(-x0, x1))) / 20);
  const tall = Math.ceil(Math.max(...boxes.map(([, y0, , y1]) => Math.max(-y0, y1))) / 20);
  const out: Point[] = [];
  for (let line = 0; line < lines; line++) {
    const [w, h] = [reach + 2 + line * 3, tall + 2 + line * 3];
    const loop: Point[] = [];
    for (let x = -w; x < w; x += 2) loop.push([x, -h]);
    for (let y = -h; y < h; y += 2) loop.push([w, y]);
    for (let x = w; x > -w; x -= 2) loop.push([x, h]);
    for (let y = h; y > -h; y -= 2) loop.push([-w, y]);
    const step = Math.max(1, Math.ceil(loop.length / (MOST.traps / lines)));
    out.push(...loop.filter((_, i) => i % step === 0));
  }
  return out;
};

const TURNS: readonly ((x: number, y: number) => Point)[] = [
  (x, y) => [x, y], (x, y) => [-x, y], (x, y) => [x, -y], (x, y) => [-x, -y],
  (x, y) => [y, x], (x, y) => [-y, x], (x, y) => [y, -x], (x, y) => [-y, -x],
];

/** The yard moved to the middle of the plot and turned one of the eight ways, a way it fits. */
const turned = (buildings: readonly PitBuilding[], facing: number): PitBuilding[] => {
  const middle = (axis: 2 | 3) => {
    const low = Math.min(...buildings.map((b) => b[axis]));
    const high = Math.max(...buildings.map((b) => b[axis] + sizeOf(b[0])));
    return Math.round((low + high) / 40) * 20;
  };
  const [mx, my] = [middle(2), middle(3)];
  const [plotX, plotY] = yardSize(PLOT_STEPS);
  for (let k = 0; k < 8; k++) {
    const spin = TURNS[(facing + k * 5) % 8]!;
    const now = buildings.map(([t, l, x, y]): PitBuilding => {
      const r = sizeOf(t) / 2;
      const [cx, cy] = spin(x + r - mx, y + r - my);
      return [t, l, cx - r, cy - r];
    });
    if (now.every(([t, , x, y]) => x >= -plotX / 2 && y >= -plotY / 2 && x + sizeOf(t) <= plotX / 2 && y + sizeOf(t) <= plotY / 2)) return now;
  }
  return [...buildings];
};

export const isGun = (type: number): boolean => TOWERS.includes(type);
