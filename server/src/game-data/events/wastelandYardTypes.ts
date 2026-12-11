/**
 * The Frozen Wasteland's fixed yards as the owner keeps them (owner, 8 Dec 2026:
 * live yards copied read-only and anonymously, converted, then tuned in the
 * tribe yard editor's Wasteland mode).
 *
 * Wasteland yard `n` (1-43) is slot `n - 1` of `wastelandMap.ts` (base id
 * `300 + n`), and its layout id is `frost:<n>`. Since round 2 (owner, 11 Dec
 * 2026) only the Keeps (37-42) and the Ice Throne (43) have one, the same for
 * every player; Drift, Gate and Hollow are dealt per player from the pools
 * (`wastelandYardPools.ts`). Each saved yard is one small
 * file, `wasteland-yards/yard-NN.ts`, listed by that folder's `index.ts`
 * (`wastelandYards.ts` reads them). A file holds the yard's buildings only:
 * everything else (the loot, the plot) comes from the map when the yard is
 * served (`services/wasteland/wastelandLayouts.ts`).
 */

/** One building as a yard file keeps it. */
export interface WastelandYardBuilding {
  readonly X: number;
  readonly Y: number;
  readonly t: number;
  readonly l?: number;
  /** Fortification, 1-4 (its group's for the ring, `WASTELAND_LEVEL_GROUPS`); absent for none. */
  readonly fort?: number;
  readonly id: number;
}

export interface WastelandYard {
  /** 1-43: slot `n - 1`, base id `300 + n`. */
  readonly n: number;
  /** A short label ("Outer leaf, arm 1"; the owner may type their own). */
  readonly label: string;
  /**
   * Where it came from, with nothing that names a player: `live TH5 yard`
   * for a converted live yard, or the editor's last start.
   */
  readonly from: string;
  /** When it was saved, ISO time. */
  readonly savedAt: string;
  /** The yard's buildings, Frostmaw's defences already in (types 160-166). */
  readonly buildingdata: Readonly<Record<string, WastelandYardBuilding>>;
}

/** The folder the yard files live in, under `game-data/events/`. */
export const WASTELAND_YARD_FOLDER = "wasteland-yards";
