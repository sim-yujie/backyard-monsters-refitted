import { Sprite, Texture, type Container, type Renderer } from "pixi.js";
import {
  creepZIndex,
  gpuTextureLimit,
  MonsterSheetTextures,
} from "@/game/attack/AttackBattleLayer";
import { MONSTER_SPRITES, type MonsterSheet } from "@/game/attack/monsterSpriteData";
import {
  anchorOffset,
  championFlightTop,
  flyerAltitude,
  frameRow,
  sheetColumn,
  shadowOffset,
  spriteFor,
} from "@/game/attack/monsterSprites";
import { fromIso, type Point, type Rect, type YardBounds } from "./YardGrid";
import {
  cageMiddle,
  cageMoved,
  chamberDoor,
  championTrips,
  championWalkerKey,
  CREATURE_TICK_HZ,
  EMPTY_LIFE,
  feedTrip,
  freezeTrip,
  juiceTrip,
  MAX_TICKS_PER_FRAME,
  recageTrip,
  reconcileWalkers,
  reconcileWorkers,
  stepWalker,
  stepWorker,
  thawTrip,
  walkerGone,
  walkerSpecs,
  WORKER_TICK_HZ,
  type Random,
  type TripRoute,
  type YardPoint,
  type Walker,
  type Worker,
  type YardLife,
} from "./yardLifeModel";

/**
 * Draws what lives on a yard (issues #158, #159): housed monsters in their
 * pens, the champion in its cage, and the workers. The rules, and which of
 * them a visited or attacked yard shows, are in `yardLifeModel.ts`; this owns
 * the sprites.
 *
 * On the attack screen these are scenery, not combatants: they live in the
 * yard renderer's containers, never in the battle layer, and the engine never
 * hears of them, so nothing targets them and no count includes them.
 *
 * Bodies go into the buildings' own container, sorted by depth the way the
 * attack screen sorts its creeps (`creepZIndex`), so a monster behind a hut is
 * behind it; flyers' shadows go into the buildings' shadow layer. The yard
 * rebuilds that container on every redraw, so the renderer `detach`es the
 * sprites before it does and `attach`es them after: the creatures keep their
 * places through a redraw rather than being born again.
 *
 * Cells are cut from the attack screen's sheets by the same helpers
 * (`MonsterSheetTextures`, `monsterSprites.ts`); the worker is the `worker`
 * sheet in that table (`monsters/worker.png`, `SPRITES.as:20`).
 *
 * Off-screen creatures still walk, which is a few additions each, but touch no
 * sprite. Under `prefers-reduced-motion` nothing walks and no row cycles: every
 * creature stands where it was put, and workers stand at their jobs.
 *
 * A champion frozen or thawed on the yard in view walks between its cage and
 * the Champion Chamber (#314) when `set` is handed a route to walk; under
 * reduced motion, with no route, or on a yard read fresh it is simply gone
 * from the cage or back in it. When the cage itself moves, its champion walks
 * round the buildings to the new spot the same way, or is put straight in.
 */

/** World px of slack around the view before a creature counts as off screen. */
const CULL_MARGIN = 120;

/** The worker sheet (`SPRITES.as:20`). */
const WORKER_SHEET: MonsterSheet | undefined = MONSTER_SPRITES["worker"];

/** Workers' depth tie-break ids start here, past every walker's. */
const WORKER_DEPTH_ID = 900;

/**
 * Whether a walker hovers: a champion at a flying level, Fomor from 3.
 *
 * Flash landed it in its pen and stood it on the ground with its wings folded
 * (`ChampionBase.as:1113-1131`, `:1537-1539`). The owner's rule (#206) is that
 * it never lands: it flaps at all times, standing or pacing, at its flight
 * height with the bob it flies with on the attack screen
 * (`championFlightTop`), over its shadow on the ground.
 */
export const hoversInCage = (walker: Walker, sheet: MonsterSheet | null): boolean =>
  walker.champion && sheet?.movement === "fly";

