import { LockMode, type EntityManager } from "@mikro-orm/core";
import { Save } from "../../../database/models/save.model.js";
import type { User } from "../../../database/models/user.model.js";
import { BaseType } from "../../../enums/Base.js";
import { autoAttackRefusedErr } from "../../../errors/errors.js";
import { postgres } from "../../../server.js";
import { logger } from "../../../utils/logger.js";
import { monsterStorage, planMonsterTransfer } from "../../monsters/transferRules.js";
import { catchUpArmyRow, catchUpTransferYards } from "../../yard/armies.js";
import { academyLevels } from "../../yard/catchUpMonsters.js";
import { storedNamesOf } from "../../yard/production.js";
import { highestAcademyLevels, housingCapacityNow, housingExpansionActive } from "../../yard/housing.js";
import { countsOf } from "../../yard/attackRoster.js";
import { readAttackSession } from "../attackSessionStore.js";
import { isAttackActive } from "../isAttackActive.js";
import { movesKey, planMoves, type Counts, type MovePlan, type PlanYard, type YardMove } from "./movePlan.js";

/**
 * Smart Repeat attack's reads and writes (owner, 16 Nov 2026): the player's
 * yards as the planner (`movePlan.ts`) needs them, and the moves themselves,
 * made under the same locks and rules as a hand-made transfer
 * (`controllers/maproom/v2/transferMonsters.ts`).
 */

/** Where a yard sits, so the prompt can name it without a lookup. */
export interface YardLabel {
  readonly main: boolean;
  readonly x: number;
  readonly y: number;
}

/** A yard for the planner, with where it sits. */
export interface RepeatYard extends PlanYard, YardLabel {}

/** Housing space per monster at the player's academy levels (the main yard's, as transfers read them). */
export const sizeOfFor =
  (mainSave: Pick<Save, "academy">) =>
  (id: string): number =>
    monsterStorage(id, academyLevels(mainSave.academy));

/** The player's outposts on their own world, as `Save.outposts` lists them. */
const outpostIdsOf = (mainSave: Save): string[] => (mainSave.outposts ?? []).map(([, , baseid]) => String(baseid));

const isBusy = async (row: Save): Promise<boolean> =>
  isAttackActive(row) || (await readAttackSession(row.basesaveid)) !== null;

/**
 * One yard as the planner reads it: caught up in memory (nothing written),
 * with its housing. Whether an attack is running on it is a Redis read
 * ({@link isBusy}), made by the caller only where it can matter; `busy`
 * here is the value it takes until then. `measureHousing` false leaves
 * `capacity` 0, for a yard out of range the planner only takes from.
 */
const repeatYardOf = (
  row: Save,
  mainSave: Save,
  reaching: readonly string[],
  now: number,
  busy: boolean,
  measureHousing = true,
): RepeatYard => {
  const main = row.baseid === mainSave.baseid;
  const at = main
    ? { x: Number(mainSave.homebase?.[0] ?? 0), y: Number(mainSave.homebase?.[1] ?? 0) }
    : (() => {
        const entry = (mainSave.outposts ?? []).find(([, , baseid]) => String(baseid) === row.baseid);
        return { x: Number(entry?.[0] ?? 0), y: Number(entry?.[1] ?? 0) };
      })();
  const expansion = housingExpansionActive(row.storedata, now) || housingExpansionActive(mainSave.storedata, now);
  return {
    baseid: row.baseid,
    main,
    ...at,
    reaches: reaching.includes(row.baseid),
    housed: countsOf(catchUpArmyRow(row, mainSave, now).monsters?.housed),
    // Housing that finished while the yard was closed counts (patch, 24 Nov 2026).
    // Left at 0 where nothing reads it: the planner sends monsters only into yards in range.
    capacity: measureHousing ? housingCapacityNow(row, expansion, now) : 0,
    busy,
  };
};

/** Whether an outpost row is one of the player's, on their main yard's world. */
const isOwnOutpost = (row: Save, mainSave: Save): boolean =>
  row.type === BaseType.OUTPOST && (!mainSave.worldid || !row.worldid || row.worldid === mainSave.worldid);

/**
 * The columns the planner reads off an outpost row: what `repeatYardOf`
 * (the army catch-up, the housing, the attack state) and the row checks of
 * `isOwnOutpost` read. The rest of a row (quests, stats, locker, ...) is a
 * third of its size and never read here.
 */
