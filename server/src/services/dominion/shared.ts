import type { EntityManager } from "@mikro-orm/postgresql";

import { play, settleSharedWorld } from "./play.js";
import type { PracticeAction, PracticeView } from "./practiceTypes.js";
import { dominionView } from "./roster.js";
import { awardDominionChampions } from "./rewards.js";
import { dominionEndsAt, dominionPhase, FINALE_HOURS } from "./rules.js";
import { newWorld, PracticeRefusal, type Preparation, type World } from "./world.js";

interface Membership {
  world: number | null;
  alias: string | null;
}

interface Member {
  alias: string;
  bot: boolean;
  preparation: Preparation | null;
}

interface StoredWorld {
  world: World;
  finalized?: boolean;
  /** Latest successful mutation initiated by each seat. */
  actions: Record<number, number>;
  /** Latest event that materially changed each target. */
  targets: Record<number, number>;
}

export class SharedStale extends PracticeRefusal {
  constructor() {
    super("The yard or your orders changed. Refresh and try again.");
  }
}

const reads = new Set<PracticeAction["kind"]>(["open", "refresh", "scout"]);

const membership = async (em: EntityManager, startsAt: number, userid: number): Promise<Membership | undefined> => {
  const [member] = await em.execute<Membership[]>(`
    SELECT e.world, e.alias FROM bym.dominion_entry e
    JOIN bym."user" u ON u.userid = e.userid
    WHERE e.starts_at = ? AND e.userid = ? AND NOT u.banned
  `, [startsAt, userid]);
  return member;
};

/**
 * Targets change when an army lands, a camp regrows, a player takes the tile,
 * or someone edits its defensive layout. Routine income and recovery do not
 * require a new scout. Explicit actions also compare the health they changed.
 */
const targetStates = (world: World, includeHealth: boolean): Map<number, string> => new Map(
  Object.values(world.sites).map((site) => {
    const defendingChampion = site.kind === "main" && site.owner !== null
      ? world.seats[site.owner]?.economy.champion.filter(({ status }) => status === 0).map(({ t }) => t)
      : undefined;
    const placements = Object.values(site.buildings ?? {}).map((building) => [
      building.id, building.t, building.l, building.fort, building.X, building.Y, building.m,
    ]);
    return [site.id, JSON.stringify([
      site.owner, site.kind, site.seed, site.kit, site.lastHit, site.shield, site.grant, site.hits,
      placements, defendingChampion, includeHealth ? site.health : null,
      world.seats.find(seat => seat.combat?.view.cell === site.id)?.combat?.view.id,
    ])];
  }),
);

const diffTargets = (before: ReadonlyMap<number, string>, world: World, includeHealth: boolean): number[] => {
  const after = targetStates(world, includeHealth);
  return [...new Set([...before.keys(), ...after.keys()])].filter((id) => before.get(id) !== after.get(id));
};

const recordChanges = (state: StoredWorld, targets: readonly number[], actor?: number): void => {
  if (!targets.length && actor === undefined) return;
  const revision = ++state.world.revision;
  for (const target of targets) state.targets[target] = revision;
  if (actor !== undefined) state.actions[actor] = revision;
};

const isStale = (state: StoredWorld, revision: number, actor: number, target?: number): boolean =>
  !Number.isSafeInteger(revision) || revision < 0 || revision > state.world.revision ||
  revision < (state.actions[actor] ?? 0) ||
  (target !== undefined && revision < (state.targets[target] ?? 0));

/**
 * A serial transaction per world, including its first open. The authenticated
 * seat comes only from the season roster. The world blob contains public
 * aliases and game state, with no account identifiers.
 */
