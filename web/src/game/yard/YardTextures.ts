import type { Texture } from "pixi.js";
import { errorWords, pictureName, reportGraphicsProblem } from "@/game/graphicsLog";
import { cellTexture } from "@/game/textureLimit";
import type { ResolvedAnim, ResolvedImage } from "./buildingArt";
import { LOAD_TRIES, loadWithRetries } from "./retryLoad";
import { stripCells } from "./yardAnim";

/**
 * The waits before a strip that failed is asked for again, each time with
 * `loadWithRetries`' own tries; after the last it is left until the yard is
 * opened again. Without its strip a building is drawn from its still picture
 * (`YardBuildings`), so there is no hurry (report 134).
 */
export const STRIP_RETRY_MS: readonly number[] = [15_000, 60_000, 240_000];

/** How long a strip may be on its way before the still picture stands in for it. */
export const STRIP_LATE_MS = 8_000;

/**
 * Textures for the yard, fetched once per URL and shared by every building that
 * wants them.
 *
 * A full yard is under a hundred distinct images even at 575 buildings, because
 * four hundred of those are walls sharing one picture. So the cache is a plain
 * map with no eviction: it is bounded by the art table, not by the yard.
 *
 * `get` never blocks and never throws. It returns a texture if one is ready,
 * starts the fetch if it has not begun, and returns null meanwhile — the
 * renderer draws a placeholder until `onReady` says otherwise. A fetch that
 * fails is tried again after a short wait, five tries in all as Flash's
 * `ImageCache` did, and only then remembered as failed, so a broken file is
 * requested five times, not every frame, which matters because `draw` runs
 * sixty times a second. Until the last try a picture is still on its way.
 *
 * `strip` is the same bargain for animation layers: one base texture per file,
 * cut into one sub-texture per cell, cached under the strip's own key. Every
 * sniper tower in the yard therefore shares one array of thirty textures rather
 * than cutting its own. A strip that failed is asked for a few times more,
 * minutes apart ({@link STRIP_RETRY_MS}).
 */
export class YardTextures {
  /** Whether `destroy` has run: a retry still waiting then gives up. */
  private destroyed = false;

  private readonly ready = new Map<string, Texture>();
  private readonly strips = new Map<string, Texture[]>();
  private readonly pending = new Map<string, Promise<void>>();
  private readonly failed = new Set<string>();
  /** Strips still on their way after {@link STRIP_LATE_MS}. */
  private readonly late = new Set<string>();
  /** The waits now running (`after`), cleared with the yard. */
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  /** Cells copied out of an oversized picture: they own their canvas, so they are destroyed with it. */
  private readonly owned = new Set<Texture>();

  /** Extra listeners added by `watch`, alongside the one the owner passed in. */
  private readonly watchers = new Set<(key: string) => void>();

  /**
   * Called once per texture that arrives, and once per one that fails for
   * good, so the renderer knows to redraw: the yard stops waiting for it.
   */
  constructor(private readonly onReady: (key: string) => void) {}

  /**
   * Adds another listener for arriving textures, and returns its undo.
   *
   * The cache belongs to the isometric yard, but the blueprint draws the same
   * pictures on its tiles and has to know when one lands. Sharing the cache is
   * the point: a second one would be a second set of `Texture` objects over the
   * same images, and a second pass of resolution work for a yard that has
   * already paid for it.
   */
  watch(listener: (key: string) => void): () => void {
    this.watchers.add(listener);
    return () => this.watchers.delete(listener);
  }

  private announce(key: string): void {
    this.onReady(key);
    for (const watcher of this.watchers) watcher(key);
  }

  /**
   * The texture for an image, requesting it if this is the first ask.
   *
   * An image with a frame is an animation strip, and only its first cell is
   * wanted; the sub-texture shares the uploaded image, so the strip is
   * downloaded and decoded once however many buildings use it.
   */
  get(image: ResolvedImage): Texture | null {
    const key = keyFor(image);

    const cached = this.ready.get(key);
    if (cached) return cached;
    if (this.failed.has(key) || this.pending.has(key)) return null;

    const frame = image.frame;
    this.pending.set(
      key,
      this.load(image.url)
        .then((texture) => {
          this.ready.set(
            key,
            frame ? this.cell(texture, { x: 0, y: 0, width: frame.width, height: frame.height }) : texture,
          );
          this.announce(key);
        })
        .catch((caught: unknown) => {
          console.warn(`Building art ${image.url} did not load in ${LOAD_TRIES} tries; drawing a placeholder.`, caught);
          reportGraphicsProblem("sheet-failed", pictureName(image.url), errorWords(caught));
          this.failed.add(key);
          this.announce(key);
        })
        .finally(() => {
          this.pending.delete(key);
        }),
    );

    return null;
  }

