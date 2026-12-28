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
import { lockYards } from "../lockYards.js";
import { yardsUnderAttack } from "../yardUnderAttack.js";
import { planMoves, type Counts, type MovePlan, type PlanYard, type YardMove } from "./movePlan.js";
import { shieldedOutpostsAmong, type ShieldedYard } from "../../maproom/v2/shieldedYards.js";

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
  "yardclock",
] as const;

/**
 * The outposts among `baseids` whose stored `monsters` blob names any of
 * `names` anywhere: housed, hatching, or queued in a hatchery. The army
 * catch-up only ever adds monsters a hatchery there is making or has queued
 * (`production.ts`), each named in the blob by its id or a legacy name, so a
 * yard whose blob names none of them holds none of them now either. Reads
 * the blob as text: a mention anywhere counts, so it never says no to a yard
 * that could hold one.
 *
 * Asked in Postgres (17 Dec 2026, database-read audit): only the matching
 * rows' ids come back, not every outpost's blob. `names` arrive quoted
 * (`"C12"`), so `C1` never matches `C12`.
 */
export const HOLDERS_SQL = `
  SELECT s.baseid, s.type, s.worldid FROM bym.save s
  WHERE s.baseid IN (SELECT jsonb_array_elements_text(?::jsonb)) AND s.saveuserid = ?
    AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(?::jsonb) AS n(name) WHERE strpos(s.monsters::text, n.name) > 0)`;

/** The base ids of the player's own outposts among `ids` that may hold any of `lacking` ({@link HOLDERS_SQL}). */
const holdersOf = async (user: User, ids: readonly string[], lacking: readonly string[]): Promise<string[]> => {
  if (ids.length === 0 || lacking.length === 0) return [];
  const names = [...new Set(lacking.flatMap((id) => storedNamesOf(id)))].map((name) => JSON.stringify(name));
  const rows = await postgres.em.execute<Pick<Save, "baseid" | "type" | "worldid">[]>(HOLDERS_SQL, [
    JSON.stringify(ids),
    user.userid,
    JSON.stringify(names),
  ]);
  return rows.filter((row) => isOwnOutpost(row as Save, user.save!)).map((row) => String(row.baseid));
};

/**
 * Some of the player's outposts on their main yard's world, with only the
 * columns the planner reads. Loaded outside the identity map: the rows are
 * read, never written, and a later full load of the same row (the attack
 * load, the moves' locks) must not find a part-loaded entity there.
 */
