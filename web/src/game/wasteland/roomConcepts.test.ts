import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOM_CONCEPT, ROOM_CONCEPTS, ROOM_WORLD, markerKind, roomConceptId, roomFlakeBox, roomSpot } from "./roomConcepts";

/** The 43 yards' places, as the server lays them out (ring, arm, place). */
const YARDS = [
  ...[0, 1, 2, 3, 4, 5].flatMap((arm) => [0, 1, 2].map((place) => ({ ring: 0, arm, place, kind: "leaf" as const }))),
  ...[0, 1, 2, 3, 4, 5].map((arm) => ({ ring: 1, arm, place: 0, kind: "junction" as const })),
  ...[0, 1, 2, 3, 4, 5].flatMap((arm) => [0, 1].map((place) => ({ ring: 2, arm, place, kind: "leaf" as const }))),
  ...[0, 1, 2, 3, 4, 5].map((arm) => ({ ring: 3, arm, place: 0, kind: "junction" as const })),
  { ring: 4, arm: null, place: 0, kind: "throne" as const },
];
const ART = resolve(__dirname, "../../../../server/public/assets/wasteland/room");

describe("the Frozen Wasteland map room's concepts", () => {
  it("has 43 yards", () => expect(YARDS).toHaveLength(43));

  it("puts every yard on its painting, the whole snowflake's box inside the world", () => {
    for (const id of ROOM_CONCEPTS) {
      const concept = ROOM_CONCEPT[id];
      for (const yard of YARDS) {
        const spot = roomSpot(concept, yard);
        expect(spot.x).toBeGreaterThan(0);
        expect(spot.x).toBeLessThan(ROOM_WORLD.width);
        expect(spot.y).toBeGreaterThan(0);
        expect(spot.y).toBeLessThan(ROOM_WORLD.height);
      }
      const box = roomFlakeBox(concept);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(ROOM_WORLD.width);
    }
  });

  it("keeps the closest two yards apart, as round 2 spread them", () => {
    for (const id of ROOM_CONCEPTS) {
      const concept = ROOM_CONCEPT[id];
      const spots = YARDS.map((yard) => roomSpot(concept, yard));
      let closest = Infinity;
      for (let i = 0; i < spots.length; i++) {
        for (let j = i + 1; j < spots.length; j++) closest = Math.min(closest, Math.hypot(spots[i]!.x - spots[j]!.x, spots[i]!.y - spots[j]!.y));
      }
      // World px: at least as far apart as a junction's camp is tall.
      expect(closest).toBeGreaterThan(concept.markers.gate.height * 2);
    }
  });

  it("has every picture on disk", () => {
    for (const id of ROOM_CONCEPTS) {
      const concept = ROOM_CONCEPT[id];
      for (const file of [concept.backdrop, concept.tile, concept.flag.file, ...Object.values(concept.markers).map((one) => one.file)]) {
        expect(existsSync(resolve(ART, file)), file).toBe(true);
      }
    }
    for (const badge of ["open", "locked", "waiting", "call", "cleared", "throne"]) expect(existsSync(resolve(ART, `badge-${badge}.webp`))).toBe(true);
  });

  it("names each ring's camp", () => {
    expect(YARDS.map(markerKind).filter((kind) => kind === "drift")).toHaveLength(18);
    expect(YARDS.map(markerKind).filter((kind) => kind === "hollow")).toHaveLength(12);
    expect(markerKind({ ring: 1, kind: "junction" })).toBe("gate");
    expect(markerKind({ ring: 3, kind: "junction" })).toBe("keep");
    expect(markerKind({ ring: 4, kind: "throne" })).toBe("throne");
  });

  it("shows concept a unless asked", () => expect(roomConceptId()).toBe("a"));
});
