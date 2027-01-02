import { getSight } from "@/api/maproom";
import type { AreaCellGrid, RevealedSightCell, SightAnswer, SightResponse, SightSource } from "@/api/types";
import { type HexShape, axialQ, axialR } from "./rules/range";
import {
  BASE_NUMBERS,
  NO_ALLIANCE,
  SetSum,
  WORLD_CELLS,
  baseNumber,
  baseOfNumber,
  cellNumber,
  cellOfNumber,
  decodeNumbers,
  isOwnChange,
  isWorldCell,
  readSightVersion,
  type SightChanges,
  type SightPart,
} from "./rules/sightCells";
import { hexShape } from "@/game/HexGrid";
import { AREA_ZONE_SIZE, WORLD_HEIGHT, WORLD_WIDTH } from "@/config";
import { ZONE_COLUMNS, ZONE_ROWS, type ZoneRef } from "./zones";

/**
 * The Map Room 2 fog of war sight the client holds (issue #331,
 * `docs/design/fog-of-war.md` §6): which cells are lit, brought up to date by
 * what changed (`rules/sightCells.ts`), never sent whole twice. A change comes
 * as the answer to `/worldmapv2/sight`, asked with the version held, or pushed
 * by the live map (`take`).
 *
 * The player's own change shows at once. What alliance mates gain or lose is
 * gathered: the live map gathers it on the server, and a change only noticed
 * by a zone's answer waits {@link GATHER_MS} here, by when the push has come.
 *
 * This is drawing-only data. The server has already redacted anything this
 * sight does not cover out of every `getarea` response. `Sight` exists so
 * the fog edge and the minimap do not have to wait on a zone fetch to know
 * where that edge is, and so a zone entirely outside it is never requested
 * at all.
 *
 * It holds nothing of the scene drawing it but the one listener, so it can be
 * kept between visits to the map: `setListener(null)` on leaving, and a new
 * listener on coming back is told at once if the sight moved meanwhile.
 */
export type SightFetcher = (have: string) => Promise<SightAnswer>;

/**
 * The sight moved, with `keep`: whether a cached zone (its origin, the `sv` it
 * was cut to, and its cells) still shows exactly what the new sight lets it, so
 * only the others need forgetting (`ZoneStore.applySight`).
 */
export type SightListener = (keep: (zone: SightZone) => boolean, sv: string) => void;

export interface SightOptions {
  /** Injected for tests; defaults to the real `/worldmapv2/sight` call. */
  fetcher?: SightFetcher;
  /** The first listener (`setListener`). */
  onChange?: SightListener;
}

/** A cached zone as the sight change sees it: where it is, the sight it was cut to and its cells. */
export interface SightZone extends ZoneRef {
  sv?: string;
  data?: AreaCellGrid;
}

/** A sight pushed by the live map: what changed since `from`, or only the version there now is. */
export interface SightPush extends SightChanges {
  from?: string;
}

/**
 * How long a mate's change noticed by a zone's answer waits for the live map's push, ms: a little
 * longer than the server gathers (`liveGateway.ts`, `SIGHT_GATHER_MS`), and inside the owner's 10
 * seconds for a map whose live link is down.
 */
export const GATHER_MS = 8_000;
/** How often an answer overtaken by a push is asked again before the next event is waited for. */
const MAX_TRIES = 3;

/** The three sets, and the version they make together. */
interface Held {
  sv: string;
  own: ReadonlySet<number>;
  att: ReadonlySet<number>;
  /** One flag per cell (`cellNumber`) the alliance lights; null outside an alliance. */
  ally: Uint8Array | null;
  allySum: SetSum;
}

const NOTHING: Held = { sv: "", own: new Set(), att: new Set(), ally: null, allySum: new SetSum() };

