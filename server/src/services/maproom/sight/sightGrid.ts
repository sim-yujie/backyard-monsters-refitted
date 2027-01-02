import { MAP_HEIGHT, MAP_WIDTH, inReach, type HexShape } from "../../../game-rules/maproom/range.js";
import type { RevealedCell, SightSource } from "../../../game-rules/maproom/sight.js";
import { RunWriter, SetSum, cellNumber, type SightPart } from "../../../game-rules/maproom/sightCells.js";
import { SightHistory, shorterPart } from "./sightHistory.js";

/**
 * A count grid of one alliance's sight (server lag fix, 15 Dec 2026): for every
 * cell of the world, how many of the alliance's sight circles reach it plus
 * how many of its always-visible cells sit on it. A cell is visible to the
 * alliance exactly when its count is above 0, the same answer `isVisible`
 * (`game-rules/maproom/sight.ts`) gives over the alliance's whole list of
 * circles and cells; adding or taking away one circle touches only the cells
 * in its reach, so a takeover or a Flinger finishing costs a few hundred cell
 * writes, not a rebuild of the union.
 *
 * Every cell a circle adds is decided by the shared rule itself (`inReach`):
 * for a circle on a whole cell of the world, once per reach and column/row
 * parity (the world is even in both directions, so a pattern measured once
 * holds anywhere, across the seam too); for any other centre (off the grid,
 * outside the world, not a number), cell by cell. So the grid can never
 * disagree with the rule (`sightGrid.test.ts` checks it against `isVisible`).
 *
 * Stored in 32 x 32 chunks, made the first time anything lands in them: an
 * alliance whose bases cover a corner of the world pays for that corner only.
 *
 * It also answers what the map is sent (`docs/design/fog-of-war.md` §5.2): the
 * lit cells' version, kept up as cells light and go dark, and for a map that
 * holds an older version the cells that changed since ({@link SightCountGrid.since}).
 * A base won inside ground already lit changes no cell, so no version and no
 * map hears of it. Every member of the alliance is sent the same, so each text
 * is made once.
 */

const CHUNK = 32;
const CHUNKS_X = Math.ceil(MAP_WIDTH / CHUNK);
const CHUNKS_Y = Math.ceil(MAP_HEIGHT / CHUNK);
/** Columns and rows looked at beyond a circle's reach for an odd centre (`zoneVisibility.ts`'s margin). */
const MARGIN = 2;

const wrap = (n: number, size: number): number => ((n % size) + size) % size;

/** Cell offsets a circle of `reach` lights, by centre parity: `[dx0, dy0, dx1, dy1, ...]`. */
const patterns = new Map<string, Int16Array>();

/**
 * The offsets from a whole-cell centre that `inReach` puts within `reach`,
 * for a centre of the given column and row parity. Measured once on a centre
 * far from the seam; the even world keeps every offset's answer the same at
 * any centre of that parity.
 */
const patternOf = (reach: number, oddX: boolean, oddY: boolean, shape: HexShape): Int16Array => {
  const key = `${shape}:${reach}:${oddX ? 1 : 0}${oddY ? 1 : 0}`;
  const known = patterns.get(key);
  if (known) return known;
  const centre = { x: 400 + (oddX ? 1 : 0), y: 400 + (oddY ? 1 : 0) };
  const offsets: number[] = [];
  for (let dx = -reach - MARGIN; dx <= reach + MARGIN; dx++) {
    for (let dy = -reach - MARGIN; dy <= reach + MARGIN; dy++) {
      if (inReach(centre, { x: centre.x + dx, y: centre.y + dy }, reach, shape)) offsets.push(dx, dy);
    }
  }
  const pattern = Int16Array.from(offsets);
  patterns.set(key, pattern);
  return pattern;
};

/** Whole cell of the world, with a reach the patterns can take (a pattern must not reach round the world into itself). */
const onGrid = (x: number, y: number, reach: number): boolean =>
  Number.isInteger(x) && Number.isInteger(y) && Number.isInteger(reach) &&
  x >= 0 && x < MAP_WIDTH && y >= 0 && y < MAP_HEIGHT &&
  2 * (reach + MARGIN) + 1 < Math.min(MAP_WIDTH, MAP_HEIGHT);

export class SightCountGrid {
  private readonly chunks: (Uint16Array | undefined)[] = new Array(CHUNKS_X * CHUNKS_Y);

  /** The fingerprint of the cells lit now. */
  private readonly lit = new SetSum();
  /** Cells that lit or went dark since `settledVersion`; null while the grid is first filled. */
  private flips: Set<number> | null = null;
  private settledVersion = "";
  private readonly history = new SightHistory();
  /** Texts made for `settledVersion`: the whole set, and the change from each older version asked about. */
  private whole: string | null = null;
  private readonly changes = new Map<string, SightPart>();

  constructor(readonly shape: HexShape) {}

  /** The grid is filled: changes are remembered from here on. */
  startHistory(): void {
    this.flips = new Set();
    this.settledVersion = this.lit.version;
  }

  /**
   * The version of the lit cells (`sightCells.ts`): the same cells always have the same one. Every
   * version told to anyone is one {@link since} can start from.
   */
  get version(): string {
    this.settle();
    return this.flips ? this.settledVersion : this.lit.version;
  }

  /** What a map holding version `have` of the lit cells is sent; undefined when it holds them as they are. */
  since(have: string | undefined): SightPart | undefined {
    this.settle();
    if (have === this.settledVersion) return undefined;
    const known = have === undefined ? undefined : this.changes.get(have);
    if (known) return known;
    const toggles = have === undefined ? null : this.history.since(have);
    if (!toggles) return { w: 1, d: this.wholeText() };
    const part = shorterPart(toggles, () => this.wholeText());
    this.changes.set(have!, part);
    return part;
  }

