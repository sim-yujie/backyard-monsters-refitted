import type { BaseLoadResponse, BuildingData, StoreData } from "@/api/types";
import { byPercent, currentAllianceBonuses } from "@/game/alliance/allianceBonuses";
import { maxHp } from "@/game/combat/rules";
import { timeCost } from "@/game/yard/buildingCosts";
import { acceleratedEnd, overdriveAt, savedAtOf } from "@/game/yard/jobs";
import { academyLevel, housingCapacity } from "./housingSummary";
import { hatchCost, hatchTime, housingSpace, isInfernoMonster, monsterEntry, type MonsterEntry } from "./monsterCatalogue";
import { listedMonstersOf, type MonsterRealm } from "./realm";
import { hccInfernoMonsters, infernoHatchOf, magmaPurse } from "./hccInferno";
import { surfaceAcademy } from "./infernoOnSurface";
import { shorterBy, weekendPercent } from "@/game/weekend";

/**
 * What the Hatch tab shows, as data (`docs/design/yard-buildings.md` §4.4).
 *
 * The tab draws; this decides. It reads the hatcheries out of the save the
 * way the server's `readProduction` does (`server/src/services/yard/production.ts`)
 * and replays the server's add rules (`planHatcheryAdd`,
 * `server/src/services/yard/hatchery.ts`) to say how many monsters a queue
 * has room for, where they would go, and what Fill should put in the box.
 * Every number here is a preview: the routes charge and place by their own
 * copy of the rules, and the tab redraws from their answer.
 *
 * The rules replayed, all the original's:
 *
 * - A hatchery's queue holds `1 + level` stacks of 20 and puts a monster into
 *   its **first** non-full stack of the same monster; so does the HCC's shared
 *   queue of 7 stacks or more (owner, 30 Dec 2026). Either way a stack
 *   merges only with one paid at the same academy level (§10 Q2).
 * - A batch goes in as clicks did: after each monster an idle hatchery starts
 *   the head of its queue, so an idle level 3 hatchery takes 81 (one in
 *   production and four stacks of 20); with an HCC, every idle hatchery that
 *   can work takes from the shared queue after each one.
 * - Goo is tested before the stack room.
 */

/** Hatchery and Hatchery Control Centre type ids (`client/scripts/YARD_PROPS.as`). */
export const HATCHERY_TYPE = 13;
export const HCC_TYPE = 16;

/** Monsters per stack, hatchery and HCC alike. */
export const STACK_SIZE = 20;

/** Stacks in the HCC's shared queue (`client/scripts/HATCHERYCCPOPUP.as:323`). */
export const HCC_STACKS = 7;

/**
 * The HCC at each level (beta 9; the server's `hccLimits`, `services/yard/hatchery.ts`):
 * level 1 is Flash's 7 stacks of 20 and 2 presets; level 2 10 stacks of 20 and 4
 * presets; level 3 10 stacks of 30, 6 presets, and the player's outposts with an
 * HCC run from home. An outpost's HCC goes to level 2; the Inferno's stays at 1.
 */
export interface HccLimits {
  readonly level: number;
  readonly stacks: number;
  readonly size: number;
  readonly presets: number;
}

/** The HCC's top level. */
export const HCC_MAX_LEVEL = 3;

/** The most stacks an HCC queue ever holds (level 2 and up), the box grid's width. */
export const HCC_MAX_STACKS = 10;

/** {@link HccLimits} at `level`, clamped to 1..3. */
export const hccLimits = (level: number): HccLimits => {
  const at = Math.max(1, Math.min(HCC_MAX_LEVEL, Math.floor(level) || 1));
  return {
    level: at,
    stacks: at >= 2 ? HCC_MAX_STACKS : HCC_STACKS,
    size: at >= 3 ? 30 : STACK_SIZE,
    presets: at >= 3 ? 6 : at >= 2 ? 4 : 2,
  };
};

/** The most one add request may ask for (`MAX_ADD` on the server). */
export const MAX_ADD = 400;

/** An HCC at or below this health hands out nothing (`client/scripts/BUILDING16.as:107`). */
const HCC_MIN_HEALTH = 10;

/** The Hatchery Overdrives, one at a time (`server/src/game-data/store/storeItems.ts`, MH §5.5). */
export const HATCHERY_OVERDRIVES = [
  { item: "HOD", power: 4, price: 30 },
  { item: "HOD2", power: 6, price: 50 },
  { item: "HOD3", power: 10, price: 100 },
] as const;

/** The Inferno shop's Incubator Overdrives, the only ones it sells (`INFERNO_SHOP_ITEMS`, WP 1.17). */
export const INFERNO_HATCHERY_OVERDRIVES = [
  { item: "HODI", power: 4, price: 30 },
  { item: "HOD2I", power: 6, price: 50 },
  { item: "HOD3I", power: 10, price: 100 },
] as const;

export type OverdriveItem =
  | (typeof HATCHERY_OVERDRIVES)[number]["item"]
  | (typeof INFERNO_HATCHERY_OVERDRIVES)[number]["item"];

