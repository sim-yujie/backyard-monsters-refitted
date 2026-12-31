import type { Rng } from "../../../src/game-rules/combat/rng.js";

/**
 * The board an idea draws its yard on, in blocks of 20 yard units, measured
 * from the yard's middle to the middle of each piece. An idea draws a motif
 * once and repeats it under turns and mirrors, so a yard is symmetric by
 * construction. It marks places, not buildings: what stands on them follows
 * from the floor and the difficulty (`build.ts`).
 *
 * Sizes in blocks: tower and harvester 3.5, Pod and Academy 4, Strongbox and
 * Incubator 5, Under Hall and Compound 8. Two walls 6 apart leave a lane for
 * any building but those last two; two walls 10 apart make a room for one of
 * them, or for four towers at 2 from its middle.
 */
export type Point = readonly [x: number, y: number];
export type Turn = (p: Point) => Point;

/** Mirror over the diagonal: left and right on the screen. */
export const swap: Turn = ([x, y]) => [y, x];
/** Mirror over the other diagonal: top and bottom on the screen. */
export const flip: Turn = ([x, y]) => [-y, -x];
export const turn: Turn = ([x, y]) => [-y, x];
export const opposite: Turn = ([x, y]) => [-x, -y];
export const mirrorX: Turn = ([x, y]) => [-x, y];
export const mirrorY: Turn = ([x, y]) => [x, -y];

/** Sharpshooter, Quake, Blast and Magma Tower. */
export const S = 21, Q = 129, B = 130, M = 132;

export interface Post { readonly at: Point; readonly type: number; readonly rank: number }
/** A line the town stands along, row after row away from it. */
export interface Quarter { readonly rank: number; readonly from: Point; readonly to: Point; readonly out: Point; readonly put: Turn }

export class Board {
  hall: Point = [0, 0];
  /** At least `guards` of them; a place too many gets a big town building. */
  readonly compounds: Point[] = [];
  readonly walls = new Map<string, Point>();
  readonly posts: Post[] = [];
  readonly stores: Point[] = [];
  readonly prizes: Point[] = [];
  readonly bigs: Point[] = [];
  readonly traps: Point[] = [];
  readonly quarters: Quarter[] = [];
  /** Mines right round the finished yard, this many lines of them. */
  belt = 0;
  private now: Turn = (p) => p;

  /** `size` grows with the floors, 0 to 4. `guards` is how many Compounds the floor has. */
  constructor(readonly size: number, readonly floor: number, private readonly rng: Rng, readonly guards: number) {}

  /** The seed's choice between shapes of the same idea. */
  pick<T>(...options: readonly T[]): T {
    return options[this.rng.int(options.length)]!;
  }

  /** Draws `count` times, each time turned once more. */
  repeat(way: Turn, count: number, draw: (i: number) => void): void {
    const before = this.now;
    for (let i = 0; i < count; i++) {
      draw(i);
      const last = this.now;
      this.now = (p) => last(way(p));
    }
    this.now = before;
  }

  /** A wall from corner to corner. */
  wall(...corners: Point[]): void {
    let [x, y] = corners[0]!;
    for (const [u, v] of corners) {
      if (x !== u && y !== v) throw new Error("a wall runs straight along x or y");
      for (;;) {
        const p = this.now([x, y]);
        this.walls.set(p.join(), p);
        if (x === u && y === v) break;
        x += Math.sign(u - x);
        y += Math.sign(v - y);
      }
    }
  }

  ring(x0: number, y0: number, x1: number, y1: number): void {
    this.wall([x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]);
  }

  /** Takes the wall between two corners away again: a gate, at least 3 blocks wide. */
  gate([x0, y0]: Point, [x1, y1]: Point): void {
    for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++)
      for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) this.walls.delete(this.now([x, y]).join());
  }

  compound(at: Point): void {
    this.compounds.push(this.now(at));
  }
  /** A place for a tower. The lowest ranks are armed first; a place left over gets a harvester. */
  post(rank: number, type: number, ...points: Point[]): void {
    for (const p of points) this.posts.push({ at: this.now(p), type, rank });
  }
  /** Harvesters. */
  store(...points: Point[]): void {
    this.stores.push(...points.map((p) => this.now(p)));
  }
  /** Resource Pods. */
  prize(...points: Point[]): void {
    this.prizes.push(...points.map((p) => this.now(p)));
  }
  /** Places a Strongbox or Incubator fits on. */
  big(...points: Point[]): void {
    this.bigs.push(...points.map((p) => this.now(p)));
  }
  trap(...points: Point[]): void {
    this.traps.push(...points.map((p) => this.now(p)));
  }
  /** Rows of town buildings along a line, the first against it, the next further `out`. Lower ranks fill first. */
  town(rank: number, from: Point, to: Point, out: Point): void {
    this.quarters.push({ rank, from, to, out, put: this.now });
  }
}

/** One way to draw an idea. */
export interface Design {
  readonly name: string;
  /** What the player reads: the idea, and what to do about it. */
  readonly idea: string;
  readonly answer: string;
  /** The first floor it has enough to build with (default 1). */
  readonly from?: number;
  readonly draw: (p: Board) => void;
}

export interface Idea {
  /** The name `--idea` takes; `name/design` picks one of its designs. */
  readonly name: string;
  readonly says: string;
  readonly designs: readonly Design[];
}