/**
 * The row cycle a walker shows and the clock it reads it on.
 *
 * A champion standing in its cage holds one pose: Flash draws it with
 * `GetSprite(..., "idle", rotation)` and no frame number (`ChampionBase.as:1537-1539`),
 * so its idle row's first frame. Most champions' idle is one row anyway, but
 * Krallen's shares her ten run rows (`SPRITES.as:314-317`), and on the clock
 * she ran in place in her cage. Battle reads the idle on its own clock, untouched.
 */
export const walkerPose = (
  walker: Walker,
  hovers: boolean,
  reducedMotion: boolean,
  animatedIdle = false,
): { readonly animation: "walk" | "idle"; readonly tick: number } => {
  const animation = walker.moving || hovers ? "walk" : "idle";
  const still = reducedMotion || (walker.champion && animation === "idle" && !animatedIdle);
  return { animation, tick: still ? 0 : walker.age };
};

interface Body {
  readonly body: Sprite;
  readonly shadow: Sprite | null;
  readonly sheet: MonsterSheet | null;
  readonly shadowSheet: MonsterSheet | null;
  cellKey: string;
}

const sameBounds = (a: YardBounds | null, b: YardBounds): boolean =>
  a !== null &&
  a.yardWidth === b.yardWidth &&
  a.yardHeight === b.yardHeight &&
  a.originX === b.originX &&
  a.originY === b.originY;

export interface YardLifeOptions {
  readonly reducedMotion?: boolean;
  readonly random?: Random;
  readonly textures?: MonsterSheetTextures;
}

/** The most monsters one juice walks to the Juicer; the rest are juiced unseen, as goo already banked. */
export const MAX_JUICE_WALKERS = 40;

/** A monster that reached the Juicer: its id and the Juicer's building id. */
export type JuiceArrival = (monsterId: string, juicer: number) => void;

/**
 * A monster that reached the champion and is eaten: its id, where it stands
 * (world px, on the ground) and how high it flies there (px, 0 on foot).
 */
export type FeedArrival = (monsterId: string, at: Point, altitude: number) => void;

export class YardLifeLayer {
  private readonly textures: MonsterSheetTextures;
  private readonly random: Random;
  private readonly reducedMotion: boolean;

  private walkers = new Map<string, Walker>();
  private readonly walkerBodies = new Map<string, Body>();
  private workers: Worker[] = [];
  private readonly workerBodies: Body[] = [];
  private life: YardLife = EMPTY_LIFE;
  private bounds: YardBounds | null = null;

  private tops: Container | null = null;
  private shadows: Container | null = null;
  private hidden = false;
  private limitRead = false;
  /** Fractions of a tick carried between frames. */
  /**
   * Pen monsters the last redraws took away, kept until the next frame: a
   * juice's answer takes them out of housing just before word of the juice
   * comes, and these are the ones that walk to the Juicer ({@link juice}).
   */
  private dropped = new Map<string, Walker>();
  private juiceCount = 0;
  /** Hears each monster that gets into the Juicer. */
  onJuiceArrive: JuiceArrival | null = null;
  /** Hears each monster that gets to the champion it feeds. */
  onFeedArrive: FeedArrival | null = null;
  private creatureClock = 0;
  private workerClock = 0;

  constructor(options: YardLifeOptions = {}) {
    this.textures = options.textures ?? new MonsterSheetTextures();
    this.random = options.random ?? Math.random;
    this.reducedMotion = options.reducedMotion ?? false;
  }

  /** How many creatures and workers there are to draw. */
  get count(): number {
    return this.walkers.size + this.workers.length;
  }

  /** The walkers, for tests. */
  get walkerList(): readonly Walker[] {
    return [...this.walkers.values()];
  }

  /** The workers, for tests. */
  get workerList(): readonly Worker[] {
    return this.workers;
  }

  /** Reads the GPU's texture limit once, so an oversized sheet is cut rather than bound. */
  useRenderer(renderer: Renderer): void {
    if (this.limitRead) return;
    this.limitRead = true;
    const limit = gpuTextureLimit(renderer);
    if (limit !== null) this.textures.setMaxTextureSize(limit);
  }

