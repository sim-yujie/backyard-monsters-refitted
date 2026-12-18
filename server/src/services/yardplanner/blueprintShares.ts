import type { EntityManager } from "@mikro-orm/postgresql";

import type { BuildingDataMap, BuildingHealthData } from "../../types/BuildingData.js";
import type { JsonObject } from "../../types/JsonObject.js";
import { currentExpansion } from "./layoutGeometry.js";
import { hasBuiltPlanner } from "./plannerGate.js";
import {
  makeCode,
  RECEIVED_MAX,
  showCode,
  type Blueprint,
  type BlueprintKind,
  type BlueprintNode,
} from "./blueprintRules.js";

/**
 * Shared blueprints in the database (`bym.blueprint_share`,
 * `bym.blueprint_received`; migration `20270109_CreateBlueprintShares`).
 * The rules live in `blueprintRules.ts`; this only reads and writes.
 */

/** The parts of a yard a blueprint call reads. */
export interface BlueprintYard {
  readonly kind: BlueprintKind;
  readonly buildingdata: BuildingDataMap | null;
  /** Expansions bought on this yard. */
  readonly expansion: number;
  /** Whether it has a finished Yard Planner (`plannerGate.ts`, the Blueprint view's rule). */
  readonly planner: boolean;
}

interface SaveRow {
  baseid: string | null;
  baseid_inferno: number | string | null;
  type: string | null;
  buildingdata: BuildingDataMap | null;
  buildinghealthdata: BuildingHealthData | null;
  savetime: number | string | null;
  storedata: JsonObject | null;
}

const SAVE_COLUMNS = `s.baseid, s.baseid_inferno, s.type, s.buildingdata, s.buildinghealthdata, s.savetime, s.storedata`;

const yardOf = (row: SaveRow, kind: BlueprintKind, now: Date): BlueprintYard => ({
  kind,
  buildingdata: row.buildingdata,
  expansion: currentExpansion(row.storedata, kind),
  planner: hasBuiltPlanner(row, Math.floor(now.getTime() / 1000)),
});

/**
 * The player's own yard a call is about: the main yard, or with the
 * Inferno's `baseid` the Inferno yard. Null for anything else (an outpost,
 * another player's yard, the Inferno while it is switched off), where
 * blueprints are not offered.
 */
export const readBlueprintYard = async (
  em: EntityManager,
  userid: number,
  baseid: string | undefined,
  infernoOn: boolean,
  now: Date,
): Promise<BlueprintYard | null> => {
  const [main] = await em.execute<SaveRow[]>(
    `SELECT ${SAVE_COLUMNS} FROM bym."user" u JOIN bym.save s ON s.basesaveid = u.save_basesaveid
      WHERE u.userid = ? AND s.type = 'main'`,
    [userid],
  );
  if (!main) return null;
  if (baseid === undefined || baseid === "" || baseid === String(main.baseid)) return yardOf(main, "main", now);
  if (!infernoOn || !(Number(main.baseid_inferno) > 0) || baseid !== String(main.baseid_inferno)) return null;
  const [inferno] = await em.execute<SaveRow[]>(
    `SELECT ${SAVE_COLUMNS} FROM bym.save s WHERE s.baseid = ? AND s.userid = ? AND s.type = 'inferno'`,
    [baseid, userid],
  );
  return inferno ? yardOf(inferno, "inferno", now) : null;
};

interface ShareRow {
  code: string;
  name: string;
  sharer: string | null;
  yard_kind: BlueprintKind;
  expansion: number;
  traps: boolean;
  nodes: BlueprintNode[] | string;
  created_at: Date | string;
}

const SHARE_COLUMNS = `b.code, b.name, u.username AS sharer, b.yard_kind, b.expansion, b.traps, b.nodes, b.created_at`;

const blueprintOf = (row: ShareRow): Blueprint => ({
  code: showCode(row.code),
  name: row.name,
  sharer: row.sharer ?? "A player",
  kind: row.yard_kind,
  expansion: Number(row.expansion),
  traps: Boolean(row.traps),
  nodes: typeof row.nodes === "string" ? (JSON.parse(row.nodes) as BlueprintNode[]) : row.nodes,
  created: new Date(row.created_at).toISOString(),
});

