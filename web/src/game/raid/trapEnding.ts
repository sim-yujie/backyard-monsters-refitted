import { Container, Rectangle, Sprite, Texture } from "pixi.js";
import type { Point } from "@/game/yard/YardGrid";

/**
 * The closing scene of a Trojan Horse's or a Christmas present's fight (beta
 * 13, owner 24 Dec 2026): once the last monster is gone, or the raiders have
 * walked off, the view glides to the horse or the box, which creaks and falls
 * apart in a puff of dust. About three seconds; the tribe's letter follows on
 * the yard (`trapLetters.ts`).
 *
 * Drawing only. The fight is over and its finish already on its way: nothing
 * here can hold that up or change it (`raidPlugin.ts`). It runs on the wall
 * clock and always ends: at its last moment, at a tap or a key, when the tab
 * is hidden, or when it is stopped, and from then on the prop is not drawn.
 */

/** The view's way to the prop. */
export const GLIDE_MS = 800;
/** Then it creaks, until it falls. */
export const FALL_AT_MS = 1_250;
/** The whole scene. */
export const TRAP_ENDING_MS = 2_900;
/** The longest it waits for raiders still walking off before it starts. */
export const WALK_OFF_MAX_MS = 4_000;

/** How far above the middle of its ground the view rests: the prop stands tall, and the strip covers the top. */
const LIFT_PX = 55;
const FRAME_MS = 16;
const CREAK_PX = 3;
/** The pictures are cut into this many pieces. */
const COLUMNS = 5;
const ROWS = 4;
/** World px per second, and per second squared. */
const GRAVITY = 520;
const FADE_AT_MS = 900;
const FADE_MS = 650;

export interface TrapEndingYard {
  centreOf(id: number): Point | null;
  picturesOf(id: number): Sprite[];
  nudgeBuilding(id: number, dx: number, dy: number): void;
  setConcealed(id: number, concealed: boolean): void;
}

export interface TrapEndingDeps {
  readonly id: number;
  readonly yard: TrapEndingYard;
  /** Where the pieces are drawn, world px. */
  readonly layer: Container;
  /** The middle of the view now, world px. */
  readonly viewAt: () => Point;
  readonly centreOn: (point: Point) => void;
  /** The dust and the sound (`AttackPresentation.crumble`). */
  readonly crumble: (id: number) => void;
  /** Whether the fight's last moments still play: raiders walking off. */
  readonly playing: () => boolean;
  /** The view is the scene's from here: whatever else moved it lets go. */
  readonly onStart: () => void;
  /** No scene at all, only its end: less motion asked for, or a playback that jumped to its end. */
  readonly still: boolean;
}

export interface TrapEnding {
  /** Resolves once the scene is over, however it ended. */
  readonly done: Promise<void>;
  /** Ends it now. */
  readonly stop: () => void;
}

interface Piece {
  readonly sprite: Sprite;
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly spin: number;
  /** Where it comes to lie. */
  readonly ground: number;
  readonly delay: number;
}

/** A steady "random" 0..1 for piece `n`: the same fall every time. */
const noise = (n: number): number => {
  const value = Math.sin(n * 127.1 + 311.7) * 43_758.5453;
  return value - Math.floor(value);
};

const easeInOut = (t: number): number => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);

/** Cuts a building's pictures into pieces that fly apart from `centre`. */
const cut = (pictures: readonly Sprite[], centre: Point, layer: Container): Piece[] => {
  const pieces: Piece[] = [];
  for (const picture of pictures) {
    const { texture } = picture;
    const width = texture.frame.width / COLUMNS;
    const height = texture.frame.height / ROWS;
    const left = picture.x - picture.anchor.x * texture.frame.width * picture.scale.x;
    const top = picture.y - picture.anchor.y * texture.frame.height * picture.scale.y;
    for (let index = 0; index < COLUMNS * ROWS; index += 1) {
      const column = index % COLUMNS;
      const row = Math.floor(index / COLUMNS);
      const seed = pieces.length;
      const sprite = new Sprite(
        new Texture({
          source: texture.source,
          frame: new Rectangle(texture.frame.x + column * width, texture.frame.y + row * height, width, height),
        }),
      );
      sprite.anchor.set(0.5);
      sprite.scale.copyFrom(picture.scale);
      sprite.tint = picture.tint;
      const x = left + (column + 0.5) * width * picture.scale.x;
      const y = top + (row + 0.5) * height * picture.scale.y;
      sprite.position.set(x, y);
      layer.addChild(sprite);
      pieces.push({
        sprite,
        x,
        y,
        vx: (x - centre.x) * 0.9 + (noise(seed) - 0.5) * 60,
        vy: -30 - noise(seed + 50) * 90,
        spin: (noise(seed + 100) - 0.5) * 5,
        // The higher a piece stood, the nearer the back it may land.
        ground: Math.max(y, centre.y - 14 + noise(seed + 150) * 46),
        // The top gives way last.
        delay: (ROWS - 1 - row) * 45 + noise(seed + 200) * 60,
      });
    }
    picture.destroy();
  }
  return pieces;
};