  /**
   * Brings the creatures in line with a yard's life, or clears them all when
   * passed null. `bounds` is the yard's, for world positions; `route` finds a
   * frozen or thawed champion its way between cage and Chamber (#314).
   */
  set(life: YardLife | null, bounds: YardBounds, route: TripRoute | null = null): void {
    const next = life ?? EMPTY_LIFE;
    // A new yard, rather than the same yard read again after a change: its
    // workers start at their jobs instead of walking there.
    const first = this.life === EMPTY_LIFE || !sameBounds(this.bounds, bounds);
    const before = this.life;
    this.life = next;
    this.bounds = bounds;

    const sameCage = !first && life !== null && before.cage?.id === next.cage?.id;
    // Off this yard every trip snaps to its end: one going in is gone, one coming out is home.
    if (!sameCage) {
      for (const [key, walker] of this.walkers) {
        // One on its way into the Juicer is gone, unheard: its goo was banked already.
        if (walker.juice) this.walkers.delete(key);
        walker.trip = null;
        walker.leaving = false;
      }
      this.dropped.clear();
    }
    const way = sameCage && !this.reducedMotion ? route : null;
    const trips = way ? championTrips(before, next) : { freezing: [], thawing: [] };
    const door = next.chamber && chamberDoor(next.chamber);
    if (way && door && before.cage) {
      for (const id of trips.freezing) {
        const walker = this.walkers.get(championWalkerKey(before.cage.id, id));
        if (walker) freezeTrip(walker, door, way);
      }
    }

    const specs = walkerSpecs(next, this.random);
    const kept = reconcileWalkers(this.walkers, specs, this.random);
    if (!first && life !== null) {
      for (const [key, walker] of this.walkers) {
        if (!kept.has(key) && !walker.champion && !walker.juice) this.dropped.set(key, walker);
      }
    }
    // The cage moved (the planner's Apply): a champion it already held walks
    // round the buildings to it, as in Flash, or is put straight in.
    if (life !== null && cageMoved(before, next)) {
      for (const spec of specs) {
        const walker = spec.champion && this.walkers.has(spec.key) ? kept.get(spec.key) : undefined;
        if (walker) recageTrip(walker, spec.area, way, this.random);
      }
    }
    this.walkers = kept;
    if (way && door && next.cage) {
      for (const id of trips.thawing) {
        const walker = this.walkers.get(championWalkerKey(next.cage.id, id));
        if (walker) thawTrip(walker, door, way);
      }
    }
    for (const [key, body] of this.walkerBodies) {
      if (this.walkers.has(key)) continue;
      this.release(body);
      this.walkerBodies.delete(key);
    }
    for (const [key, walker] of this.walkers) {
      const sheet = spriteFor(walker.monsterId, walker.sheetLevel) ?? null;
      const body = this.walkerBodies.get(key);
      if (body?.sheet === sheet) continue;
      // A champion that evolved keeps its walker but needs its new level's look (#311).
      if (body) this.release(body);
      if (sheet) this.textures.preload(sheet);
      this.walkerBodies.set(key, this.makeBody(sheet));
    }

    const toWorld = (x: number, y: number): Point => ({
      x: x - y + bounds.originX,
      y: (x + y) / 2 + bounds.originY,
    });
    const toYard = (x: number, y: number): Point => fromIso(x - bounds.originX, y - bounds.originY);
    this.workers = reconcileWorkers(
      this.workers,
      next,
      toWorld,
      toYard,
      this.random,
      first || this.reducedMotion,
    );
    if (this.reducedMotion) {
      for (const worker of this.workers) {
        worker.x = worker.targetX;
        worker.y = worker.targetY;
      }
    }
    while (this.workerBodies.length > this.workers.length) {
      const body = this.workerBodies.pop();
      if (body) this.release(body);
    }
    while (this.workerBodies.length < this.workers.length) {
      if (WORKER_SHEET) this.textures.preload(WORKER_SHEET);
      this.workerBodies.push(this.makeBody(WORKER_SHEET ?? null));
    }

    this.mount();
  }