export class Sight {
  private held: Held = NOTHING;
  private readonly fetcher: SightFetcher;
  private listener: SightListener | null;
  /** The sight moved while nobody listened. */
  private unheard = false;
  private ownSources: readonly SightSource[] = [];
  private attackerCells: readonly RevealedSightCell[] = [];

  constructor(options: SightOptions = {}) {
    this.listener = options.onChange ?? null;
    this.fetcher = options.fetcher ?? getSight;
  }

  /** The version of the sight currently held; `""` before the first fetch lands. */
  get sv(): string {
    return this.held.sv;
  }

  /** The player's own circles. Mates' come as the cells they light ({@link allyCells}). */
  get sources(): readonly SightSource[] {
    return this.ownSources;
  }

  /** The bases of everyone who ever attacked the player. */
  get revealed(): readonly RevealedSightCell[] {
    return this.attackerCells;
  }

  /**
   * One flag per world cell (`cellNumber`), 1 where the alliance sees, the player's own ground in
   * it included; null outside an alliance. A new array whenever one of them changes.
   */
  get allyCells(): Uint8Array | null {
    return this.held.ally;
  }

  /** False until the first `/worldmapv2/sight` response has landed. */
  get loaded(): boolean {
    return this.held !== NOTHING;
  }

  /**
   * Who hears of changes (the map on screen), or null when the map closes: a kept sight then asks
   * for nothing by itself. A listener that missed a change is told at once.
   */
  setListener(listener: SightListener | null): void {
    this.listener = listener;
    if (!listener) {
      this.stopGathering();
      return;
    }
    if (!this.unheard) return;
    this.unheard = false;
    listener((zone) => zone.sv === this.held.sv || this.zoneAgrees(zone), this.held.sv);
  }

  /**
   * Brings the sight up to date: on entering the map, and on Refresh. A fetch already on its
   * way is shared rather than doubled.
   *
   * Never rejects: the map calls it without waiting (`void`), so a failed
   * `/worldmapv2/sight` (offline, a timeout, a server error) used to surface
   * as an unhandled rejection in the error reports (beta 9 audit, 21 Nov
   * 2026). A failure keeps the sight already held; the next zone fetch's `sv`
   * or the next Refresh asks again.
   */
  refresh(): Promise<void> {
    this.stopGathering();
    this.pending ??= this.fetchNow()
      .catch(() => undefined)
      .finally(() => {
        this.pending = null;
      });
    return this.pending;
  }

  private pending: Promise<void> | null = null;

  private async fetchNow(): Promise<void> {
    let have = this.held.sv;
    for (let tries = 0; tries < MAX_TRIES; tries++) {
      const answer = await this.fetcher(have);
      if (answer.sv === this.held.sv) return;
      // A push moved the sight on while the answer travelled: it starts from what is no longer held.
      if (have !== "" && have !== this.held.sv) {
        have = this.held.sv;
        continue;
      }
      if (this.apply(answer)) return;
      // Put together wrongly (a bug, or one set in 10^19): start from nothing.
      if (have === "") return;
      have = "";
    }
  }

  /**
   * Call with the `sv` of any answer (a zone's, the live map's). When it is not the one held, the
   * sight is brought up to date: at once for the player's own change, and for a mate's once the
   * changes have gathered, so the fog edge never lags for long behind what a zone already noticed.
   */
  async syncVersion(sv: string | undefined): Promise<void> {
    if (sv === undefined || sv === this.held.sv) return;
    if (this.pending) {
      await this.pending;
      if (sv === this.held.sv) return;
    }
    if (isOwnChange(this.held.sv, sv)) {
      await this.refresh();
      return;
    }
    if (!this.listener) return;
    this.gathering ??= setTimeout(() => void this.refresh(), GATHER_MS);
  }

  private gathering: ReturnType<typeof setTimeout> | null = null;

  private stopGathering(): void {
    if (this.gathering !== null) clearTimeout(this.gathering);
    this.gathering = null;
  }