  /** Files what changed since the last answer as one change. */
  private settle(): void {
    if (!this.flips?.size) return;
    this.history.add(this.settledVersion, this.flips);
    this.flips = new Set();
    this.settledVersion = this.lit.version;
    this.whole = null;
    this.changes.clear();
  }

  /** Every lit cell, as text. */
  private wholeText(): string {
    if (this.whole !== null) return this.whole;
    const runs = new RunWriter();
    let start = -1;
    for (let x = 0; x < MAP_WIDTH; x++) {
      for (let y = 0; y < MAP_HEIGHT; y++) {
        const chunk = this.chunks[Math.floor(x / CHUNK) * CHUNKS_Y + Math.floor(y / CHUNK)];
        if (!chunk) {
          // Nothing in this chunk: on to the next one down the column.
          if (start >= 0) runs.add(start, cellNumber(x, y) - start);
          start = -1;
          y += CHUNK - 1;
          continue;
        }
        const lit = chunk[(x % CHUNK) * CHUNK + (y % CHUNK)]! > 0;
        if (lit === start >= 0) continue;
        if (lit) start = cellNumber(x, y);
        else {
          runs.add(start, cellNumber(x, y) - start);
          start = -1;
        }
      }
    }
    if (start >= 0) runs.add(start, MAP_WIDTH * MAP_HEIGHT - start);
    this.whole = runs.text();
    return this.whole;
  }

  /** Bytes the grid's chunks take. */
  get bytes(): number {
    let made = 0;
    for (const chunk of this.chunks) if (chunk) made++;
    return made * CHUNK * CHUNK * 2;
  }

  /** The count at a cell of the world (`0..799` both ways). */
  count(x: number, y: number): number {
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= MAP_WIDTH || y >= MAP_HEIGHT) return 0;
    const chunk = this.chunks[Math.floor(x / CHUNK) * CHUNKS_Y + Math.floor(y / CHUNK)];
    return chunk ? chunk[(x % CHUNK) * CHUNK + (y % CHUNK)]! : 0;
  }

  /** Whether the alliance sees a cell of the world. */
  visible(x: number, y: number): boolean {
    return this.count(x, y) > 0;
  }

  private bump(x: number, y: number, delta: number): void {
    const index = Math.floor(x / CHUNK) * CHUNKS_Y + Math.floor(y / CHUNK);
    let chunk = this.chunks[index];
    if (!chunk) chunk = this.chunks[index] = new Uint16Array(CHUNK * CHUNK);
    const at = (x % CHUNK) * CHUNK + (y % CHUNK);
    const next = chunk[at]! + delta;
    // A count never goes below 0 or past 65,535: a circle is only ever taken away after it was added, and no
    // cell is reached by more than a few hundred circles (one base a cell, reach under 20).
    if (next < 0 || next > 0xffff) throw new Error(`sight grid count out of range at ${x},${y}`);
    const was = chunk[at]! > 0;
    chunk[at] = next;
    if (was !== next > 0) this.flip(cellNumber(x, y), next > 0);
  }

  /** A cell lit or went dark; twice since the last answer is not at all. */
  private flip(cell: number, lit: boolean): void {
    if (lit) this.lit.add(cell);
    else this.lit.remove(cell);
    if (this.flips && !this.flips.delete(cell)) this.flips.add(cell);
  }

  /** Adds (`delta` 1) or takes away (-1) one sight circle: every cell `isVisible` says it reaches. */
  addSource(source: SightSource, delta: 1 | -1): void {
    // The rule measures with plain arithmetic, so a centre or reach read from JSON counts as its number.
    const sx = Number(source.x);
    const sy = Number(source.y);
    const reach = Number(source.reach);
    // `inReach` lights nothing for a reach that is not above 0, nor for a centre that is not a number.
    if (!(reach > 0) || !Number.isFinite(sx) || !Number.isFinite(sy)) return;
    if (onGrid(sx, sy, reach)) {
      const pattern = patternOf(reach, (sx & 1) === 1, (sy & 1) === 1, this.shape);
      for (let i = 0; i < pattern.length; i += 2) {
        this.bump(wrap(sx + pattern[i]!, MAP_WIDTH), wrap(sy + pattern[i + 1]!, MAP_HEIGHT), delta);
      }
      return;
    }
    // Any other centre: every cell near its wrapped position, each asked of the rule (as `zoneVisibility.ts`).
    const span = Math.ceil(reach) + MARGIN;
    const cx = Math.round(wrap(sx, MAP_WIDTH));
    const cy = Math.round(wrap(sy, MAP_HEIGHT));
    const seen = new Set<number>();
    for (let dx = -span; dx <= span; dx++) {
      for (let dy = -span; dy <= span; dy++) {
        const x = wrap(cx + dx, MAP_WIDTH);
        const y = wrap(cy + dy, MAP_HEIGHT);
        const id = x * MAP_HEIGHT + y;
        if (seen.has(id)) continue;
        seen.add(id);
        if (inReach(source, { x, y }, source.reach, this.shape)) this.bump(x, y, delta);
      }
    }
  }

  /** Adds or takes away one always-visible cell: it lights only its own exact coordinates. */
  addRevealed(cell: RevealedCell, delta: 1 | -1): void {
    // `isVisible` compares coordinates exactly, and every cell it is asked about is a whole cell of the world.
    if (!Number.isInteger(cell.x) || !Number.isInteger(cell.y)) return;
    if (cell.x < 0 || cell.y < 0 || cell.x >= MAP_WIDTH || cell.y >= MAP_HEIGHT) return;
    this.bump(cell.x, cell.y, delta);
  }
}
