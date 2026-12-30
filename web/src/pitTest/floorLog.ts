import { armyWords, costOf, playerWords, timeWords, type Counts, type Setup } from "./setup";

/**
 * What each floor of the Pit test page went through this session: runs of
 * attacks, each run on one copy of the floor. The damage and the dead
 * defenders of a run stay for its next attack, as in the pit; a clear or
 * "Reset floor" closes it. Kept in the tab (session storage), so a reload
 * loses nothing; never on the server.
 */

/** A floor between attacks, as the server's landing hands it over (`pitTest.ts`, `DescentYardState`). */
export interface KeptFloor {
  readonly health: Counts;
  readonly looted: Readonly<Record<"r1" | "r2" | "r3" | "r4", number>>;
  readonly monsters?: Counts;
}

export interface TestAttack {
  readonly player: string;
  readonly levels: Counts;
  /** What was sent: a pit attack spends all of it. */
  readonly sent: Counts;
  readonly died: Counts;
  /** Damage of the whole floor before and after it, percent. */
  readonly before: number;
  readonly after: number;
  /** Battle time, seconds. */
  readonly seconds: number;
}

export interface FloorRun {
  readonly floor: number;
  readonly attacks: readonly TestAttack[];
  readonly kept: KeptFloor | null;
  readonly cleared: boolean;
  /** Reset before it was cleared. */
  readonly reset: boolean;
}

export type FloorLog = readonly FloorRun[];

/** The run that is going on, on a floor, or undefined on a fresh one. */
export const openRun = (log: FloorLog, floor: number): FloorRun | undefined =>
  log.find((run) => run.floor === floor && !run.cleared && !run.reset);

export const damageOf = (run: FloorRun | undefined): number => run?.attacks[run.attacks.length - 1]?.after ?? 0;

export interface LandedAttack {
  readonly setup: Setup;
  readonly levels: Counts;
  readonly sent: Counts;
  readonly died: Counts;
  readonly damage: number;
  readonly won: boolean;
  readonly kept: KeptFloor | null;
  readonly seconds: number;
}

/** The log after an attack landed; its run is the open one, or a new one. */
export const landAttack = (log: FloorLog, landed: LandedAttack): { log: FloorLog; run: FloorRun } => {
  const { floor } = landed.setup;
  const was = openRun(log, floor);
  const attack: TestAttack = {
    player: playerWords(landed.setup),
    levels: landed.levels,
    sent: landed.sent,
    died: landed.died,
    before: damageOf(was),
    after: landed.damage,
    seconds: landed.seconds,
  };
  const run: FloorRun = {
    floor,
    attacks: [...(was?.attacks ?? []), attack],
    kept: landed.kept,
    cleared: landed.won,
    reset: false,
  };
  return { log: was ? log.map((one) => (one === was ? run : one)) : [...log, run], run };
};

/** A fresh copy of the floor from now on; what was fought stays in the log. */
export const resetFloor = (log: FloorLog, floor: number): FloorLog =>
  log.map((run) => (run === openRun(log, floor) ? { ...run, kept: null, reset: true } : run));

/** How a run stands: "cleared in 2 attacks", "62% after 1 attack". */
export const runWords = (run: FloorRun): string => {
  const n = `${run.attacks.length} attack${run.attacks.length === 1 ? "" : "s"}`;
  if (run.cleared) return `cleared in ${n}`;
  return `${damageOf(run)}% after ${n}${run.reset ? ", then reset" : ""}`;
};

const total = (counts: Counts): number => Object.values(counts).reduce((sum, n) => sum + n, 0);

/** The words under a result, and in the copied text: what one attack cost. */
export const lossWords = (attack: Pick<TestAttack, "sent" | "died" | "levels">): string => {
  const { magma, seconds } = costOf(attack.sent, attack.levels);
  return `${total(attack.sent)} monsters lost (${total(attack.died)} died), ${magma.toLocaleString("en-US")} Magma, ${timeWords(seconds)} hatching`;
};

/** The whole session as plain text, for the owner to paste. */
export const logText = (log: FloorLog): string => {
  if (log.length === 0) return "Pit test: no attacks yet.";
  const lines = ["Pit test results"];
  for (const run of [...log].sort((one, other) => one.floor - other.floor)) {
    lines.push("", `Floor ${run.floor}: ${runWords(run)}`);
    let player = "";
    run.attacks.forEach((attack, at) => {
      if (attack.player !== player) lines.push(`  ${attack.player}`);
      player = attack.player;
      lines.push(
        `  Attack ${at + 1}: ${attack.after}% (+${Math.max(0, attack.after - attack.before)}%) in ${timeWords(attack.seconds)}. ${armyWords(attack.sent, attack.levels)}`,
        `    ${lossWords(attack)}`,
      );
    });
  }
  return lines.join("\n");
};

const KEY = "bymr.pitTest.log";

export const saveLog = (log: FloorLog, store: Storage | null): void => {
  try {
    store?.setItem(KEY, JSON.stringify(log));
  } catch {
    // Full or blocked storage: a reload only forgets.
  }
};

export const loadLog = (store: Storage | null): FloorLog => {
  try {
    const raw: unknown = JSON.parse(store?.getItem(KEY) ?? "[]");
    return Array.isArray(raw) ? (raw as FloorLog) : [];
  } catch {
    return [];
  }
};
