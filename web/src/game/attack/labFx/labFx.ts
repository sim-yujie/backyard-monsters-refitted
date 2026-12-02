import { Assets, Container, type Texture } from "pixi.js";
import type { BattleVisualEvent } from "@/game/combat/rules";
import { AbilityBits, LOW_ABILITY_BITS, MAX_ABILITY_BITS, type AbilityBitSpec } from "../abilityBits";
import { labFxAbility, LAB_FX_ABILITIES } from "./abilities";
import {
  FlashGate,
  GROUND_SQUASH,
  LAB_FLASH_TICKS,
  LAB_FX_TAKES,
  labFlash,
  labFxAtlas,
  type LabFxContext,
  type LabFxDrawn,
  type LabFxEntry,
  type LabFxHost,
  type LabFxHurt,
  type LabFxPlayer,
  type LabFxSplash,
  type LabFxTakeId,
} from "./kit";

/**
 * The Lab abilities' painted effects (owner's grilling, 30 Nov 2026). Take B
 * is on for every player from beta 10 (owner, 2 Dec 2026); the address's
 * `?labfx=a|c` shows the pilot's other takes beside it, and `?labfx=off`
 * makes nothing here and fetches nothing: the battle draws as before (for
 * before-and-after films).
 *
 * Each ability is its own file in `abilities/` (see `kit.ts`). This player
 * loads an ability's sheet once its monster, ranked, first shows in the
 * fight, hands every battle event to the abilities that are in, and holds
 * what they share: the piece budget (one for all of them), the soft hit
 * flash and its caps ({@link FlashGate}: each unit at most three times a
 * second, only a few at once across the screen; Modern only, off with
 * "Reduce effects"), and which creeps a splash hurt (the engine sends the
 * hit, the splash's `hurt`s, then the `splash`). Until an ability's sheet is
 * in, and if it fails, its event is not drawn and today's look shows.
 * Drawing only: nothing here reaches the battle.
 */

/* ── The switch ──────────────────────────────────────────────────────────── */

/** The take every player sees: the owner's pick, on for everyone from beta 10 (2 Dec 2026). */
export const LAB_FX_DEFAULT: LabFxTakeId = "b";

/**
 * The take the address's `search` asks for: `?labfx=a|b|c`, null (today's
 * look) for `?labfx=off`, and {@link LAB_FX_DEFAULT} without the switch or
 * with a value it does not know.
 */
export const labFxTakeFrom = (search: string): LabFxTakeId | null => {
  try {
    const value = new URLSearchParams(search).get("labfx")?.toLowerCase();
    if (value === "off") return null;
    return LAB_FX_TAKES.find((take) => take === value) ?? LAB_FX_DEFAULT;
  } catch {
    return LAB_FX_DEFAULT;
  }
};

/** The take the address asks for (take B without the switch), or null for `?labfx=off`: today's look. */
export const labFxTake = (): LabFxTakeId | null => {
  try {
    return labFxTakeFrom(window.location.search);
  } catch {
    return LAB_FX_DEFAULT;
  }
};

/** The abilities with an effect in this take. */
export const labFxAbilitiesIn = (take: LabFxTakeId): readonly LabFxEntry[] =>
  LAB_FX_ABILITIES.filter((entry) => entry.kit(take) !== null);

/* ── The player ──────────────────────────────────────────────────────────── */

export interface LabFxOptions {
  readonly classic: boolean;
  /** Fewer pieces: effects on low, or "Reduce effects". */
  readonly low: boolean;
  /** The hit flash: Modern with full effects only. */
  readonly flashes: boolean;
  /** Over the creeps, and on the ground under them. */
  readonly air: Container;
  readonly ground: () => Container;
  /** Over the smoke, under the damage numbers (`top` pieces); the air when absent. */
  readonly top?: () => Container;
  readonly host: LabFxHost;
  readonly load?: (url: string) => Promise<Texture>;
  readonly now?: () => number;
}

interface Pending {
  readonly creepId: number;
  readonly tick: number;
  readonly building: number;
  readonly hurts: LabFxHurt[];
}

/** One ability in this fight: its pieces (upright, and laid flat on the ground) and its player. */
interface Loaded {
  readonly entry: LabFxEntry;
  /** Its sheet failed to load: this ability keeps today's look. */
  failed: boolean;
  readonly upright: AbilityBits;
  readonly flat: AbilityBits;
  readonly player: LabFxPlayer;
}