/** The overdrives a yard of `realm` sells. */
export const overdrivesOf = (
  realm: MonsterRealm,
): readonly { readonly item: OverdriveItem; readonly power: number; readonly price: number }[] =>
  realm === "inferno" ? INFERNO_HATCHERY_OVERDRIVES : HATCHERY_OVERDRIVES;

/** A queue stack: monster id, how many, the academy level whose price was paid. */
export type QueueStack = [id: string, count: number, level: number];

/** A queue target: a hatchery's building id, or the HCC's shared queue. */
export type HatchTarget = number | "hcc";

/** What a hatchery chip says it is doing. */
export type HatcheryState =
  | "building"
  | "damaged"
  | "upgrading"
  | "stalled"
  | "producing"
  | "idle";

/** One hatchery as the tab draws it. */
export interface HatcheryView {
  readonly id: number;
  /** Its level; 0 while it is being built (unless it is a prefab). */
  readonly level: number;
  /** The monster in production, or null when idle. */
  monster: string | null;
  /** Academy level the monster in production was paid at; 0 when idle. */
  paidLevel: number;
  /** Seconds of 1x work left on it at `saved`; 0 when idle or stalled. */
  countdown: number;
  /** 0 idle, 1 producing, 2 finished and waiting for housing. */
  stage: 0 | 1 | 2;
  /** Its own queue; empty once an HCC runs the queue. */
  readonly queue: QueueStack[];
  /** Stacks its own queue may hold: `1 + level`. */
  readonly stackLimit: number;
  /** Built and at least half health (the server's `hatcheryIdle`): its own queue starts and Finish now reaches it. */
  readonly canTake: boolean;
  /**
   * It counts down now and the HCC hands it work: it can take work and is not
   * upgrading (the catch-up's rule, and the server's `handOut` since 8.7).
   */
  readonly works: boolean;
  readonly state: HatcheryState;
  /** When the monster in production is done, server clock; null when nothing counts down. */
  readonly endsAt: number | null;
}

/** The yard's hatcheries, read once per draw. */
export interface HatchYard {
  /** In service order: `hid` first, then new ones by id. */
  readonly hatcheries: HatcheryView[];
  /** The finished HCC, or null: once it exists its queue replaces the hatcheries'. `level` 1..3 (beta 9). */
  readonly hcc: HccView | null;
  /** The HCC's shared queue. */
  readonly shared: QueueStack[];
  /** Housed monsters, whole counts. */
  readonly housed: Readonly<Record<string, number>>;
  /** Academy level per monster id. */
  readonly levels: Readonly<Record<string, number>>;
  /** Housing capacity now. */
  readonly capacity: number;
  /** Goo held. */
  readonly goo: number;
  /**
   * Magma in the Inferno purse, on the main yard, whose HCC hatches Inferno
   * monsters for it (`hccInferno.ts`); null on any other yard (the Inferno
   * yard's own `goo` is its Magma).
   */
  readonly magma: number | null;
  /**
   * The alliance's extra on each hatch price here, in percent: a Midas
   * Council's dearer hatching on an outpost (`outpostHatchCost`), never a
   * discount, as the server's `planHatcheryAdd` charges. Absent: 0.
   */
  readonly pricePercent?: number;
}

/** The legacy id the original rewrote on sight (`client/scripts/BUILDING13.as:225-227`). */
const LEGACY_IDS: Readonly<Record<string, string>> = { C100: "C12" };

const finite = (raw: unknown): number | null => {
  const value = Number(raw);
  return raw != null && Number.isFinite(value) ? value : null;
};

const whole = (raw: unknown): number => {
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
};

const monsterIdOf = (raw: unknown): string | null => {
  if (typeof raw !== "string" || raw === "") return null;
  const id = LEGACY_IDS[raw] ?? raw;
  return monsterEntry(id) ? id : null;
};

/** Academy level of `id` in a levels table, 1 when absent. */
const levelIn = (levels: Readonly<Record<string, number>>, id: string): number => levels[id] ?? 1;

/** True when `monster` is paid in Magma from the Inferno purse here: an Inferno monster on the main yard. */
export const magmaPaid = (yard: Pick<HatchYard, "magma">, monster: string): boolean =>
  yard.magma !== null && isInfernoMonster(monster);

/** What `monster` is paid from here: the Inferno purse's Magma, or the yard's goo. */
export const fundsFor = (yard: Pick<HatchYard, "goo" | "magma">, monster: string): number =>
  magmaPaid(yard, monster) ? (yard.magma ?? 0) : yard.goo;

/** One `monster` at `level` here: the Inferno price for Magma, else the yard's (a Midas Council's extra on an outpost). */
const yardPrice = (yard: Pick<HatchYard, "magma" | "pricePercent">, monster: string, level: number): number =>
  magmaPaid(yard, monster) ? priceOf(monster, level) : priceOf(monster, level, yard.pricePercent);

/** Academy level per monster id, from the `academy` column. */
export const academyLevels = (save: Pick<BaseLoadResponse, "academy">): Record<string, number> => {
  const levels: Record<string, number> = {};
  for (const id of Object.keys(save.academy ?? {})) levels[id] = academyLevel(save.academy, id);
  return levels;
};