  /**
   * The cells of an animation strip, or null until the file has arrived.
   *
   * Cut once per strip and shared: `Texture` objects over one `TextureSource`
   * cost a frame rectangle each and no GPU memory of their own, so thirty of
   * them is cheaper than the alternative of thirty base textures.
   */
  strip(anim: ResolvedAnim): Texture[] | null {
    const key = stripKey(anim);

    const cached = this.strips.get(key);
    if (cached) return cached;
    if (this.failed.has(key) || this.pending.has(key)) return null;

    // One that neither arrives nor fails: the watchers are told, so the building's still picture can stand in.
    this.after(STRIP_LATE_MS, () => {
      if (!this.pending.has(key)) return;
      this.late.add(key);
      this.announce(key);
    });
    this.pending.set(
      key,
      this.fetchStrip(anim, key, 0).finally(() => {
        this.pending.delete(key);
        this.late.delete(key);
      }),
    );

    return null;
  }

  /**
   * Loads a strip and cuts it. One that fails counts as missing, so nothing
   * waits for it, and is asked for again after each of
   * {@link STRIP_RETRY_MS}; it stops being missing if it arrives.
   */
  private async fetchStrip(anim: ResolvedAnim, key: string, round: number): Promise<void> {
    try {
      const texture = await this.load(anim.url);
      if (this.destroyed) return;
      // Fitted to the file rather than trusted: nine strips in the props
      // table describe an image the server does not have. See `stripCells`.
      const cut = stripCells(anim, texture.source.width, texture.source.height);
      const cells: Texture[] = [];
      const columns = cut.columns ?? cut.frames;
      for (let i = 0; i < cut.frames; i++) {
        cells.push(
          this.cell(texture, {
            x: (i % columns) * cut.width,
            y: Math.floor(i / columns) * cut.height,
            width: cut.width,
            height: cut.height,
          }),
        );
      }
      this.strips.set(key, cells);
      this.failed.delete(key);
      this.late.delete(key);
      this.announce(key);
    } catch (caught) {
      if (this.destroyed) return;
      const wait = STRIP_RETRY_MS[round];
      if (wait !== undefined) this.after(wait, () => void this.fetchStrip(anim, key, round + 1));
      if (round > 0) return;
      console.warn(`Building animation ${anim.url} did not load in ${LOAD_TRIES} tries; skipping the layer.`, caught);
      reportGraphicsProblem("sheet-failed", pictureName(anim.url), errorWords(caught));
      this.failed.add(key);
      this.late.delete(key);
      this.announce(key);
    }
  }

  /** Runs `then` after `ms`, unless this yard is gone by then. */
  private after(ms: number, then: () => void): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      then();
    }, ms);
    this.timers.add(timer);
  }

  /**
   * A cell over a loaded picture. A picture bigger than the graphics card
   * holds (a 3D tower's 6144 px turret strip on a 4096 px phone) has each cell
   * copied out on its own: bound whole, WebGL refuses it and every tower using
   * it is drawn as a black box.
   */
  private cell(texture: Texture, rect: { x: number; y: number; width: number; height: number }): Texture {
    const made = cellTexture(texture.source, rect);
    if (made.owned) this.owned.add(made.texture);
    return made.texture;
  }

  /** `loadWithRetries`, given up once this yard is gone. */
  private load(url: string): Promise<Texture> {
    return loadWithRetries(url, () => this.destroyed);
  }

  /** True once this strip has failed; it is still asked for now and then ({@link STRIP_RETRY_MS}). */
  isStripMissing(anim: ResolvedAnim): boolean {
    return this.failed.has(stripKey(anim));
  }

  /** True while there is no strip to draw: it failed, or it has kept the yard waiting for {@link STRIP_LATE_MS}. */
  isStripAbsent(anim: ResolvedAnim): boolean {
    const key = stripKey(anim);
    return this.failed.has(key) || this.late.has(key);
  }

  /** True once this image is known not to be coming. */
  isMissing(image: ResolvedImage): boolean {
    return this.failed.has(keyFor(image));
  }

  /** How many distinct images failed. The scene reports it. */
  get missingCount(): number {
    return this.failed.size;
  }

  /**
   * Drops the sub-textures this made and forgets the failures.
   *
   * Whole images stay in the `Assets` cache, so leaving the yard and coming
   * back re-uses them instead of re-downloading.
   */
  destroy(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    for (const [key, texture] of this.ready) {
      // Only the strip sub-textures are ours to destroy; a whole image belongs
      // to the Assets cache and may still be wanted by another screen.
      if (key.includes("#")) texture.destroy(this.owned.has(texture));
    }
    for (const cells of this.strips.values()) {
      for (const cell of cells) cell.destroy(this.owned.has(cell));
    }
    this.owned.clear();
    this.strips.clear();
    this.ready.clear();
    this.failed.clear();
    this.late.clear();
    this.pending.clear();
    this.watchers.clear();
    this.destroyed = true;
  }
}

const stripKey = (anim: ResolvedAnim): string =>
  `${anim.url}#${anim.width}x${anim.height}x${anim.frames}x${anim.columns ?? 0}`;

const keyFor = (image: ResolvedImage): string =>
  image.frame ? `${image.url}#${image.frame.width}x${image.frame.height}` : image.url;
