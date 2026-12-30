import { hatchCost, hatchTime, housingSpace, maxTrainingLevel, monsterEntry } from "@/game/monsters/monsterCatalogue";
import {
  armyShares,
  compoundRoom,
  hallPreset,
  HALLS,
  MONSTER_IDS,
  MOST_COMPOUNDS,
  TOP_COMPOUND_LEVEL,
  type ArmyKind,
  type TestMonster,
} from "./players";

/**
 * What the Pit test page is set to: the floor, the player pretended to be and
 * the army. Plain values and pure steps from one to the next; the screen
 * (`SetupScreen.ts`) shows them and this browser remembers the last.
 */

export type Counts = Readonly<Record<string, number>>;

export interface Setup {
  readonly floor: number;
  readonly hall: number;
  /** Each Compound's level. */
  readonly compounds: readonly number[];
  /** The total room typed by hand, or null for what the Compounds hold. */
  readonly typedRoom: number | null;
  readonly monsters: Readonly<Record<string, TestMonster>>;
  readonly army: Counts;
  /** The one-press army it is, filled again when the player changes; null once picked by hand. */
  readonly kind: ArmyKind | null;
}

/** The most room the page takes, as the server's (`pitTest.ts`). */
const MOST_ROOM = 100_000;

export const roomOf = (setup: Pick<Setup, "compounds" | "typedRoom">): number =>
  setup.typedRoom ?? compoundRoom(setup.compounds);

export const levelsOf = (setup: Pick<Setup, "monsters">): Record<string, number> =>
  Object.fromEntries(MONSTER_IDS.map((id) => [id, setup.monsters[id]?.level ?? 1]));

const spaceOf = (setup: Pick<Setup, "monsters">, id: string): number => housingSpace(id, setup.monsters[id]?.level ?? 1) ?? 0;

export const roomUsed = (setup: Pick<Setup, "monsters" | "army">): number =>
  Object.entries(setup.army).reduce((sum, [id, n]) => sum + n * spaceOf(setup, id), 0);

/** Only what is sent: the counts above zero, in list order. */
export const armyOf = (setup: Pick<Setup, "army">): Record<string, number> =>
  Object.fromEntries(MONSTER_IDS.filter((id) => (setup.army[id] ?? 0) > 0).map((id) => [id, setup.army[id]!]));

/** A one-press army: each monster its share of the room, then what is left filled with whatever fits, the biggest share first. */
export const fillArmy = (setup: Setup, kind: ArmyKind): Setup => {
  const shares = armyShares(kind, (id) => setup.monsters[id]?.on === true);
  const sum = Object.values(shares).reduce((total, share) => total + share, 0);
  const room = roomOf(setup);
  const army: Record<string, number> = {};
  let left = room;
  for (const [id, share] of Object.entries(shares)) {
    army[id] = Math.floor((room * share) / sum / spaceOf(setup, id));
    left -= army[id]! * spaceOf(setup, id);
  }
  for (const [id] of Object.entries(shares).sort((one, other) => other[1] - one[1])) {
    const more = Math.floor(left / spaceOf(setup, id));
    army[id] = (army[id] ?? 0) + more;
    left -= more * spaceOf(setup, id);
  }
  return { ...setup, army, kind };
};

/** The army after the player changed: a one-press army is filled again, a hand-picked one only loses what is locked now. */
const settle = (setup: Setup): Setup =>
  setup.kind !== null
    ? fillArmy(setup, setup.kind)
    : { ...setup, army: Object.fromEntries(Object.entries(setup.army).filter(([id]) => setup.monsters[id]?.on)) };

export const pickHall = (setup: Setup, hall: number): Setup => {
  const preset = hallPreset(hall);
  return settle({ ...setup, hall, compounds: preset.compounds, typedRoom: null, monsters: preset.monsters });
};

export const freshSetup = (floor = 1, hall = 4): Setup =>
  pickHall({ floor, hall, compounds: [], typedRoom: null, monsters: {}, army: {}, kind: "usual" }, hall);

/** More or fewer Compounds; a new one is built to the first one's level. */
export const setCompoundCount = (setup: Setup, count: number): Setup => {
  const n = Math.max(1, Math.min(MOST_COMPOUNDS, count));
  const compounds = Array.from({ length: n }, (_, at) => setup.compounds[at] ?? setup.compounds[0] ?? 1);
  return settle({ ...setup, compounds, typedRoom: null });
};

export const setCompoundLevel = (setup: Setup, at: number, level: number): Setup =>
  settle({ ...setup, compounds: setup.compounds.map((was, i) => (i === at ? level : was)), typedRoom: null });

/** A typed room; null (an emptied box) goes back to what the Compounds hold. */
export const typeRoom = (setup: Setup, room: number | null): Setup =>
  settle({ ...setup, typedRoom: room === null ? null : Math.max(1, Math.min(MOST_ROOM, Math.floor(room))) });

