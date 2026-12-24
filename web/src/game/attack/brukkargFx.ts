import { Assets, Container, Graphics, Rectangle, Sprite, Texture } from "pixi.js";
import { classicLook } from "@/game/classicLook";
import type { CatapultAim, CreepSnapshot } from "@/game/combat/rules";
import { TICKS_PER_SECOND } from "@/game/combat/rules/stats";
import { yardLookQuality } from "@/game/smooth/yardLook";
import { VINE_STRIKE } from "@/game/yard/rootTowerArt";
import { YARD_TICK_HZ } from "@/game/yard/yardAnim";
import type { Point, YardBounds } from "@/game/yard/YardGrid";
import { artUrl } from "../../artUrl";

/**
 * How Brukkarg War looks in battle (owner, 23 Dec 2026; the rules are
 * `rules/brukkarg.ts`): the red circle his catapult draws before a shot, the
 * vines a Strangler Vine throws up round a monster's feet, and the poison mist
 * over his yards. Drawing only; nothing here reaches the battle.
 */

/* ── The catapult's red circle ─────────────────────────────────────────── */

const WARN_RED = 0xff2a1a;
/** Ticks the circle takes to fade once the shot is fired: as long as its twigs or pebbles rain down (`planBombRain`). */
export const WARN_FADE_TICKS = 380;
const PULSE_TICKS = 40;

export interface CatapultMark {
  readonly shot: CatapultAim;
  readonly at: Point;
  readonly rx: number;
  readonly ry: number;
}

/**
 * A circle of the shot's true reach, from the aim until it lands: filled on
 * the ground, its rim over the buildings too so a packed yard does not hide
 * it, and a second rim closing in on it as the three seconds run out.
 */
export class CatapultWarning {
  readonly ground = new Graphics();
  readonly rim = new Graphics();

  constructor(private readonly reducedMotion: boolean) {
    this.ground.eventMode = "none";
    this.rim.eventMode = "none";
  }

  draw(marks: readonly CatapultMark[], tick: number): void {
    this.ground.clear();
    this.rim.clear();
    for (const { shot, at, rx, ry } of marks) {
      if (tick < shot.aimedAt || tick > shot.firesAt + WARN_FADE_TICKS) continue;
      const fade = tick <= shot.firesAt ? 1 : 0.8 * (1 - (tick - shot.firesAt) / WARN_FADE_TICKS);
      const wave = this.reducedMotion ? 1 : 0.75 + 0.25 * Math.cos(((tick - shot.aimedAt) / PULSE_TICKS) * Math.PI * 2);
      this.ground.ellipse(at.x, at.y, rx, ry).fill({ color: WARN_RED, alpha: 0.26 * wave * fade });
      this.rim.ellipse(at.x, at.y, rx, ry).fill({ color: WARN_RED, alpha: 0.13 * wave * fade });
      this.rim.ellipse(at.x, at.y, rx, ry).stroke({ width: 7, color: 0x3a0000, alpha: 0.45 * fade });
      this.rim.ellipse(at.x, at.y, rx, ry).stroke({ width: 4, color: WARN_RED, alpha: (0.6 + 0.4 * wave) * fade });
      const left = Math.max(0, (shot.firesAt - tick) / Math.max(1, shot.firesAt - shot.aimedAt));
      if (left > 0 && !this.reducedMotion) {
        const closing = 1 - left;
        this.rim.ellipse(at.x, at.y, rx * closing, ry * closing).stroke({ width: 2.5, color: 0xffb0a0, alpha: 0.8 });
      }
    }
  }

  destroy(): void {
    this.ground.destroy();
    this.rim.destroy();
  }
}

/* ── The Strangler Vine's vines (`ROOT_TOWER_TYPE`) ────────────────────────────────────────────── */

/** Battle ticks to one of the yard's, in which the painted films are timed. */
const PER_YARD_TICK = TICKS_PER_SECOND / YARD_TICK_HZ;
const STRIKE_TICKS = VINE_STRIKE.ticks.map((ticks) => ticks * PER_YARD_TICK);
/**
 * Ticks from the hold, which is when the throw starts to show, until the
 * vines break the ground: the strike's hit. The rules hold the monster from
 * the first tick; only the picture waits.
 */
export const VINE_HIT_TICKS = STRIKE_TICKS.slice(0, VINE_STRIKE.hitCell).reduce((sum, ticks) => sum + ticks, 0);

/** The throw's cell `age` ticks in, or null before and after it. */
export const strikeCell = (age: number): number | null => {
  if (age < 0) return null;
  let left = age;
  const cell = STRIKE_TICKS.findIndex((ticks) => (left -= ticks) < 0);
  return cell < 0 ? null : cell;
};

/** The hold's cells: 0 to 5 grow in, 6 to 9 loop, and 5 to 0 sink back. */
const HOLD_CELLS = 10;
const GROW_CELLS = 6;
const GROW_TICKS = 2 * PER_YARD_TICK;
const LOOP_TICKS = 6 * PER_YARD_TICK;
/** Ticks the vines take to sink back. */
export const ROOT_DOWN_TICKS = GROW_CELLS * GROW_TICKS;

