export const DAY = 86_400;
export const HOUR = 3_600;
export const REGISTRATION_DAYS = 7;
export const EVENT_DAYS = 14;
export const FINALE_HOURS = 72;
export const RESULTS_DAYS = 7;
export const DAILY_ATTACKS = 100;
export const DAILY_CHAMPION_SWITCHES = 1;
/** An opened attack closes after this long unless monsters or a champion have landed. */
export const EMPTY_ATTACK_SECONDS = 30;
/** Time for the last order to arrive before the server closes an empty attack. */
export const EMPTY_ATTACK_GRACE_SECONDS = 5;
/** After an empty attack, how long before the same player can be attacked again. */
export const EMPTY_ATTACK_WAIT_SECONDS = 300;

export type DominionPhaseName = "registration" | "expansion" | "battle" | "finale" | "results";

export interface DominionPhase {
  readonly phase: DominionPhaseName;
  readonly nextAt: number;
}

export const dominionEndsAt = (startsAt: number): number => startsAt + EVENT_DAYS * DAY;

/** All times are Unix seconds. Each phase includes its start and excludes its end. */
export const dominionPhase = (startsAt: number, now: number): DominionPhase | null => {
  const endsAt = dominionEndsAt(startsAt);
  const pvpAt = startsAt + DAY;
  const finaleAt = endsAt - FINALE_HOURS * HOUR;
  const resultsUntil = endsAt + RESULTS_DAYS * DAY;

  if (!Number.isSafeInteger(startsAt) || !Number.isSafeInteger(now) || !Number.isSafeInteger(resultsUntil)) return null;
  if (now < startsAt - REGISTRATION_DAYS * DAY || now >= resultsUntil) return null;
  if (now < startsAt) return { phase: "registration", nextAt: startsAt };
  if (now < pvpAt) return { phase: "expansion", nextAt: pvpAt };
  if (now < finaleAt) return { phase: "battle", nextAt: finaleAt };
  if (now < endsAt) return { phase: "finale", nextAt: endsAt };
  return { phase: "results", nextAt: resultsUntil };
};

export interface DominionDailyUsage {
  /** Event day, numbered from one. Read and written under the participant's lock. */
  readonly day: number;
  readonly attacks: number;
  readonly championSwitches: number;
}

export interface DominionDailyBudget extends DominionDailyUsage {
  readonly resetsAt: number;
  readonly attacksLeft: number;
  readonly championSwitchesLeft: number;
}

/** Daily budgets roll over at the start of each event day with no carryover. */
export const dominionDailyBudget = (
  startsAt: number,
  now: number,
  previous?: DominionDailyUsage,
): DominionDailyBudget | null => {
  const current = dominionPhase(startsAt, now);
  if (!current || current.phase === "registration" || current.phase === "results") return null;
  if (!Number.isSafeInteger(startsAt) || !Number.isSafeInteger(now)) return null;
  const day = Math.floor((now - startsAt) / DAY) + 1;
  const attacks = previous?.day === day ? previous.attacks : 0;
  const championSwitches = previous?.day === day ? previous.championSwitches : 0;
  return {
    day,
    resetsAt: startsAt + day * DAY,
    attacks,
    championSwitches,
    attacksLeft: Math.max(0, DAILY_ATTACKS - attacks),
    championSwitchesLeft: Math.max(0, DAILY_CHAMPION_SWITCHES - championSwitches),
  };
};

export type DominionAction = "attack-tribe" | "attack-player" | "switch-champion";
type DominionRefusal = "event-closed" | "pvp-closed" | "attack-limit" | "champion-switch-limit";

export type DominionActionDecision =
  | { readonly ok: true; readonly usage: DominionDailyUsage }
  | { readonly ok: false; readonly reason: DominionRefusal };

/**
 * Manual and repeat attacks must use this same rule after the target and attack are validated.
 * Persist usage in the same transaction as the new attack or champion switch.
 * Selecting the starting champion during registration does not call this rule.
 */
export const spendDominionAction = (
  startsAt: number,
  now: number,
  action: DominionAction,
  previous?: DominionDailyUsage,
): DominionActionDecision => {
  const budget = dominionDailyBudget(startsAt, now, previous);
  if (!budget) return { ok: false, reason: "event-closed" };

  const { day, attacks, championSwitches } = budget;
  if (action === "switch-champion") {
    if (!budget.championSwitchesLeft) return { ok: false, reason: "champion-switch-limit" };
    return { ok: true, usage: { day, attacks, championSwitches: championSwitches + 1 } };
  }
  if (action === "attack-player" && day === 1) return { ok: false, reason: "pvp-closed" };
  if (!budget.attacksLeft) return { ok: false, reason: "attack-limit" };
  return { ok: true, usage: { day, attacks: attacks + 1, championSwitches } };
};