export const setMonster = (setup: Setup, id: string, change: Partial<TestMonster>): Setup => {
  const was = setup.monsters[id] ?? { on: false, level: 1 };
  return settle({ ...setup, monsters: { ...setup.monsters, [id]: { ...was, ...change } } });
};

/** The most of `id` the army could hold beside the others. */
export const mostOf = (setup: Setup, id: string): number => {
  const others = roomUsed({ ...setup, army: { ...setup.army, [id]: 0 } });
  return Math.max(0, Math.floor((roomOf(setup) - others) / spaceOf(setup, id)));
};

/** So many of one monster, never more than fit. */
export const setCount = (setup: Setup, id: string, count: number): Setup => ({
  ...setup,
  kind: null,
  army: { ...setup.army, [id]: Math.max(0, Math.min(mostOf(setup, id), Math.floor(count) || 0)) },
});

export const fillRest = (setup: Setup, id: string): Setup => setCount(setup, id, mostOf(setup, id));

export const clearArmy = (setup: Setup): Setup => ({ ...setup, kind: null, army: {} });

/** Why this army cannot be sent, or null. */
export const refusalOf = (setup: Setup): string | null => {
  const over = roomUsed(setup) - roomOf(setup);
  if (over > 0) return `${over} room too much`;
  return Object.keys(armyOf(setup)).length === 0 ? "Pick some monsters" : null;
};

/** The Magma and the hatching time of these monsters, one after another. */
export const costOf = (counts: Counts, levels: Counts): { magma: number; seconds: number } =>
  Object.entries(counts).reduce(
    (sum, [id, n]) => ({
      magma: sum.magma + n * (hatchCost(id, levels[id] ?? 1) ?? 0),
      seconds: sum.seconds + n * (hatchTime(id, levels[id] ?? 1) ?? 0),
    }),
    { magma: 0, seconds: 0 },
  );

/* ── Remembered in this browser ─────────────────────────────────────── */

const KEY = "bymr.pitTest.setup";

export const saveSetup = (setup: Setup, store: Storage | null): void => {
  try {
    store?.setItem(KEY, JSON.stringify(setup));
  } catch {
    // Full or blocked storage: the page only forgets.
  }
};

const whole = (value: unknown, least: number, most: number, fallback: number): number =>
  typeof value === "number" && Number.isInteger(value) && value >= least && value <= most ? value : fallback;

/** The last setup, each part checked; anything odd falls back to the hall's own. */
export const loadSetup = (store: Storage | null): Setup => {
  let raw: Partial<Setup> | null = null;
  try {
    raw = JSON.parse(store?.getItem(KEY) ?? "null") as Partial<Setup> | null;
  } catch {
    raw = null;
  }
  if (!raw || typeof raw !== "object") return freshSetup();
  const base = freshSetup(whole(raw.floor, 1, 9999, 1), whole(raw.hall, HALLS[0], HALLS[HALLS.length - 1]!, 4));
  const compounds = Array.isArray(raw.compounds)
    ? raw.compounds.slice(0, MOST_COMPOUNDS).map((level) => whole(level, 1, TOP_COMPOUND_LEVEL, 1))
    : [];
  const setup: Setup = {
    ...base,
    compounds: compounds.length > 0 ? compounds : base.compounds,
    typedRoom: raw.typedRoom ? whole(raw.typedRoom, 1, MOST_ROOM, 0) || null : null,
    monsters: Object.fromEntries(
      MONSTER_IDS.map((id) => {
        const was = raw.monsters?.[id];
        const own = base.monsters[id]!;
        return [
          id,
          was ? { on: was.on === true, level: whole(was.level, 1, maxTrainingLevel(id), own.level) } : own,
        ];
      }),
    ),
    army: Object.fromEntries(MONSTER_IDS.map((id) => [id, whole(raw.army?.[id], 0, MOST_ROOM, 0)])),
    kind: raw.kind === "usual" || raw.kind === "noBalthazar" || raw.kind === "strongest" ? raw.kind : null,
  };
  return settle(setup);
};

/* ── Words ──────────────────────────────────────────────────────────── */

export const monsterName = (id: string): string => monsterEntry(id)?.name ?? id;

/** "Under Hall 4, 2 Compounds (level 4, 4), room 1,280". */
export const playerWords = (setup: Pick<Setup, "hall" | "compounds" | "typedRoom">): string => {
  const n = setup.compounds.length;
  const room = roomOf(setup).toLocaleString("en-US");
  const typed = setup.typedRoom !== null ? " (typed)" : "";
  return `Under Hall ${setup.hall}, ${n} Compound${n === 1 ? "" : "s"} (level ${setup.compounds.join(", ")}), room ${room}${typed}`;
};

/** "20 Spurtz (level 2), 4 Valgos (level 2)". */
export const armyWords = (counts: Counts, levels: Counts): string =>
  Object.entries(counts)
    .filter(([, n]) => n > 0)
    .map(([id, n]) => `${n} ${monsterName(id)} (level ${levels[id] ?? 1})`)
    .join(", ") || "nobody";

export const timeWords = (seconds: number): string => {
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return `${Math.round(seconds)}s`;
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
};
