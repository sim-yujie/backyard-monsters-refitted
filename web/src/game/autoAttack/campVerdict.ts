import { CellType, type BaseLoadResponse, type WildMonsterCell } from "@/api/types";
import type { AutoAttackPlanResponse } from "@/api/autoAttack";
import { ownCatapultLevel, yardsInReach, type OwnCell } from "@/game/attack/attackEntry";
import type { OffsetCell } from "@/game/HexGrid";
import { surfaceAcademy } from "@/game/monsters/infernoOnSurface";
import { outpostsOf } from "@/game/yard/ownYards";
import type { PlanBook } from "./planBook";
import { PLAN_COMBAT } from "./planCombat";
import { REPEAT_WINDOW_SECONDS } from "./rules/cap";
import { repeatFeeFor } from "./rules/fee";
import { supplyShortfall } from "./rules/needs";
import { repeatVerdict, type KnownYard, type SavedPlan } from "./rules/verdict";

/**
 * What a camp's window says about Repeat attack, worked out on the player's
 * device from what the map holds: the plan book, the player's own cells and
 * their own yard. The rule is the server's (`rules/verdict.ts`).
 */
export type CampVerdict =
  /** `settled` false: something it was worked out from is being read again, so a tap asks first. */
  | { readonly kind: "answer"; readonly answer: AutoAttackPlanResponse; readonly settled: boolean }
  /** Only the server can say; `key` changes when its answer may. */
  | { readonly kind: "ask"; readonly key: string }
  /** The plan book is on its way. */
  | { readonly kind: "wait" };

export interface CampFactsHeld {
  readonly cell: OffsetCell;
  readonly camp: WildMonsterCell;
  readonly book: PlanBook;
  readonly ownCells: readonly OwnCell[];
  readonly ownSave: BaseLoadResponse | null;
  /** The player's pool as the server last said, not as the map counts it up. */
  readonly pool: Readonly<Record<string, number | undefined>> | null;
  /** Server seconds. */
  readonly now: number;
  /** See {@link CampVerdict}'s `settled`. */
  readonly settled: boolean;
}

const countsOf = (housed: unknown): Record<string, number> => {
  const counts: Record<string, number> = {};
  for (const [id, count] of Object.entries((housed ?? {}) as Record<string, unknown>)) {
    if (typeof count === "number" && count > 0) counts[id] = count;
  }
  return counts;
};

/**
 * Every yard of the player's, the main yard first and the outposts in their
 * own order (as the server goes through them), or null while a yard's cell is
 * not held.
 */
const knownYards = (
  cell: OffsetCell,
  ownCells: readonly OwnCell[],
  ownSave: BaseLoadResponse,
  now: number,
): KnownYard[] | null => {
  const byId = new Map(ownCells.map((own) => [own.cell.bid, own]));
  const reaching = new Set(yardsInReach(ownCells, cell));
  const yards: KnownYard[] = [];
  for (const baseid of [String(ownSave.baseid), ...outpostsOf(ownSave).map((one) => one.baseid)]) {
    const own = byId.get(baseid);
    const army = own?.cell.m;
    if (!own || typeof army !== "object" || army === null) return null;
    const { b, f, p, pe, atk } = own.cell;
    const main = b !== CellType.OUTPOST;
    yards.push({
      baseid,
      main,
      x: own.col,
      y: own.row,
      reaches: reaching.has(own),
      ...(typeof f === "number" ? { flinger: f } : { flinger: undefined }),
      housed: countsOf(army.housed),
      shieldEnds: !main && p === 1 ? (pe ?? 0) : 0,
      busy: (atk ?? 0) > now,
    });
  }
  return yards;
};

const levelsOf = (ownSave: BaseLoadResponse): Record<string, number> => {
  const levels: Record<string, number> = {};
  for (const [id, entry] of Object.entries(surfaceAcademy(ownSave) ?? {})) {
    if (typeof entry?.level === "number") levels[id] = entry.level;
  }
  return levels;
};

const poolOf = (pool: CampFactsHeld["pool"]): Record<string, number> => {
  const held: Record<string, number> = {};
  for (const id of ["r1", "r2", "r3", "r4"]) held[id] = Number(pool?.[id] ?? 0);
  return held;
};

/** All the server's answer for the camp may turn on, as one string. */
const askKey = (held: CampFactsHeld, plan: SavedPlan | null, yards: readonly KnownYard[] | null): string => {
  const { camp, ownSave, pool, now, book } = held;
  // Of the pool and the champions, only what they leave the plan short of: the pool itself moves all the time.
  const short =
    plan &&
    supplyShortfall(
      plan,
      {
        champions: ownSave?.champion ?? null,
        catapultLevel: ownCatapultLevel(ownSave),
        resources: poolOf(pool),
        fee: repeatFeeFor(camp.l) ?? 0,
      },
      PLAN_COMBAT,
    );
  return JSON.stringify([
    camp.bid,
    camp.dm,
    camp.sc ?? 0,
    (camp.ca ?? 0) > now,
    plan?.recordedAt ?? null,
    book.starts.length,
    short,
    yards?.map((yard) => [
      yard.baseid,
      yard.reaches,
      yard.flinger,
      yard.busy,
      yard.shieldEnds > now,
      // In reach the whole army takes up room; out of reach only what could move in matters.
      yard.reaches ? yard.housed : Object.keys(plan?.monsters ?? {}).map((id) => yard.housed[id] ?? 0),
    ]) ?? null,
  ]);
};

/** See the file comment. */
export const campVerdict = (held: CampFactsHeld): CampVerdict => {
  const { cell, camp, book, ownCells, ownSave, pool, now, settled } = held;
  if (book.failed) return { kind: "ask", key: askKey(held, null, ownSave && knownYards(cell, ownCells, ownSave, now)) };
  if (!book.ready) return { kind: "wait" };
  const plan = book.planFor(camp.n, camp.l);
  // Without a plan nothing of the player's is weighed.
  const yards = plan ? ownSave && knownYards(cell, ownCells, ownSave, now) : [];
  const answer =
    yards &&
    repeatVerdict(
      {
        camp: {
          baseid: camp.bid,
          level: camp.l,
          underAttack: (camp.ca ?? 0) > now,
          damage: camp.dm,
          fresh: camp.dm === 0 && camp.sc !== 1,
        },
        plan,
        starts: book.starts,
        yards,
        champions: ownSave?.champion ?? null,
        levels: ownSave ? levelsOf(ownSave) : {},
        catapultLevel: ownCatapultLevel(ownSave),
        resources: poolOf(pool),
        now,
      },
      PLAN_COMBAT,
    );
  if (answer) return { kind: "answer", answer: { error: 0, ...answer }, settled };
  return { kind: "ask", key: askKey(held, plan, yards) };
};

/**
 * When the clock alone next changes a camp's verdict, server seconds: a shield
 * or an attack ends, or a used Repeat comes back. Infinity for never.
 */
export const verdictUntil = ({ camp, book, ownCells, now }: CampFactsHeld): number => {
  let until = Infinity;
  const consider = (at: number | undefined) => {
    if (at !== undefined && at > now) until = Math.min(until, at);
  };
  consider(camp.ca);
  for (const { cell } of ownCells) {
    consider(cell.pe);
    consider(cell.atk);
  }
  for (const start of book.starts) consider(start + REPEAT_WINDOW_SECONDS);
  return until;
};
