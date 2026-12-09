import type { WastelandYard } from "@/api/wasteland";
import { artUrl } from "@/artUrl";
import { yardPoint, type Point } from "./wastelandMap";

/**
 * The Frozen Wasteland's MAP ROOM: a full-screen scene of its own, opened from
 * the Frostmaw portal as Map Room 2 opens from the yard
 * (`app/scenes/WastelandScene.ts`). Owner, 9 Dec 2026, on round 2's window:
 * "can't it spawn a proper map room rather than a panel? ... the graphics are
 * horrendous. They don't look like a game asset but like some kid doodled."
 * Round 3 showed three painted concepts; the owner picked A, the GLACIER
 * DIORAMA (9 Dec): a snowflake-shaped glacier island in a night sea, its 43
 * yards painted camps on its clearings.
 *
 * Every picture is painted by Codex (gpt-6.1-sol) from real game art
 * (`art-samples/wasteland-room/make.sh`), once per look: Modern, and Classic
 * (the Flash game's dusty pre-rendered look). Each look has two paintings of
 * the same island: WIDE (3/4 view, for computers, iPads on their side and
 * phones on their side) and TALL (a steeper camera, so the snowflake is about
 * as tall as it is wide, for upright phones and iPads: on a phone the wide one
 * left the snowflake small with sea above and below).
 *
 * Geometry: a painting's world is the picture at {@link ROOM_WORLD_SCALE}x; a
 * yard's spot is its snowflake point (`wastelandMap.ts` `yardPoint`, the
 * "seal" layout) put through the painting's centre and radii, the numbers its
 * guide was drawn with and then fitted to the painted clearings
 * (`art-samples/wasteland-room/guide.py`, `fit.py`).
 */

export type MarkerKind = "drift" | "hollow" | "gate" | "keep" | "throne";
export type RoomLook = "modern" | "classic";
export type RoomFrame = "wide" | "tall";
export const ROOM_FRAMES: readonly RoomFrame[] = ["wide", "tall"];
export const ROOM_LOOKS: readonly RoomLook[] = ["modern", "classic"];

export interface RoomPainting {
  readonly frame: RoomFrame;
  /** The painting's size, painting px. */
  readonly width: number;
  readonly height: number;
  /** The snowflake's centre and radii on the painting, painting px. */
  readonly centre: Point;
  readonly radius: Point;
}

/** Each kind's camp height on the painting (px), the same in both looks and both paintings; the point `foot` of the way down stands on the spot. */
export const MARKER_HEIGHT: Readonly<Record<MarkerKind, number>> = { drift: 56, hollow: 52, gate: 70, keep: 80, throne: 140 };
export const MARKER_FOOT = 0.84;
/** The cleared yard's planted banner, its height on the painting. */
export const FLAG_HEIGHT = 44;

/**
 * Each painting's snowflake, fitted to its painted clearings (`fit.py`); the
 * guides drew wide at 600 x 375 round (768, 530) on 1536 x 1024, and tall at
 * 452 x 400 round (512, 780) on 1024 x 1536 (a camera about 60 degrees above).
 */
export const ROOM_PAINTING: Readonly<Record<RoomLook, Readonly<Record<RoomFrame, RoomPainting>>>> = {
  modern: {
    wide: { frame: "wide", width: 1536, height: 1024, centre: { x: 766, y: 511 }, radius: { x: 616, y: 388 } },
    tall: { frame: "tall", width: 1024, height: 1536, centre: { x: 509, y: 763 }, radius: { x: 457, y: 401 } },
  },
  classic: {
    wide: { frame: "wide", width: 1536, height: 1024, centre: { x: 765, y: 513 }, radius: { x: 613, y: 381 } },
    tall: { frame: "tall", width: 1024, height: 1536, centre: { x: 511, y: 766 }, radius: { x: 454, y: 401 } },
  },
};

/** World px per painting px. */
export const ROOM_WORLD_SCALE = 2;