/** Goo one `id` costs at academy `level`. */
export const priceOf = (id: string, level: number, percent = 0): number => byPercent(hatchCost(id, level) ?? 0, percent);

/** Housing space one `id` takes at academy `level`. */
export const spaceOf = (id: string, level: number): number => housingSpace(id, level) ?? 0;

/**
 * Seconds to hatch one `id` at academy `level`, at least 1 (as the server
 * counts), less a Hatch Rush running now (`game/weekend.ts`; the server takes
 * it off each monster as it starts, `production.ts`).
 */
export const secondsOf = (id: string, level: number): number =>
  shorterBy(Math.max(1, Math.ceil(hatchTime(id, level) ?? 1)), weekendPercent("hatch"));

/** A queue, normalised as the server reads it: a two-element stack is paid at today's level. */
const readQueue = (raw: unknown, levels: Readonly<Record<string, number>>): QueueStack[] => {
  if (!Array.isArray(raw)) return [];
  const queue: QueueStack[] = [];
  for (const entry of raw) {
    if (!Array.isArray(entry)) continue;
    const id = monsterIdOf(entry[0]);
    const count = whole(entry[1]);
    if (!id || count === 0) continue;
    const paid = whole(entry[2]);
    queue.push([id, count, paid > 0 ? paid : levelIn(levels, id)]);
  }
  return queue;
};

/** The slices of a save that say whether its HCC works. */
type HccSave = Pick<BaseLoadResponse, "buildingdata" | "buildinghealthdata">;

const buildingsOfType = (save: HccSave, type: number): [number, BuildingData][] =>
  Object.entries(save.buildingdata ?? {})
    .filter(([, building]) => Number(building?.t) === type)
    .map(([key, building]): [number, BuildingData] => [Number(building.id ?? key), building])
    .filter(([id]) => Number.isFinite(id));

const healthOf = (save: HccSave, id: number, building: BuildingData): number | null =>
  finite(save.buildinghealthdata?.[String(id)] ?? building.hp);

const underConstruction = (building: BuildingData): boolean => (finite(building.cB) ?? 0) > 0;

/**
 * The yard's HCC, once built, and whether it works (hands the shared queue to
 * the hatcheries): above {@link HCC_MIN_HEALTH}. Null when the yard has none.
 */
export const readHcc = (save: HccSave): HccView | null => {
  const found = buildingsOfType(save, HCC_TYPE)[0] ?? null;
  if (!found || underConstruction(found[1])) return null;
  const level = Math.max(1, Math.min(HCC_MAX_LEVEL, Math.floor(finite(found[1].l) ?? 1) || 1));
  return { id: found[0], works: (healthOf(save, found[0], found[1]) ?? Infinity) > HCC_MIN_HEALTH, level };
};

/** The yard's finished HCC: its building id, whether it hands out work, and its level (1..3). */
export interface HccView {
  readonly id: number;
  readonly works: boolean;
  readonly level: number;
}

/** The hatcheries in service order, as the server orders them: `hid` first, then new ones by id. */
const serviceOrder = (save: BaseLoadResponse): [number, BuildingData][] => {
  const all = buildingsOfType(save, HATCHERY_TYPE);
  const byId = new Map(all);
  const hid: unknown[] = Array.isArray(save.monsters?.hid) ? save.monsters.hid : [];
  const stored = hid
    .map(Number)
    .filter((id, i, list) => byId.has(id) && list.indexOf(id) === i);
  const rest = all
    .map(([id]) => id)
    .filter((id) => !stored.includes(id))
    .sort((a, b) => a - b);
  return [...stored, ...rest].map((id) => [id, byId.get(id)!]);
};

/**
 * The yard's hatcheries, HCC and queues, as the server reads them, with each
 * hatchery's state and the end of its countdown on the server clock.
 */
