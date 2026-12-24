import { autoAttackRefusedErr } from "../../errors/errors.js";
import { flingRoomAt } from "../../game-rules/combat/index.js";
import {
  championHealthNow, parseStoredPlan, planFromFought, planLog, planNeeds, planShortfall, TRIBE_NAMES,
  type AttackPlan, type CampKey, type PlanShortfall,
} from "../base/autoAttack/attackPlan.js";
import type { PlanSummary } from "../base/autoAttack/autoAttack.js";
import { repeatFeeFor } from "../base/autoAttack/repeatFee.js";
import type { RepeatAllowance } from "../base/autoAttack/repeatCap.js";
import { catapultLevelOf } from "../base/combat/bombSpend.js";
import { biggestFling } from "../base/combat/flingRoom.js";
import { TAKEOVER_DAMAGE } from "../maproom/v2/takeoverRules.js";
import { bestFlinger, homeOf } from "./armies.js";
import { gather, movesOf } from "./armyMoves.js";
import type { DominionBattleResult } from "./battle.js";
import type { RepeatPlanView, SmartMoveView } from "./practiceTypes.js";
import { DAILY_ATTACKS, dominionDailyBudget } from "./rules.js";
import { buildings, campProfile, coord, reachOf, refuse, siteAt, yardUnderAttack, type Seat, type Site, type World } from "./world.js";
import { LEVELS } from "./yardArmy.js";

/**
 * Repeat attack, as in Map Room 2: the last attack played by hand on an
 * undamaged camp is the plan for every camp of that tribe and level. Each
 * player sees only their own plans.
 */
export interface StoredRepeatPlan {
  plan: AttackPlan;
  /** The camp it was played on, and when. */
  cell: number;
  at: number;
}

const keyText = ({ wmid, level }: CampKey): string => `${wmid}:${level}`;

/** Training camps are Legionnaire camps of level 25, and share that plan. */
export const campKeyAt = (site: Site): CampKey | null => {
  if (site.kind !== "wild") return null;
  const { seed, level } = campProfile(site);
  return { wmid: (seed === 0 ? 0 : (seed - 1) % 4) * 10 + 1, level };
};

/** Keep an attack played by hand. Call it with the camp's health from before the battle. */
export function recordPlan(
  w: World, slot: number, site: Site, before: Readonly<Record<string, number>>, outcome: Pick<DominionBattleResult, "replay" | "tick">,
): void {
  const key = campKeyAt(site);
  if (!key || Object.keys(before).length) return;
  const plan = planFromFought(outcome.replay, outcome.tick);
  if (plan) (w.seats[slot]!.plans ??= {})[keyText(key)] = { plan, cell: site.id, at: w.now };
}

/** Worlds stored with one repeat per yard: keep it as a plan if that yard is a camp. */
export function adoptPlans(w: World): void {
  for (const seat of w.seats) {
    const { repeat } = seat;
    if (!repeat) continue;
    delete seat.repeat;
    const site = siteAt(w, repeat.cell);
    const key = site && campKeyAt(site);
    const plan = repeat.events && parseStoredPlan({ v: 1, tick: repeat.tick ?? 0, events: repeat.events });
    if (key && plan) (seat.plans ??= {})[keyText(key)] ??= { plan, cell: repeat.cell, at: w.now };
  }
}

const summaryOf = (key: CampKey, { plan, cell, at }: StoredRepeatPlan, seat: Seat): PlanSummary => {
  const needs = planNeeds(plan);
  return {
    tribe: TRIBE_NAMES[key.wmid]!, level: key.level,
    recordedOn: { baseid: String(cell), ...coord(cell) }, recordedAt: at,
    monsters: needs.monsters, bombs: needs.bombs, siege: needs.siege,
    champions: needs.champions.map((t) => {
      const owned = seat.economy.champion.find((champion) => champion.t === t);
      return { t, l: owned?.l ?? 0, ...(owned?.pl && { pl: owned.pl }), ...championHealthNow(owned) };
    }),
  };
};

const monstersShort = (short: readonly { id: string; need: number; have: number }[]): PlanShortfall[] =>
  short.map(({ id, need, have }) => ({ kind: "monster", id, need, have }));

/** Repeats spend the day's attacks, the same ones as attacks by hand. */
export const allowanceOf = (w: World, slot: number): RepeatAllowance => {
  const budget = dominionDailyBudget(w.startsAt, w.now, w.seats[slot]!.usage);
  return { left: budget?.attacksLeft ?? 0, cap: DAILY_ATTACKS, nextBackAt: budget?.resetsAt ?? null };
};

