/**
 * What a saved plan needs, and what the player lacks for it. One rule for the
 * server, which checks every Repeat attack with it, and the map, which says
 * under a camp what is missing without asking.
 *
 * The battle's own numbers (bombs, housing, health) come in as
 * {@link CombatFacts}: this module imports nothing outside its directory.
 */

/** A resource bomb, as far as a plan reads it. */
export interface PlanBomb {
  /** Which resource pays for it, 1 to 4. */
  readonly resource: number;
  readonly cost: number;
  /** The Catapult level that fires it. */
  readonly catapultLevel: number;
}

/** The combat rules' numbers a plan is weighed with. */
export interface CombatFacts {
  bomb(id: string): PlanBomb | undefined;
  /** A champion's full health, or undefined for an unknown type. */
  maxHealth(t: number, level: number, foodBonus: number): number | undefined;
  /** The Flinger room some monsters take at the levels they fight at. */
  monsterRoom(
    monsters: Readonly<Record<string, number>>,
    levels: Readonly<Record<string, number>>,
  ): number;
  /** The Flinger room a champion takes; 0 for an unknown type. */
  championRoom(t: number, level: number): number;
  /** What one fling carries with a Flinger of a level. */
  flingRoomAt(level: number): number;
}

/** What a plan needs the attacker to have. */
export interface PlanNeeds {
  /** Monsters, per id, summed over its drops. */
  readonly monsters: Readonly<Record<string, number>>;
  /** The champion types it flings, in its order. */
  readonly champions: readonly number[];
  /** The bombs it drops, by id, in its order. */
  readonly bombs: readonly string[];
  /** Whether it used siege weapons, which are not repeated. */
  readonly siege: boolean;
}

/** One of the attacker's champions, as their main save holds it. */
export interface OwnedChampion {
  readonly t: number;
  readonly l: number;
  readonly pl?: number;
  readonly fb?: number;
  readonly hp?: number;
  readonly status?: number;
}

/** The player's champion of a type, if they have one. */
export const ownedOf = (
  champions: readonly (OwnedChampion | null | undefined)[] | null | undefined,
  t: number,
): OwnedChampion | undefined => (champions ?? []).find((one) => one?.t === t) ?? undefined;

/** What the attacker has for a plan, monsters aside (`moves.ts` counts those). */
export interface PlanSupply {
  readonly champions: readonly (OwnedChampion | null | undefined)[] | null | undefined;
  readonly catapultLevel: number;
  /** Their own resource pool. */
  readonly resources: Readonly<Record<string, number>> | null | undefined;
  /** Repeat attack's putty fee (`fee.ts`), paid out of the same pool; 0 or absent for none. */
  readonly fee?: number;
}

/** Something a plan needs that the attacker does not have. */
export type PlanShortfall =
  | {
      readonly kind: "monster";
      readonly id: string;
      readonly need: number;
      readonly have: number;
    }
  | {
      readonly kind: "champion";
      readonly t: number;
      readonly reason: "none" | "hurt" | "away";
    }
  | {
      readonly kind: "bomb";
      readonly id: string;
      readonly reason: "catapult" | "cost" | "unknown";
    }
  /**
   * The putty pool cannot cover Repeat attack's fee and the Catapult's putty
   * shots together: `need` is both, `have` the pool's putty.
   */
  | { readonly kind: "fee"; readonly need: number; readonly have: number };

/**
 * The putty a plan's Catapult shots cost: the putty shots a Catapult of
 * `catapultLevel` can fire (the rest are refused on their own). Each is paid
 * as it is fired, out of the pool Repeat attack's fee comes out of.
 */
export const puttyShots = (
  bombs: readonly string[],
  catapultLevel: number,
  combat: Pick<CombatFacts, "bomb">,
): number =>
  bombs.reduce((sum, id) => {
    const bomb = combat.bomb(id);
    const fires = bomb && bomb.resource === 3 && bomb.catapultLevel <= catapultLevel;
    return fires ? sum + bomb.cost : sum;
  }, 0);

/**
 * Everything but monsters that a plan needs and the attacker lacks:
 * champions first, then Repeat attack's fee, then bombs.
 *
 * A champion is missing when they own none of its type, when it has no health
 * left, or when it is away (frozen, juiced: `status` other than 0), as the
 * army panel refuses it (`AttackSession.championBlock`). A bomb is missing when
 * their Catapult is too low for it or their pool cannot pay for it, the two
 * things `fightableLog` would drop it for. The fee is missing when the putty
 * pool cannot pay it and every putty shot the Catapult can fire together.
 */