export const readHatchYard = (save: BaseLoadResponse, now: number): HatchYard => {
  // Inferno monsters on the main yard are at their Inferno Academy levels
  // (`infernoacademy`, sent whatever the Descent; `infernohatch` once it is beaten).
  const levels = { ...academyLevels({ academy: surfaceAcademy(save) }), ...infernoHatchOf(save) };
  const monsters = save.monsters;
  const h: unknown[] = Array.isArray(monsters?.h) ? monsters.h : [];
  const hid: unknown[] = Array.isArray(monsters?.hid) ? monsters.hid : [];
  const hstage: unknown[] = Array.isArray(monsters?.hstage) ? monsters.hstage : [];
  const stored = new Map<number, { entry: unknown[]; stage: number }>();
  for (let i = 0; i < Math.min(h.length, hid.length); i++) {
    const id = Number(hid[i]);
    const entry = h[i];
    if (!Number.isFinite(id) || stored.has(id)) continue;
    stored.set(id, { entry: Array.isArray(entry) ? entry : [], stage: Number(hstage[i] ?? 0) });
  }

  const from = finite(monsters?.saved) ?? savedAtOf(save);
  const overdrive = overdriveAt(save.storedata, from);

  const hatcheries = serviceOrder(save).map(([id, building]): HatcheryView => {
    const beingBuilt = underConstruction(building);
    const level = beingBuilt
      ? Math.max(0, Math.floor(finite(building["prefab"]) ?? 0))
      : Math.max(1, Math.floor(finite(building.l) ?? 1) || 1);
    const health = healthOf(save, id, building);
    const damaged = health !== null && health < maxHp(HATCHERY_TYPE, Math.max(1, level)) * 0.5;
    const canTake = !beingBuilt && !damaged;
    const upgrading = (finite(building.cU) ?? 0) > 0;
    const works = canTake && !upgrading;

    const found = stored.get(id);
    const queue = readQueue(found?.entry[2], levels);
    const monster = monsterIdOf(found?.entry[0]);
    let stage: 0 | 1 | 2 = 0;
    let countdown = 0;
    let paidLevel = 0;
    if (found && monster) {
      const paid = whole(found.entry[3]);
      paidLevel = paid > 0 ? paid : levelIn(levels, monster);
      const left = Math.ceil(Number(found.entry[1]));
      const counted = Number.isFinite(left) && left > 0 ? left : 0;
      if (found.stage === 2 || (found.stage === 1 && counted === 0)) stage = 2;
      else {
        stage = 1;
        countdown = found.stage === 1 ? counted : secondsOf(monster, levelIn(levels, monster));
      }
    }

    const state: HatcheryState = beingBuilt
      ? "building"
      : damaged
        ? "damaged"
        : upgrading
          ? // Empty, the HCC hands it nothing until the upgrade ends; holding a
            // monster, finished or not, it keeps it until then (Flash houses a
            // finished one only once the upgrade is over, BUILDING13.as:313-332).
            // Not "stalled": housing may have room, it is the upgrade that waits.
            "upgrading"
          : !monster
            ? "idle"
            : stage === 2
              ? "stalled"
              : "producing";
    const endsAt = stage === 1 && works ? acceleratedEnd(from, countdown, overdrive) : null;

    return {
      id,
      level,
      monster,
      paidLevel,
      countdown,
      stage,
      queue,
      stackLimit: 1 + level,
      canTake,
      works,
      state,
      endsAt,
    };
  });

  const hcc = readHcc(save);

  const housed: Record<string, number> = {};
  for (const [key, raw] of Object.entries(monsters?.housed ?? {})) {
    const count = whole(raw);
    if (count === 0) continue;
    const id = LEGACY_IDS[key] ?? key;
    housed[id] = (housed[id] ?? 0) + count;
  }

  return {
    hatcheries,
    hcc,
    shared: readQueue(monsters?.hcc, levels),
    housed,
    levels,
    capacity: housingCapacity(save, now),
    goo: Math.floor(finite(save.resources?.r4) ?? 0),
    magma: save.type === "inferno" || save.type === "outpost" ? null : magmaPurse(save).held,
    pricePercent: save.type === "outpost" ? Math.max(0, currentAllianceBonuses().outpostHatchCost) : 0,
  };
};

/**
 * Each hatchery's number, as the Hatch tab and the yard both show it (#268):
 * by building id, so the oldest is 1 and a number never moves while the
 * hatcheries stand. Service order (`hid`) can change; this does not.
 */
export const hatcheryNumbers = (yard: Pick<HatchYard, "hatcheries">): ReadonlyMap<number, number> =>
  new Map(
    yard.hatcheries
      .map((one) => one.id)
      .sort((a, b) => a - b)
      .map((id, index) => [id, index + 1]),
  );

/** Monsters waiting in a queue. */
export const queuedCount = (queue: readonly QueueStack[]): number =>
  queue.reduce((total, stack) => total + stack[1], 0);

/**
 * The goo Clear all gives back for a queue: each stack at its paid level, as
 * taking every stack out one by one would (`hatchery/clear`), before the cap.
 * With `magma`, the Magma it gives back to the Inferno purse instead: the
 * main yard's Inferno stacks (`hccInferno.ts`), which the goo leaves out.
 */
export const queueRefund = (
  queue: readonly QueueStack[],
  yard: Pick<HatchYard, "magma"> = { magma: null },
  magma = false,
): number =>
  queue.reduce(
    (total, [id, count, level]) => (magmaPaid(yard, id) === magma ? total + count * priceOf(id, level) : total),
    0,
  );

/* ── Housing ───────────────────────────────────────────────────────────── */

/** Space the housed army takes. */
export const housedSpace = (yard: HatchYard): number =>
  Object.entries(yard.housed).reduce(
    (total, [id, count]) => total + spaceOf(id, levelIn(yard.levels, id)) * count,
    0,
  );

/**
 * Space everything already on its way takes: each hatchery's monster in
 * production (stalled ones too) and every queued monster, own queues and the
 * shared one.
 */
export const pendingSpace = (yard: HatchYard): number => {
  const of = (id: string) => spaceOf(id, levelIn(yard.levels, id));
  let total = 0;
  for (const hatchery of yard.hatcheries) {
    if (hatchery.monster) total += of(hatchery.monster);
    for (const stack of hatchery.queue) total += of(stack[0]) * stack[1];
  }
  for (const stack of yard.shared) total += of(stack[0]) * stack[1];
  return total;
};