/** What a camp would repeat, what it costs, and what stands in the way. */
export function planFor(w: World, slot: number, site: Site) {
  const key = campKeyAt(site);
  const fee = key && repeatFeeFor(key.level);
  if (!key || fee === null) throw autoAttackRefusedErr("notACamp");
  const seat = w.seats[slot]!;
  const outOfRange = !reachOf(w, slot)(site.id);
  const stored = seat.plans?.[keyText(key)];
  const view: RepeatPlanView = {
    baseid: String(site.id), plan: null, missing: [], moves: [], movesKey: null, noRoom: null, yards: {}, shielded: [],
    outOfRange: false, underAttack: !!yardUnderAttack(w, site.id), damage: site.damage,
    fresh: Object.keys(site.health).length === 0, fee, overRoom: null, repeats: allowanceOf(w, slot),
  };
  if (!stored) return { key, view };

  const { plan } = stored;
  const needs = planNeeds(plan);
  const army = gather(w, slot, site.id, needs.monsters);
  const { move, shielded, from } = army;
  // The home champions and Catapult, and the one putty balance.
  const others = planShortfall(needs, {
    housed: {}, champions: seat.economy.champion, resources: seat.economy.resources, fee,
    catapultLevel: catapultLevelOf({ buildingdata: buildings(homeOf(w, slot)) }),
  }).filter(({ kind }) => kind !== "monster");
  const missing = [...(move.kind === "short" ? monstersShort(move.short) : []), ...others];
  const room = flingRoomAt(bestFlinger(w, from.map(({ id }) => ({ cell: id, housed: {} }))));
  const biggest = biggestFling(planLog(plan, 0, seat.economy.champion), LEVELS);
  const refused = missing.length > 0 || shielded.length > 0;
  return {
    key, stored,
    view: {
      ...view, plan: summaryOf(key, stored, seat), missing, outOfRange,
      ...(!outOfRange && {
        ...(!refused && movesOf(move)),
        noRoom: move.kind === "housing" && !refused ? { need: move.need, free: move.free } : null,
        yards: army.yards, shielded, overRoom: biggest > room ? { biggest, room } : null,
      }),
    } satisfies RepeatPlanView,
  };
}

/** What the player saw when they pressed Repeat, or Move & attack. */
export interface ShownRepeat { recordedAt?: number; fee?: number; moves?: string }

/** The plan a Repeat may run now, or a refusal with nothing spent. The caller has checked the target and the day's attacks. */
export function requirePlan(w: World, slot: number, site: Site, shown: ShownRepeat) {
  const { key, stored, view } = planFor(w, slot, site);
  if (!stored) throw autoAttackRefusedErr("noPlan");
  if ((shown.recordedAt ?? stored.at) !== stored.at || (shown.fee ?? view.fee) !== view.fee) throw autoAttackRefusedErr("planChanged");
  if (site.damage >= TAKEOVER_DAMAGE) refuse("This camp is open to take over.");
  if (view.outOfRange) throw autoAttackRefusedErr("outOfRange");
  if (view.overRoom) throw autoAttackRefusedErr("flingRoom", view.overRoom);
  if (view.missing.length) throw autoAttackRefusedErr("missing", { missing: view.missing });
  if (view.shielded.length) throw autoAttackRefusedErr("shielded", { shielded: view.shielded });
  if (view.noRoom) throw autoAttackRefusedErr("noRoom", { noRoom: view.noRoom, yards: view.yards });
  if (view.movesKey !== null && view.movesKey !== shown.moves) throw autoAttackRefusedErr("movesChanged");
  return { key, plan: stored.plan, view };
}

/** What Attack offers on a camp whose saved army is not all in reach. */
export function smartMoveFor(w: World, slot: number, site: Site): SmartMoveView {
  const { key, stored, view } = planFor(w, slot, site);
  const answer: SmartMoveView = {
    baseid: view.baseid, verdict: "none", camp: { tribe: TRIBE_NAMES[key.wmid]!, level: key.level, damage: site.damage },
    monsters: {}, moves: [], movesKey: null, missing: [], noRoom: null, yards: {}, shielded: [],
  };
  if (!stored) return answer;
  const { monsters } = planNeeds(stored.plan);
  if (!reachOf(w, slot)(site.id)) return { ...answer, verdict: "outOfRange", monsters };
  const { move, yards, shielded } = gather(w, slot, site.id, monsters);
  return {
    ...answer, verdict: move.kind, monsters, yards, ...movesOf(move),
    ...(move.kind === "moves" && { shielded }),
    ...(move.kind === "short" && { missing: monstersShort(move.short) }),
    ...(move.kind === "housing" && { noRoom: { need: move.need, free: move.free } }),
  };
}

/** The moves a player agreed to before an attack by hand, or a refusal. */
export function requireSmartMoves(w: World, slot: number, site: Site, accepted: string, useShields: boolean) {
  const { verdict, missing, noRoom, yards, moves, movesKey, shielded } = smartMoveFor(w, slot, site);
  if (verdict === "none") throw autoAttackRefusedErr("noPlan");
  if (verdict === "outOfRange") throw autoAttackRefusedErr("outOfRange");
  if (verdict === "short") throw autoAttackRefusedErr("missing", { missing });
  if (verdict === "housing") throw autoAttackRefusedErr("noRoom", { noRoom, yards });
  if (movesKey !== accepted) throw autoAttackRefusedErr("movesChanged");
  if (shielded?.length && !useShields) throw autoAttackRefusedErr("shielded", { shielded });
  return { moves, keepShields: !shielded?.length };
}