/** Seconds until a piece thrown up at `vy` has fallen `drop` px. */
const fallSeconds = (vy: number, drop: number): number => (-vy + Math.sqrt(vy * vy + 2 * GRAVITY * drop)) / GRAVITY;

const placePiece = (piece: Piece, sinceFall: number): void => {
  const age = Math.max(0, sinceFall - piece.delay) / 1000;
  const landed = fallSeconds(piece.vy, piece.ground - piece.y);
  const t = Math.min(age, landed);
  piece.sprite.position.set(piece.x + piece.vx * t, piece.y + piece.vy * t + (GRAVITY * t * t) / 2);
  piece.sprite.rotation = piece.spin * t;
  piece.sprite.alpha = 1 - Math.min(1, Math.max(0, (sinceFall - FADE_AT_MS) / FADE_MS));
};

export const playTrapEnding = (deps: TrapEndingDeps): TrapEnding => {
  const { id, yard } = deps;
  let finish = (): void => {};
  const done = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const holder = new Container();
  holder.eventMode = "none";
  let pieces: Piece[] = [];
  let ended = false;
  let fallen = false;
  let from: Point | null = null;
  let startedAt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const askedAt = Date.now();

  const onHidden = (): void => {
    if (document.hidden) stop();
  };
  const stop = (): void => {
    if (ended) return;
    ended = true;
    if (timer !== null) clearTimeout(timer);
    globalThis.removeEventListener("pointerdown", stop, true);
    globalThis.removeEventListener("keydown", stop, true);
    document.removeEventListener("visibilitychange", onHidden);
    try {
      // Whatever cut it short, the prop is gone from the yard.
      yard.nudgeBuilding(id, 0, 0);
      yard.setConcealed(id, true);
      for (const piece of pieces) piece.sprite.destroy({ texture: true });
      pieces = [];
      holder.destroy({ children: true });
    } finally {
      finish();
    }
  };

  const fall = (centre: Point): void => {
    fallen = true;
    yard.nudgeBuilding(id, 0, 0);
    // The dust first: it asks where the prop stands, which a concealed one no longer says.
    deps.crumble(id);
    // Under the dust, over the yard.
    deps.layer.addChildAt(holder, 0);
    pieces = cut(yard.picturesOf(id), centre, holder);
    yard.setConcealed(id, true);
  };

  let centre: Point | null = null;
  /** One step; anything going wrong in it ends the scene rather than leaving the player on it. */
  const frame = (): void => {
    if (ended) return;
    try {
      step();
    } catch (caught) {
      console.warn("The closing scene stopped", caught);
      stop();
    }
  };
  const step = (): void => {
    const now = Date.now();
    if (from === null) {
      if (deps.playing() && now - askedAt < WALK_OFF_MAX_MS) {
        timer = setTimeout(frame, FRAME_MS * 4);
        return;
      }
      centre = yard.centreOf(id);
      if (!centre) return stop();
      deps.onStart();
      from = deps.viewAt();
      startedAt = now;
      globalThis.addEventListener("pointerdown", stop, true);
      globalThis.addEventListener("keydown", stop, true);
    }
    const at = centre!;
    const age = now - startedAt;
    if (age >= TRAP_ENDING_MS) return stop();
    if (age <= GLIDE_MS + FRAME_MS * 4) {
      const way = easeInOut(Math.min(1, age / GLIDE_MS));
      deps.centreOn({ x: from.x + (at.x - from.x) * way, y: from.y + (at.y - LIFT_PX - from.y) * way });
    }
    if (!fallen && age >= FALL_AT_MS) fall(at);
    if (fallen) for (const piece of pieces) placePiece(piece, age - FALL_AT_MS);
    else if (age > GLIDE_MS) {
      const creak = (age - GLIDE_MS) / (FALL_AT_MS - GLIDE_MS);
      yard.nudgeBuilding(id, Math.sin(age / 18) * CREAK_PX * creak, 0);
    }
    timer = setTimeout(frame, FRAME_MS);
  };

  if (deps.still || document.hidden) {
    stop();
  } else {
    document.addEventListener("visibilitychange", onHidden);
    frame();
  }
  return { done, stop };
};