/** Housing left once the army and everything on its way is in; never below 0. */
export const freeHousing = (yard: HatchYard): number =>
  Math.max(0, yard.capacity - housedSpace(yard) - pendingSpace(yard));

/** How many more of `monster` housing takes once everything on its way is in. */
export const housingFits = (yard: HatchYard, monster: string): number => {
  const space = spaceOf(monster, levelIn(yard.levels, monster));
  return space > 0 ? Math.floor(freeHousing(yard) / space) : MAX_ADD;
};

/* ── Add ───────────────────────────────────────────────────────────────── */

/** Where an add would put its monsters, and how far it would get. */
export interface AddPreview {
  readonly added: number;
  /** Why it would stop short: no stack room, not enough goo, or null. */
  readonly stoppedBy: null | "queue" | "goo";
  /** Goo it would charge. */
  readonly cost: number;
  /** How many go straight into production on idle hatcheries. */
  readonly started: number;
  /** Which idle hatchery takes which monster at once, in the order they start. */
  readonly starts: readonly { readonly hatchery: number; readonly monster: string }[];
  /** Monsters topping up stacks already in the queue: 1-based slot and how many. */
  readonly merged: readonly { readonly slot: number; readonly count: number }[];
  /** New stacks it opens, and the monsters in them. */
  readonly newStacks: number;
  readonly inNewStacks: number;
  /** How many go into each new stack, in queue order (the Hatch tab's dashed slots). */
  readonly fresh: readonly number[];
}

/** A deep copy of the parts an add changes, so a preview never touches the yard. */
const cloneForAdd = (yard: HatchYard) => ({
  hatcheries: yard.hatcheries.map((one) => ({
    ...one,
    queue: one.queue.map((stack): QueueStack => [...stack]),
  })),
  shared: yard.shared.map((stack): QueueStack => [...stack]),
});

/** Puts one monster into a queue by the building's rule; false when there is no room. */
export const pushStack = (
  queue: QueueStack[],
  id: string,
  level: number,
  limit: number,
  size: number = STACK_SIZE,
): boolean => {
  const same = (stack: QueueStack | undefined) =>
    stack !== undefined && stack[0] === id && stack[2] === level && stack[1] < size;
  const stack = queue.find(same);
  if (stack) {
    stack[1] += 1;
    return true;
  }
  if (queue.length >= limit) return false;
  queue.push([id, 1, level]);
  return true;
};

/** Takes the head of a queue into an idle hatchery: the monster it took, or null when the queue is empty. */
const startNext = (hatchery: { monster: string | null }, queue: QueueStack[]): string | null => {
  const head = queue[0];
  if (!head) return null;
  head[1] -= 1;
  if (head[1] <= 0) queue.shift();
  hatchery.monster = head[0];
  return head[0];
};

/**
 * What adding `count` of `monster` to `target` would do, by the server's
 * rules, with `goo` to spend (what the monster is paid from by default: the
 * yard's goo, or the Inferno purse's Magma). Null for a target the yard does
 * not have.
 */
export const previewAdd = (
  yard: HatchYard,
  target: HatchTarget,
  monster: string,
  count: number,
  goo: number = fundsFor(yard, monster),
): AddPreview | null => {
  const copy = cloneForAdd(yard);
  const hcc = target === "hcc";
  const hatchery = hcc ? null : copy.hatcheries.find((one) => one.id === target);
  if (!hcc && !hatchery) return null;
  const queue = hcc ? copy.shared : hatchery!.queue;
  const hccAt = hccLimits(yard.hcc?.level ?? 1);
  const limit = hcc ? hccAt.stacks : hatchery!.stackLimit;
  const size = hcc ? hccAt.size : STACK_SIZE;
  const before = new Map(queue.map((stack) => [stack, stack[1]]));
  const level = levelIn(yard.levels, monster);
  const price = yardPrice(yard, monster, level);
  const requested = Math.max(0, Math.min(MAX_ADD, Math.floor(count)));

  let added = 0;
  const starts: { hatchery: number; monster: string }[] = [];
  let stoppedBy: AddPreview["stoppedBy"] = null;
  while (added < requested) {
    if ((added + 1) * price > goo) {
      stoppedBy = "goo";
      break;
    }
    if (!pushStack(queue, monster, level, limit, size)) {
      stoppedBy = "queue";
      break;
    }
    added += 1;
    if (hcc) {
      if (!yard.hcc?.works) continue;
      for (const one of copy.hatcheries) {
        const took = one.monster === null && one.works ? startNext(one, copy.shared) : null;
        if (took) starts.push({ hatchery: one.id, monster: took });
      }
    } else {
      const took = hatchery!.monster === null ? startNext(hatchery!, queue) : null;
      if (took) starts.push({ hatchery: hatchery!.id, monster: took });
    }
  }

  const merged: { slot: number; count: number }[] = [];
  const fresh: number[] = [];
  let newStacks = 0;
  let inNewStacks = 0;
  queue.forEach((stack, index) => {
    const was = before.get(stack);
    if (was === undefined) {
      newStacks += 1;
      inNewStacks += stack[1];
      fresh.push(stack[1]);
    } else if (stack[1] > was) {
      merged.push({ slot: index + 1, count: stack[1] - was });
    }
  });

  return {
    added,
    stoppedBy,
    cost: added * price,
    started: starts.length,
    starts,
    merged,
    newStacks,
    inNewStacks,
    fresh,
  };
};