export const supplyShortfall = (
  needs: Pick<PlanNeeds, "champions" | "bombs">,
  supply: PlanSupply,
  combat: Pick<CombatFacts, "bomb">,
): PlanShortfall[] => {
  const missing: PlanShortfall[] = [];
  for (const t of needs.champions) {
    const owned = ownedOf(supply.champions, t);
    if (!owned) missing.push({ kind: "champion", t, reason: "none" });
    else if (!(Number(owned.hp) > 0)) missing.push({ kind: "champion", t, reason: "hurt" });
    else if (Number(owned.status ?? 0) !== 0) {
      missing.push({ kind: "champion", t, reason: "away" });
    }
  }

  // Each bomb is paid for as it is fired (`ResourceBombs.as:301-306`), so the
  // pool has to cover all of them together, and Repeat attack's fee besides:
  // the fee and the putty shots come out of one purse (owner, 20 Nov 2026).
  // Short of putty for both is one line, "fee", never a putty shot's "cost".
  const fee = Math.max(0, Number(supply.fee ?? 0));
  const spent: Record<number, number> = {};
  let puttyShort = false;
  if (fee > 0) {
    const putty = Number(supply.resources?.["r3"] ?? 0);
    const held = Number.isFinite(putty) ? putty : 0;
    const shots = puttyShots(needs.bombs, supply.catapultLevel, combat);
    if (fee + shots > held) {
      missing.push({ kind: "fee", need: fee + shots, have: held });
      puttyShort = true;
    }
    spent[3] = fee;
  }
  for (const id of needs.bombs) {
    const bomb = combat.bomb(id);
    if (!bomb) {
      missing.push({ kind: "bomb", id, reason: "unknown" });
      continue;
    }
    if (bomb.catapultLevel > supply.catapultLevel) {
      missing.push({ kind: "bomb", id, reason: "catapult" });
      continue;
    }
    // Already named by the fee's line.
    if (puttyShort && bomb.resource === 3) continue;
    const held = Number(supply.resources?.[`r${bomb.resource}`] ?? 0);
    const total = (spent[bomb.resource] ?? 0) + bomb.cost;
    if (!Number.isFinite(held) || total > held) {
      missing.push({ kind: "bomb", id, reason: "cost" });
      continue;
    }
    spent[bomb.resource] = total;
  }
  return missing;
};

const TOP_FOOD_BONUS = 3;

/**
 * A champion's health now and at full, for the Repeat plan's tile (owner, 24
 * Dec 2026). Empty for a champion the player does not have.
 */
export const championHealth = (
  owned: OwnedChampion | undefined,
  combat: Pick<CombatFacts, "maxHealth">,
): { hp: number; max: number } | Record<string, never> => {
  if (!owned) return {};
  const food = Math.min(Math.max(Math.trunc(Number(owned.fb)) || 0, 0), TOP_FOOD_BONUS);
  const max = combat.maxHealth(Number(owned.t), Number(owned.l), food);
  if (max === undefined) return {};
  return { hp: Math.min(Math.max(Math.ceil(Number(owned.hp)) || 0, 0), max), max };
};

/**
 * What one fling of a plan carries: its monsters and its champion, at the
 * level it was recorded at. Never where or when it lands.
 */
export interface PlanFling {
  readonly m: Readonly<Record<string, number>>;
  readonly c?: { readonly t: number; readonly l: number };
}

/** Whether `other` always takes at least the room `one` does, at any levels. */
const covers = (other: PlanFling, one: PlanFling): boolean =>
  Object.entries(one.m).every(([id, count]) => (other.m[id] ?? 0) >= count) &&
  (!one.c || (other.c?.t === one.c.t && other.c.l === one.c.l));

/**
 * The flings that could be the plan's biggest at some monster levels: one
 * that another always covers is left out. What is left answers
 * {@link biggestOf} exactly, whatever the player trains later.
 */
export const biggestFlings = (flings: readonly PlanFling[]): PlanFling[] => {
  const kept: PlanFling[] = [];
  for (const fling of flings) {
    if (kept.some((one) => covers(one, fling))) continue;
    for (let at = kept.length - 1; at >= 0; at -= 1) {
      if (covers(fling, kept[at]!)) kept.splice(at, 1);
    }
    kept.push(fling);
  }
  return kept;
};

/**
 * The most room one of the flings takes now: its monsters at the levels they
 * fight at, and its champion at the level the player's has now (the recorded
 * one when they no longer have it).
 */
export const biggestOf = (
  flings: readonly PlanFling[],
  levels: Readonly<Record<string, number>>,
  champions: readonly (OwnedChampion | null | undefined)[] | null | undefined,
  combat: Pick<CombatFacts, "monsterRoom" | "championRoom">,
): number => {
  let biggest = 0;
  for (const { m, c } of flings) {
    const room = c ? combat.championRoom(c.t, ownedOf(champions, c.t)?.l ?? c.l) : 0;
    biggest = Math.max(biggest, combat.monsterRoom(m, levels) + room);
  }
  return biggest;
};