  /** A change pushed by the live map: taken as it is when it starts from the sight held, else asked for. */
  take(push: SightPush): void {
    if (push.sv === this.held.sv) {
      this.stopGathering();
      return;
    }
    if (push.from !== undefined && push.from === this.held.sv && this.apply(push)) {
      this.stopGathering();
      return;
    }
    void this.askFor(push.sv);
  }

  /** Asks for the sight now, after a fetch on its way that may have been answered before `sv`. */
  private async askFor(sv: string): Promise<void> {
    if (this.pending) await this.pending;
    if (sv !== this.held.sv) await this.refresh();
  }

  /**
   * Whether a cell is inside this sight: own and alliance circles, or an always-visible base.
   * Cells past the world's edge are the ones they wrap to, as the server cuts a zone.
   *
   * A lookup in the cells the sight lights, worked out once per sight (bug #120): building one
   * chunk of fog asks this 700 times.
   */
  isCellVisible(x: number, y: number): boolean {
    if (!Number.isInteger(x) || !Number.isInteger(y) || !this.loaded) return false;
    return this.litCells()[cellNumber(wrapTo(x, WORLD_WIDTH), wrapTo(y, WORLD_HEIGHT))] === 1;
  }

  /** One flag per world cell, 1 when lit; built at the first question after the sight or hex shape changes. */
  private litCells(): Uint8Array {
    const shape = hexShape();
    if (this.lit?.held !== this.held || this.lit.shape !== shape) {
      this.lit = { held: this.held, shape, cells: lightCells(this.held, shape) };
    }
    return this.lit.cells;
  }

  private lit: { held: Held; shape: HexShape; cells: Uint8Array } | null = null;

  /**
   * Whether every cell a zone's `getarea` response would cover is outside
   * this sight, so the zone is safe to never request (`fog-of-war.md` §6).
   *
   * Answers false before the sight itself has loaded: fetching normally
   * until then is what lets the map's opening view fill in at all, rather
   * than every zone looking fogged for the one round trip `/worldmapv2/sight`
   * takes.
   *
   * A lookup in the zones the sight touches, worked out once per sight: the
   * map asks this for every unloaded zone on screen several times a second,
   * and a fully fogged zone is never loaded, so it is asked again forever.
   */
  isZoneFullyFogged(zone: ZoneRef): boolean {
    if (!this.loaded) return false;
    const index = gridZoneIndex(zone);
    if (index < 0) return this.isZoneFullyFoggedByScan(zone);
    const cells = this.litCells();
    if (this.zones?.cells !== cells) this.zones = { cells, touched: zonesHolding((cell) => cells[cell] === 1) };
    return this.zones.touched[index] === 0;
  }

  private zones: { cells: Uint8Array; touched: Uint8Array } | null = null;

  /**
   * The brute-force form of `isZoneFullyFogged`, for a zone off the world's zone grid, and the
   * reference the lookup is tested against.
   */
  isZoneFullyFoggedByScan(zone: ZoneRef): boolean {
    if (!this.loaded) return false;

    for (let dx = 0; dx <= AREA_ZONE_SIZE; dx++) {
      for (let dy = 0; dy <= AREA_ZONE_SIZE; dy++) {
        if (this.isCellVisible(zone.originX + dx, zone.originY + dy)) return false;
      }
    }
    return true;
  }

  /** Whether a zone's cells are fogged exactly where this sight is dark. */
  private zoneAgrees({ originX, originY, data }: SightZone): boolean {
    if (!data) return false;
    for (let x = originX; x <= originX + AREA_ZONE_SIZE; x++) {
      for (let y = originY; y <= originY + AREA_ZONE_SIZE; y++) {
        const cell = data[String(x)]?.[String(y)];
        const fogged = typeof cell === "object" && cell !== null && "fog" in cell;
        if (fogged === this.isCellVisible(x, y)) return false;
      }
    }
    return true;
  }