/** What a tap or a hold on one slot takes out (see {@link takeOut}). */
export interface TakePreview {
  /** The yard without them. */
  readonly yard: HatchYard;
  /** Monsters taken: `count`, or fewer when there are no more. */
  readonly taken: number;
  /** From which stacks, in order from the slot on; empty for the monster hatching now. */
  readonly stacks: readonly (readonly [id: string, count: number])[];
}

/**
 * The yard after `count` monsters are taken from `slot`, by the server's
 * rules (`hatchery/remove`). A waiting stack (slot ≥ 1) that runs out goes
 * and the next slides into its place, so a hold carries on into it, as the
 * original's did (`HATCHERYCCPOPUP.as:415-433`). Slot 0 is the monster
 * `target` hatches now: each one cancelled starts the next one waiting.
 */
export const takeOut = (yard: HatchYard, target: HatchTarget, slot: number, count: number): TakePreview => {
  const copy = cloneForAdd(yard);
  const after = { ...yard, ...copy };
  const hatchery = copy.hatcheries.find((one) => one.id === target);
  if (slot > 0) {
    const queue = target === "hcc" ? copy.shared : (hatchery?.queue ?? []);
    const stacks: [string, number][] = [];
    let left = count;
    for (let stack = queue[slot - 1]; stack && left > 0; stack = queue[slot - 1]) {
      const out = Math.min(left, stack[1]);
      stacks.push([stack[0], out]);
      stack[1] -= out;
      left -= out;
      if (stack[1] <= 0) queue.splice(slot - 1, 1);
    }
    return { yard: after, taken: count - left, stacks };
  }
  let taken = 0;
  while (hatchery?.monster && taken < count) {
    hatchery.monster = null;
    taken += 1;
    if (!startNext(hatchery, hatchery.queue) && yard.hcc?.works && hatchery.works) startNext(hatchery, copy.shared);
  }
  return { yard: after, taken, stacks: [] };
};

/** How many of `monster` the target's queue can still take, goo aside (idle hatcheries included). */
export const queueRoom = (yard: HatchYard, target: HatchTarget, monster: string): number =>
  previewAdd(yard, target, monster, MAX_ADD, Number.POSITIVE_INFINITY)?.added ?? 0;

/** The limits Fill weighs, and housing beside them. */
export interface FillLimits {
  readonly queue: number;
  readonly goo: number;
  /** How many more housing takes once everything on its way is in: shown, not a limit. */
  readonly housing: number;
  /** `min(queue, goo)`: what Max puts in the box, and the most the box takes. */
  readonly fill: number;
  /** Which limit Fill stopped at (the queue on a tie). */
  readonly limitedBy: "queue" | "goo";
}

/**
 * Fill for `monster` on `target`: `min(queue room, goo ÷ price)`. Housing is
 * not a limit (issue #169): the original let a queue outgrow housing, and a
 * monster that hatches with no room waits, finished, in its hatchery until
 * there is some (`client/scripts/HATCHERYPOPUP.as:441-442`,
 * `HATCHERYCCPOPUP.as:517-531`; the server's `production.ts` stage 2). What
 * housing takes is still worked out, for the warning under the box.
 */
export const fillLimits = (yard: HatchYard, target: HatchTarget, monster: string): FillLimits => {
  const level = levelIn(yard.levels, monster);
  const price = yardPrice(yard, monster, level);
  const queue = queueRoom(yard, target, monster);
  const goo = price > 0 ? Math.min(MAX_ADD, Math.floor(fundsFor(yard, monster) / price)) : MAX_ADD;
  const housing = Math.min(MAX_ADD, housingFits(yard, monster));
  const fill = Math.max(0, Math.min(queue, goo));
  return { queue, goo, housing, fill, limitedBy: fill === queue ? "queue" : "goo" };
};

/**
 * The line under the box when the count is more than housing takes, or null:
 * patch 7.6.1 (astra): short enough for the kept line under Add. None when
 * nothing fits at all: the housing bar above already says "Housing full", so
 * it is not said twice (owner, desk 18 Dec 2026, batch 1B "twice").
 */
export const housingWarning = (yard: HatchYard, monster: string, count: number): string | null => {
  const fits = housingFits(yard, monster);
  if (count <= fits || fits === 0) return null;
  return `${fits.toLocaleString("en-US")} fit in housing; ${(count - fits).toLocaleString("en-US")} wait for room`;
};

/* ── Finish now ────────────────────────────────────────────────────────── */

/** Why Finish now cannot be pressed, under the server's refusal keys. */
export type FinishBlock = "busy" | "damaged" | "nothingToFinish" | "housingFull";

export interface FinishPreview {
  readonly blocked: FinishBlock | null;
  /** Monsters it would house, by id. */
  readonly housed: Readonly<Record<string, number>>;
  /** Seconds of production it would skip. */
  readonly seconds: number;
  /** `timeCost(seconds, false) × 4` Shiny. */
  readonly price: number;
  /** False when housing would run out before everything is done. */
  readonly finishedAll: boolean;
}