/** The hold's cell: `up` ticks since it broke the ground, `down` since it let go (null while it holds). */
export const holdCell = (up: number, down: number | null, still: boolean): number | null => {
  if (down !== null) {
    const cell = GROW_CELLS - 1 - Math.floor(down / GROW_TICKS);
    return still || cell < 0 ? null : Math.min(cell, Math.floor(up / GROW_TICKS));
  }
  if (still) return GROW_CELLS;
  if (up < 0) return null;
  const grown = Math.floor(up / GROW_TICKS);
  if (grown < GROW_CELLS) return grown;
  return GROW_CELLS + (Math.floor((up - ROOT_DOWN_TICKS) / LOOP_TICKS) % (HOLD_CELLS - GROW_CELLS));
};

/**
 * The two painted sheets, each behind or in front of the monster: a cell's
 * size, the point of it that sits on the ground and how far under the
 * monster's feet that is, all at scale 1 (`tools/root-tower/README.md`).
 */
const HOLD_SHEETS = {
  back: { width: 112, height: 78, anchorY: 72 / 78, drop: 11 },
  front: { width: 112, height: 30, anchorY: 24 / 30, drop: 28 },
} as const;
type HoldSheet = keyof typeof HOLD_SHEETS;
/** World px the vines are wide at scale 1, and how much wider than the monster they stand. */
const HOLD_WIDTH = 105;
const HOLD_SPREAD = 1.35;
const HOLD_SCALE_MIN = 0.28;
const HOLD_SCALE_MAX = 1;

/** The hold's cells, cut from the sheets of the look and Quality in use. */
export class HoldArt {
  private readonly cells: Partial<Record<HoldSheet, readonly Texture[]>> = {};
  private destroyed = false;

  constructor(load: (url: string) => Promise<Texture> = (url) => Assets.load<Texture>(url)) {
    const quality = yardLookQuality();
    const copy = quality === "high" ? "@2x" : quality === "medium" ? "@1.5x" : "@1x";
    for (const sheet of ["back", "front"] as const) {
      load(artUrl(`/assets/fx/stranglervine/hold-${sheet}.${classicLook() ? "classic" : "modern"}${copy}.webp`))
        .then((texture) => {
          if (!this.destroyed) this.cells[sheet] = this.cut(texture, sheet);
        })
        .catch((caught: unknown) => console.warn("The Strangler Vine's vines did not load.", caught));
    }
  }

  cell(sheet: HoldSheet, index: number): Texture | null {
    return this.cells[sheet]?.[index] ?? null;
  }

  destroy(): void {
    this.destroyed = true;
    for (const cells of Object.values(this.cells)) for (const cell of cells) cell.destroy(false);
  }

  private cut(texture: Texture, sheet: HoldSheet): Texture[] {
    const { width, height } = HOLD_SHEETS[sheet];
    return Array.from(
      { length: HOLD_CELLS },
      (_, index) => new Texture({ source: texture.source, frame: new Rectangle(index * width, 0, width, height) }),
    );
  }
}

/** Where a held monster stands and how it is drawn, or null once it is off the field. */
export interface RootedPlace {
  readonly x: number;
  readonly y: number;
  /** Half the width of its body, world px. */
  readonly half: number;
  /** Its body's depth key: the vines behind it go just under, those in front just over. */
  readonly depth: number;
}

interface Hold {
  readonly back: Sprite;
  readonly front: Sprite;
  readonly from: number;
  place: RootedPlace;
  goneAt: number | null;
}

export interface RootsHost {
  among(): Container;
  placeOf(id: number): RootedPlace | null;
  /** Puts a Strangler Vine on a cell of its throw, or back to swaying (null). */
  strike(towerId: number, cell: number | null): void;
}

/**
 * The Strangler Vine at work: it whips its tendrils down, and thorny vines
 * break the ground round each monster it took hold of, curl round it and
 * sink back as it gets loose. `still` (reduced motion or a low Quality) keeps
 * the tower still and shows the vines at once.
 */
export class RootsFx {
  private readonly holds = new Map<number, Hold>();
  /** The tick each tower's throw began, while it shows. */
  private readonly strikes = new Map<number, number>();
  private art: HoldArt | null = null;

  constructor(
    private readonly host: RootsHost,
    private readonly still: boolean,
    private readonly makeArt: () => HoldArt = () => new HoldArt(),
  ) {}

  /** The monsters with vines on them, those still sinking too. */
  get shown(): readonly number[] {
    return [...this.holds.keys()].sort((one, other) => one - other);
  }