export const playShared = async (
  em: EntityManager,
  userid: number,
  startsAt: number,
  now: number,
  revision: number,
  action: PracticeAction,
  clock?: () => number,
): Promise<PracticeView> => {
  const phase = dominionPhase(startsAt, now)?.phase;
  if (!phase || phase === "registration") throw new PracticeRefusal("This Monster Dominion season is not open.");
  if (["reset", "advance", "setup", "start"].includes(action.kind)) {
    throw new PracticeRefusal("The shared season follows the event clock.");
  }
  const mutation = !reads.has(action.kind);
  const progress = action.kind === "attack-progress";
  if (phase === "results" && mutation && !progress) throw new PracticeRefusal("The season is over. The results are ready.");

  const entrant = await membership(em, startsAt, userid);
  if (!entrant) throw new PracticeRefusal("You are not registered for this Monster Dominion season.");
  if (entrant.world === null && phase !== "results") {
    // The roster owns the lazy draw and its lock. The result of the read is
    // deliberately ignored. All world access goes through the membership row.
    await dominionView(em, userid, startsAt, now);
  }

  const result = await em.transactional(async (tx) => {
    const member = await membership(tx, startsAt, userid);
    if (!member?.world || !member.alias) throw new PracticeRefusal("Your Monster Dominion world is unavailable.");
    const key = [startsAt, member.world];
    if (phase !== "results") {
      await tx.execute(`
        INSERT INTO bym.dominion_world (starts_at, world) VALUES (?, ?)
        ON CONFLICT DO NOTHING
      `, key);
    }
    const [row] = await tx.execute<{ state: StoredWorld | null }[]>(`
      SELECT state FROM bym.dominion_world WHERE starts_at = ? AND world = ? FOR UPDATE
    `, key);
    // Check again after waiting on a busy world. An account deletion or ban
    // that won the race to the lock must not get a subsequent action in.
    now = Math.max(now, clock?.() ?? now);
    if (mutation && !progress && now >= dominionEndsAt(startsAt)) throw new PracticeRefusal("The season is over. The results are ready.");
    const current = await membership(tx, startsAt, userid);
    if (current?.world !== member.world || current.alias !== member.alias) {
      throw new PracticeRefusal("Your Monster Dominion world is unavailable.");
    }
    if (!row) throw new PracticeRefusal("This world has no published results.");
    if (!row.state && mutation) throw new PracticeRefusal("Open your Monster Dominion world first.");

    let state = row.state;
    if (!state) {
      const members = await tx.execute<Member[]>(`
        SELECT alias, userid IS NULL AS bot, preparation FROM bym.dominion_entry
        WHERE starts_at = ? AND world = ? AND alias IS NOT NULL ORDER BY alias
      `, key);
      const world = newWorld(startsAt, members.map(({ alias, bot, preparation }) => ({
        alias, bot, ...(preparation && { preparation }),
      })));
      state = { world, actions: {}, targets: {} };
    }
    const slot = state.world.seats.findIndex(({ alias }) => alias === member.alias);
    if (slot < 0) throw new PracticeRefusal("Your Monster Dominion seat is unavailable.");
    const target = "cell" in action ? action.cell : undefined;
    if (mutation && !progress && isStale(state, revision, slot, target)) throw new SharedStale();

    const save = async () => {
      await tx.execute(`
        UPDATE bym.dominion_world SET state = ?::jsonb WHERE starts_at = ? AND world = ?
      `, [JSON.stringify(state), ...key]);
    };
    const changed = await advanceStored(tx, member.world, state, now);
    if (mutation && !progress && isStale(state, revision, slot, target)) {
      // Keep elapsed fights and expiry, even when a planned attack now needs
      // a fresh look. The rejected action itself never spends anything.
      await save();
      return null;
    }

    const actionBefore = mutation ? targetStates(state.world, true) : undefined;
    const view = await play(state.world, action, now, slot);
    if (actionBefore) recordChanges(state, diffTargets(actionBefore, state.world, true), slot);
    if (!row.state || mutation || changed) await save();
    return { ...view, revision: state.world.revision };
  });
  if (result === null) throw new SharedStale();
  return result;
};

async function advanceStored(tx: EntityManager, number: number, state: StoredWorld, now: number) {
  if (state.finalized) return false;
  const before = targetStates(state.world, false);
  const oldTime = state.world.now;
  await settleSharedWorld(state.world, now);
  const elapsedChanges = diffTargets(before, state.world, false);
  recordChanges(state, elapsedChanges);
  if (state.world.now >= dominionEndsAt(state.world.startsAt)) {
    // Publish the same frozen standings and award once, regardless of whether
    // a results read or the background clock closes the world first.
    if (state.world.seats.some(s => s.samples.length !== FINALE_HOURS)) throw new Error("Incomplete Dominion standings");
    await awardDominionChampions(tx, number, state.world);
    state.finalized = true;
    return true;
  }
  return elapsedChanges.length > 0 || state.world.now !== oldTime;
}

/** Keep started worlds moving even if everyone logs off before the final hour. */
export async function tickWorlds(em: EntityManager, startsAt: number, now: number) {
  if (now < startsAt) return;
  const rows = await em.execute<{ world: number }[]>(`
    SELECT world FROM bym.dominion_world WHERE starts_at = ?
      AND state IS NOT NULL AND state ->> 'finalized' IS DISTINCT FROM 'true'
  `, [startsAt]);
  for (const { world } of rows) {
    await em.transactional(async tx => {
      const [row] = await tx.execute<{ state: StoredWorld }[]>(`
        SELECT state FROM bym.dominion_world WHERE starts_at = ? AND world = ? FOR UPDATE SKIP LOCKED
      `, [startsAt, world]);
      if (!row || !(await advanceStored(tx, world, row.state, now))) return;
      await tx.execute(`
        UPDATE bym.dominion_world SET state = ?::jsonb WHERE starts_at = ? AND world = ?
      `, [JSON.stringify(row.state), startsAt, world]);
    });
  }
}

/** Serialize the reveal with the last command and publish before reading names. */
export async function finalizeForReveal(em: EntityManager, startsAt: number, number: number, now: number) {
  if (now < dominionEndsAt(startsAt)) return false;
  return em.transactional(async tx => {
    const [row] = await tx.execute<{ state: StoredWorld | null }[]>(`
      SELECT state FROM bym.dominion_world WHERE starts_at = ? AND world = ? FOR UPDATE
    `, [startsAt, number]);
    if (!row?.state) return false;
    if (await advanceStored(tx, number, row.state, now)) {
      await tx.execute("UPDATE bym.dominion_world SET state = ?::jsonb WHERE starts_at = ? AND world = ?",
        [JSON.stringify(row.state), startsAt, number]);
    }
    return true;
  });
}
