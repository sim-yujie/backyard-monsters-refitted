import { Assets, Rectangle, Sprite, Texture, type Container } from "pixi.js";
import type { Rect } from "@/game/yard/YardGrid";
import { artUrl } from "../../artUrl";

/**
 * The goo stuck on a tower or bunker while a Goo Jam holds it (owner, 22 Dec
 * 2026, beta 13): a thick cap with drips over the building's picture and a
 * puddle round its foot. No countdown and no ring (owner): the goo is there
 * while the jam lasts and slides off when it ends. Drawing only: the engine
 * says which buildings are jammed (`Battle.abilityMarks().jammed`).
 *
 * Each look has a painted sheet of its own, three caps and the puddle in a
 * row. Two still sprites a building, so it costs the same at Quality Low.
 */

/** One sheet cell, in the sheet's pixels (`web/tools/goo-jam/make_sheet.py`). */
export const JAM_CELL = { width: 200, height: 200 } as const;
/** The caps in the sheet, before the puddle's cell. */
export const JAM_CAPS = 3;

/** Battle ticks the goo takes to slop on, and to slide off once the jam ends. */
export const JAM_ON_TICKS = 16;
export const JAM_OFF_TICKS = 40;

export const jamSheetUrl = (classic: boolean): string =>
  artUrl(`/assets/effects/goo-jam.${classic ? "classic" : "modern"}.webp`);

/** What the goo needs from the battle layer. */
export interface JamFxHost {
  /** The depth-sorted building container: a cap sits on its tower, and a monster in front covers both. */
  among(): Container;
  /** On the ground, under the buildings, where the puddles lie. */
  ground(): Container;
  /** The world box a building's picture fills now and the depth key just over it, or null while it has none. */
  pictureOf(id: number): { readonly box: Rect; readonly depth: number } | null;
}

interface Stuck {
  readonly cap: Sprite;
  readonly puddle: Sprite;
  readonly box: Rect;
  readonly from: number;
  /** The tick the jam was gone, or null while it holds. */
  goneAt: number | null;
}

/** Where the cap sits over a picture: its top edge a little above, most of its width. */
export const capBox = (box: Rect): Rect => {
  const size = Math.min(box.width * 1.05, box.height * 1.1);
  return { x: box.x + (box.width - size) / 2, y: box.y - size * 0.04, width: size, height: size };
};

/** The puddle round the foot: as wide as the picture and a bit, half as tall. */
export const puddleBox = (box: Rect): Rect => {
  const width = box.width * 1.3;
  return {
    x: box.x + (box.width - width) / 2,
    y: box.y + box.height - width * 0.62,
    width,
    height: width,
  };
};

export class JamFx {
  private readonly stuck = new Map<number, Stuck>();
  private cells: Texture[] | null = null;
  private asked = false;
  private destroyed = false;

  constructor(
    private readonly host: JamFxHost,
    private readonly options: {
      readonly classic: boolean;
      readonly reducedMotion?: boolean;
      readonly load?: (url: string) => Promise<Texture>;
    },
  ) {}

  /** The buildings with goo on them, still sliding off ones too. */
  get shown(): readonly number[] {
    return [...this.stuck.keys()].sort((one, other) => one - other);
  }

  /** Fetches the sheet ahead of the first jam: a Goo Jam is on its way down. */
  prepare(): void {
    if (this.asked) return;
    this.asked = true;
    const load = this.options.load ?? ((url: string) => Assets.load<Texture>(url));
    load(jamSheetUrl(this.options.classic))
      .then((sheet) => {
        if (this.destroyed) return;
        this.cells = Array.from(
          { length: JAM_CAPS + 1 },
          (_, at) =>
            new Texture({
              source: sheet.source,
              frame: new Rectangle(at * JAM_CELL.width, 0, JAM_CELL.width, JAM_CELL.height),
            }),
        );
      })
      .catch((caught: unknown) => console.warn("The Goo Jam sheet did not load.", caught));
  }

  /** Follows the battle: `jammed` as it is at `tick`; a `standing` test drops a fallen one at once. */
  update(jammed: readonly number[], tick: number, standing: (id: number) => boolean): void {
    if (jammed.length === 0 && this.stuck.size === 0) return;
    this.prepare();
    const now = new Set(jammed);
    if (this.cells) {
      for (const id of now) {
        const held = this.stuck.get(id);
        if (held) held.goneAt = null;
        else this.stick(id, tick);
      }
    }
    for (const [id, held] of this.stuck) {
      if (!now.has(id)) held.goneAt ??= tick;
      const off = held.goneAt === null ? 0 : (tick - held.goneAt) / JAM_OFF_TICKS;
      if (!standing(id) || off >= 1 || (off > 0 && this.options.reducedMotion)) {
        held.cap.destroy();
        held.puddle.destroy();
        this.stuck.delete(id);
        continue;
      }
      this.place(held, tick, off);
    }
  }

  destroy(): void {
    this.destroyed = true;
    for (const held of this.stuck.values()) {
      held.cap.destroy();
      held.puddle.destroy();
    }
    this.stuck.clear();
    for (const cell of this.cells ?? []) cell.destroy(false);
    this.cells = null;
  }

  private stick(id: number, tick: number): void {
    const spot = this.host.pictureOf(id);
    const cells = this.cells;
    if (!spot || !cells) return;
    const cap = new Sprite(cells[id % JAM_CAPS]);
    const puddle = new Sprite(cells[JAM_CAPS]);
    for (const sprite of [cap, puddle]) sprite.eventMode = "none";
    cap.zIndex = spot.depth;
    this.host.among().addChild(cap);
    this.host.ground().addChild(puddle);
    this.stuck.set(id, { cap, puddle, box: spot.box, from: tick, goneAt: null });
  }

  /** On: it runs down from the top. Off: it slides down and fades. */
  private place(held: Stuck, tick: number, off: number): void {
    const on = this.options.reducedMotion
      ? 1
      : Math.min(1, Math.max(0, (tick - held.from) / JAM_ON_TICKS));
    const cap = capBox(held.box);
    held.cap.setSize(cap.width, cap.height * (0.35 + 0.65 * on));
    held.cap.position.set(cap.x, cap.y + cap.height * 0.35 * off);
    held.cap.alpha = 1 - off;
    const puddle = puddleBox(held.box);
    const grown = 0.4 + 0.6 * on;
    held.puddle.setSize(puddle.width * grown, puddle.height * grown);
    held.puddle.position.set(
      puddle.x + (puddle.width * (1 - grown)) / 2,
      puddle.y + (puddle.height * (1 - grown)) / 2,
    );
    held.puddle.alpha = 1 - off;
  }
}