  /** Moves to the sight the answer makes of the one held. False, with nothing changed, when it does not add up. */
  private apply(answer: SightAnswer): boolean {
    const previous = this.held;
    const next = "sources" in answer ? fromLists(answer) : changed(previous, answer);
    if (!next) return false;
    if (next.sv === previous.sv) return true;

    const before = this.loaded && this.listener ? this.litCells() : null;
    this.held = next;
    if (next.own !== previous.own) {
      this.ownSources = [...next.own].map((base) => ({ ...baseOfNumber(base), kind: "own" as const }));
    }
    if (next.att !== previous.att) this.attackerCells = [...next.att].map(cellOfNumber);
    if (!this.listener) {
      this.unheard = true;
      return true;
    }

    // The zones holding a cell that lit or went dark; not known on the first sight.
    const after = this.litCells();
    const touched = before && zonesHolding((cell) => before[cell] !== after[cell]);
    this.listener((zone) => {
      // Cut to this very sight (a zone that landed after the change).
      if (zone.sv !== undefined && zone.sv === next.sv) return true;
      const index = gridZoneIndex(zone);
      if (touched && zone.sv === previous.sv && index >= 0 && touched[index] === 0) return true;
      // Cut to a sight this map never held (one of several gathered changes): its own cells tell.
      return zone.sv !== previous.sv && this.zoneAgrees(zone);
    }, next.sv);
    return true;
  }
}

/** A set with an answer's numbers toggled; the same set when the answer leaves it out. */
const toggled = (set: ReadonlySet<number>, part: SightPart | undefined, limit: number): ReadonlySet<number> => {
  if (!part) return set;
  const next = new Set(part.w ? [] : set);
  decodeNumbers(part.d, limit, (n) => {
    if (!next.delete(n)) next.add(n);
  });
  return next;
};

const versionOf = (set: ReadonlySet<number>): string => {
  const sum = new SetSum();
  for (const n of set) sum.add(n);
  return sum.version;
};

/** The sight an answer makes of the one held, or null when the sets do not have the versions it names. */
const changed = (held: Held, answer: SightChanges): Held | null => {
  const versions = readSightVersion(answer.sv);
  if (!versions) return null;
  try {
    const own = toggled(held.own, answer.own, BASE_NUMBERS);
    const att = toggled(held.att, answer.att, WORLD_CELLS);
    let { ally, allySum } = held;
    if (answer.ally) {
      const fresh = answer.ally.w || !ally;
      const cells = fresh ? new Uint8Array(WORLD_CELLS) : ally!.slice();
      const sum = new SetSum(fresh ? undefined : allySum);
      decodeNumbers(answer.ally.d, WORLD_CELLS, (cell) => {
        cells[cell] = cells[cell] === 1 ? 0 : 1;
        if (cells[cell] === 1) sum.add(cell);
        else sum.remove(cell);
      });
      ally = cells;
      allySum = sum;
    }
    if (versions.ally === NO_ALLIANCE) {
      ally = null;
      allySum = new SetSum();
    } else if (allySum.version !== versions.ally) return null;
    if (own !== held.own && versionOf(own) !== versions.own) return null;
    if (att !== held.att && versionOf(att) !== versions.att) return null;
    return { sv: answer.sv, own, att, ally, allySum };
  } catch {
    return null;
  }
};

/** A whole answer from a server from before changes were sent (the moment of a release): the lists, made into the sets. */
const fromLists = ({ sv, sources, revealed }: SightResponse): Held => {
  const own = new Set<number>();
  const ally = new Uint8Array(WORLD_CELLS);
  const shape = hexShape();
  for (const source of sources) {
    if (!isWorldCell(source.x, source.y)) continue;
    if (source.kind === "own") own.add(baseNumber(source.x, source.y, source.reach));
    else lightCircle(ally, source, shape);
  }
  const att = new Set(revealed.filter(({ x, y }) => isWorldCell(x, y)).map(({ x, y }) => cellNumber(x, y)));
  return { sv, own, att, ally, allySum: new SetSum() };
};

