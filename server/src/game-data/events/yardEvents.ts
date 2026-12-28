import { BLACK_SPURTZ_TYPE, GOLD_SPURTZ_TYPE, SPURTZ_TYPE } from "../../config/SpurtzConfig.js";
import { mainYardCount, type YardEventKey } from "../tribes/events/index.js";

/**
 * The Brukkarg tribe's attack events (beta 10, bruk-port; owner, 27 Nov 2026):
 * the dashboard starts one at a time, and each run puts its card on the
 * Events page, from which the player attacks the event's yards in order
 * (`game-data/tribes/events/`, `services/events/yards/`).
 *
 * ═══════════════════════════════════════════════════════════════════════
 * THE NUMBERS: the one place to change them.
 *
 * Creature Carnage (Flash `Battletoads.as`): Town Hall 2 to 4 only, as Flash.
 * Prize (owner): Glimmers for each yard beaten, {@link CARNAGE_GLIMMERS}, and
 * a NEW Creature Carnage trophy decoration for beating all ten. The Glimmer
 * amounts are PLACEHOLDERS waiting for the owner's approval: 220 for all
 * ten (a wave event's 32 waves pay 310, a 14-day big event 400). The trophy
 * is paid once its art is wired ({@link CARNAGE_TROPHY_TYPE}).
 *
 * Brukkarg War (Flash `BrukkargWarEvent.as`): yard k opens once 5k waves are
 * beaten ({@link BRUKWAR_WAVES_PER_YARD}). Prizes (owner, 30 Nov 2026): yards
 * 1-4 pay Glimmers as Creature Carnage's yards do, {@link BRUKWAR_GLIMMERS}
 * (owner's pick b2, desk event-reward-numbers, 30 Nov 2026), and beating the 5th CLEARS the run:
 * the player picks a Spurtz Cannon, a cannon's next tier or a champion crystal
 * (`services/events/eventClears.ts`). Flash's Spurtz Cannon prizes for 3, 4
 * and 5 yards are gone; the cannon's tiers are `config/SpurtzConfig.ts`.
 * Its three bonus yards after the 5th (owner, 24 Dec 2026) pay
 * {@link BRUKWAR_BONUS_GLIMMERS}; the clear stays at 5 yards.
 * ═══════════════════════════════════════════════════════════════════════
 */

/** Glimmers per Creature Carnage yard beaten, yard 1 first (PLACEHOLDER, owner to approve). */
export const CARNAGE_GLIMMERS: readonly number[] = [10, 10, 15, 15, 20, 20, 25, 25, 30, 50];

/**
 * The Creature Carnage trophy's decoration type, paid for beating all ten
 * yards. null until its art (both looks) is picked by the owner and wired;
 * Creature Carnage should not run live before then (no trophy is paid).
 * 240 is kept for it (the revamp decorations end at 232).
 */
export const CARNAGE_TROPHY_TYPE: number | null = null;
export const CARNAGE_TROPHY_RESERVED_TYPE = 240;

/** Glimmers per Brukkarg War yard beaten, yards 1-4 (owner's pick b2, 30 Nov 2026); the 5th clears the run. */
export const BRUKWAR_GLIMMERS: readonly number[] = [15, 20, 25, 30];

/** Glimmers for Brukkarg War's bonus yards 1, 2 and 3 (owner, 24 Dec 2026). */
export const BRUKWAR_BONUS_GLIMMERS: readonly number[] = [40, 60, 80];

/**
 * Brukkarg War's score (Flash `BrukkargWarEvent.as`; owner, 12 Dec 2026): 1
 * point per wave beaten, 1,000 per yard wrecked, 5,025 at most, and 8,025 with
 * the three bonus yards. On the Events
 * card and the run's leaderboard (`services/events/yards/brukwarScore.ts`).
 */
export const BRUKWAR_POINTS = { wave: 1, yard: 1_000 } as const;

/** Brukkarg War: waves to beat before each yard opens (Flash `readyToAttackNextYard`). */
export const BRUKWAR_WAVES_PER_YARD = 5;

