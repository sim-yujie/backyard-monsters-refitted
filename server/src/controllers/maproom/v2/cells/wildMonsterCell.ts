import type { Loaded } from "@mikro-orm/core";
import { WorldMapCell } from "../../../../database/models/worldmapcell.model.js";
import { Tribes } from "../../../../enums/Tribes.js";
import { calculateTribeLevel } from "../../../../services/maproom/v2/calculateTribeLevel.js";
import { MapRoomCell } from "../../../../enums/MapRoom.js";
import { generateBaseId } from "../../../../utils/generateBaseId.js";
import { getCurrentDateTime } from "../../../../utils/getCurrentDateTime.js";
import { attackHeldUntil } from "../../../../services/base/attackWindow.js";
import { isAttackActive } from "../../../../services/base/isAttackActive.js";
import { isWildMonsterExpired, WILD_MONSTER_EXPIRATION } from "../../../../services/maproom/wildMonsterExpiry.js";

export type WildMonsterCellFields =
  | "*"
  | "save.damage"
  | "save.destroyed"
  | "save.savetime"
  | "save.wmid"
  | "save.basesaveid"
  | "save.attackid"
  | "save.attacks";

type Cell = Loaded<WorldMapCell, "save", WildMonsterCellFields>;

/**
 * @param cell - The camp's cell, its save with it once anyone has attacked it.
 * @param worldId - The world it is on.
 * @param scratched - The camps with a damaged building though their damage reads 0
 *   (`campsScratched`), by base-save id.
 */
export const wildMonsterCell = async (cell: Cell, worldId: string, scratched?: ReadonlySet<number>) => {
  const [cellX, cellY] = [cell.x, cell.y];

  const tribeIndex = (cellX + cellY) % Tribes.length;
  const tribe = Tribes[tribeIndex];

  const level = calculateTribeLevel(cell.x, cell.y, tribe);

  const baseid = generateBaseId(worldId, cellX, cellY);

  // A camp regenerates 12 hours after its last save, so report an expired one as
  // untouched rather than echoing the stored damage. getarea is a read, so the row
  // is left alone - baseModeView deletes and regenerates it when the yard is opened.
  const expired = isWildMonsterExpired(cell?.save, getCurrentDateTime());

  const scratch = !expired && !!cell?.save && !!scratched?.has(cell.save.basesaveid);
  const attacked = !expired && !!cell?.save?.attackid && isAttackActive(cell.save);

  return {
    uid: 0,
    b: MapRoomCell.WM,
    i: cell.terrainHeight,
    bid: baseid,
    n: Tribes[tribeIndex],
    l: level,
    dm: expired ? 0 : cell?.save?.damage || 0,
    d: expired ? 0 : cell?.save?.destroyed || 0,
    // The live map (beta 9): when a damaged camp grows back, so the map shows it whole then
    // without asking again (the row itself is only rewritten when the camp is next opened).
    ...(!expired && cell?.save?.wmid && (cell.save.damage || cell.save.destroyed || scratch) && {
      rg: Number(cell.save.savetime ?? 0) + WILD_MONSTER_EXPIRATION,
    }),
    // For the camp window's Repeat attack, which the map answers itself: damaged below 1%, and
    // until when an attack holds the camp. Neither is drawn on the map.
    ...(scratch && { sc: 1 }),
    ...(attacked && { ca: attackHeldUntil(cell.save!.attacks.at(-1)!) }),
  };
};
