import { describe, expect, test } from "bun:test";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import type { LayoutNode } from "../../schemas/YardPlannerSchemas.js";
import type { BuildingDataMap } from "../../types/BuildingData.js";
import { TROJAN_HORSE_TYPE } from "../../game-data/buildingFootprints.js";
import { TROJAN_HORSE_SPOT } from "../raids/trojanHorse.js";
import { KEPT_FREE } from "./decorationArea.js";
import { rectOf } from "./layoutGeometry.js";
import { checkNodePlacement } from "./validateLayout.js";

/**
 * On the main yard a decoration may stand outside the plot, anywhere in the
 * Flash planner's 3240 x 2600 area (owner, 31 Dec 2026), but not on ground
 * kept free for the cave, the Frozen Rift and the Trojan Horse; everything else
 * stays inside. Expansion 0 is a 1000 x 800 plot, x in [-500, 500), y in
 * [-400, 400). Type 28 is the American Flag (20 x 20), 17 the Block.
 */

const FLAG = 28;
const BLOCK = 17;

const node = (id: number, t: number, x: number, y: number): LayoutNode => ({ id, t, x, y });

const saved = {
  "1": { id: 1, t: FLAG, X: 900, Y: 0 },
  "2": { id: 2, t: BLOCK, X: 900, Y: 100 },
  "3": { id: 3, t: FLAG, X: 0, Y: 0 },
} as unknown as BuildingDataMap;

const refusal = (run: () => void): ClientSafeError => {
  try {
    run();
  } catch (error) {
    return error as ClientSafeError;
  }
  throw new Error("expected a refusal");
};

describe("checkNodePlacement: decorations outside the plot", () => {
  const place = (t: number, x: number, y: number, kind?: "main" | "outpost" | "inferno") => () =>
    checkNodePlacement([node(3, t, x, y)], 0, saved, kind);

  test("a decoration may go anywhere in the larger area, out to its last cell", () => {
    expect(place(FLAG, 520, 0)).not.toThrow();
    expect(place(FLAG, -1620, -1300)).not.toThrow();
    expect(place(FLAG, 1600, 1280)).not.toThrow();
  });

  test("past the larger area is refused", () => {
    expect(refusal(place(FLAG, 1605, 0)).data).toMatchObject({ outOfBounds: [3] });
    expect(refusal(place(FLAG, 0, 1285)).data).toMatchObject({ outOfBounds: [3] });
    expect(refusal(place(FLAG, -1625, 0)).data).toMatchObject({ outOfBounds: [3] });
  });

  test("ground kept free for the cave, the rift and the horse is refused, beside it is fine", () => {
    for (const [x, y] of [[-1100, -100], [-70, -1200], [0, -750]] as const) {
      expect(refusal(place(FLAG, x, y)).data).toMatchObject({ keptFree: [3] });
    }
    expect(place(FLAG, -1010, -100)).not.toThrow();
    expect(place(FLAG, 70, -750)).not.toThrow();
  });

  test("one already standing on kept ground, or past the area, may stay but not shift", () => {
    const old = {
      "1": { id: 1, t: FLAG, X: -1100, Y: -100 },
      "4": { id: 4, t: FLAG, X: 1700, Y: 0 },
    } as unknown as BuildingDataMap;
    expect(() => checkNodePlacement([node(1, FLAG, -1100, -100), node(4, FLAG, 1700, 0)], 0, old)).not.toThrow();
    expect(refusal(() => checkNodePlacement([node(1, FLAG, -1095, -100)], 0, old)).data).toMatchObject({ keptFree: [1] });
    expect(refusal(() => checkNodePlacement([node(4, FLAG, 1705, 0)], 0, old)).data).toMatchObject({ outOfBounds: [4] });
  });

  test("anything but a decoration stays inside the plot", () => {
    const error = refusal(() => checkNodePlacement([node(2, BLOCK, 900, 100)], 0, saved));
    expect(error.data).toMatchObject({ outOfBounds: [2] });
  });

  test("an outpost and an Inferno yard keep their decorations inside", () => {
    expect(refusal(place(FLAG, 900, 0, "outpost")).data).toMatchObject({ outOfBounds: [3] });
    expect(refusal(place(FLAG, 900, 0, "inferno")).data).toMatchObject({ outOfBounds: [3] });
  });

  test("two decorations out there may not overlap", () => {
    const error = refusal(() => checkNodePlacement([node(1, FLAG, 900, 0), node(3, FLAG, 910, 10)], 0, saved));
    expect(error.data).toMatchObject({ overlapping: [1, 3] });
  });
});

describe("KEPT_FREE", () => {
  test("covers the Trojan Horse's own spot", () => {
    const { x, y } = TROJAN_HORSE_SPOT;
    const horse = rectOf(TROJAN_HORSE_TYPE, x, y);
    expect(KEPT_FREE).toContainEqual(horse);
  });
});