  update(live: readonly CreepSnapshot[], tick: number): void {
    const held = new Set<number>();
    for (const creep of live) {
      if (creep.rootedBy === undefined) continue;
      held.add(creep.id);
      const hold = this.holds.get(creep.id);
      if (hold && hold.goneAt === null) continue;
      if (hold) this.drop(creep.id, hold);
      const place = this.host.placeOf(creep.id);
      if (!place) continue;
      this.holds.set(creep.id, { back: this.vine("back"), front: this.vine("front"), from: tick, place, goneAt: null });
      if (!this.still) this.strikes.set(creep.rootedBy, tick);
    }
    this.playStrikes(tick);
    for (const [id, hold] of this.holds) {
      if (!held.has(id)) hold.goneAt ??= tick;
      const up = tick - hold.from - VINE_HIT_TICKS;
      const cell = holdCell(up, hold.goneAt === null ? null : tick - hold.goneAt, this.still);
      if (cell === null && hold.goneAt !== null) {
        this.drop(id, hold);
        continue;
      }
      hold.place = this.host.placeOf(id) ?? hold.place;
      this.lay("back", hold.back, hold.place, cell);
      this.lay("front", hold.front, hold.place, cell);
    }
  }

  destroy(): void {
    for (const [id, hold] of this.holds) this.drop(id, hold);
    this.art?.destroy();
    this.art = null;
  }

  private playStrikes(tick: number): void {
    for (const [towerId, from] of this.strikes) {
      const cell = strikeCell(tick - from);
      this.host.strike(towerId, cell);
      if (cell === null) this.strikes.delete(towerId);
    }
  }

  private vine(sheet: HoldSheet): Sprite {
    this.art ??= this.makeArt();
    const sprite = new Sprite(Texture.EMPTY);
    sprite.eventMode = "none";
    sprite.visible = false;
    sprite.anchor.set(0.5, HOLD_SHEETS[sheet].anchorY);
    this.host.among().addChild(sprite);
    return sprite;
  }

  private lay(sheet: HoldSheet, sprite: Sprite, place: RootedPlace, cell: number | null): void {
    const texture = cell === null ? null : (this.art?.cell(sheet, cell) ?? null);
    sprite.visible = texture !== null;
    if (texture) sprite.texture = texture;
    const wanted = (place.half * 2 * HOLD_SPREAD) / HOLD_WIDTH;
    const scale = Math.min(HOLD_SCALE_MAX, Math.max(HOLD_SCALE_MIN, wanted));
    sprite.scale.set(scale);
    sprite.position.set(place.x, place.y + HOLD_SHEETS[sheet].drop * scale);
    sprite.zIndex = place.depth + (sheet === "back" ? -0.3 : 0.6);
  }

  private drop(id: number, hold: Hold): void {
    hold.back.destroy();
    hold.front.destroy();
    this.holds.delete(id);
  }
}

/* ── The poison mist ───────────────────────────────────────────────────── */

export const MIST_URL = artUrl("/assets/effects/swamp-mist.webp");
const MIST_GREEN = 0xbfe08a;
/** Puffs over the plot, and with "low" effects or reduced motion. */
export const MIST_PUFFS = 60;
export const MIST_PUFFS_LOW = 12;

const MIST_ALPHA = 0.42;

interface Puff {
  readonly sprite: Sprite;
  readonly x: number;
  readonly y: number;
  readonly phase: number;
  readonly width: number;
}

/**
 * Low green mist over the yard's ground: soft puffs drifting slowly, under
 * every building, trap and monster, so it hides nothing. Still and thinner
 * with reduced motion or low effects.
 */
export class SwampMist {
  readonly root = new Container();
  private puffs: Puff[] = [];
  private destroyed = false;

  constructor(
    bounds: YardBounds,
    private readonly still: boolean,
    load: (url: string) => Promise<Texture> = (url) => Assets.load<Texture>(url),
  ) {
    this.root.eventMode = "none";
    load(MIST_URL)
      .then((texture) => {
        if (!this.destroyed) this.lay(texture, bounds);
      })
      .catch((caught: unknown) => console.warn("The swamp mist did not load.", caught));
  }

  get count(): number {
    return this.puffs.length;
  }

  /** `seconds` on the picture's clock. */
  update(seconds: number): void {
    if (this.still) return;
    for (const puff of this.puffs) {
      const turn = seconds * 0.16 + puff.phase;
      puff.sprite.position.set(puff.x + Math.sin(turn) * puff.width * 0.16, puff.y + Math.cos(turn * 0.7) * puff.width * 0.05);
      puff.sprite.alpha = MIST_ALPHA * (1 + 0.35 * Math.sin(turn * 1.7));
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.puffs = [];
    this.root.destroy({ children: true });
  }

  private lay(texture: Texture, bounds: YardBounds): void {
    const many = this.still ? MIST_PUFFS_LOW : MIST_PUFFS;
    for (let index = 0; index < many; index += 1) {
      // Spread evenly, the same in every fight: the plane-filling pair of the golden ratio's cousins.
      const across = (0.5 + index * 0.7548777) % 1;
      const down = (0.5 + index * 0.5698403) % 1;
      const width = 640 + ((index * 97) % 5) * 130;
      const sprite = new Sprite(texture);
      sprite.anchor.set(0.5);
      sprite.eventMode = "none";
      sprite.tint = MIST_GREEN;
      sprite.setSize(width, width * 0.5);
      sprite.alpha = MIST_ALPHA;
      const [x, y] = [across * bounds.width, down * bounds.height];
      sprite.position.set(x, y);
      this.root.addChild(sprite);
      this.puffs.push({ sprite, x, y, phase: index * 1.9, width });
    }
  }
}
