import { Assets, Rectangle, Texture } from "pixi.js";
import { artUrl } from "@/artUrl";
import { raidSheetQueue, type SheetLoader } from "@/game/attack/sheetQueue";

/**
 * The Christmas present's giant (beta 13) is an ordinary Pokey drawn twelve
 * times as big, and the ordinary sheet is a blur at that size. These are the
 * same frames at sixteen times Flash's size (`web/tools/giant-pokey-kit`),
 * drawn for the giant alone and fetched only once a present is unwrapped.
 *
 * Every Modern heading is a file of its own: the giant comes from the east and
 * shows five or six of the thirty in a fight, and all of them at once would be
 * more than a phone can hold. Classic's thirty single poses fit in one.
 */
const ROOT = artUrl("/assets/monsters/giant-pokey/");

/** One file: which cells of the Pokey's own sheet it holds, and how they lie in it, in that sheet's px. */
interface GiantFile {
  readonly url: string;
  readonly across: number;
  readonly index: number;
  /** The ordinary cell, and the part of it the file keeps. */
  readonly cell: { readonly width: number; readonly height: number };
  readonly kept: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
}

/** Where the giant's cell `(column, row)` of the Pokey's sheet is found. */
export const giantCell = (classic: boolean, column: number, row: number): GiantFile =>
  classic
    ? {
        url: `${ROOT}classic@16x.webp`,
        across: 6,
        index: column,
        cell: { width: 24, height: 21 },
        kept: { x: 0, y: 0, width: 24, height: 21 },
      }
    : {
        url: `${ROOT}modern-${String(column).padStart(2, "0")}@16x.webp`,
        across: 4,
        index: row,
        cell: { width: 36, height: 29 },
        kept: { x: 3, y: 4, width: 24, height: 25 },
      };

/** The headings it walks in on most yards: west along the road, then up or down to the first building. */
const USUAL_HEADINGS = [17, 18, 22, 23, 21, 19, 15];

/**
 * How many files are held at once, each about 10 MB of graphics memory: the
 * giant spins through most headings when defenders crowd it, and the one it
 * showed longest ago makes room (the browser still has it if it turns back).
 */
export const GIANT_FILES_HELD = 8;

/** What {@link warmGiantPokey} asked for and no fight has given back yet. */
const warmed = new Set<string>();

const queued: SheetLoader = (url, want) => raidSheetQueue.load(url, want);

/** Starts fetching the giant's usual pictures; called when the present is unwrapped, never before. */
export const warmGiantPokey = (classic: boolean, load: SheetLoader = queued): string[] => {
  const urls = [...new Set(USUAL_HEADINGS.map((column) => giantCell(classic, column, 0).url))];
  for (const url of urls) {
    warmed.add(url);
    load(url).catch(() => {});
  }
  return urls;
};

/** The giant's textures, made as it turns. */
export class GiantPokeyTextures {
  private readonly sources = new Map<string, Texture | null>();
  private readonly cells = new Map<string, Texture>();
  private destroyed = false;

  constructor(
    private readonly load: SheetLoader = queued,
    private readonly unload: (url: string) => unknown = (url) => Assets.unload(url),
  ) {}

  /**
   * The picture for cell `(column, row)` of the Pokey's sheet, the same size
   * and place as the ordinary cell; null until it is in (or if it never
   * comes), when the ordinary one is drawn.
   */
  frame(classic: boolean, column: number, row: number): Texture | null {
    const { url, across, index, cell, kept } = giantCell(classic, column, row);
    const key = `${url}:${index}`;
    const source = this.source(url);
    const made = this.cells.get(key);
    if (made) return made;
    if (!source) return null;
    const texture = new Texture({
      source: source.source,
      frame: new Rectangle(
        (index % across) * kept.width,
        Math.floor(index / across) * kept.height,
        kept.width,
        kept.height,
      ),
      orig: new Rectangle(0, 0, cell.width, cell.height),
      trim: new Rectangle(kept.x, kept.y, kept.width, kept.height),
    });
    this.cells.set(key, texture);
    return texture;
  }

  /** Gives the graphics memory back: the pictures are not wanted again. */
  destroy(): void {
    this.destroyed = true;
    for (const [url, source] of this.sources) {
      if (source) this.drop(url);
      warmed.delete(url);
    }
    this.sources.clear();
    // Fetched ahead, and the giant never turned that way.
    for (const url of warmed) this.drop(url);
    warmed.clear();
  }

  private source(url: string): Texture | null {
    const known = this.sources.get(url);
    if (known !== undefined) {
      // The latest shown goes last, so the first is the one to let go.
      this.sources.delete(url);
      this.sources.set(url, known);
      return known;
    }
    this.sources.set(url, null);
    this.load(url)
      .then((texture) => {
        if (this.destroyed) this.drop(url);
        else {
          this.sources.set(url, texture);
          this.makeRoom();
        }
      })
      .catch(() => {});
    return null;
  }

  /** Lets go of the files shown longest ago, past {@link GIANT_FILES_HELD}. */
  private makeRoom(): void {
    const held = [...this.sources].filter(([, source]) => source !== null).map(([url]) => url);
    for (const url of held.slice(0, Math.max(0, held.length - GIANT_FILES_HELD))) {
      this.sources.delete(url);
      warmed.delete(url);
      this.drop(url);
    }
  }

  /** Destroys the file's cells and unloads it. */
  private drop(url: string): void {
    for (const [key, cell] of this.cells) {
      if (!key.startsWith(`${url}:`)) continue;
      cell.destroy(false);
      this.cells.delete(key);
    }
    void Promise.resolve(this.unload(url)).catch(() => {});
  }
}