  /**
   * Walks `count` of `monsterId` from the pens to the Juicer `juicer`, in at
   * `door`, round the buildings by `route` (`CreepBase.as` `changeModeJuice`):
   * first the ones the juice just took out of the pens, where they stood, then
   * new ones from a pen. A flyer climbs to `top` px first. Returns how many
   * set off; with no way there, or under reduced motion, none do.
   */
  juice(monsterId: string, count: number, juicer: number, door: YardPoint, route: TripRoute, top: number): number {
    return this.sendOut(monsterId, count, (walker, flies) => juiceTrip(walker, juicer, door, route, flies, top));
  }

  /**
   * Walks `count` of `monsterId` from the pens to the champion at `spot` to be
   * eaten (`MonsterBase.as` `changeModeFeed`), as {@link juice} walks them to
   * the Juicer: the ones the feed just took out of the pens first, then new
   * ones. Returns how many set off; none under reduced motion or with no way.
   */
  feed(monsterId: string, count: number, spot: YardPoint, route: TripRoute, top: number): number {
    return this.sendOut(monsterId, count, (walker, flies) => feedTrip(walker, spot, route, flies, top));
  }

  /**
   * Where champion `id` (`G1`..`G5`) stands in its cage now, in yard units, or
   * null when it is not drawn pacing it (not in the cage, or on its way to or
   * from the Chamber).
   */
  championSpot(id: string): YardPoint | null {
    const cage = this.life.cage;
    const walker = cage ? this.walkers.get(championWalkerKey(cage.id, id)) : undefined;
    return walker && !walker.leaving && walker.trip === null ? { x: walker.x, y: walker.y } : null;
  }

  /** Sends penned monsters off with `start`, as {@link juice} and {@link feed} say. */
  private sendOut(monsterId: string, count: number, start: (walker: Walker, flies: boolean) => boolean): number {
    if (this.reducedMotion || !this.bounds || count <= 0) return 0;
    const sheet = spriteFor(monsterId, 1) ?? null;
    const flies = sheet?.movement === "fly";
    let started = 0;
    const send = (walker: Walker): boolean => {
      if (!start(walker, flies)) return false;
      const key = `j:${this.juiceCount++}:${walker.key}`;
      const moved: Walker = { ...walker, key };
      this.walkers.set(key, moved);
      if (sheet) this.textures.preload(sheet);
      this.walkerBodies.set(key, this.makeBody(sheet));
      started++;
      return true;
    };
    for (const [key, walker] of this.dropped) {
      if (started >= count) break;
      if (walker.monsterId !== monsterId) continue;
      this.dropped.delete(key);
      if (!send(walker)) return started;
    }
    const pens = this.life.pens.filter((pen) => !this.life.fallen.has(pen.id));
    while (started < count && pens.length > 0) {
      const pen = pens[Math.floor(this.random() * pens.length) % pens.length]!;
      const [spec] = walkerSpecs({ ...this.life, pens: [pen], groups: [{ id: monsterId, level: this.life.groups.find((group) => group.id === monsterId)?.level ?? 1, count: 1 }], rosters: null, cage: null }, this.random, 1);
      if (!spec) break;
      const area = spec.area;
      const x = area.x + this.random() * area.width;
      const y = area.y + this.random() * area.height;
      const walker: Walker = {
        ...spec,
        key: `new:${spec.key}`,
        x,
        y,
        targetX: x,
        targetY: y,
        moving: false,
        heading: this.random() * Math.PI * 2,
        age: 0,
        trip: null,
        leaving: false,
      };
      if (!send(walker)) break;
    }
    if (started > 0) this.mount();
    return started;
  }

  /** Takes every sprite out of the yard's containers, before the yard clears them. */
  detach(): void {
    for (const body of this.bodies()) {
      body.body.parent?.removeChild(body.body);
      body.shadow?.parent?.removeChild(body.shadow);
    }
    this.tops = null;
    this.shadows = null;
  }

  /**
   * Puts the sprites into the yard's containers. Returns whether there is
   * anything to put, so the caller knows to switch depth sorting on.
   */
  attach(tops: Container, shadows: Container): boolean {
    this.tops = tops;
    this.shadows = shadows;
    return this.mount();
  }

