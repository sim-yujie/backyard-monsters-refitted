import type { AutoAttackPlanResponse } from "@/api/autoAttack";
import type { MonsterPair, PracticeCell, PracticeView, RepeatPlanView, YardArmy } from "@/api/dominionTypes";
import type { SmartMoveResponse } from "@/api/smartMove";
import type { BaseLoadResponse, ChampionSaveEntry } from "@/api/types";
import { hasAnythingToSend, monstersOf, NOTHING_IN_RANGE } from "@/game/attack/attackEntry";
import type { AttackTarget, RosterSource } from "@/game/attack/attackTarget";
import { smartMovingOn } from "@/game/attack/smartMoveSetting";
import { shieldedSources, shieldsField } from "@/game/attack/shieldedSources";
import { HexGrid } from "@/game/HexGrid";
import type { ArmyYard, MovePair } from "@/game/maproom/transferPlan";
import { housingSpace, maxTrainingLevel } from "@/game/monsters/monsterCatalogue";
import { askBeforeShieldEnds, confirmAttackEndsShield, type ShieldAsk } from "@/ui/attack/AttackShieldWarning";
import { attackWindowWithShields } from "@/ui/attack/shieldedAttackFlow";
import { openAttackWindow } from "@/ui/attack/AttackWindow";
import { confirmUseShieldedOutposts } from "@/ui/attack/ShieldedOutpostsWarning";
import { smartMoveBeforeAttack } from "@/ui/attack/smartMoveFlow";
import { LEVELS, RANKS } from "./eventArmy";

/**
 * The event's yards and armies in the shapes of Map Room 2's own windows:
 * moving monsters, smart moving and Repeat attack.
 */

const BASE = "dominion-";
export const eventBaseid = (cell: number): string => BASE + cell;
export const cellOfBaseid = (baseid: string): number => Number(baseid.slice(BASE.length));

/** Event monsters are all at their top level. */
export const eventHousingSize = (id: string): number => housingSpace(id, maxTrainingLevel(id)) ?? 1;

type Place = { x: number; y: number };

/** Hex steps between two yards of a world that wraps on both sides. */
export const eventDistance = (a: Place, b: Place, size: number): number => Math.min(
  ...[-size, 0, size].flatMap((x) => [-size, 0, size].map((y) =>
    HexGrid.distance({ col: a.x, row: a.y }, { col: b.x + x, row: b.y + y }, "flat"))),
);

const placeOf = (cell: number, size: number): Place => ({ x: cell % size, y: Math.floor(cell / size) });

export const armyYards = ({ armies, size }: Pick<PracticeView, "armies" | "size">): ArmyYard[] =>
  armies.map(({ cell, kind, housed, capacity, underAttack }) => ({
    baseid: eventBaseid(cell), main: kind === "main", ...placeOf(cell, size), housed, capacity, attack: underAttack,
  }));

export const monsterPairs = (pairs: readonly MovePair[]): MonsterPair[] =>
  pairs.map(({ from, to, moved }) => ({ from: cellOfBaseid(from), to: cellOfBaseid(to), moved: { ...moved } }));

export const eventRepeatPlan = (answer: RepeatPlanView, baseid: string): AutoAttackPlanResponse => ({
  ...answer, error: 0, baseid,
  plan: answer.plan && {
    ...answer.plan,
    recordedOn: { ...answer.plan.recordedOn, baseid: eventBaseid(Number(answer.plan.recordedOn.baseid)) },
  },
  ...(answer.repeats && { repeats: { ...answer.repeats, daily: true } }),
});

/** Asks before an attack ends the home yard's protection, on the event's clock. */
export const eventShield = (state: () => PracticeView, now: () => number): ShieldAsk => ({
  left: () => Math.max(0, (state().armies[0]?.shieldUntil ?? 0) - now()),
  confirm: confirmAttackEndsShield,
});

const sourceOf = (army: YardArmy, now: number, size: number): RosterSource => ({
  baseid: eventBaseid(army.cell),
  m: { housed: army.housed, space: army.capacity },
  ...(army.kind === "outpost" && army.shieldUntil > now && {
    shield: { ends: army.shieldUntil, col: army.cell % size, row: Math.floor(army.cell / size) },
  }),
});

/** What the player can bring to a yard now, as the Attack window takes it. */
export const eventAttackTarget = (view: PracticeView, site: PracticeCell, now: number): AttackTarget => {
  const reaching = view.armies.filter(({ cell }) => site.reachedBy?.includes(cell));
  const sources = reaching.map((army) => sourceOf(army, now, view.size));
  return {
    baseid: eventBaseid(site.id), kind: site.kind, name: site.name.split(" · ")[0]!, cell: { col: site.x, row: site.y },
    ...(site.level !== undefined && { campLevel: site.level }),
    roster: {
      sources, monsters: monstersOf(sources), levels: LEVELS, ranks: RANKS, siege: null,
      champions: view.army.champions.map(({ t, l, hp, active }): ChampionSaveEntry => ({
        t, l, hp, pl: 0, fb: 0, ft: 0, fd: 0, status: active ? 0 : 1,
      })),
      flingerLevel: Math.max(0, ...reaching.map(({ flinger }) => flinger)),
      // The home Catapult is always complete.
      catapultLevel: 4,
      resources: view.resources, storageCap: view.cap,
    },
  };
};

export interface EntryCalls {
  smartMove(cell: number): Promise<PracticeView>;
  /** Opens the attack with the army brought in first. */
  moveAndAttack(cell: number, moves: string, shields: "keep" | "use"): Promise<unknown>;
}

/**
 * Before a battle opens, as on Map Room 2's map: offer to bring the camp's
 * saved army into reach, leave protected outposts out of the attack unless the
 * player says yes, and ask before the home yard's protection ends. The Attack
 * window shows only when there is something to say. Null: the player backed out.
 */
export async function beforeEventAttack(
  modal: HTMLElement, view: PracticeView, site: PracticeCell, now: () => number, calls: EntryCalls,
): Promise<{ shields?: "keep" } | string | null> {
  const attack = eventAttackTarget(view, site, now());
  const shield = eventShield(() => view, now);
  const warn: typeof confirmUseShieldedOutposts = (container, outposts) => confirmUseShieldedOutposts(container, outposts, now());
  const smart = await smartMoveBeforeAttack({
    modal, attack, shield, warnShielded: warn,
    // Nothing can move with one yard.
    isOn: () => view.armies.length > 1 && smartMovingOn(),
    calls: {
      offer: async (): Promise<SmartMoveResponse> => ({ ...(await calls.smartMove(site.id)).smartMove!, error: 0 }),
      start: async (_target, moves, shields) => {
        await calls.moveAndAttack(site.id, moves, shields);
        return { error: 0 } as BaseLoadResponse;
      },
    },
  });
  if (smart.kind === "closed") return null;
  if (smart.kind === "moved") return {};
  if (!hasAnythingToSend(attack.roster)) return NOTHING_IN_RANGE;
  let chosen: AttackTarget | null = attack;
  if (smart.note || shieldedSources(attack.roster).length) {
    chosen = await attackWindowWithShields(modal, attack, { note: smart.note }, { window: openAttackWindow, warn });
  }
  if (!chosen || !(await askBeforeShieldEnds(modal, shield))) return null;
  return shieldsField(chosen.roster) === "keep" ? { shields: "keep" } : {};
}