/** How many times a new code is drawn before giving up on a run of clashes. */
const CODE_TRIES = 8;

/**
 * Stores a new blueprint under a fresh code and answers with it. A drawn code
 * already taken is drawn again.
 */
export const createBlueprint = async (
  em: EntityManager,
  share: {
    readonly userid: number;
    readonly name: string;
    readonly kind: BlueprintKind;
    readonly expansion: number;
    readonly traps: boolean;
    readonly nodes: readonly BlueprintNode[];
  },
  now: Date,
  draw: () => string = () => makeCode(),
): Promise<Blueprint> => {
  for (let attempt = 0; attempt < CODE_TRIES; attempt++) {
    const code = draw();
    const inserted = await em.execute<{ code: string }[]>(
      `INSERT INTO bym.blueprint_share (code, userid, name, yard_kind, expansion, traps, nodes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?::jsonb, ?)
       ON CONFLICT (code) DO NOTHING RETURNING code`,
      [code, share.userid, share.name, share.kind, share.expansion, share.traps, JSON.stringify(share.nodes), now],
    );
    if (inserted.length > 0) {
      const made = await readBlueprint(em, code);
      if (made) return made;
    }
  }
  throw new Error("Could not find a free blueprint code");
};

/** A blueprint by its code (without the prefix), or null. */
export const readBlueprint = async (em: EntityManager, code: string): Promise<Blueprint | null> => {
  const [row] = await em.execute<ShareRow[]>(
    `SELECT ${SHARE_COLUMNS} FROM bym.blueprint_share b LEFT JOIN bym."user" u ON u.userid = b.userid WHERE b.code = ?`,
    [code],
  );
  return row ? blueprintOf(row) : null;
};

/** The player's pasted blueprints for one yard kind, newest first, at most {@link RECEIVED_MAX}. */
export const readReceived = async (em: EntityManager, userid: number, kind: BlueprintKind): Promise<Blueprint[]> => {
  const rows = await em.execute<ShareRow[]>(
    `SELECT ${SHARE_COLUMNS} FROM bym.blueprint_received r
       JOIN bym.blueprint_share b ON b.code = r.code
       LEFT JOIN bym."user" u ON u.userid = b.userid
      WHERE r.userid = ? AND b.yard_kind = ?
      ORDER BY r.added_at DESC, r.code
      LIMIT ${RECEIVED_MAX}`,
    [userid, kind],
  );
  return rows.map(blueprintOf);
};

/**
 * Puts a blueprint at the top of the player's list (pasting one already in it
 * moves it up) and lets the oldest past {@link RECEIVED_MAX} of that kind go.
 */
export const addReceived = async (
  em: EntityManager,
  userid: number,
  code: string,
  kind: BlueprintKind,
  now: Date,
): Promise<Blueprint[]> => {
  await em.execute(
    `INSERT INTO bym.blueprint_received (userid, code, added_at) VALUES (?, ?, ?)
     ON CONFLICT (userid, code) DO UPDATE SET added_at = EXCLUDED.added_at`,
    [userid, code, now],
  );
  await em.execute(
    `DELETE FROM bym.blueprint_received
      WHERE userid = ? AND code IN (
        SELECT r.code FROM bym.blueprint_received r JOIN bym.blueprint_share b ON b.code = r.code
         WHERE r.userid = ? AND b.yard_kind = ?
         ORDER BY r.added_at DESC, r.code
         OFFSET ${RECEIVED_MAX})`,
    [userid, userid, kind],
  );
  return readReceived(em, userid, kind);
};

/** Takes a blueprint off the player's list (nothing happens when it is not on it). */
export const removeReceived = async (
  em: EntityManager,
  userid: number,
  code: string,
  kind: BlueprintKind,
): Promise<Blueprint[]> => {
  await em.execute(`DELETE FROM bym.blueprint_received WHERE userid = ? AND code = ?`, [userid, code]);
  return readReceived(em, userid, kind);
};