/**
 * Seconds of 1x work left at `now` on a countdown of `seconds` at `from`, with
 * the overdrive running at `from` counted (`acceleratedEnd` run backwards).
 */
const workLeft = (
  seconds: number,
  from: number,
  now: number,
  overdrive: { power: number; until: number } | null,
): number => {
  const elapsed = Math.max(0, now - from);
  if (!overdrive || overdrive.until <= from) return Math.max(0, seconds - elapsed);
  const fast = Math.max(0, Math.min(now, overdrive.until) - from);
  return Math.max(0, seconds - fast * overdrive.power - Math.max(0, elapsed - fast));
};

/**
 * What Finish now on `target` would do and cost, by the server's walk
 * (`planHatcheryFinish`): a hatchery houses its monster in production first
 * (if that does not fit, nothing does), then its queue from the head, whole
 * stacks then as many of the next as fit; `hcc` does every working
 * hatchery's monster in production, then the shared queue. Free housing is
 * capacity less the army. Priced at today's academy levels; a monster already
 * waiting for housing costs nothing.
 */
export const previewFinish = (
  yard: HatchYard,
  target: HatchTarget,
  save: Pick<BaseLoadResponse, "monsters" | "storedata" | "savetime" | "currenttime">,
  now: number,
): FinishPreview => {
  const from = finite(save.monsters?.saved) ?? savedAtOf(save);
  const overdrive = overdriveAt(save.storedata, from);
  const room = { free: yard.capacity - housedSpace(yard) };
  const housed: Record<string, number> = {};
  let seconds = 0;
  const of = (id: string) => levelIn(yard.levels, id);
  const blocked = (reason: FinishBlock): FinishPreview => ({
    blocked: reason,
    housed: {},
    seconds: 0,
    price: 0,
    finishedAll: false,
  });

  const houseProducing = (hatchery: HatcheryView, fresh = false): boolean => {
    const id = hatchery.monster!;
    const space = spaceOf(id, of(id));
    if (room.free < space) return false;
    housed[id] = (housed[id] ?? 0) + 1;
    room.free -= space;
    if (fresh) seconds += secondsOf(id, of(id));
    else if (hatchery.stage !== 2) seconds += workLeft(hatchery.countdown, from, now, overdrive);
    return true;
  };

  /** Houses from the head of a queue; returns what is left in it. */
  const houseQueue = (queue: readonly QueueStack[]): number => {
    let left = queuedCount(queue);
    for (const [id, count] of queue) {
      const space = spaceOf(id, of(id));
      const fits = space > 0 ? Math.min(count, Math.floor(room.free / space)) : count;
      if (fits > 0) {
        housed[id] = (housed[id] ?? 0) + fits;
        room.free -= fits * space;
        seconds += fits * secondsOf(id, of(id));
        left -= fits;
      }
      if (fits < count) break;
    }
    return left;
  };

  let finishedAll: boolean;
  if (target === "hcc") {
    if (!yard.hcc) return blocked("nothingToFinish");
    if (!yard.hcc.works) return blocked("damaged");
    const working = yard.hatcheries.filter((one) => one.canTake);
    const producing = working.filter((one) => one.monster !== null);
    if (yard.shared.length === 0 && producing.length === 0) return blocked("nothingToFinish");
    let unhoused = 0;
    for (const hatchery of producing) if (!houseProducing(hatchery)) unhoused += 1;
    finishedAll = houseQueue(yard.shared) === 0 && unhoused === 0;
  } else {
    const hatchery = yard.hatcheries.find((one) => one.id === target);
    if (!hatchery) return blocked("nothingToFinish");
    if (hatchery.state === "building") return blocked("busy");
    if (hatchery.state === "damaged") return blocked("damaged");
    if (hatchery.monster !== null) {
      if (!houseProducing(hatchery)) return blocked("housingFull");
      finishedAll = houseQueue(hatchery.queue) === 0;
    } else {
      const [head, ...rest] = hatchery.queue;
      if (!head) return blocked("nothingToFinish");
      // A queue behind an idle hatchery starts first, from a full countdown.
      const queue: QueueStack[] = head[1] > 1 ? [[head[0], head[1] - 1, head[2]], ...rest] : rest;
      if (!houseProducing({ ...hatchery, monster: head[0], stage: 1 }, true)) {
        return blocked("housingFull");
      }
      finishedAll = houseQueue(queue) === 0;
    }
  }

  if (Object.keys(housed).length === 0) return blocked("housingFull");
  return {
    blocked: null,
    housed,
    seconds,
    price: timeCost(Math.trunc(seconds), false) * 4,
    finishedAll,
  };
};

/* ── How long a line takes ─────────────────────────────────────────────── */

/**
 * Seconds from `now` until everything on `target`'s line has hatched, housing
 * aside: a hatchery's monster in production, then its queue from the head.
 * With the HCC, each working hatchery takes the next monster of the shared
 * queue as it comes free, the first in service order on a tie (the order the
 * catch-up hands them out). An Overdrive running at `now` counts. Null when
 * the line is empty or nothing can work it (paused, damaged, being built).
 */