const PLAN_FIELDS = [
  "basesaveid",
  "baseid",
  "saveuserid",
  "type",
  "worldid",
  "savetime",
  "points",
  "buildingdata",
  "buildinghealthdata",
  "storedata",
  "monsters",
  "academy",
  "resources",
  "mapversion",
  "outposts",
  "attackid",
  "attacks",
] as const;

/** The columns that say whether a yard can hold a monster at all: its `monsters` blob. */
const MONSTER_FIELDS = ["basesaveid", "baseid", "saveuserid", "type", "worldid", "monsters"] as const;

/**
 * Whether a yard's stored `monsters` blob names any of `ids` anywhere: housed,
 * hatching, or queued in a hatchery. The army catch-up only ever adds monsters
 * a hatchery there is making or has queued (`production.ts`), each named in
 * the blob by its id or a legacy name, so a yard whose blob names none of
 * them holds none of them now either. Reads the blob as text: a mention
 * anywhere counts, so it never says no to a yard that could hold one.
 */
const mayHold = (monsters: unknown, ids: readonly string[]): boolean => {
  if (!monsters) return false;
  const text = JSON.stringify(monsters);
  return ids.some((id) => storedNamesOf(id).some((name) => text.includes(`"${name}"`)));
};

/**
 * Some of the player's outposts on their main yard's world, with only the
 * columns the planner reads. Loaded outside the identity map: the rows are
 * read, never written, and a later full load of the same row (the attack
 * load, the moves' locks) must not find a part-loaded entity there.
 */
const planRows = async (user: User, ids: readonly string[], fields: readonly string[] = PLAN_FIELDS): Promise<Save[]> => {
  if (ids.length === 0) return [];
  const mainSave = user.save!;
  const rows = await postgres.em.find(
    Save,
    { baseid: { $in: [...ids] }, saveuserid: user.userid },
    { fields: [...fields] as never, disableIdentityMap: true },
  );
  return (rows as Save[]).filter((row) => isOwnOutpost(row, mainSave));
};

/** The planner's verdict, and where the yards it names sit. */
export interface RepeatPlan {
  readonly move: MovePlan;
  readonly labels: Record<string, YardLabel>;
}

/**
 * The planner's verdict for a plan's monsters (`planMoves`) from the player's
 * yards as they are now, reading only what the verdict depends on (patch
 * 10.1, the Repeat button's speed):
 *
 * 1. The main yard and the outposts whose own Flinger reaches the camp,
 *    caught up. When they already hold the army the verdict is `ready`,
 *    whatever the other yards hold or whether any yard is under attack, so
 *    nothing else is read: no other outpost row, no attack session.
 * 2. Only when monsters must move in are the other outposts read: first
 *    their `monsters` blob alone, then in full only those whose blob names
 *    a monster the army lacks ({@link mayHold}). A yard holding none of it
 *    is never picked as a source, so it cannot change the verdict. The
 *    attack sessions read are those of the yards the planner can use: the
 *    yards in range (where monsters go) and the ones out of range holding
 *    something the army lacks (where they come from).
 *
 * The verdict is the one `planMoves` gives over every yard read in full
 * (`repeatMoves.test.ts` holds the two side by side).
 *
 * @param user - The player, with their main save populated.
 * @param needs - Monsters the plan flings, per id.
 * @param reaching - The yards whose own Flinger reaches the camp (`ownYardsInReach`).
 * @param now - Server seconds.
 */
