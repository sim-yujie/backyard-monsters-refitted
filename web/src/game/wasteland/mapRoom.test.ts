import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { artPath } from "@/artUrl";
import {
  MARKER_HEIGHT,
  ROOM_FRAMES,
  ROOM_LOOKS,
  ROOM_PAINTING,
  markerKind,
  roomArt,
  roomFlakeBox,
  roomFrameFor,
  roomSpot,
  roomWorld,
  type MarkerKind,
} from "./mapRoom";

/** The 43 yards' places, as the server lays them out (ring, arm, place). */
const YARDS = [
  ...[0, 1, 2, 3, 4, 5].flatMap((arm) => [0, 1, 2].map((place) => ({ ring: 0, arm, place, kind: "leaf" as const }))),
  ...[0, 1, 2, 3, 4, 5].map((arm) => ({ ring: 1, arm, place: 0, kind: "junction" as const })),
  ...[0, 1, 2, 3, 4, 5].flatMap((arm) => [0, 1].map((place) => ({ ring: 2, arm, place, kind: "leaf" as const }))),
  ...[0, 1, 2, 3, 4, 5].map((arm) => ({ ring: 3, arm, place: 0, kind: "junction" as const })),
  { ring: 4, arm: null, place: 0, kind: "throne" as const },
];
const PUBLIC = resolve(__dirname, "../../../../server/public");
const KINDS: readonly MarkerKind[] = ["drift", "hollow", "gate", "keep", "throne"];

describe("the Frozen Wasteland map room", () => {
  it("has 43 yards", () => expect(YARDS).toHaveLength(43));

  it("puts every yard on both paintings, inside the snowflake's box, the box inside the world", () => {
    for (const [look, frame] of ROOM_LOOKS.flatMap((one) => ROOM_FRAMES.map((two) => [one, two] as const))) {
      const painting = ROOM_PAINTING[look][frame];
      const world = roomWorld(painting);
      const box = roomFlakeBox(painting);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.top).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(world.width);
      expect(box.bottom).toBeLessThanOrEqual(world.height);
      for (const yard of YARDS) {
        const spot = roomSpot(painting, yard);
        expect(spot.x, frame).toBeGreaterThan(box.left);
        expect(spot.x, frame).toBeLessThan(box.right);
        expect(spot.y, frame).toBeGreaterThan(box.top);
        expect(spot.y, frame).toBeLessThan(box.bottom);
      }
    }
  });

  it("keeps the closest two yards apart on both paintings, as round 2 spread them", () => {
    for (const [look, frame] of ROOM_LOOKS.flatMap((one) => ROOM_FRAMES.map((two) => [one, two] as const))) {
      const spots = YARDS.map((yard) => roomSpot(ROOM_PAINTING[look][frame], yard));
      let closest = Infinity;
      for (let i = 0; i < spots.length; i++) {
        for (let j = i + 1; j < spots.length; j++) closest = Math.min(closest, Math.hypot(spots[i]!.x - spots[j]!.x, spots[i]!.y - spots[j]!.y));
      }
      // World px: at least as far apart as a junction's camp is tall.
      expect(closest, `${look} ${frame}`).toBeGreaterThan(MARKER_HEIGHT.gate * 2);
    }
  });

  it("has every picture on disk, in both looks", () => {
    for (const look of ROOM_LOOKS) {
      const art = roomArt(look);
      const files = [...ROOM_FRAMES.map(art.painting), art.tile, art.flag, ...KINDS.map(art.marker)];
      for (const file of files) expect(existsSync(resolve(PUBLIC, `.${artPath(file)}`)), file).toBe(true);
    }
    for (const badge of ["open", "locked", "waiting", "call", "cleared", "throne"]) {
      expect(existsSync(resolve(PUBLIC, `assets/wasteland/room/badge-${badge}.webp`)), badge).toBe(true);
    }
  });

  it("shows the tall painting on upright phones and iPads, the wide one elsewhere", () => {
    // The room left between the top bar and the docks.
    expect(roomFrameFor({ width: 366, height: 668 })).toBe("tall"); // phone upright
    expect(roomFrameFor({ width: 744, height: 848 })).toBe("tall"); // iPad upright
    expect(roomFrameFor({ width: 820, height: 260 })).toBe("wide"); // phone on its side
    expect(roomFrameFor({ width: 1000, height: 590 })).toBe("wide"); // iPad on its side
    expect(roomFrameFor({ width: 1256, height: 544 })).toBe("wide"); // desktop 1280 x 720
  });

  it("names each ring's camp", () => {
    expect(YARDS.map(markerKind).filter((kind) => kind === "drift")).toHaveLength(18);
    expect(YARDS.map(markerKind).filter((kind) => kind === "hollow")).toHaveLength(12);
    expect(markerKind({ ring: 1, kind: "junction" })).toBe("gate");
    expect(markerKind({ ring: 3, kind: "junction" })).toBe("keep");
    expect(markerKind({ ring: 4, kind: "throne" })).toBe("throne");
  });
});