/** The room's pictures' addresses, `/assets/wasteland/room/<look>/<name>.webp`. */
export const roomArt = (look: RoomLook) => {
  const file = (name: string): string => artUrl(`/assets/wasteland/room/${look}/${name}.webp`);
  return {
    painting: (frame: RoomFrame) => file(frame),
    /** The sea round the painting, a painted texture repeated (mirrored 2x2, so it has no seams). */
    tile: file("tile"),
    marker: (kind: MarkerKind) => file(kind),
    flag: file("flag"),
    /** The colour round the painting till its tile is in. */
    surround: look === "classic" ? 0x101519 : 0x08121c,
  };
};

/** What a yard's marker shows. */
export const markerKind = (yard: Pick<WastelandYard, "ring" | "kind">): MarkerKind =>
  yard.kind === "throne" ? "throne" : (["drift", "gate", "hollow", "keep"] as const)[yard.ring] ?? "drift";

/**
 * The sea round the painting, as a share of the painting's size on each side:
 * the world reaches that far past the painting, so the camera can centre the
 * snowflake on any screen (an upright phone sees far more height than the
 * tall painting has) and slide it clear of the yard's card.
 */
const ROOM_SEA = 1;

/** A painting's world (world px): its size with the sea round it, and where the painting's top left stands in it. */
export const roomWorld = (painting: RoomPainting): { readonly width: number; readonly height: number; readonly painting: Point } => ({
  width: painting.width * (1 + ROOM_SEA * 2) * ROOM_WORLD_SCALE,
  height: painting.height * (1 + ROOM_SEA * 2) * ROOM_WORLD_SCALE,
  painting: { x: painting.width * ROOM_SEA * ROOM_WORLD_SCALE, y: painting.height * ROOM_SEA * ROOM_WORLD_SCALE },
});

/** A painting px in the world (world px). */
const toWorld = (painting: RoomPainting, x: number, y: number): Point => ({
  x: (painting.width * ROOM_SEA + x) * ROOM_WORLD_SCALE,
  y: (painting.height * ROOM_SEA + y) * ROOM_WORLD_SCALE,
});

/** A yard's spot in the world (world px), the foot of its marker. */
export const roomSpot = (painting: RoomPainting, yard: Pick<WastelandYard, "ring" | "arm" | "place">): Point => {
  const at = yardPoint(yard, "seal");
  return toWorld(painting, painting.centre.x + at.x * painting.radius.x, painting.centre.y + at.y * painting.radius.y);
};

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/**
 * The snowflake's box in the world (world px), for the camera's first look:
 * every camp whole (the tip yards' camps stand inside the radius; the north
 * arm's camps stand up above it; the throne's plaza is the middle).
 */
export const roomFlakeBox = (painting: RoomPainting): Box => {
  // The furthest yards sideways sit at 0.91 of the radius (the tips' side leaves); their camps are about 60 painting px wide.
  const halfWidth = painting.radius.x * 0.91 + 32;
  const topLeft = toWorld(painting, painting.centre.x - halfWidth, painting.centre.y - painting.radius.y - MARKER_HEIGHT.drift * MARKER_FOOT - 8);
  // Below the south tip's camp, the island's ice rim (critique r4: desktops cut it off).
  const bottomRight = toWorld(painting, painting.centre.x + halfWidth, painting.centre.y + painting.radius.y + 56);
  return { left: topLeft.x, top: topLeft.y, right: bottomRight.x, bottom: bottomRight.y };
};

/**
 * Which painting suits a screen: the one whose whole snowflake shows biggest
 * in the room left between the top bar and the docks.
 */
export const roomFrameFor = (room: { readonly width: number; readonly height: number }): RoomFrame => {
  const shown = (frame: RoomFrame): number => {
    const box = roomFlakeBox(ROOM_PAINTING.modern[frame]);
    const width = box.right - box.left;
    const height = box.bottom - box.top;
    const zoom = Math.min(room.width / width, room.height / height);
    return zoom * zoom * width * height;
  };
  return shown("tall") > shown("wide") * 1.08 ? "tall" : "wide";
};
