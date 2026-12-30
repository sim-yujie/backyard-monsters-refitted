import { INFERNO_LISTED_MONSTERS } from "@/game/monsters/monsterCatalogue";

/**
 * The made-up players of the Pit test page (local test game only, owner
 * 30 Dec 2026). Change the numbers here: nothing else on the page holds any.
 */

/**
 * THE COMPOUND RULE. The owner has not picked it yet, so it lives in this one
 * table: what a Compound holds at level 1 to 6 (the biggest one, and every
 * extra one), and how many a player has at Under Hall 1 to 10.
 */
export const COMPOUND_RULE = {
  biggest: [200, 300, 520, 780, 1140, 1820],
  extra: [200, 300, 400, 500, 650, 900],
  countByHall: [1, 1, 1, 2, 2, 2, 3, 3, 4, 4],
} as const;

export const MOST_COMPOUNDS = 4;
export const TOP_COMPOUND_LEVEL = COMPOUND_RULE.biggest.length;
export const HALLS = [3, 4, 5, 6, 7, 8, 9, 10] as const;
export const MONSTER_IDS: readonly string[] = INFERNO_LISTED_MONSTERS.map((one) => one.id);

/**
 * The usual monster levels by Under Hall; a monster that is not named is not
 * unlocked yet. Gobbard (IC9) is off everywhere: switch him on by hand.
 */
const LEVELS_BY_HALL: Readonly<Record<number, Readonly<Record<string, number>>>> = {
  3: { IC1: 1, IC2: 1, IC3: 1, IC4: 1 },
  4: { IC1: 2, IC2: 2, IC3: 2, IC4: 2, IC5: 2 },
  5: { IC1: 3, IC2: 3, IC3: 2, IC4: 2, IC5: 2, IC6: 2, IC7: 2 },
  6: { IC1: 5, IC2: 5, IC3: 3, IC4: 3, IC5: 4, IC6: 3, IC7: 3, IC8: 3 },
  7: { IC1: 5, IC2: 5, IC3: 5, IC4: 5, IC5: 5, IC6: 5, IC7: 5, IC8: 4 },
  8: { IC1: 6, IC2: 6, IC3: 5, IC4: 5, IC5: 5, IC6: 5, IC7: 5, IC8: 5 },
  9: { IC1: 6, IC2: 6, IC3: 6, IC4: 6, IC5: 6, IC6: 6, IC7: 6, IC8: 6 },
  10: { IC1: 6, IC2: 6, IC3: 6, IC4: 6, IC5: 6, IC6: 6, IC7: 6, IC8: 6 },
};

/** What these Compounds hold together: the biggest one in full, the rest at the extra ones' room. */
export const compoundRoom = (levels: readonly number[]): number =>
  [...levels]
    .sort((one, other) => other - one)
    .reduce((sum, level, at) => sum + ((at === 0 ? COMPOUND_RULE.biggest : COMPOUND_RULE.extra)[level - 1] ?? 0), 0);

export interface TestMonster {
  readonly on: boolean;
  readonly level: number;
}

export interface HallPreset {
  readonly compounds: readonly number[];
  readonly monsters: Readonly<Record<string, TestMonster>>;
}

/** The usual player at an Under Hall: every Compound at the best level the hall allows. */
export const hallPreset = (hall: number): HallPreset => {
  const levels = LEVELS_BY_HALL[hall] ?? {};
  return {
    compounds: Array.from({ length: COMPOUND_RULE.countByHall[hall - 1] ?? 1 }, () => Math.min(hall, TOP_COMPOUND_LEVEL)),
    monsters: Object.fromEntries(MONSTER_IDS.map((id) => [id, { on: levels[id] !== undefined, level: levels[id] ?? 1 }])),
  };
};

/** The one-press armies: what they are called, and each monster's share of the room, tried in order. */
export type ArmyKind = "usual" | "noBalthazar" | "strongest";
type Shares = Readonly<Record<string, number>>;

const USUAL: Shares = { IC1: 0.4, IC2: 0.35, IC5: 0.25 };
/** The best armies of the test battles, the best first; the first whose monsters are all unlocked is used. */
const STRONGEST: readonly Shares[] = [{ IC7: 0.6, IC4: 0.4 }, { IC5: 1 }, { IC4: 0.6, IC3: 0.4 }, { IC1: 0.6, IC2: 0.4 }, { IC1: 1 }];

export const ARMY_KINDS: readonly { readonly kind: ArmyKind; readonly label: string; readonly title: string }[] = [
  { kind: "usual", label: "Usual", title: "Mostly Spurtz and Zagnoid, a quarter Balthazar once unlocked" },
  { kind: "noBalthazar", label: "No Balthazar", title: "The usual army without Balthazars" },
  { kind: "strongest", label: "Strongest", title: "The best army of the test battles: Sabnox and Valgos, else Balthazars" },
];

/** The shares of a one-press army for the monsters unlocked now. */
export const armyShares = (kind: ArmyKind, unlocked: (id: string) => boolean): Shares => {
  if (kind === "strongest") return STRONGEST.find((shares) => Object.keys(shares).every(unlocked)) ?? {};
  return Object.fromEntries(
    Object.entries(USUAL).filter(([id]) => unlocked(id) && !(kind === "noBalthazar" && id === "IC5")),
  );
};
