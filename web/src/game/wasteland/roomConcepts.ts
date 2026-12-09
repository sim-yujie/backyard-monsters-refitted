import type { WastelandYard } from "@/api/wasteland";
import { yardPoint, type Point } from "./wastelandMap";

/**
 * The Frozen Wasteland's MAP ROOM (round 3): a full-screen scene of its own,
 * opened from the Frostmaw portal as Map Room 2 opens from the yard
 * (`app/scenes/WastelandScene.ts`). Owner, 9 Dec 2026, on round 2's window:
 * "can't it spawn a proper map room rather than a panel? ... the graphics are
 * horrendous. They don't look like a game asset but like some kid doodled."
 *
 * So every picture is painted (Codex gpt-6.1-sol, from real game art,
 * `art-samples/wasteland-room/`): a painted landscape laid out as the
 * snowflake from a guide of the yards' own points, and painted yard markers
 * set on its clearings. ROUND 3 CONCEPTS, three art directions for the
 * owner's pick (`?wroom=a|b|c`); the picked one is built out next round.
 *
 * Geometry: the backdrop is a 1536x1024 painting; the world is that picture
 * at {@link ROOM_WORLD_SCALE}x, and a yard's spot is its snowflake point
 * (`wastelandMap.ts` `yardPoint`, the "seal" layout, round 2's default) put
 * through the concept's centre and radii, the same numbers the guide was
 * drawn with (`art-samples/wasteland-room/guide.py`).
 */

export type RoomConceptId = "a" | "b" | "c";
export const ROOM_CONCEPTS: readonly RoomConceptId[] = ["a", "b", "c"];

export type MarkerKind = "drift" | "hollow" | "gate" | "keep" | "throne";

export interface RoomConcept {
  readonly id: RoomConceptId;
  readonly name: string;
  /** The painted backdrop, `/assets/wasteland/room/`. */
  readonly backdrop: string;
  /** The snowflake's centre and radii on the painting, painting px. */
  readonly centre: Point;
  readonly radius: Point;
  /** Each kind's marker picture and its height on the painting (px); the point `foot` of the way down stands on the spot. */
  readonly markers: Readonly<Record<MarkerKind, { readonly file: string; readonly height: number; readonly foot: number }>>;
  /** The cleared yard's mark (a planted banner, or the war table's pin), height on the painting. */
  readonly flag: { readonly file: string; readonly height: number };
  /** The colour round the painting, where a tall screen sees past its edge, till its tile is in. */
  readonly surround: number;
  /** A painted texture repeated round the painting (mirrored 2x2, so it has no seams), the painting's edge feathered into it. */
  readonly tile: string;
  /** The sides' darkening on the painting, for the HUD's legibility. */
  readonly ink: "light" | "dark";
  /** The name plate under each yard: carved ice, parchment or the world map's cream plate. */
  readonly plate: "ice" | "parchment" | "cream";
}

export const ROOM_PAINTING = { width: 1536, height: 1024 } as const;
/** World px per painting px. */
export const ROOM_WORLD_SCALE = 2;

const painted = (prefix: string, height: Record<MarkerKind, number>, foot = 0.84): RoomConcept["markers"] => ({
  drift: { file: `${prefix}-drift.webp`, height: height.drift, foot },
  hollow: { file: `${prefix}-hollow.webp`, height: height.hollow, foot },
  gate: { file: `${prefix}-gate.webp`, height: height.gate, foot },
  keep: { file: `${prefix}-keep.webp`, height: height.keep, foot },
  throne: { file: `${prefix}-throne.webp`, height: height.throne, foot },
});

export const ROOM_CONCEPT: Readonly<Record<RoomConceptId, RoomConcept>> = {
  a: {
    id: "a",
    name: "Glacier Diorama",
    backdrop: "a-bg.webp",
    tile: "a-tile.webp",
    // The painting came out a little taller than its guide (600 x 375 round 768, 530): fitted to its clearings (`fit.py`).
    centre: { x: 766, y: 511 },
    radius: { x: 616, y: 388 },
    markers: painted("a", { drift: 58, hollow: 54, gate: 76, keep: 92, throne: 150 }),
    flag: { file: "a-flag.webp", height: 44 },
    plate: "ice",
    surround: 0x08121c,
    ink: "dark",
  },
  b: {
    id: "b",
    name: "Frost War Table",
    backdrop: "b-bg.webp",
    tile: "b-tile.webp",
    centre: { x: 768, y: 512 },
    radius: { x: 450, y: 450 },
    markers: painted("b", { drift: 54, hollow: 54, gate: 70, keep: 88, throne: 150 }, 0.82),
    flag: { file: "b-flag.webp", height: 40 },
    plate: "parchment",
    surround: 0x2a1a10,
    ink: "dark",
  },
  c: {
    id: "c",
    name: "Frozen Expanse",
    backdrop: "c-bg.webp",
    tile: "c-tile.webp",
    centre: { x: 768, y: 520 },
    radius: { x: 560, y: 440 },
    markers: painted("c", { drift: 52, hollow: 56, gate: 72, keep: 92, throne: 150 }, 0.9),
    flag: { file: "c-flag.webp", height: 40 },
    plate: "cream",
    surround: 0x1d4a66,
    ink: "light",
  },
};

/** What a yard's marker shows. */
export const markerKind = (yard: Pick<WastelandYard, "ring" | "kind">): MarkerKind =>
  yard.kind === "throne" ? "throne" : (["drift", "gate", "hollow", "keep"] as const)[yard.ring] ?? "drift";

/** A yard's spot in the world (world px), the foot of its marker. */
export const roomSpot = (concept: RoomConcept, yard: Pick<WastelandYard, "ring" | "arm" | "place">): Point => {
  const at = yardPoint(yard, "seal");
  return {
    x: (concept.centre.x + at.x * concept.radius.x) * ROOM_WORLD_SCALE,
    y: (concept.centre.y + at.y * concept.radius.y) * ROOM_WORLD_SCALE,
  };
};

/** The world's size, world px. */
export const ROOM_WORLD = { width: ROOM_PAINTING.width * ROOM_WORLD_SCALE, height: ROOM_PAINTING.height * ROOM_WORLD_SCALE } as const;

/** The snowflake's box in the world (world px), for the camera's first look: every yard and its marker in view. */
export const roomFlakeBox = (concept: RoomConcept): { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number } => {
  const s = ROOM_WORLD_SCALE;
  const marginX = 70;
  const marginTop = 110;
  const marginBottom = 50;
  return {
    left: (concept.centre.x - concept.radius.x - marginX) * s,
    right: (concept.centre.x + concept.radius.x + marginX) * s,
    top: (concept.centre.y - concept.radius.y - marginTop) * s,
    bottom: (concept.centre.y + concept.radius.y + marginBottom) * s,
  };
};

/** The concept on show: `?wroom=a|b|c`, else the one kept, else `a`. Gone once the owner picks. */
export const roomConceptId = (): RoomConceptId => {
  try {
    const asked = new URLSearchParams(globalThis.location?.search ?? "").get("wroom");
    if (asked && (ROOM_CONCEPTS as readonly string[]).includes(asked)) {
      globalThis.localStorage?.setItem("bymr.wroom", asked);
      return asked as RoomConceptId;
    }
    const kept = globalThis.localStorage?.getItem("bymr.wroom");
    if (kept && (ROOM_CONCEPTS as readonly string[]).includes(kept)) return kept as RoomConceptId;
  } catch {
    // Storage blocked: the default.
  }
  return "a";
};
