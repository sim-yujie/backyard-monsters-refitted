import type { Texture } from "pixi.js";
import { Assets, Container, Graphics, Sprite } from "pixi.js";
import type { CatapultAim, CreepSnapshot } from "@/game/combat/rules";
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

/** Ticks the roots take to burst up and curl round, and to sink back. */
export const ROOT_UP_TICKS = 14;
export const ROOT_DOWN_TICKS = 24;
const VINE_GREEN = 0x5f9a2c;
const VINE_DARK = 0x1d2f10;
const THORN = 0xd9e29a;

/** Where a held monster stands and how it is drawn, or null once it is off the field. */
export interface RootedPlace {
  readonly x: number;
  readonly y: number;
  /** Half the width of its body, world px. */
  readonly half: number;
  /** Its body's depth key: the roots behind it go just under, those in front just over. */
  readonly depth: number;
}

interface Hold {
  readonly behind: Graphics;
  readonly front: Graphics;
  readonly from: number;
  place: RootedPlace;
  goneAt: number | null;
  drawn: string;
}

/**
 * Three thorny green vines a monster: they break the ground round its feet, curl over it
 * and hold, then sink. Placeholder drawing, one place to swap for painted
 * ones ({@link RootsFx.paint}).
 */
export class RootsFx {
  private readonly holds = new Map<number, Hold>();

  constructor(
    private readonly host: { among(): Container; placeOf(id: number): RootedPlace | null },
    private readonly reducedMotion: boolean,
  ) {}

  /** The monsters with roots on them, those still sinking too. */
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
      const [behind, front] = [new Graphics(), new Graphics()];
      for (const graphic of [behind, front]) graphic.eventMode = "none";
      this.host.among().addChild(behind, front);
      this.holds.set(creep.id, { behind, front, from: tick, place, goneAt: null, drawn: "" });
    }
    for (const [id, hold] of this.holds) {
      if (!held.has(id)) hold.goneAt ??= tick;
      const sunk = hold.goneAt === null ? 0 : (tick - hold.goneAt) / ROOT_DOWN_TICKS;
      if (sunk >= 1 || (sunk > 0 && this.reducedMotion)) {
        this.drop(id, hold);
        continue;
      }
      hold.place = this.host.placeOf(id) ?? hold.place;
      const up = this.reducedMotion ? 1 : Math.min(1, (tick - hold.from + 1) / ROOT_UP_TICKS);
      this.paint(id, hold, Math.min(up, 1 - sunk));
    }
  }

  destroy(): void {
    for (const [id, hold] of this.holds) this.drop(id, hold);
  }

  private drop(id: number, hold: Hold): void {
    hold.behind.destroy();
    hold.front.destroy();
    this.holds.delete(id);
  }

  /** `grown` 0-1: how far the roots are out of the ground. Drawn again only when they grew or sank. */
  private paint(id: number, hold: Hold, grown: number): void {
    const { place } = hold;
    for (const graphic of [hold.behind, hold.front]) graphic.position.set(place.x, place.y);
    hold.behind.zIndex = place.depth - 0.3;
    hold.front.zIndex = place.depth + 0.6;
    const half = Math.max(8, Math.min(34, place.half));
    const key = `${grown.toFixed(2)}:${half}`;
    if (key === hold.drawn) return;
    hold.drawn = key;
    hold.behind.clear();
    hold.front.clear();
    // The torn earth, under it all.
    hold.behind.ellipse(0, 1, half * 1.25, half * 0.6).fill({ color: 0x241a0e, alpha: 0.55 * Math.min(1, grown * 2) });
    const turn = (id % 5) * 0.12;
    this.root(hold.behind, half, grown, -1, -0.35 - turn, 0.85);
    this.root(hold.front, half, grown, 1, 0.3 + turn, 0.65);
    this.root(hold.front, half, grown, -1, 0.5, 0.45);
  }

  /** One root: up from beside the feet at `depth` (-1 far side to 1 near), over the body and down the other side. */
  private root(graphic: Graphics, half: number, grown: number, side: number, depth: number, height: number): void {
    const foot = { x: -side * half * 1.15, y: depth * half * 0.6 };
    const steps = 14;
    const points: { x: number; y: number }[] = [];
    for (let step = 0; step <= steps * grown; step += 1) {
      const along = step / steps;
      const bend = along * Math.PI * 1.12;
      points.push({
        x: foot.x + side * half * 1.15 * (1 - Math.cos(bend)),
        y: foot.y - Math.sin(bend) * half * 1.15 * height + along * 3,
      });
    }
    const width = Math.max(2.5, half * 0.3);
    for (const [wide, colour] of [[2, VINE_DARK], [0, VINE_GREEN]] as const) {
      points.forEach((point, index) => {
        graphic.circle(point.x, point.y, ((width * (1 - (index / steps) * 0.65)) + wide) / 2).fill({ color: colour });
      });
      for (let index = 1; index < points.length; index += 1) {
        const [from, to] = [points[index - 1]!, points[index]!];
        graphic
          .moveTo(from.x, from.y)
          .lineTo(to.x, to.y)
          .stroke({ width: width * (1 - (index / steps) * 0.65) + wide, color: colour });
      }
    }
    for (const index of [3, 6, 9]) {
      const at = points[index];
      const before = points[index - 1];
      if (!at || !before) continue;
      const along = Math.hypot(at.x - before.x, at.y - before.y) || 1;
      const [dx, dy] = [(at.x - before.x) / along, (at.y - before.y) / along];
      const out = side * width * 1.15;
      graphic
        .poly([at.x - dx * 2, at.y - dy * 2, at.x + dx * 2, at.y + dy * 2, at.x + dy * out, at.y - dx * out])
        .fill({ color: THORN })
        .stroke({ width: 0.8, color: VINE_DARK });
    }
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