const planRows = async (user: User, ids: readonly string[]): Promise<Save[]> => {
  if (ids.length === 0) return [];
  const mainSave = user.save!;
  const rows = await postgres.em.find(
    Save,
    { baseid: { $in: [...ids] }, saveuserid: user.userid },
    { fields: [...PLAN_FIELDS] as never, disableIdentityMap: true },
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
 *    Postgres names those whose `monsters` blob names a monster the army
 *    lacks ({@link HOLDERS_SQL}), then only those are read in full. A yard
 *    holding none of it is never picked as a source, so it cannot change
 *    the verdict. The attack sessions read (one MGET) are those of the
 *    yards the planner can use: the yards in range (where monsters go) and
 *    the ones out of range holding something the army lacks (where they
 *    come from).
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

  // The other outposts: first which of them may hold something lacking (asked in SQL), then
  // those in full. One that cannot is never a source, so it cannot change the verdict.
  const others = outposts.filter((baseid) => !inReach.has(baseid));
  const far = await planRows(user, await holdersOf(user, others, lacking));
  const unread = [
    ...nearRows.map((row, index) => ({ row, yard: nearYards[index]! })),
    ...far.map((row) => ({ row, yard: repeatYardOf(row, mainSave, reaching, now, false, false) })),
  ];
  const usable = (yard: RepeatYard) => yard.reaches || lacking.some((id) => (yard.housed[id] ?? 0) > 0);
  // Their attack sessions in one Redis round trip.
  const busy = await yardsUnderAttack(unread.filter(({ yard }) => usable(yard)).map(({ row }) => row));
  let next = 0;
  const yards = unread.map(({ yard }) => (usable(yard) ? { ...yard, busy: busy[next++]! } : yard));
  const move = planMoves(needs, yards, sizeOf);
  return { move, labels: labelsOf(yards, move) };
};

/**
 * Every yard as the planner sees it, each with its attack state read: the
 * reference {@link repeatPlanFor}'s verdict is held to (`repeatMoves.test.ts`).
 * Nothing on a Repeat's own path reads every yard.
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


/** The player's main yard and the yards some moves name, locked. */
interface NamedYards {
  readonly main: Save;
  /** Each named yard that is still the player's, by base id: the main yard, and outposts it lists. */
  readonly byId: ReadonlyMap<string, Save>;
}

/**
 * Locks the player's main yard and the yards `baseids` names, as every
 * multi-yard route does (by save id, `lockYards.ts`), and reads them
 * afresh. No other yard is read or locked, so a Repeat with moves costs the
 * same however many outposts the player owns (fix B, 17 Dec 2026): a player
 * with 1,000 outposts paid for catching up, asking Redis about and diffing
 * every one of them on every Repeat (diag/repeat-slow).
 *
 * The outposts are locked in one query, in save-id order (Postgres locks a
 * `FOR UPDATE ... ORDER BY` row as the sort hands it over). An outpost the
 * main yard no longer lists, or that is no longer the player's on its world,
 * is left out of `byId`.
 *
 * @returns The locked rows, or null when the main yard is gone.
 */
const lockNamedYards = async (em: EntityManager, user: User, baseids: readonly string[]): Promise<NamedYards | null> => {
  const mainId = user.save!.basesaveid;
  const named = [...new Set(baseids)];
  // The player's own that are older than their main yard are locked before it, the rest after (`lockYards.ts`).
  const older =
    named.length === 0
      ? []
      : await em.find(
          Save,
          { baseid: { $in: named }, saveuserid: user.userid, basesaveid: { $lt: mainId } },
          { fields: ["basesaveid"], disableIdentityMap: true },
        );
  const main = (await lockYards(em, [mainId, ...older.map((row) => row.basesaveid)])).get(mainId);
  if (!main) return null;
  const listed = new Set(outpostIdsOf(main));
  const ids = [...new Set(baseids)].filter((baseid) => baseid !== main.baseid && listed.has(baseid));
  const outposts =
    ids.length === 0
      ? []
      : await em.find(
          Save,
          { baseid: { $in: ids }, saveuserid: user.userid },
          { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true, orderBy: { basesaveid: "asc" } },
        );
  const byId = new Map<string, Save>([[main.baseid, main]]);
  for (const row of outposts) if (!byId.has(row.baseid) && isOwnOutpost(row, main)) byId.set(row.baseid, row);
  return { main, byId };
};

/** The base ids a set of moves names, each once, in the order they first appear. */
const namedIn = (moves: readonly YardMove[]): string[] => [...new Set(moves.flatMap((move) => [move.from, move.to]))];

/** Why an agreed move can no longer be made, as `movesChanged` carries it. */
const movesChangedErr = (rule: string, baseid?: string) =>
  autoAttackRefusedErr("movesChanged", { rule, ...(baseid !== undefined && { baseid }) });

/**
 * Makes the moves the player agreed to before a Repeat attack (or a smart
 * move), all in one transaction, or none.
 *
 * Only the main yard and the yards the moves name are locked and read
 * ({@link lockNamedYards}). Each move must still be possible, or the whole
 * lot is refused with `movesChanged` and nothing is written:
 * - every yard it names is still the player's (`rule: "notYours"`),
 * - no attack is running on any of them (`rule: "underAttack"`),
 * - it passes the transfer rules a hand-made transfer does
 *   (`planMonsterTransfer`: the monsters are there, the yard has room; `rule`
 *   is that check's own).
 *
 * The moves are made as agreed. Whether the planner would now pick other
 * moves (a monster hatched in range since, another yard freed room) is not
 * asked (owner, 17 Dec 2026: fix B): that would read every yard again.
 *
 * @param user - The player, with their main save populated.
 * @param moves - The moves the player agreed to: the caller has checked their
 *   `movesKey` against the one the prompt showed.
 * @param now - Server seconds.
 * @returns The moves made.
 */
export const makeRepeatMoves = async (user: User, moves: readonly YardMove[], now: number): Promise<readonly YardMove[]> => {
  if (moves.length === 0) return [];
  return postgres.em.transactional(async (em) => {
    const named = namedIn(moves);
    const locked = await lockNamedYards(em, user, named);
    if (!locked) throw movesChangedErr("notYours");
    const { main, byId } = locked;

    const involved = named.map((baseid) => {
      const row = byId.get(baseid);
      if (!row) throw movesChangedErr("notYours", baseid);
      return row;
    });
    for (const row of involved) if (await isBusy(row)) throw movesChangedErr("underAttack", row.baseid);

    // Housing that finished while the yard was closed counts (patch, 24 Nov 2026).
    const capacity = new Map(
      involved.map((row) => {
        const expansion = housingExpansionActive(row.storedata, now) || housingExpansionActive(main.storedata, now);
        return [row.baseid, housingCapacityNow(row, expansion, now)] as const;
      }),
    );
    // Both ends of every move caught up and written, as a hand-made transfer does.
    catchUpTransferYards(involved, main, now);

    const levels = highestAcademyLevels([main.academy, ...involved.map((row) => row.academy)]);
    for (const move of moves) {
      const from = byId.get(move.from)!;
      const to = byId.get(move.to)!;
      const verdict = planMonsterTransfer({
        from: { baseid: from.baseid, type: from.type, stored: from.monsters, capacity: capacity.get(from.baseid) ?? 0 },
        to: { baseid: to.baseid, type: to.type, stored: to.monsters, capacity: capacity.get(to.baseid) ?? 0 },
        moved: move.monsters,
        monsterLevels: levels,
      });
      if (!verdict.ok) throw movesChangedErr(verdict.rule);
      from.monsters = { ...(from.monsters ?? {}), housed: verdict.fromHoused };
      to.monsters = { ...(to.monsters ?? {}), housed: verdict.toHoused };
    }
    em.persist(involved);
    return moves;
  });
};

/**
 * Puts made moves back, for an attack refused after its moves were written
 * (the attack load said no). Each move runs backwards, taking from where it
 * went no more than is there. Locks and reads only the main yard and the
 * yards the moves name, as {@link makeRepeatMoves} does. Never throws: a
 * failure is logged, and the monsters stay where they were moved to, all
 * still the player's.
 *
 * @param user - The player, with their main save populated.
 * @param moves - What {@link makeRepeatMoves} made.
 * @param now - Server seconds.
 */
export const undoRepeatMoves = async (user: User, moves: readonly YardMove[], now: number): Promise<void> => {
  if (moves.length === 0) return;
  try {
    await postgres.em.transactional(async (em) => {
      const named = namedIn(moves);
      const locked = await lockNamedYards(em, user, named);
      if (!locked) return;
      const { main, byId } = locked;
      const involved = named.map((baseid) => byId.get(baseid)).filter((row): row is Save => row !== undefined);
      catchUpTransferYards(involved, main, now);
      for (const move of [...moves].reverse()) {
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

/** {@link repeatPlanFor}'s verdict with the player's shielded outposts weighed (desk card pvp-war1). */
export interface ShieldAwarePlan extends RepeatPlan {
  /**
   * The yards the attack is to fling from: every yard in reach, or those
   * without a shield when the plan keeps the shields.
   */
  readonly reaching: string[];
  /** The plan leaves every shielded outpost in reach alone: the attack starts with `keepShields`. */
  readonly keepShields: boolean;
  /**
   * The shielded outposts in reach whose shield the plan may cost: named only
   * when the army cannot be gathered without them but can with them.
   */
  readonly shielded: readonly ShieldedYard[];
}

const workable = (move: MovePlan): boolean => move.kind === "ready" || move.kind === "moves";

/**
 * The plan's army gathered into the yards in reach WITHOUT a shield first
 * (owner, 15 Dec 2026: "Algo should account for outposts with protection and
 * deprioritise those when moving monsters before an attack"): a shielded
 * outpost in reach is then planned as a yard out of reach, so its monsters
 * may move out of it (a move never touches a shield) but it flings nothing.
 * Only when that cannot work and planning with every yard in reach can, the
 * shielded outposts are named, for smart moving to ask the player and
 * Repeat attack to refuse. When neither works, the verdict is the one over
 * every yard in reach (what is really short, or where there is no room).
 *
 * @param user - The player, with their main save populated.
 * @param needs - Monsters the plan flings, per id.
 * @param reaching - The yards whose own Flinger reaches the camp (`ownYardsInReach`).
 * @param now - Server seconds.
 */
export const shieldAwarePlan = async (
  user: User,
  needs: Readonly<Counts>,
  reaching: readonly string[],
  now: number,
): Promise<ShieldAwarePlan> => {
  const shielded = await shieldedOutpostsAmong(user, reaching, now);
  if (shielded.size === 0) {
    return { ...(await repeatPlanFor(user, needs, reaching, now)), reaching: [...reaching], keepShields: false, shielded: [] };
  }
  const open = reaching.filter((baseid) => !shielded.has(baseid));
  const kept = await repeatPlanFor(user, needs, open, now);
  if (workable(kept.move)) return { ...kept, reaching: open, keepShields: true, shielded: [] };
  const all = await repeatPlanFor(user, needs, reaching, now);
  return {
    ...all,
    reaching: [...reaching],
    keepShields: false,
    shielded: workable(all.move) ? [...shielded.values()] : [],
  };
};
