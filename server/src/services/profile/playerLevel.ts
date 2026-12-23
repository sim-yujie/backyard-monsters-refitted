import type { EntityManager } from "@mikro-orm/postgresql";

import { calculateBaseLevel } from "../base/calculateBaseLevel.js";

/** The level a profile shows, from the main yard's points; 1 with no yard. */
export const levelOf = (row: { points: string | null; basevalue: string | null }): number =>
  row.points === null && row.basevalue === null ? 1 : calculateBaseLevel(row.points ?? "0", row.basevalue ?? "0");

/** A player's level, from their main yard; null for no such player. */
export const playerLevel = async (em: EntityManager, userid: number): Promise<number | null> => {
  const [row] = await em.execute<{ points: string | null; basevalue: string | null }[]>(
    `SELECT s.points, s.basevalue FROM bym."user" u LEFT JOIN bym.save s ON s.basesaveid = u.save_basesaveid WHERE u.userid = ?`,
    [userid],
  );
  return row ? levelOf(row) : null;
};