  /** Hides every creature, for the blueprint and the planner, or shows them again. */
  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    if (hidden) for (const body of this.bodies()) this.show(body, false);
  }

  /**
   * One frame: walks everybody on by `deltaSeconds`, then places the ones in
   * `visible` and hides the rest.
   */
  update(visible: Rect, deltaSeconds: number): void {
    const bounds = this.bounds;
    if (!bounds || this.count === 0) return;

    if (!this.reducedMotion && deltaSeconds > 0) {
      this.creatureClock += deltaSeconds * CREATURE_TICK_HZ;
      const creatureTicks = Math.min(MAX_TICKS_PER_FRAME, Math.floor(this.creatureClock));
      this.creatureClock = Math.min(this.creatureClock - creatureTicks, 1);
      for (let tick = 0; tick < creatureTicks; tick++) {
        for (const walker of this.walkers.values()) stepWalker(walker, this.random);
      }
      this.dropGone();
      this.dropped.clear();

      this.workerClock += deltaSeconds * WORKER_TICK_HZ;
      const workerTicks = Math.min(MAX_TICKS_PER_FRAME, Math.floor(this.workerClock));
      this.workerClock = Math.min(this.workerClock - workerTicks, 1);
      for (let tick = 0; tick < workerTicks; tick++) {
        for (const worker of this.workers) stepWorker(worker);
      }
    }

    if (this.hidden) return;

    const left = visible.x - CULL_MARGIN;
    const top = visible.y - CULL_MARGIN;
    const right = visible.x + visible.width + CULL_MARGIN;
    const bottom = visible.y + visible.height + CULL_MARGIN;
    const onScreen = (x: number, y: number): boolean =>
      x >= left && x <= right && y >= top && y <= bottom;

    // A champion pacing its cage sorts in front of the cage's middle, where the
    // cage sorts, so the back fence never draws across it (see `cageMiddle`).
    const cage = this.life.cage ? cageMiddle(this.life.cage) : null;
    const cageY = cage ? (cage.x + cage.y) / 2 + bounds.originY : null;

    let depthId = 0;
    for (const [key, walker] of this.walkers) {
      depthId++;
      const body = this.walkerBodies.get(key);
      if (!body) continue;
      const x = walker.x - walker.y + bounds.originX;
      const y = (walker.x + walker.y) / 2 + bounds.originY;
      if (!onScreen(x, y)) {
        this.show(body, false);
        continue;
      }
      const hovers = hoversInCage(walker, body.sheet);
      // Krampus's 3D sheets breathe on an 8-frame idle loop (`krampus3dTrial.ts`);
      // his painting and Flash sheet have one idle frame, so they stand still.
      const animatedIdle = body.sheet?.family === "G6" && (body.sheet.animations.idle?.count ?? 1) > 1;
      const { animation, tick } = walkerPose(walker, hovers, this.reducedMotion, animatedIdle);
      const sortFloor = walker.champion && !walker.trip && cageY !== null ? cageY : -Infinity;
      this.place(body, x, y, walker.heading, animation, tick, depthId, hovers, sortFloor, walker.juice?.altitude ?? 0);
    }

    this.workers.forEach((worker, index) => {
      const body = this.workerBodies[index];
      if (!body) return;
      if (!onScreen(worker.x, worker.y)) {
        this.show(body, false);
        return;
      }
      const heading = (worker.rotation * Math.PI) / 180;
      const row = this.life.hardHat ? "hardhat" : "walk";
      this.place(body, worker.x, worker.y, heading, row, 0, WORKER_DEPTH_ID + index);
    });
  }

  destroy(): void {
    this.detach();
    for (const body of this.bodies()) {
      body.body.destroy();
      body.shadow?.destroy();
    }
    this.walkerBodies.clear();
    this.workerBodies.length = 0;
    this.walkers.clear();
    this.workers = [];
    this.textures.destroy();
  }

  /** Takes off every champion that has walked into the Chamber (#314). */
  private dropGone(): void {
    for (const [key, walker] of this.walkers) {
      if (!walkerGone(walker)) continue;
      if (walker.juice?.feed) {
        const bounds = this.bounds;
        if (bounds) {
          const at = { x: walker.x - walker.y + bounds.originX, y: (walker.x + walker.y) / 2 + bounds.originY };
          this.onFeedArrive?.(walker.monsterId, at, walker.juice.altitude);
        }
      } else if (walker.juice) this.onJuiceArrive?.(walker.monsterId, walker.juice.juicer);
      this.walkers.delete(key);
      const body = this.walkerBodies.get(key);
      if (body) this.release(body);
      this.walkerBodies.delete(key);
    }
  }

  /* ── Sprites ──────────────────────────────────────────────────────── */

  private *bodies(): Generator<Body> {
    yield* this.walkerBodies.values();
    yield* this.workerBodies;
  }

  private makeBody(sheet: MonsterSheet | null): Body {
    const body = new Sprite(Texture.EMPTY);
    body.eventMode = "none";
    body.visible = false;
    const shadowSheet = sheet?.shadow ? (MONSTER_SPRITES[sheet.shadow] ?? null) : null;
    let shadow: Sprite | null = null;
    if (shadowSheet) {
      this.textures.preload(shadowSheet);
      shadow = new Sprite(Texture.EMPTY);
      shadow.eventMode = "none";
      shadow.visible = false;
    }
    const made: Body = { body, shadow, sheet, shadowSheet, cellKey: "" };
    this.mountBody(made);
    return made;
  }

  private release(body: Body): void {
    body.body.parent?.removeChild(body.body);
    body.body.destroy();
    body.shadow?.parent?.removeChild(body.shadow);
    body.shadow?.destroy();
  }

  private mount(): boolean {
    if (!this.tops) return false;
    for (const body of this.bodies()) this.mountBody(body);
    return this.count > 0;
  }

  private mountBody(body: Body): void {
    if (this.tops && body.body.parent !== this.tops) this.tops.addChild(body.body);
    if (body.shadow && this.shadows && body.shadow.parent !== this.shadows) {
      this.shadows.addChild(body.shadow);
    }
  }

  private show(body: Body, on: boolean): void {
    body.body.visible = on;
    if (body.shadow) body.shadow.visible = on;
  }

  /** Puts one body on its cell at a world ground point, or hides it until its sheet is in. */
  private place(
    body: Body,
    x: number,
    y: number,
    heading: number,
    animation: "walk" | "idle" | "hardhat",
    tick: number,
    depthId: number,
    hovers = false,
    sortFloor = -Infinity,
    lift = 0,
  ): void {
    const sheet = body.sheet;
    if (!sheet) return;
    const column = sheetColumn(sheet, heading);
    const row = frameRow(sheet, animation, tick);
    const key = `${sheet.key}:${column}:${row}`;
    if (key !== body.cellKey) {
      const cell = this.textures.frame(sheet, column, row);
      if (!cell) {
        this.show(body, false);
        return;
      }
      body.body.texture = cell;
      body.cellKey = key;
    }
    const anchor = anchorOffset(sheet);
    body.body.position.set(x + anchor.x, y + (hovers ? championFlightTop(tick) : anchor.y) - lift);
    // A hovering body sorts as if it stood its altitude further down the
    // screen, as a flyer does on the attack screen; none sorts further back than `sortFloor`.
    const sortY = Math.max(hovers ? y + flyerAltitude(sheet.family) : y + lift, sortFloor);
    const zIndex = creepZIndex(x, sortY, depthId);
    if (body.body.zIndex !== zIndex) body.body.zIndex = zIndex;
    body.body.visible = true;

    const shadow = body.shadow;
    const shadowSheet = body.shadowSheet;
    if (!shadow || !shadowSheet) return;
    const at = shadowOffset(sheet);
    const cell = at ? this.textures.frame(shadowSheet, 0, 0) : null;
    if (!at || !cell) {
      shadow.visible = false;
      return;
    }
    if (shadow.texture !== cell) shadow.texture = cell;
    shadow.position.set(x + at.x, y + at.y);
    shadow.visible = true;
  }
}