export const lineSeconds = (
  yard: HatchYard,
  target: HatchTarget,
  storedata: StoreData | null | undefined,
  now: number,
  hatchSeconds = secondsOf,
): number | null => {
  const overdrive = overdriveAt(storedata, now);
  const seconds = (id: string) => hatchSeconds(id, levelIn(yard.levels, id));
  /** When a working hatchery is next free: its monster's end, or now. */
  const freeAt = (hatchery: HatcheryView) => Math.max(now, hatchery.endsAt ?? now);

  let end: number;
  if (target === "hcc") {
    if (!yard.hcc?.works) return null;
    const free = yard.hatcheries.filter((one) => one.works).map(freeAt);
    if (free.length === 0) return null;
    for (const [id, count] of yard.shared) {
      for (let i = 0; i < count; i++) {
        const next = free.indexOf(Math.min(...free));
        free[next] = acceleratedEnd(free[next]!, seconds(id), overdrive);
      }
    }
    end = Math.max(...free);
  } else {
    const hatchery = yard.hatcheries.find((one) => one.id === target);
    if (!hatchery?.works) return null;
    end = freeAt(hatchery);
    for (const [id, count] of hatchery.queue) end = acceleratedEnd(end, seconds(id) * count, overdrive);
  }
  return end > now ? end - now : null;
};

/**
 * Seconds `count` of `monster` take to hatch one after another in one
 * hatchery, an Overdrive running at `now` counted: the batch's own time,
 * not counting what is ahead of it in the line.
 */
export const batchSeconds = (
  yard: HatchYard,
  monster: string,
  count: number,
  storedata: StoreData | null | undefined,
  now: number,
): number => {
  if (count <= 0) return 0;
  const work = secondsOf(monster, levelIn(yard.levels, monster)) * count;
  return acceleratedEnd(now, work, overdriveAt(storedata, now)) - now;
};

/* ── Overdrive ─────────────────────────────────────────────────────────── */

/** The Hatchery Overdrive running now: which, how strong, until when; or null. */
export const activeOverdrive = (
  storedata: StoreData | null | undefined,
  now: number,
): { readonly item: OverdriveItem; readonly power: number; readonly endsAt: number } | null => {
  for (const { item, power } of [...HATCHERY_OVERDRIVES, ...INFERNO_HATCHERY_OVERDRIVES]) {
    const endsAt = finite(storedata?.[item]?.e);
    if (endsAt !== null && endsAt > now) return { item, power, endsAt };
  }
  return null;
};

/* ── The monster grid ──────────────────────────────────────────────────── */

/** Whether a monster can be hatched, or why not. */
export type HatchMonsterState =
  | { readonly kind: "ready" }
  | { readonly kind: "unlocking" }
  | { readonly kind: "locked" };

export interface HatchMonster {
  readonly monster: MonsterEntry;
  readonly state: HatchMonsterState;
  /** An Inferno monster in the main yard's HCC: paid in Magma from the Inferno purse, at its Inferno Academy level. */
  readonly magma: boolean;
  /** At its academy level: goo, seconds, space. */
  readonly level: number;
  readonly price: number;
  readonly seconds: number;
  readonly space: number;
}

/**
 * Every listed monster of `realm` in list order (the Inferno roster in an
 * Incubator), each saying whether it can be hatched: unlocked
 * (`lockerdata[id].t == 2`, the add route's rule), unlocking, or locked.
 *
 * With `hcc` on the main yard, once the Descent is beaten, the Inferno
 * monsters unlocked in the Inferno Strongbox follow (`hccInferno.ts`), each
 * ready at its Inferno Academy level and priced in Magma: the HCC is the only
 * queue that takes them.
 */
export const hatchMonsters = (
  save: Pick<BaseLoadResponse, "lockerdata" | "academy"> & Partial<Pick<BaseLoadResponse, "type" | "infernohatch">>,
  realm: MonsterRealm = "surface",
  hcc = false,
): HatchMonster[] => {
  const rows = listedMonstersOf(realm).map((monster): HatchMonster => {
    const t = Number(save.lockerdata?.[monster.id]?.t);
    const state: HatchMonsterState =
      t === 2 ? { kind: "ready" } : t === 1 ? { kind: "unlocking" } : { kind: "locked" };
    const level = academyLevel(save.academy, monster.id);
    return {
      monster,
      state,
      magma: false,
      level,
      price: priceOf(monster.id, level),
      seconds: secondsOf(monster.id, level),
      space: spaceOf(monster.id, level),
    };
  });
  if (realm !== "surface" || !hcc) return rows;
  const levels = infernoHatchOf(save);
  return [
    ...rows,
    ...hccInfernoMonsters(save).map((monster): HatchMonster => {
      const level = levels[monster.id] ?? 1;
      return {
        monster,
        state: { kind: "ready" },
        magma: true,
        level,
        price: priceOf(monster.id, level),
        seconds: secondsOf(monster.id, level),
        space: spaceOf(monster.id, level),
      };
    }),
  ];
};
