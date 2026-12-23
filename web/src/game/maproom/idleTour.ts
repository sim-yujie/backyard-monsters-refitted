import { hexShape, type OffsetCell } from "@/game/HexGrid";
import { hexDistance } from "./rules/range";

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
 * is the short way round, across the world's edge too, as the map's camera goes there (`wrap.ts`).
 *
 * The run outlasts the map (owner, 9 Dec 2026, Review Desk: "remember it until I turn it off"):
 * leaving for an outpost and coming back goes on from the same "3 of N" ({@link rememberIdleRun}).
 * It is kept for the page's life and for one account, like the map's camera (`mapFocus.ts`); a
 * reload starts a new lap. Only "Only idle workers" itself outlasts a reload (`mapFilter.ts`).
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

/** Where a run stands: the outposts shown this lap and the last one, as `col,row` keys. */
export interface IdleRun {
  readonly shown: readonly string[];
  readonly last: string | null;
}

const keyOf = (cell: OffsetCell): string => `${cell.col},${cell.row}`;

const distanceTo = (from: OffsetCell, to: OffsetCell): number =>
  hexDistance({ x: from.col, y: from.row }, { x: to.col, y: to.row }, hexShape());

/** The stop nearest `from`; a tie goes to the name, then the cell, so the order never wobbles. */
const nearest = (stops: readonly IdleStop[], from: OffsetCell): IdleStop => {
  let best = stops[0]!;
  let bestDistance = distanceTo(from, best.cell);
  for (const stop of stops.slice(1)) {
    const distance = distanceTo(from, stop.cell);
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

  /** Where the run stands, to pick it up again on the next visit ({@link restore}). */
  snapshot(): IdleRun {
    return { shown: [...this.shown], last: this.last };
  }

  /**
   * Picks a run up where {@link snapshot} left it. Call it once the idle outposts are known
   * ({@link setIdle}): an outpost no longer idle is dropped, as it would have left the run.
   */
  restore(run: IdleRun): void {
    const idle = new Set(this.idle.map(({ cell }) => keyOf(cell)));
    this.shown.clear();
    for (const key of run.shown) if (idle.has(key)) this.shown.add(key);
    this.last = run.last;
  }
}

/** A run left on the map, for one account: its main yard's base id, and where the camera stood. */
export interface KeptIdleRun {
  readonly yard: string;
  readonly run: IdleRun;
  /** Where the last press left the camera, so a press right after coming back goes on from that outpost. */
  readonly stop: { readonly cell: OffsetCell; readonly x: number; readonly y: number } | null;
}

let kept: KeptIdleRun | null = null;

/** Records the run as the player leaves the map. */
export const rememberIdleRun = (next: KeptIdleRun): void => {
  kept = next;
};

/** The run this account left on the map, or null: none yet, or another account's. */
export const recallIdleRun = (yard: string): KeptIdleRun | null => (kept?.yard === yard ? kept : null);

/** Forgets the kept run (tests). */
export const forgetIdleRun = (): void => {
  kept = null;
};
