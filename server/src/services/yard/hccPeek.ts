import type { Save } from "../../database/models/save.model.js";
import { BaseType } from "../../enums/Base.js";
import { MapRoomVersion } from "../../enums/MapRoom.js";
import type { OnboardingSummary } from "../onboarding/summary.js";
import { catchUpYard } from "./catchUp.js";
import { catchUpDamage } from "./catchUpDamage.js";
import { HCC_MAX_LEVEL, hccLevel } from "./hatchery.js";
import { moveMushroomsOffBuildings } from "./mushrooms.js";
import { poolView } from "./poolView.js";
import { yardRefusedErr } from "./yardErrors.js";
import { yardState, type YardState } from "./yardState.js";

/**
 * The level 3 HCC's look at outposts (patch 10.1, `POST /bm/hcc/peek`).
 *
 * The yard switcher on the Hatch tab (`[<- 2/11 ->]`) used to open each
 * outpost with `POST /bm/yard/state`: a write that locks the main row and the
 * outpost's, pays the outpost income and catches both up, one per tap, with
 * the tab waiting on it. The switcher only needs to show the outpost, so the
 * web client now asks for the outposts next to the one shown, a few at a
 * time, and switches to one it already holds at once.
 *
 * A look is a read: each outpost row is copied, the copy caught up to `now`
 * in memory exactly as `yard/state` would (`catchUpYard` through the pool
 * view, then the wrapper's mushroom and damage steps), and its own slices of
 * the yard state are sent. Nothing is locked and nothing is written; the
 * rows are never handed to an entity manager that flushes. The first action
 * the player takes on the outpost goes through the yard routes as before,
 * which lock the rows, catch them up and write them, and refuse what the
 * look could not know (an attack running, a changed row).
 *
 * The answer leaves out the player's own columns (`POOL_FIELDS`: resources,
 * Shiny, Locker, Academy...) and the yard state's derived pool figures
 * (`caps`, `onboarding`): the client takes those from its main yard, which
 * is newer than any copy here.
 *
 * Which outposts the switcher lists is not decided here: that is
 * `hatchery/outposts` (`hccOutposts.ts`), unchanged.
 */

/** At most this many outposts per look: the one shown and its neighbours. */
export const HCC_PEEK_MAX = 4;

/** An outpost's slices as a look sends them: the yard state without the player's pool. */
export type HccPeekYard = Omit<YardState, "resources" | "credits" | "caps" | "onboarding" | "lockerdata" | "academy">;

/** `POST /bm/hcc/peek`'s answer. Outposts that are not the caller's own Map Room 2 outposts are left out. */
export interface HccPeekReport {
  /** The server's clock, unix seconds: every outpost is caught up to it. */
  now: number;
  yards: Record<string, HccPeekYard>;
}

/** A plain value a row holds (not an entity or a reference), which a copy may take. */
const isPlainValue = (value: unknown): boolean => {
  if (value === null || typeof value !== "object") return typeof value !== "function";
  if (Array.isArray(value) || value instanceof Date) return true;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

/**
 * A deep copy of a row's own columns, never the entity itself: the catch-up
 * mutates what it is given, and the pool view writes through to the main
 * row. Relations (the map cell) are left out; no yard rule reads them.
 */
export const plainCopy = (row: object): Save => {
  const copy: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (isPlainValue(value)) copy[key] = structuredClone(value);
  }
  return copy as unknown as Save;
};

/**
 * An outpost caught up to `now` on a copy, as `yard/state` would catch it up
 * (`runYardAction`'s steps on an outpost): `catchUpYard` through the pool
 * view, then the mushroom and damage steps. The row is not changed; the
 * answer is a view over its copy and `pool`.
 *
 * @param row - The outpost row (not changed).
 * @param pool - A {@link plainCopy} of its owner's main yard row, the caller's
 *   own: the catch-up may change its pool fields (`POOL_FIELDS`).
 * @param now - Unix seconds to catch it up to.
 */
export const caughtUpCopy = (row: Save, pool: Save, now: number): Save => {
  const view = poolView(plainCopy(row), pool);
  catchUpYard(view, now);
  moveMushroomsOffBuildings(view);
  catchUpDamage(view);
  view.savetime = now;
  return view;
};

/** The same ownership checks `lockOwnYard` makes of an outpost, without the lock. */
const ownOutpost = (row: Save, main: Save): boolean =>
  row.type === BaseType.OUTPOST &&
  row.mapversion !== MapRoomVersion.V3 &&
  row.userid === main.userid &&
  row.saveuserid === main.userid &&
  !!row.worldid &&
  row.worldid === main.worldid;

/**
 * The look itself: `baseids` in the order asked, each one caught up on a copy.
 * `409 hccLevel` unless the main yard's HCC is at level 3 (as the list).
 *
 * @param main - The caller's main yard row (read, not locked; not changed).
 * @param rows - The outpost rows asked for (not changed).
 * @param baseids - The outposts asked for.
 * @param now - Unix seconds to catch them up to.
 */
export const peekOutposts = (
  main: Save,
  rows: readonly Save[],
  baseids: readonly string[],
  now: number
): HccPeekReport => {
  const have = hccLevel(main);
  if (have < HCC_MAX_LEVEL) {
    throw yardRefusedErr(
      "hccLevel",
      "Upgrade your Hatchery Control Centre to level 3 to run your outposts from home.",
      { need: HCC_MAX_LEVEL, have }
    );
  }
  const listed = new Set((main.outposts ?? []).map(([, , id]) => String(id)));
  const byId = new Map(rows.map((row) => [String(row.baseid), row]));
  const yards: Record<string, HccPeekYard> = {};
  for (const baseid of baseids) {
    const row = byId.get(baseid);
    if (!row || !listed.has(baseid) || !ownOutpost(row, main)) continue;
    const view = caughtUpCopy(row, plainCopy(main), now);
    // The pool's own figures are dropped below, so the summary is never read.
    const {
      resources: _resources,
      credits: _credits,
      caps: _caps,
      onboarding: _onboarding,
      lockerdata: _lockerdata,
      academy: _academy,
      ...own
    } = yardState(view, now, false, null as unknown as OnboardingSummary);
    yards[baseid] = own;
  }
  return { now, yards };
};
