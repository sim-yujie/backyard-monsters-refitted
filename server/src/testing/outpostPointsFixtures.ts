import { STARTER_KITS } from "../game-data/starterKits.js";
import type { BuildingData, BuildingDataMap } from "../types/BuildingData.js";
import { kitBuildings } from "../services/yard/starterKit.js";

/**
 * Outpost layouts of every shape the board's points rules treat apart
 * (`services/maproom/v2/outpostPoints.ts`), for the stored-points tests: the
 * three Starter Kits (a resource-paid one still counting down as prefabs),
 * fortified, damaged and destroyed buildings, traps, decorations and enemies,
 * a legacy Stone Block, types 53 and 54, junk entries, an empty and a null
 * layout, and one stored double-encoded as a JSON string.
 */

const CORE = 112;
const CANNON = 20;
const BLOCK = 17;
const STONE_BLOCK = 18;

const one = (id: number, t: number, extra: Partial<BuildingData> = {}): BuildingData =>
  ({ id, x: id * 3, y: id * 2, t, ...extra }) as BuildingData;

const layout = (...buildings: BuildingData[]): BuildingDataMap =>
  Object.fromEntries(buildings.map((building) => [String(building.id), building]));

const kit = (name: string, pay: "resources" | "shiny"): BuildingDataMap =>
  kitBuildings(STARTER_KITS.find((row) => row.name === name)!, pay, {}).buildingdata;

export const OUTPOST_LAYOUTS: Readonly<Record<string, BuildingDataMap | string | null>> = {
  regularKit: kit("Regular Kit", "shiny"),
  megaKit: kit("Mega Kit", "shiny"),
  ultraKit: kit("Ultra Kit", "shiny"),
  ultraKitCountingDown: kit("Ultra Kit", "resources"),
  fortified: layout(one(1, CORE, { l: 1 }), one(2, CANNON, { l: 6, fort: 3 }), one(3, CANNON, { l: 2, fort: 1 })),
  damaged: layout(one(1, CORE, { l: 1, hp: 10 }), one(2, CANNON, { l: 4, hp: 0 }), one(3, CANNON, { l: 4, hp: 12 })),
  trapsAndDecorations: layout(
    one(1, CORE, { l: 1 }),
    one(2, 24, { l: 1 }),
    one(3, 27, { l: 1 }),
    one(4, 28, { l: 1 }),
    one(5, 117, { l: 1 }),
    one(6, CANNON, { l: 1 }),
  ),
  legacyStoneBlock: layout(one(1, CORE, { l: 1 }), one(2, STONE_BLOCK, { l: 9 }), one(3, BLOCK, { l: 3 })),
  oddEntries: layout(
    one(1, CORE, { l: 7 }),
    one(2, 53, { l: 1 }),
    one(3, 54, { l: 1 }),
    one(4, 0),
    one(5, CANNON, { l: 0 }),
    one(6, CANNON, { l: -2, prefab: 3 }),
  ),
  bareCore: layout(one(1, CORE, { l: 1 })),
  empty: {},
  none: null,
  doubleEncoded: JSON.stringify(layout(one(1, CORE, { l: 1 }), one(2, CANNON, { l: 5 }))),
};