/** Brukkarg War's waves in all: the bonus yards need none, so they add none. */
export const BRUKWAR_TOTAL_WAVES = BRUKWAR_WAVES_PER_YARD * mainYardCount("brukwar");

/** A prize for beating a number of an event's yards. */
export interface YardPrize {
  /** Paid once this many of the event's yards are beaten. */
  readonly yards: number;
  readonly glimmers?: number;
  /** A decoration put in the yard's storage. */
  readonly decoration?: number;
  /**
   * Beating this many yards clears the run: one prize the player picks, the
   * Spurtz Cannon's next tier or a champion crystal (`eventClears.ts`).
   */
  readonly clear?: true;
}

export interface YardEventDefinition {
  readonly key: YardEventKey;
  readonly title: string;
  readonly text: string;
  /** How long a run lasts, when the dashboard starts one. */
  readonly days: number;
  /** The Town Hall levels that may attack (inclusive); absent: any. */
  readonly townHall?: { readonly min: number; readonly max: number };
  /** Waves to beat before each yard opens; absent: no waves. */
  readonly wavesPerYard?: number;
  /**
   * The Town Hall down beats a yard, whatever else stands (Creature Carnage,
   * as Flash). Absent: only 90% damage does (Brukkarg War; owner, 23 Dec 2026).
   */
  readonly townHallWins?: true;
  /** The prizes, by yards beaten. */
  readonly prizes: readonly YardPrize[];
  readonly banner: { readonly modern: string; readonly classic: string };
}

/**
 * Creature Carnage's prizes: `glimmers` per yard beaten, yard 1 first (the
 * stored schedule's numbers for a run, `services/events/eventSchedule/`; the
 * code's when not given), the trophy for the last.
 */
export const carnagePrizes = (glimmers: readonly number[] = CARNAGE_GLIMMERS): YardPrize[] =>
  glimmers.map((amount, index) => ({
    yards: index + 1,
    glimmers: amount,
    ...(index === glimmers.length - 1 && CARNAGE_TROPHY_TYPE !== null ? { decoration: CARNAGE_TROPHY_TYPE } : {}),
  }));

/** Brukkarg War's prizes: `glimmers` for yards 1-4, the 5th clears the run, `bonus` for the bonus yards after it. */
export const brukwarPrizes = (
  glimmers: readonly number[] = BRUKWAR_GLIMMERS,
  bonus: readonly number[] = BRUKWAR_BONUS_GLIMMERS
): YardPrize[] => [
  ...glimmers.map((amount, index) => ({ yards: index + 1, glimmers: amount })),
  { yards: glimmers.length + 1, clear: true },
  ...bonus.map((amount, index) => ({ yards: glimmers.length + 2 + index, glimmers: amount })),
];

export const YARD_EVENTS: readonly YardEventDefinition[] = [
  {
    key: "carnage",
    title: "Creature Carnage",
    text: "The Brukkarg tribe has built 10 yards. Wreck them one by one to win Glimmers and the Carnage trophy.",
    days: 7,
    townHall: { min: 2, max: 4 },
    townHallWins: true,
    prizes: carnagePrizes(),
    banner: { modern: "/events/carnage-banner.jpg", classic: "/events/carnage-banner-classic.jpg" },
  },
  {
    key: "brukwar",
    title: "Brukkarg War",
    text: "Hold off the Brukkarg waves; from wave 11 his catapult joins in. Then deal 90% damage to each of his yards. Beat all 5: a Spurtz Cannon, a better cannon (Gold, then Black) or a crystal.",
    days: 5,
    wavesPerYard: BRUKWAR_WAVES_PER_YARD,
    prizes: brukwarPrizes(),
    banner: { modern: "/events/brukkarg-war-banner.jpg", classic: "/events/brukwar-banner-classic.jpg" },
  },
];

export const yardEventByKey = (key: string): YardEventDefinition | null =>
  YARD_EVENTS.find((event) => event.key === key) ?? null;

/** The building types the clear's cannon prize concerns, for the tests. */
export const SPURTZ_PRIZE_TYPES = [SPURTZ_TYPE, GOLD_SPURTZ_TYPE, BLACK_SPURTZ_TYPE] as const;
