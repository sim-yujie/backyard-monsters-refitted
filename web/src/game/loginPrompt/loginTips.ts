import { hatchMonsters, housingFits, readHatchYard, HATCHERY_TYPE } from "@/game/monsters/hatchPlan";
import { labRealmOf, labRows, researchGate, type LabContext } from "@/game/monsters/lab";
import { LOCKER_TYPE, lockerRows, startGate } from "@/game/monsters/lockerModel";
import type { MonsterEntry } from "@/game/monsters/monsterCatalogue";
import { ACADEMY_TYPE, trainGate, trainRows } from "@/game/monsters/training";
import { idleBuildings, type IdleContext, type IdleJob } from "@/game/yard/idleBuildings";
import type { YardBuilding } from "@/game/yard/yardModel";
import { worthUpgrading, type WorthContext } from "./worthUpgrading";

/**
 * What the login tip can suggest, and which one it does (beta 13; Flash's was
 * `client/scripts/MARKETING.as`). Which kinds may show, and when one last did,
 * is the server's to say (`services/loginTip/loginTip.ts`): the yard's load
 * carries them, and `plugins/loginPrompt.ts` asks again as it opens.
 */

export const TIP_KINDS = ["locker", "academy", "lab", "hatchery", "upgrade"] as const;
export type TipKind = (typeof TIP_KINDS)[number];

export interface LoginTip {
  readonly kind: TipKind;
  /** The building its button opens. */
  readonly building: YardBuilding;
  /** The monster it shows; null for the upgrade tip. */
  readonly monster: MonsterEntry | null;
  /** The lab tip's power-up. */
  readonly ability?: string;
  /** The upgrade tip's levels. */
  readonly from?: number;
  readonly to?: number;
}

export type TipContext = IdleContext & WorthContext & LabContext;

/** The first with no gate, else the first only short of a resource. */
const bestOf = <T>(rows: readonly T[], gate: (row: T) => { readonly reason: string } | null): T | undefined =>
  rows.find((row) => gate(row) === null) ?? rows.find((row) => gate(row)?.reason === "shortfall");

/** The monster the player owns most of among `monsters`, else the first. */
const favourite = (monsters: readonly MonsterEntry[], context: TipContext): MonsterEntry | undefined => {
  const housed = (context.save.monsters?.housed ?? {}) as Record<string, unknown>;
  const count = (monster: MonsterEntry): number => Number(housed[monster.id]) || 0;
  return monsters.reduce<MonsterEntry | undefined>(
    (best, one) => (best === undefined || count(one) > count(best) ? one : best),
    undefined,
  );
};

const JOB: Readonly<Record<Exclude<TipKind, "upgrade">, { job: IdleJob; type: number }>> = {
  locker: { job: "unlock", type: LOCKER_TYPE },
  academy: { job: "train", type: ACADEMY_TYPE },
  lab: { job: "research", type: 116 },
  hatchery: { job: "hatch", type: HATCHERY_TYPE },
};

/**
 * One kind of tip, or null when there is nothing to suggest. `force` (the dev
 * switch, for pictures) takes a building that is not idle too.
 */
export const tipOf = (kind: TipKind, context: TipContext, force = false): LoginTip | null => {
  if (kind === "upgrade") {
    const worth = worthUpgrading(context);
    return worth && { kind, monster: null, ...worth };
  }
  const { job, type } = JOB[kind];
  const idle = idleBuildings(context);
  const building =
    context.yard.buildings.find((one) => idle.get(one.id) === job) ??
    (force ? context.yard.buildings.find((one) => one.type === type && one.level >= 1) : undefined);
  if (!building) return null;
  switch (kind) {
    case "locker": {
      const open = lockerRows(context).filter((row) => row.state.kind === "available");
      const next = bestOf(open, (row) => startGate(row.monster, context)) ?? (force ? open[0] : undefined);
      return next ? { kind, building, monster: next.monster } : null;
    }
    case "academy": {
      const rows = trainRows(context).filter((row) => row.step && !row.training);
      const ready = rows.filter((row) => trainGate(row.monster, context) === null);
      const monster = favourite((ready.length > 0 ? ready : rows).map((row) => row.monster), context);
      return monster ? { kind, building, monster } : null;
    }
    case "lab": {
      const rows = labRows(context);
      const next = bestOf(rows, (row) => researchGate(row.ability, context)) ?? (force ? rows[0] : undefined);
      return next ? { kind, building, monster: next.monster, ability: next.ability.name } : null;
    }
    case "hatchery": {
      const yard = readHatchYard(context.save, context.now());
      const ready = hatchMonsters(context.save, labRealmOf(context), yard.hcc !== null)
        .filter((row) => row.state.kind === "ready" && housingFits(yard, row.monster.id) > 0)
        .map((row) => row.monster);
      const monster = favourite(ready, context);
      return monster ? { kind, building, monster } : null;
    }
  }
};

/** The first of `kinds` there is something to suggest for, or null. The server puts the kind shown longest ago first, so they take turns. */
export const nextTip = (kinds: readonly TipKind[], context: TipContext): LoginTip | null => {
  for (const kind of kinds) {
    const tip = tipOf(kind, context);
    if (tip) return tip;
  }
  return null;
};