/** The world copies a zone's cover can reach past the edge. */
const wrapTo = (value: number, size: number): number => ((value % size) + size) % size;

/** Lights every cell within `reach` steps of a base, across the world's edges, exactly as `inReach` says. */
const lightCircle = (lit: Uint8Array, base: { x: number; y: number; reach: number }, shape: HexShape): void => {
  const reach = Math.floor(base.reach);
  if (!(reach > 0)) return; // `inReach`: no reach lights nothing
  const q0 = axialQ(base.x, base.y, shape);
  const r0 = axialR(base.x, base.y, shape);
  for (let dq = -reach; dq <= reach; dq++) {
    const from = Math.max(-reach, -dq - reach);
    const to = Math.min(reach, -dq + reach);
    for (let dr = from; dr <= to; dr++) {
      const q = q0 + dq;
      const r = r0 + dr;
      const x = shape === "pointy" ? q + (r - (r & 1)) / 2 : q;
      const y = shape === "pointy" ? r : r + (q - (q & 1)) / 2;
      lit[cellNumber(wrapTo(x, WORLD_WIDTH), wrapTo(y, WORLD_HEIGHT))] = 1;
    }
  }
};

/** Every world cell a sight lights, giving exactly the shared rule's answers (`Sight.test.ts` compares them). */
const lightCells = (held: Held, shape: HexShape): Uint8Array => {
  const lit = held.ally ? held.ally.slice() : new Uint8Array(WORLD_CELLS);
  for (const number of held.own) {
    const base = baseOfNumber(number);
    lit[cellNumber(base.x, base.y)] = 1;
    lightCircle(lit, base, shape);
  }
  for (const cell of held.att) lit[cell] = 1;
  return lit;
};

/**
 * A zone's slot in the lookup, or -1 for a zone off the world's zone grid
 * (an origin that is not a whole multiple of the zone size inside the
 * world), which the scan answers instead.
 */
const gridZoneIndex = (zone: ZoneRef): number => {
  const zx = zone.originX / AREA_ZONE_SIZE;
  const zy = zone.originY / AREA_ZONE_SIZE;
  if (!Number.isInteger(zx) || !Number.isInteger(zy)) return -1;
  if (zx < 0 || zy < 0 || zx >= ZONE_COLUMNS || zy >= ZONE_ROWS) return -1;
  return zx * ZONE_ROWS + zy;
};

/**
 * One flag per zone of the world's zone grid: 1 when a cell its `getarea` covers is `wanted`. A
 * zone covers its 10 x 10 cells and the first column and row after them (wrapping), so a cell on a
 * zone's first column or row counts for the zone before as well.
 */
const zonesHolding = (wanted: (cell: number) => boolean): Uint8Array => {
  const zones = new Uint8Array(ZONE_COLUMNS * ZONE_ROWS);
  for (let x = 0; x < WORLD_WIDTH; x++) {
    const zx = Math.floor(x / AREA_ZONE_SIZE);
    const beforeX = x % AREA_ZONE_SIZE === 0 ? (zx + ZONE_COLUMNS - 1) % ZONE_COLUMNS : zx;
    for (let y = 0; y < WORLD_HEIGHT; y++) {
      if (!wanted(cellNumber(x, y))) continue;
      const zy = Math.floor(y / AREA_ZONE_SIZE);
      const beforeY = y % AREA_ZONE_SIZE === 0 ? (zy + ZONE_ROWS - 1) % ZONE_ROWS : zy;
      zones[zx * ZONE_ROWS + zy] = 1;
      zones[beforeX * ZONE_ROWS + zy] = 1;
      zones[zx * ZONE_ROWS + beforeY] = 1;
      zones[beforeX * ZONE_ROWS + beforeY] = 1;
    }
  }
  return zones;
};
