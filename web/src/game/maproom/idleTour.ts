import { HexGrid, type OffsetCell } from "@/game/HexGrid";

/**
 * "Next idle" on the map's filter (owner, 9 Dec 2026: "what if there are 300 outposts?"): each
 * press goes to an own outpost whose worker is free, nearest first, with a count like "3 of 300".
 *
 * Nearest is measured from the middle of the map at the moment of the press, so a run is a chain
 * of short hops (after a jump the middle is the outpost just shown), and a player who pans
 * somewhere else between presses goes on from where they are looking. Each outpost is shown once
 * a lap; when every idle one has been shown, a new lap starts (not on the one just shown, which
 * would leave the map where it is).
 *
 * The idle set is the map's own and changes under a run: an outpost whose worker got busy leaves
 * the run (and the count), one whose worker came free joins the ones still to show. The distance
 * is the plain hex distance, not wrapped round the world's edge, because the map's camera does
 * not wrap either.
 */

export interface IdleStop {
  readonly cell: OffsetCell;
  /** The outpost's name, or "240, 209" when it has none. */
  readonly label: string;
}

/** Where a press went: the outpost, and "position of total" for the count. */
export interface IdleTourStep {
  readonly stop: IdleStop;
  readonly position: number;
  readonly total: number;
}

const keyOf = (cell: OffsetCell): string => `${cell.col},${cell.row}`;

/** The stop nearest `from`; a tie goes to the name, then the cell, so the order never wobbles. */
const nearest = (stops: readonly IdleStop[], from: OffsetCell): IdleStop => {
  let best = stops[0]!;
  let bestDistance = HexGrid.distance(from, best.cell);
  for (const stop of stops.slice(1)) {
    const distance = HexGrid.distance(from, stop.cell);
    if (distance < bestDistance || (distance === bestDistance && compareStops(stop, best) < 0)) {
      best = stop;
      bestDistance = distance;
    }
  }
  return best;
};

const compareStops = (a: IdleStop, b: IdleStop): number =>
  a.label.localeCompare(b.label) || a.cell.col - b.cell.col || a.cell.row - b.cell.row;

export class IdleTour {
  private idle: readonly IdleStop[] = [];
  /** The outposts shown this lap, still idle. */
  private readonly shown = new Set<string>();
  /** The last outpost shown, so a new lap does not start on it. */
  private last: string | null = null;

  /** The idle outposts now. Ones no longer idle leave the run; new ones are still to show. */
  setIdle(idle: readonly IdleStop[]): void {
    this.idle = idle;
    const now = new Set(idle.map(({ cell }) => keyOf(cell)));
    for (const key of this.shown) if (!now.has(key)) this.shown.delete(key);
  }

  /** How many outposts are idle now. */
  get total(): number {
    return this.idle.length;
  }

  /** How many of them this lap has shown: 0 before the first press. */
  get position(): number {
    return this.shown.size;
  }

  /** The next outpost to show, from the map's middle `from`; null when none is idle. */
  next(from: OffsetCell): IdleTourStep | null {
    if (this.idle.length === 0) return null;
    let left: readonly IdleStop[] = this.idle.filter(({ cell }) => !this.shown.has(keyOf(cell)));
    if (left.length === 0) {
      this.shown.clear();
      left = this.idle.length > 1 ? this.idle.filter(({ cell }) => keyOf(cell) !== this.last) : this.idle;
    }
    const stop = nearest(left, from);
    const key = keyOf(stop.cell);
    this.shown.add(key);
    this.last = key;
    return { stop, position: this.shown.size, total: this.idle.length };
  }

  /** An idle outpost the player jumped to by its own button: shown, so Next goes on from it. */
  markShown(cell: OffsetCell): void {
    const key = keyOf(cell);
    if (!this.idle.some((stop) => keyOf(stop.cell) === key)) return;
    if (this.shown.size === this.idle.length) this.shown.clear();
    this.shown.add(key);
    this.last = key;
  }

  /** Back to before the first press. */
  reset(): void {
    this.shown.clear();
    this.last = null;
  }
}
