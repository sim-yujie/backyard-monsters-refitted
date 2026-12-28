import type { EntityManager } from "@mikro-orm/postgresql";

import type { Save } from "../../database/models/save.model.js";
import { BaseType } from "../../enums/Base.js";
import { cellCoordsFromBaseId } from "../maproom/v2/rangeCheck.js";
import type { ClockEvent } from "./clock/types.js";
import { yardNow, type TimedRow } from "./yardNow.js";

/**
 * A player's yards where something has ended that nobody has opened since
 * (`docs/design/yard-clock.md` §11): found by the stored clock's `next`
 * (`YARD_CLOCK_STORE`), so a player's thousand outposts are one query over
 * their own rows and only the due ones are read.
 */

/** Most yards read at once; the rest are the next time's. */
export const DUE_AT_ONCE = 50;

/** The due outposts, the longest due first. */
export const dueOutposts = async (em: EntityManager, userid: number, now: number, limit = DUE_AT_ONCE): Promise<number[]> => {
  const rows = await em.execute<{ basesaveid: number | string }[]>(
    `SELECT basesaveid FROM bym.save
      WHERE saveuserid = ? AND type = '${BaseType.OUTPOST}' AND (yardclock->>'next')::bigint <= ?
      ORDER BY (yardclock->>'next')::bigint LIMIT ?`,
    [userid, now, limit]
  );
  return rows.map((row) => Number(row.basesaveid));
};

/** What ended in one yard, not yet seen by its owner. */
export interface FinishedInYard {
  readonly baseid: string;
  readonly type: string;
  /** Where the outpost is; null for the main and Inferno yards. */
  readonly cell: { readonly x: number; readonly y: number } | null;
  /** Oldest first. */
  readonly events: readonly ClockEvent[];
}

/**
 * Every build, upgrade, fortification and repair of a player that has ended
 * and that they have not opened the yard for since, in all their yards. For
 * whoever wants to tell them somewhere else (the Radio Tower's Discord
 * alerts): it pays nothing and writes nothing. An event is there until the
 * yard is next written, so the caller remembers up to which second
 * (`ClockEvent.at`) it has told them, and passes that as `since`.
 */
export const finishedUnseen = async (em: EntityManager, userid: number, now: number, since = 0): Promise<FinishedInYard[]> => {
  const rows = await em.execute<(TimedRow & Pick<Save, "baseid" | "type">)[]>(
    `SELECT baseid, type, savetime, createtime, attackid, attacks, buildingdata, buildinghealthdata, yardclock FROM bym.save
      WHERE saveuserid = ? AND type IN ('${BaseType.MAIN}', '${BaseType.OUTPOST}', '${BaseType.INFERNO}') AND (yardclock->>'next')::bigint <= ?
      ORDER BY (yardclock->>'next')::bigint DESC LIMIT ?`,
    [userid, now, DUE_AT_ONCE]
  );
  return rows.flatMap((row) => {
    const events = yardNow(row, now).events.filter((event) => event.at > since);
    if (events.length === 0) return [];
    const cell = row.type === BaseType.OUTPOST ? cellCoordsFromBaseId(String(row.baseid)) : null;
    return [{ baseid: String(row.baseid), type: row.type, cell, events }];
  });
};
