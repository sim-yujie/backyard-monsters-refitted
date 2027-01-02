import { inReach, type HexShape } from "../game-rules/maproom/range.js";
import {
  BASE_NUMBERS,
  NO_ALLIANCE,
  WORLD_CELLS,
  baseOfNumber,
  cellNumber,
  decodeNumbers,
  readSightVersion,
  versionOfNumbers,
  type SightChanges,
  type SightPart,
} from "../game-rules/maproom/sightCells.js";

/**
 * A map's copy of its player's sight, put together from nothing but the
 * answers it was sent (`SightChanges`), for checking it against the rule. The
 * plain form of what `web/src/game/maproom/Sight.ts` does.
 */
export class SightCopy {
  sv = "";
  readonly own = new Set<number>();
  readonly att = new Set<number>();
  readonly ally = new Set<number>();
  /** Sets received whole, and bytes received. */
  wholes = 0;
  bytes = 0;

  apply(changes: SightChanges): void {
    this.bytes += JSON.stringify(changes).length;
    this.toggle(this.own, changes.own, BASE_NUMBERS);
    this.toggle(this.att, changes.att, WORLD_CELLS);
    this.toggle(this.ally, changes.ally, WORLD_CELLS);
    this.sv = changes.sv;
    const versions = readSightVersion(changes.sv);
    if (!versions) throw new Error(`not a sight version: ${changes.sv}`);
    const held = {
      own: versionOfNumbers(this.own),
      att: versionOfNumbers(this.att),
      ally: versions.ally === NO_ALLIANCE && !this.ally.size ? NO_ALLIANCE : versionOfNumbers(this.ally),
    };
    for (const set of ["own", "att", "ally"] as const) {
      if (held[set] !== versions[set]) throw new Error(`${set} is ${held[set]}, the server says ${versions[set]}`);
    }
  }

  private toggle(set: Set<number>, part: SightPart | undefined, limit: number): void {
    if (!part) return;
    if (part.w) {
      set.clear();
      this.wholes += 1;
    }
    decodeNumbers(part.d, limit, (n) => {
      if (!set.delete(n)) set.add(n);
    });
  }

  /** Whether a cell of the world is lit. */
  lit(x: number, y: number, shape: HexShape): boolean {
    const cell = cellNumber(x, y);
    if (this.ally.has(cell) || this.att.has(cell)) return true;
    for (const number of this.own) {
      const base = baseOfNumber(number);
      if ((base.x === x && base.y === y) || inReach(base, { x, y }, base.reach, shape)) return true;
    }
    return false;
  }
}