export class LabFx {
  readonly take: LabFxTakeId;
  private readonly loaded = new Map<string, Loaded>();
  /** Flat pieces go in containers squashed 2:1, so a turning piece lies on the ground. */
  private readonly flatAir = new Container();
  private flatGround: Container | null = null;
  private flatTop: Container | null = null;
  private pending: Pending | null = null;
  /** This tick's hurts since the last splash: a defender's splash follows its hurts with no hit before them. */
  private tickHurts: { tick: number; list: LabFxHurt[] } = { tick: -1, list: [] };
  /** The splash being handed out, with the creeps it hurt. */
  private splashNow: { event: LabFxSplash; hurts: readonly LabFxHurt[]; building: number } | null = null;
  private readonly creepFlashes = new Map<number, { tick: number; colour: number }>();
  private readonly gate: FlashGate;
  private readonly options: LabFxOptions;
  private readonly cap: number;
  /** What each drawn move showed (the last 200), for tests and the dev hook. */
  readonly drawn: LabFxDrawn[] = [];
  /** Hit flashes started on monsters and on buildings. */
  readonly flashCount = { creeps: 0, buildings: 0 };

  constructor(take: LabFxTakeId, options: LabFxOptions) {
    this.take = take;
    this.options = options;
    this.cap = options.low ? LOW_ABILITY_BITS : MAX_ABILITY_BITS;
    this.gate = new FlashGate(options.now ?? (() => performance.now()));
    this.flatAir.eventMode = "none";
    this.flatAir.scale.set(1, GROUND_SQUASH);
    options.air.addChild(this.flatAir);
  }

  /**
   * A monster showed up: a ranked one with an effect in this take has its
   * sheet fetched now, once, so it is in by its first swing.
   */
  prepare(monsterId: string, rank: number): void {
    if (rank < 1 || this.loaded.has(monsterId)) return;
    const entry = labFxAbility(monsterId);
    const sheet = entry?.kit(this.take)?.sheet;
    if (!entry || !sheet) return;
    const atlas = labFxAtlas(this.take, entry.id, sheet);
    const base = this.options.load ?? ((url: string) => Assets.load<Texture>(url));
    let loaded: Loaded | null = null;
    let failedEarly = false;
    const load = (url: string): Promise<Texture> =>
      base(url).catch((caught: unknown) => {
        if (loaded) loaded.failed = true;
        else failedEarly = true;
        throw caught;
      });
    const { classic, low } = this.options;
    const top = this.options.top;
    const upright = new AbilityBits({ air: this.options.air, ground: this.options.ground, ...(top ? { top } : {}) }, classic, low, load, atlas);
    const flat = new AbilityBits(
      { air: this.flatAir, ground: () => this.groundFlat(), ...(top ? { top: () => this.topFlat(top) } : {}) },
      classic,
      low,
      load,
      atlas,
    );
    const context: LabFxContext = {
      take: this.take,
      classic,
      low,
      flashes: this.options.flashes,
      host: this.options.host,
      sheet,
      emit: (tick, spec) => this.emit(upright, tick, spec),
      emitFlat: (tick, spec) => this.emit(flat, tick, spec),
      splashHurts: (event) =>
        this.splashNow && this.splashNow.event === event ? this.splashNow : { hurts: [], building: -1 },
      flashCreep: (id, tick, colour) => this.flashCreep(id, tick, colour),
      flashBuilding: (id, tick) => this.flashBuilding(id, tick),
      record: (entry) => this.record(entry),
    };
    const player = entry.play(this.take, context);
    if (!player) return;
    loaded = { entry, upright, flat, player, failed: failedEarly };
    this.loaded.set(monsterId, loaded);
    upright.preload();
    flat.preload();
  }

  /** Every loaded ability's sheet is in (and at least one is loaded). */
  get ready(): boolean {
    if (this.loaded.size === 0) return false;
    for (const one of this.loaded.values()) if (!one.upright.ready || !one.flat.ready) return false;
    return true;
  }

  /** A sheet failed to load: that ability keeps today's look (the others draw on). */
  get failed(): boolean {
    for (const one of this.loaded.values()) if (one.failed) return true;
    return false;
  }

  /** The abilities whose sheets were asked for, by id. */
  get abilities(): readonly string[] {
    return [...this.loaded.keys()];
  }

  /** Pieces alive, for tests and the performance check. */
  get pieceCount(): number {
    let count = 0;
    for (const one of this.loaded.values()) count += one.upright.bitCount + one.flat.bitCount;
    return count;
  }

  /**
   * A battle event, in order. True when an ability drew it in place of
   * today's look: the screen then skips its rings for a `splash` or a
   * `blink` (only those; see {@link LabFxPlayer.event}).
   */
  event(event: BattleVisualEvent): boolean {
    if (event.kind === "hit") {
      this.pending = { creepId: event.creepId, tick: event.tick, building: event.buildingId, hurts: [] };
    } else if (event.kind === "hurt") {
      this.noteHurt(event.tick, event.creepId, event.ix, event.iy, event.thorns === true);
    }
    if (event.kind === "splash") return this.splash(event);
    if (this.loaded.size === 0) return false;
    let drawn = false;
    for (const one of this.loaded.values()) {
      if (!this.live(one)) continue;
      if (one.player.event?.(event)) drawn = true;
    }
    return drawn;
  }