export const repeatPlanFor = async (
  user: User,
  needs: Readonly<Counts>,
  reaching: readonly string[],
  now: number,
): Promise<RepeatPlan> => {
  const mainSave = user.save!;
  const sizeOf = sizeOfFor(mainSave);
  const outposts = outpostIdsOf(mainSave);
  const inReach = new Set(reaching);
  const near = await planRows(
    user,
    outposts.filter((baseid) => inReach.has(baseid)),
  );
  const nearRows = [mainSave, ...near];
  const nearYards = nearRows.map((row) => repeatYardOf(row, mainSave, reaching, now, false));
  const first = planMoves(needs, nearYards, sizeOf);
  if (first.kind === "ready") return { move: first, labels: {} };

  // What the yards in range lack (the planner's gap): only a yard holding some of it can send any.
  const inRange: Counts = {};
  for (const yard of nearYards) {
    if (!yard.reaches) continue;
    for (const [id, count] of Object.entries(yard.housed)) inRange[id] = (inRange[id] ?? 0) + count;
  }
  const lacking = Object.keys(needs).filter((id) => (needs[id] ?? 0) > (inRange[id] ?? 0));

  // The other outposts: first only their `monsters` blob, then in full only those that may hold
  // something lacking. One that cannot is never a source, so it cannot change the verdict.
  const others = outposts.filter((baseid) => !inReach.has(baseid));
  const named = (await planRows(user, others, MONSTER_FIELDS)).filter((row) => mayHold(row.monsters, lacking));
  const far = await planRows(
    user,
    named.map((row) => row.baseid),
  );
  const unread = [
    ...nearRows.map((row, index) => ({ row, yard: nearYards[index]! })),
    ...far.map((row) => ({ row, yard: repeatYardOf(row, mainSave, reaching, now, false, false) })),
  ];
  const usable = (yard: RepeatYard) => yard.reaches || lacking.some((id) => (yard.housed[id] ?? 0) > 0);
  const yards = await Promise.all(
    unread.map(async ({ row, yard }) => (usable(yard) ? { ...yard, busy: await isBusy(row) } : yard)),
  );
  const move = planMoves(needs, yards, sizeOf);
  return { move, labels: labelsOf(yards, move) };
};

/**
 * Yards as the planner sees them, each with its attack state read: what the
 * moves are made from, under their locks (`makeRepeatMoves`).
 *
 * @param rows - The yards, main yard first.
 * @param mainSave - The player's main yard.
 * @param reaching - The yards whose own Flinger reaches the camp (`ownYardsInReach`).
 * @param now - Server seconds.
 */
export const fullRepeatYards = (rows: readonly Save[], mainSave: Save, reaching: readonly string[], now: number): Promise<RepeatYard[]> =>
  Promise.all(rows.map(async (row) => ({ ...repeatYardOf(row, mainSave, reaching, now, false), busy: await isBusy(row) })));

/** The labels of the yards a plan names. */
export const labelsOf = (yards: readonly RepeatYard[], plan: MovePlan): Record<string, YardLabel> => {
  const named = new Set<string>();
  if (plan.kind === "moves") for (const move of plan.moves) named.add(move.from).add(move.to);
  if (plan.kind === "housing") for (const one of plan.free) named.add(one.baseid);
  const labels: Record<string, YardLabel> = {};
  for (const yard of yards) if (named.has(yard.baseid)) labels[yard.baseid] = { main: yard.main, x: yard.x, y: yard.y };
  return labels;
};

/**
 * Locks the player's yards as every multi-yard route does (main yard first,
 * then by save id) and reads them afresh.
 *
 * The outposts are locked in one query, in save-id order (Postgres locks a
 * `FOR UPDATE ... ORDER BY` row as the sort hands it over), not one row at a
 * time: a player with 1,000 outposts paid 1,000 round trips here, each
 * behind every other request on the event loop (diag/repeat-slow, 17 Dec 2026).
 *
 * @returns The locked rows, main yard first.
 */
const lockedYards = async (em: EntityManager, user: User): Promise<Save[]> => {
  const mainSave = user.save!;
  const mainId = mainSave.basesaveid;
  const main = await em.findOne(Save, { basesaveid: mainId }, { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true });
  const ids = outpostIdsOf(mainSave);
  const outposts =
    ids.length === 0
      ? []
      : await em.find(
          Save,
          { baseid: { $in: ids }, saveuserid: user.userid },
          { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true, orderBy: { basesaveid: "asc" } },
        );
  const seen = new Set<number>([mainId]);
  const locked: Save[] = main ? [main] : [];
  for (const row of outposts) {
    if (seen.has(row.basesaveid) || !isOwnOutpost(row, mainSave)) continue;
    seen.add(row.basesaveid);
    locked.push(row);
  }
  return locked;
};

/**
 * Makes the moves a Repeat attack needs, all in one transaction, or none.
 *
 * Under the locks the plan is worked out again from the rows as they are now
 * and has to name exactly the moves the player agreed to (`expected`, the
 * {@link movesKey} the prompt showed); anything else (monsters gone, housing
 * changed, a yard under attack) refuses with `movesChanged` and writes
 * nothing. Each move then passes the transfer rules (`planMonsterTransfer`),
 * as a hand-made transfer does.
 *
 * @param user - The player, with their main save populated.
 * @param needs - Monsters the plan flings, per id.
 * @param reaching - The yards whose own Flinger reaches the camp.
 * @param expected - The moves' key, as the player agreed to it.
 * @param now - Server seconds.
 * @returns The moves made.
 */
