import { inReach, type HexShape, type RangeCell } from "@/game/maproom/rules/range";
import { isVisible, type SightSource } from "@/game/maproom/rules/sight";
import {
  NO_ALLIANCE,
  baseNumber,
  cellNumber,
  encodeNumbers,
  readSightVersion,
  sightVersion,
  versionOfNumbers,
  type SightChanges,
  type SightPart,
} from "@/game/maproom/rules/sightCells";

/** What a player's sight is made of, the plain way the rule takes it. */
export interface SightWorld {
  own: readonly SightSource[];
  /** Every mate's circles; null outside an alliance. */
  mates?: readonly SightSource[] | null;
  attackers?: readonly RangeCell[];
}

const wrap = (n: number): number => ((n % 800) + 800) % 800;

/** Every cell some circles light, asked of the rule cell by cell, each circle's own cell included. */
const litBy = (sources: readonly SightSource[], shape: HexShape): number[] => {
  const lit = new Set<number>();
  for (const source of sources) {
    lit.add(cellNumber(source.x, source.y));
    const box = source.reach + 2;
    for (let dx = -box; dx <= box; dx++) {
      for (let dy = -box; dy <= box; dy++) {
        const cell = { x: wrap(source.x + dx), y: wrap(source.y + dy) };
        if (inReach(source, cell, source.reach, shape)) lit.add(cellNumber(cell.x, cell.y));
      }
    }
  }
  return [...lit];
};

const sorted = (numbers: Iterable<number>): number[] => [...new Set(numbers)].sort((a, b) => a - b);

/**
 * The server's side of a sight, for tests of what the map makes of its answers:
 * every set it ever had is remembered by version, and an answer toggles what
 * differs from the one the map holds (`server/src/services/maproom/sight/`).
 */
export class SightServer {
  sv = "";
  private sets: Record<"own" | "att" | "ally", number[]> = { own: [], att: [], ally: [] };
  private readonly known = new Map<string, number[]>();

  constructor(private world: SightWorld, private readonly shape: HexShape = "flat") {
    this.set(world);
  }

  /** The sight is this from now on. Returns its version. */
  set(world: SightWorld): string {
    this.world = world;
    this.sets = {
      own: sorted(world.own.map(({ x, y, reach }) => baseNumber(x, y, reach))),
      att: sorted((world.attackers ?? []).map(({ x, y }) => cellNumber(x, y))),
      ally: world.mates ? sorted(litBy([...world.own, ...world.mates], this.shape)) : [],
    };
    const versions = {
      own: versionOfNumbers(this.sets.own),
      att: versionOfNumbers(this.sets.att),
      ally: world.mates ? versionOfNumbers(this.sets.ally) : NO_ALLIANCE,
    };
    for (const name of ["own", "att", "ally"] as const) this.known.set(`${name}:${versions[name]}`, this.sets[name]);
    this.sv = sightVersion(versions);
    return this.sv;
  }

  /** A restart: older sights are not known any more. */
  forget(): void {
    this.known.clear();
    this.set(this.world);
  }

  answer(have: string): SightChanges {
    const held = readSightVersion(have);
    const now = readSightVersion(this.sv)!;
    const part = (name: "own" | "att" | "ally"): SightPart | undefined => {
      if (held?.[name] === now[name]) return undefined;
      const old = held ? this.known.get(`${name}:${held[name]}`) : undefined;
      const numbers = this.sets[name];
      if (!old || now.ally === NO_ALLIANCE) return { w: 1, d: encodeNumbers(numbers) };
      const [was, is] = [new Set(old), new Set(numbers)];
      return { d: encodeNumbers(sorted([...old.filter((n) => !is.has(n)), ...numbers.filter((n) => !was.has(n))])) };
    };
    const [own, att, ally] = [part("own"), part("att"), part("ally")];
    return { sv: this.sv, ...(own && { own }), ...(att && { att }), ...(ally && { ally }) };
  }

  /** The rule's own answer, over every circle and always-visible cell. */
  visible(x: number, y: number): boolean {
    const sources = [...this.world.own, ...(this.world.mates ?? [])];
    return isVisible({ x: wrap(x), y: wrap(y) }, sources, [...sources, ...(this.world.attackers ?? [])], this.shape);
  }
}