  /** Places every piece for `tick`. */
  update(tick: number): void {
    for (const one of this.loaded.values()) {
      if (this.live(one)) one.player.update?.(tick);
      one.upright.update(tick);
      one.flat.update(tick);
    }
  }

  /** The soft flash on a creep's body this tick, for the battle screen's glint; null for none. */
  bodyFlash(creepId: number, tick: number): { flash: number; colour: number } | null {
    const flash = this.creepFlashes.get(creepId);
    if (!flash) return null;
    const value = labFlash(tick - flash.tick);
    if (value <= 0) {
      if (tick - flash.tick >= LAB_FLASH_TICKS) this.creepFlashes.delete(creepId);
      return null;
    }
    return { flash: value, colour: flash.colour };
  }

  clear(): void {
    for (const one of this.loaded.values()) {
      one.upright.clear();
      one.flat.clear();
      one.player.clear?.();
    }
    this.creepFlashes.clear();
    this.tickHurts = { tick: -1, list: [] };
    this.pending = null;
    this.splashNow = null;
  }

  destroy(): void {
    for (const one of this.loaded.values()) {
      one.upright.destroy();
      one.flat.destroy();
    }
    this.loaded.clear();
    this.flatAir.parent?.removeChild(this.flatAir);
    this.flatAir.destroy();
    this.flatGround?.parent?.removeChild(this.flatGround);
    this.flatGround?.destroy();
    this.flatGround = null;
    this.flatTop?.parent?.removeChild(this.flatTop);
    this.flatTop?.destroy();
    this.flatTop = null;
  }

  /** Its sheet is in and none failed: it may draw. */
  private live(one: Loaded): boolean {
    return one.upright.ready && one.flat.ready && !one.failed;
  }

  /** A creep was hurt: between a hit and its splash, one of the splash's. */
  private noteHurt(tick: number, creepId: number, ix: number, iy: number, thorns: boolean): void {
    if (this.tickHurts.tick !== tick) this.tickHurts = { tick, list: [] };
    if (!thorns) this.tickHurts.list.push({ creepId, ix, iy });
    const pending = this.pending;
    if (!pending || pending.tick !== tick || thorns || creepId === pending.creepId) return;
    pending.hurts.push({ creepId, ix, iy });
  }

  /** A splash: its hurts gathered, then the move's own ability draws it. */
  private splash(event: LabFxSplash): boolean {
    const pending = this.pending && this.pending.creepId === event.creepId && this.pending.tick === event.tick ? this.pending : null;
    this.pending = null;
    // A defender's swing at a monster records no hit (the engine's `defended`):
    // its splash's hurts are this tick's last ones, just before the splash.
    const tickHurts =
      this.tickHurts.tick === event.tick ? this.tickHurts.list.filter((hurt) => hurt.creepId !== event.creepId) : [];
    this.tickHurts = { tick: event.tick, list: [] };
    const one = this.loaded.get(event.moveId);
    if (!one || !this.live(one) || !one.player.event) return false;
    const hurts = pending ? pending.hurts.slice(0, event.hits) : event.hits > 0 ? tickHurts.slice(-event.hits) : [];
    this.splashNow = { event, hurts, building: pending?.building ?? -1 };
    try {
      return one.player.event(event);
    } finally {
      this.splashNow = null;
    }
  }

  /** One piece, inside the budget all the abilities share. */
  private emit(bits: AbilityBits, tick: number, spec: AbilityBitSpec): boolean {
    if (this.pieceCount >= this.cap) return false;
    return bits.emit(tick, spec);
  }

  private record(entry: LabFxDrawn): void {
    this.drawn.push(entry);
    if (this.drawn.length > 200) this.drawn.shift();
  }

  private flashCreep(creepId: number, tick: number, colour: number): void {
    if (!this.options.flashes || !this.gate.allow(`c${creepId}`)) return;
    this.creepFlashes.set(creepId, { tick, colour });
    this.flashCount.creeps += 1;
  }

  private flashBuilding(id: number, tick: number): void {
    if (!this.options.flashes || !this.gate.allow(`b${id}`)) return;
    this.options.host.flashBuilding(id, tick);
    this.flashCount.buildings += 1;
  }

  private groundFlat(): Container {
    if (!this.flatGround) {
      this.flatGround = new Container();
      this.flatGround.eventMode = "none";
      this.flatGround.scale.set(1, GROUND_SQUASH);
    }
    const ground = this.options.ground();
    if (this.flatGround.parent !== ground) ground.addChild(this.flatGround);
    return this.flatGround;
  }

  private topFlat(layer: () => Container): Container {
    if (!this.flatTop) {
      this.flatTop = new Container();
      this.flatTop.eventMode = "none";
      this.flatTop.scale.set(1, GROUND_SQUASH);
    }
    const top = layer();
    if (this.flatTop.parent !== top) top.addChild(this.flatTop);
    return this.flatTop;
  }
}