export const makeRepeatMoves = async (
  user: User,
  needs: Readonly<Counts>,
  reaching: readonly string[],
  expected: string,
  now: number,
): Promise<readonly YardMove[]> => {
  return postgres.em.transactional(async (em) => {
    const rows = await lockedYards(em, user);
    const mainSave = rows[0];
    if (!mainSave || mainSave.basesaveid !== user.save!.basesaveid) throw autoAttackRefusedErr("movesChanged");

    const yards = await fullRepeatYards(rows, mainSave, reaching, now);
    const plan = planMoves(needs, yards, sizeOfFor(mainSave));
    if (plan.kind !== "moves" || movesKey(plan.moves) !== expected) throw autoAttackRefusedErr("movesChanged");

    const byId = new Map(rows.map((row) => [row.baseid, row]));
    const involved = [...new Set(plan.moves.flatMap((move) => [move.from, move.to]))].map((baseid) => byId.get(baseid)!);
    // Both ends of every move caught up and written, as a hand-made transfer does.
    catchUpTransferYards(involved, mainSave, now);

    const levels = highestAcademyLevels(rows.map((row) => row.academy));
    const capacityOf = (row: Save) => yards.find((yard) => yard.baseid === row.baseid)?.capacity ?? 0;
    for (const move of plan.moves) {
      const from = byId.get(move.from)!;
      const to = byId.get(move.to)!;
      const verdict = planMonsterTransfer({
        from: { baseid: from.baseid, type: from.type, stored: from.monsters, capacity: capacityOf(from) },
        to: { baseid: to.baseid, type: to.type, stored: to.monsters, capacity: capacityOf(to) },
        moved: move.monsters,
        monsterLevels: levels,
      });
      if (!verdict.ok) throw autoAttackRefusedErr("movesChanged", { rule: verdict.rule });
      from.monsters = { ...(from.monsters ?? {}), housed: verdict.fromHoused };
      to.monsters = { ...(to.monsters ?? {}), housed: verdict.toHoused };
    }
    em.persist(involved);
    return plan.moves;
  });
};

/**
 * Puts made moves back, for an attack refused after its moves were written
 * (the attack load said no). Each move runs backwards, taking from where it
 * went no more than is there. Never throws: a failure is logged, and the
 * monsters stay where they were moved to, all still the player's.
 *
 * @param user - The player, with their main save populated.
 * @param moves - What {@link makeRepeatMoves} made.
 * @param now - Server seconds.
 */
export const undoRepeatMoves = async (user: User, moves: readonly YardMove[], now: number): Promise<void> => {
  try {
    await postgres.em.transactional(async (em) => {
      const rows = await lockedYards(em, user);
      const mainSave = rows[0];
      if (!mainSave) return;
      const byId = new Map(rows.map((row) => [row.baseid, row]));
      const involved = [...new Set(moves.flatMap((move) => [move.from, move.to]))]
        .map((baseid) => byId.get(baseid))
        .filter((row): row is Save => row !== undefined);
      catchUpTransferYards(involved, mainSave, now);
      for (const move of moves) {
        const from = byId.get(move.from);
        const to = byId.get(move.to);
        if (!from || !to) continue;
        const toHoused = countsOf(to.monsters?.housed);
        const fromHoused = countsOf(from.monsters?.housed);
        for (const [id, count] of Object.entries(move.monsters)) {
          const back = Math.min(count, toHoused[id] ?? 0);
          if (back <= 0) continue;
          toHoused[id] = (toHoused[id] ?? 0) - back;
          if (toHoused[id] === 0) delete toHoused[id];
          fromHoused[id] = (fromHoused[id] ?? 0) + back;
        }
        to.monsters = { ...(to.monsters ?? {}), housed: toHoused };
        from.monsters = { ...(from.monsters ?? {}), housed: fromHoused };
      }
      em.persist(involved);
    });
  } catch (err) {
    logger.error("Could not put back a Repeat attack's moves for userid {userid}: {error}", {
      userid: user.userid,
      moves,
      error: err,
    });
  }
};
