import { BRUKWAR_WAVE_GLIMMERS, WAVE_GLIMMERS } from "../../services/events/waves/waveRewards.js";
import { BIG_EVENT_COINS } from "./eventRewards.js";
import { KRALLEN_HUNT_CLAIM_DAYS, KRALLEN_HUNT_GOALS, THANKSGIVING_2026_COINS } from "./events.js";
import { MONSTER_MADNESS_CLAIM_DAYS, MONSTER_MADNESS_DAYS, MONSTER_MADNESS_GOAL } from "./monsterMadness.js";
import { FROST_AFTER_CHAIN_PERCENT, FROST_CHAIN_GAP_HOURS, FROST_CHAMPION_LEVEL } from "./frostRaids.js";
import {
  WASTELAND_HELPER_MIN_DAMAGE,
  WASTELAND_HELPER_SHINY,
  WASTELAND_HELPS_PER_DAY,
  WASTELAND_LOOT_EACH,
  WASTELAND_LOOT_GOO,
  WASTELAND_RING_DAYS,
  WASTELAND_RING_NAMES,
} from "./wastelandNumbers.js";
import { WEEKEND_CHECKIN_COINS } from "./weekendEvents.js";
import { BRUKWAR_BONUS_GLIMMERS, BRUKWAR_GLIMMERS, CARNAGE_GLIMMERS, YARD_EVENTS } from "./yardEvents.js";

/**
 * ═══════════════════════════════════════════════════════════════════════
 * THE EVENT CATALOGUE: every event the game has built, as the owner's
 * Events page schedules it (events-sched, 30 Nov 2026).
 *
 * The owner (30 Nov 2026): "i cannot emphasise enough that i should be able
 * to easily administer built events without needing to touch code or call
 * AI for assistance. It has to be intuitive even for a non tech user."
 *
 * So the DATES and the MAIN NUMBERS of every event live in one stored
 * schedule (`services/events/eventSchedule/`, table `bym.event_schedule`),
 * changed from the dashboard. This file says, per event, what the dashboard
 * may change (`numbers`, each with its limits), what it may not (`facts`:
 * wave contents, prize lists), how long a run may be, and the values a new
 * run starts with (`defaults`).
 *
 * The constants the defaults come from (`WAVE_GLIMMERS`,
 * `KRALLEN_HUNT_GOALS` and so on) are ONLY the pre-fill for a new run and the
 * fallback when the stored schedule cannot be read: changing one in code
 * does not change a run already in the schedule. A running run is fully
 * locked (owner: "i dont wish to edit numbers when event runs. Once event
 * runs, anything to be changed has to be done via code"): to change one,
 * edit its frozen copy in `bym.event_schedule` by hand.
 * ═══════════════════════════════════════════════════════════════════════
 */

export const EVENT_KEYS = [
  "wmi1",
  "wmi2",
  "carnage",
  "brukwar",
  "madness",
  "weekend",
  "krallen",
  "halloween",
  "thanksgiving",
  "christmas",
  "frostmaw",
] as const;

export type EventKey = (typeof EVENT_KEYS)[number];

export const isEventKey = (raw: unknown): raw is EventKey => typeof raw === "string" && (EVENT_KEYS as readonly string[]).includes(raw);

/** What sort of event, for the page's colours and the one-wave rule. */
export type EventKind = "wave" | "madness" | "weekend" | "krallen" | "calendar" | "frost";

export type RepeatKind = "once" | "weekly" | "monthly" | "yearly";
export const REPEAT_KINDS: readonly RepeatKind[] = ["once", "weekly", "monthly", "yearly"];
export const isRepeatKind = (raw: unknown): raw is RepeatKind => typeof raw === "string" && (REPEAT_KINDS as readonly string[]).includes(raw);

/** A run's main numbers: each a whole number, or a row of them. */
export type EventNumbers = Readonly<Record<string, number | readonly number[]>>;

/** One number the dashboard may change. Values are raw: Glimmers, %, points, loot. */
export interface NumberField {
  readonly key: string;
  readonly label: string;
  readonly unit: string;
  /** Show the value divided by this (60000000 with scale 1000000 reads "60 million loot"). */
  readonly scale: number;
  /** A row of values, one per part ("Yard 1" …); absent: one value. */
  readonly parts?: readonly string[];
  readonly min: number;
  readonly max: number;
  /** A placeholder the owner has not approved yet. */
  readonly notFinal?: true;
  /** One plain line under the field: why the pre-fill is what it is. */
  readonly hint?: string;
}

export interface EventFact {
  readonly label: string;
  readonly text: string;
}

export interface CatalogueEntry {
  readonly event: EventKey;
  readonly name: string;
  readonly kind: EventKind;
  readonly kindLabel: string;
  readonly blurb: string;
  readonly usualHours: number;
  readonly minHours: number;
  readonly maxHours: number;
  readonly defaultRepeat: RepeatKind;
  readonly numbers: readonly NumberField[];
  readonly defaults: EventNumbers;
  readonly facts: readonly EventFact[];
}

const DAY_HOURS = 24;
/** The shortest run of a wave event or Monster Madness: 3 days (events-sched, see the API contract). */
export const SHORTEST_WAVE_HOURS = 3 * DAY_HOURS;
/** A holiday calendar runs at least 14 days (owner, 30 Nov 2026); longer runs give catch-up days. */
export const SHORTEST_HOLIDAY_HOURS = 14 * DAY_HOURS;

const GLIMMERS = { unit: "Glimmers", scale: 1, min: 0, max: 1000 } as const;
const parts = (label: string, count: number): string[] => Array.from({ length: count }, (_, index) => `${label} ${index + 1}`);

const waveFields: readonly NumberField[] = [
  { key: "waveGlimmers", label: "Glimmers for each wave beaten", ...GLIMMERS, notFinal: true },
  { key: "totemWaveGlimmers", label: "Glimmers for a totem wave (1, 10, 20, 30)", ...GLIMMERS, notFinal: true },
  { key: "bonusGlimmers", label: "Glimmers for the 2 bonus waves", ...GLIMMERS, parts: ["Bonus 1", "Bonus 2"], notFinal: true },
];
const waveDefaults: EventNumbers = {
  waveGlimmers: WAVE_GLIMMERS.ordinary,
  totemWaveGlimmers: WAVE_GLIMMERS.totemWave,
  bonusGlimmers: [WAVE_GLIMMERS.bonus1, WAVE_GLIMMERS.bonus2],
};

const holidayFields: readonly NumberField[] = [
  { key: "dayGlimmers", label: "Glimmers for each day claimed", ...GLIMMERS },
  { key: "tierGlimmers", label: "Glimmers for each ladder tier", ...GLIMMERS, parts: parts("Tier", 4) },
];
const holidayFacts: readonly EventFact[] = [
  { label: "Daily gifts", text: "14 daily gifts. A longer run gives catch-up days: no new gifts after day 14." },
  { label: "Prizes", text: "The gifts and the ladder's prizes are set in code." },
];

const yardEvent = (key: "carnage" | "brukwar") => YARD_EVENTS.find((event) => event.key === key)!;

export const EVENT_CATALOGUE: readonly CatalogueEntry[] = [
  {
    event: "wmi1",
    name: "Wild Monster Invasion",
    kind: "wave",
    kindLabel: "Wave event",
    blurb: "Waves of wild monsters attack each player's own yard; holding grows the Victory Totem.",
    usualHours: 7 * DAY_HOURS,
    minHours: SHORTEST_WAVE_HOURS,
    maxHours: 30 * DAY_HOURS,
    defaultRepeat: "once",
    numbers: waveFields,
    defaults: waveDefaults,
    facts: [
      { label: "Waves", text: "30 waves + 2 bonus waves (wave contents are set in code)" },
      { label: "Clear prize", text: "Beat wave 30: a Spurtz Cannon, a better cannon or a crystal" },
    ],
  },
  {
    event: "wmi2",
    name: "Wild Monster Invasion 2",
    kind: "wave",
    kindLabel: "Wave event",
    blurb: "The Inferno invasion: tougher waves on each player's own yard; holding grows the Inferno Totem.",
    usualHours: 7 * DAY_HOURS,
    minHours: SHORTEST_WAVE_HOURS,
    maxHours: 30 * DAY_HOURS,
    defaultRepeat: "once",
    numbers: waveFields,
    defaults: waveDefaults,
    facts: [
      { label: "Waves", text: "30 waves + 2 bonus waves (wave contents are set in code)" },
      { label: "Clear prize", text: "Beat wave 30: a Spurtz Cannon, a better cannon or a crystal" },
    ],
  },
  {
    event: "carnage",
    name: "Creature Carnage",
    kind: "wave",
    kindLabel: "Wave event",
    blurb: "Players attack the Brukkarg tribe's 10 yards from the Events card.",
    usualHours: yardEvent("carnage").days * DAY_HOURS,
    minHours: SHORTEST_WAVE_HOURS,
    maxHours: 30 * DAY_HOURS,
    defaultRepeat: "once",
    numbers: [{ key: "yardGlimmers", label: "Glimmers for each yard beaten", ...GLIMMERS, parts: parts("Yard", CARNAGE_GLIMMERS.length), notFinal: true }],
    defaults: { yardGlimmers: CARNAGE_GLIMMERS },
    facts: [
      { label: "Who can play", text: "Town Hall 2 to 4" },
      { label: "Yards", text: "10 yards (set in code); a damaged yard repairs after 24 hours" },
    ],
  },
  {
    event: "brukwar",
    name: "Brukkarg War",
    kind: "wave",
    kindLabel: "Wave event",
    blurb: "Hold off the Brukkarg waves, then attack their 5 yards from the Events card.",
    usualHours: yardEvent("brukwar").days * DAY_HOURS,
    minHours: SHORTEST_WAVE_HOURS,
    maxHours: 30 * DAY_HOURS,
    defaultRepeat: "once",
    numbers: [
      { key: "yardGlimmers", label: "Glimmers for beating Yards 1 to 4 (beating Yard 5 gives the event prize: a Spurtz Cannon, a better cannon or a crystal)", ...GLIMMERS, parts: parts("Yard", BRUKWAR_GLIMMERS.length) },
      { key: "bonusYardGlimmers", label: "Glimmers for the 3 bonus yards", ...GLIMMERS, parts: parts("Bonus", BRUKWAR_BONUS_GLIMMERS.length) },
      { key: "waveGlimmers", label: "Glimmers for each wave beaten", ...GLIMMERS, notFinal: true },
    ],
    defaults: { yardGlimmers: BRUKWAR_GLIMMERS, bonusYardGlimmers: BRUKWAR_BONUS_GLIMMERS, waveGlimmers: BRUKWAR_WAVE_GLIMMERS },
    facts: [
      { label: "Waves", text: "25 waves; every 5 beaten opens the next of 5 yards (set in code)" },
      { label: "Bonus yards", text: "3 optional yards after the 5th, copies of other players' yards with stronger towers (set in code)" },
      { label: "Clear prize", text: "Beat the 5th yard: a Spurtz Cannon, a better cannon or a crystal" },
    ],
  },
  {
    event: "madness",
    name: "Monster Madness",
    kind: "madness",
    kindLabel: "Takeover goal",
    blurb: "Players score points for Map Room 2 takeovers; each player who reaches the goal picks a prize.",
    usualHours: MONSTER_MADNESS_DAYS * DAY_HOURS,
    minHours: SHORTEST_WAVE_HOURS,
    maxHours: 30 * DAY_HOURS,
    defaultRepeat: "once",
    numbers: [{ key: "goal", label: "Goal for each player", unit: "million points", scale: 1_000_000, min: 1_000_000, max: 1_000_000_000 }],
    defaults: { goal: MONSTER_MADNESS_GOAL },
    facts: [
      { label: "Scoring", text: "Each Map Room 2 outpost scores once a run" },
      { label: "Days to claim after it ends", text: `${MONSTER_MADNESS_CLAIM_DAYS} days (other events can still run during these days)` },
    ],
  },
  {
    event: "weekend",
    name: "Weekend boosts",
    kind: "weekend",
    kindLabel: "Weekend boost",
    blurb: "Every weekend one boost runs; they take turns.",
    usualHours: 48,
    minHours: 1,
    maxHours: 72,
    defaultRepeat: "weekly",
    numbers: [],
    defaults: {},
    facts: [{ label: "Boosts", text: "Builder's Weekend, Tribe Plunder, Study Weekend, Hatch Rush (set in code)" }],
  },
  {
    event: "krallen",
    name: "Krallen Hunt",
    kind: "krallen",
    kindLabel: "Monthly hunt",
    blurb: "Take loot in attacks before the hunt ends to win Krallen, or raise her a level.",
    usualHours: 16 * DAY_HOURS,
    minHours: 7 * DAY_HOURS,
    maxHours: 31 * DAY_HOURS,
    defaultRepeat: "monthly",
    numbers: [
      {
        key: "goals",
        label: "Loot goal by Krallen level at the start",
        unit: "million loot",
        scale: 1_000_000,
        parts: ["No Krallen", "L1", "L2", "L3", "L4+"],
        min: 1_000_000,
        max: 5_000_000_000,
      },
    ],
    defaults: { goals: KRALLEN_HUNT_GOALS },
    facts: [
      { label: "Who can play", text: "Town Hall 6 and up, guided start done" },
      { label: "Prizes", text: "Krallen (or her next level) at the goal; her loot aura at 3x the goal, until the next hunt ends" },
      { label: "Days to claim after it ends", text: `${KRALLEN_HUNT_CLAIM_DAYS} days` },
      { label: "Minimum", text: "A Krallen owner who ends below half the goal loses a level" },
    ],
  },
  {
    event: "halloween",
    name: "Halloween",
    kind: "calendar",
    kindLabel: "Holiday calendar",
    blurb: "A daily gift for 14 days and a pumpkin hunt in the yard.",
    usualHours: 14 * DAY_HOURS,
    minHours: SHORTEST_HOLIDAY_HOURS,
    maxHours: 60 * DAY_HOURS,
    defaultRepeat: "yearly",
    numbers: holidayFields,
    defaults: { dayGlimmers: BIG_EVENT_COINS.perCalendarDay, tierGlimmers: BIG_EVENT_COINS.milestones },
    facts: holidayFacts,
  },
  {
    event: "thanksgiving",
    name: "Thanksgiving",
    kind: "calendar",
    kindLabel: "Holiday calendar",
    blurb: "A daily gift for 14 days and a turkey hunt in the yard.",
    usualHours: 14 * DAY_HOURS,
    minHours: SHORTEST_HOLIDAY_HOURS,
    maxHours: 60 * DAY_HOURS,
    defaultRepeat: "yearly",
    numbers: holidayFields,
    defaults: { dayGlimmers: THANKSGIVING_2026_COINS.perCalendarDay, tierGlimmers: THANKSGIVING_2026_COINS.milestones },
    facts: holidayFacts,
  },
  {
    event: "christmas",
    name: "Christmas",
    kind: "calendar",
    kindLabel: "Holiday calendar",
    blurb: "A daily gift for 14 days and a present hunt in the yard.",
    usualHours: 14 * DAY_HOURS,
    minHours: SHORTEST_HOLIDAY_HOURS,
    maxHours: 60 * DAY_HOURS,
    defaultRepeat: "yearly",
    numbers: holidayFields,
    defaults: { dayGlimmers: THANKSGIVING_2026_COINS.perCalendarDay, tierGlimmers: THANKSGIVING_2026_COINS.milestones },
    facts: holidayFacts,
  },
  {
    event: "frostmaw",
    name: "Frostmaw (Christmas)",
    kind: "frost",
    kindLabel: "Story event + Frozen Wasteland",
    blurb:
      "Every player gets 5 steps, one a day: a snowstorm, a watcher in the snow, then 3 frost raids, the last led by Krampus. After that, some wild raids are Frostmaw's. Can run alongside the Christmas calendar.",
    usualHours: 14 * DAY_HOURS,
    minHours: 5 * DAY_HOURS,
    maxHours: 60 * DAY_HOURS,
    defaultRepeat: "yearly",
    numbers: [
      {
        key: "gapHours",
        label: "Time between steps",
        unit: "hours",
        scale: 1,
        min: 1,
        max: 168,
        hint: "23 hours, not 24, so a player who comes back at the same time each day gets the next step.",
      },
      {
        key: "chance",
        label: "Frostmaw raid chance after step 5",
        unit: "%",
        scale: 1,
        min: 0,
        max: 100,
        hint: "Once a player has done all 5 steps, this share of their wild raids are Frostmaw's until the event ends.",
      },
      {
        key: "ringDays",
        label: "Frozen Wasteland: day each ring opens",
        unit: "day of the event",
        scale: 1,
        parts: [...WASTELAND_RING_NAMES],
        min: 1,
        max: 60,
        hint: "Day 1 is the event's first day. A ring also needs the yards before it cleared. A later ring set to an earlier day opens with the ring before it. A day after the event ends never comes.",
      },
      {
        key: "lootEach",
        label: "Frozen Wasteland: Twigs, Pebbles and Putty per yard",
        unit: "million each",
        scale: 1_000_000,
        parts: [...WASTELAND_RING_NAMES],
        min: 0,
        max: 100_000_000,
        hint: "What a player banks from one yard of the ring beaten flat, each of Twigs, Pebbles and Putty. The game sets each yard's pool from its own layout so a flatten pays this.",
      },
      {
        key: "lootGoo",
        label: "Frozen Wasteland: Goo per yard",
        unit: "million Goo",
        scale: 1_000_000,
        parts: [...WASTELAND_RING_NAMES],
        min: 0,
        max: 100_000_000,
        hint: "What a player banks in Goo from one yard of the ring beaten flat.",
      },
      {
        key: "helperShiny",
        label: "Frozen Wasteland: Shiny for helping a friend",
        unit: "Shiny",
        scale: 1,
        min: 0,
        max: 100,
        hint: "Paid to a friend whose attack on a yard of a player who pressed Call for help deals the damage below or clears it. Once per yard per friend.",
      },
      {
        key: "helpsPerDay",
        label: "Frozen Wasteland: paid helps per player per day",
        unit: "helps",
        scale: 1,
        min: 0,
        max: 50,
        hint: "A helper is paid for at most this many helps a day, however many friends call.",
      },
      {
        key: "helperMinDamage",
        label: "Frozen Wasteland: damage a helper must deal",
        unit: "% of the yard",
        scale: 1,
        min: 0,
        max: 100,
        hint: "A helper is paid when their own attack adds at least this much damage to the yard (what earlier attacks left does not count). A helper cannot clear: their attack stops at 89%.",
      },
    ],
    defaults: {
      gapHours: FROST_CHAIN_GAP_HOURS,
      chance: FROST_AFTER_CHAIN_PERCENT,
      ringDays: [...WASTELAND_RING_DAYS],
      lootEach: [...WASTELAND_LOOT_EACH],
      lootGoo: [...WASTELAND_LOOT_GOO],
      helperShiny: WASTELAND_HELPER_SHINY,
      helpsPerDay: WASTELAND_HELPS_PER_DAY,
      helperMinDamage: WASTELAND_HELPER_MIN_DAMAGE,
    },
    facts: [
      { label: "Who", text: "Every player who has finished the tutorial" },
      { label: "Steps", text: "Step 1: snowstorm · Step 2: watcher · Steps 3-5: frost raids" },
      { label: "Boss", text: `Krampus at level ${FROST_CHAMPION_LEVEL}: leads step 5 and every later Frostmaw raid` },
      { label: "Rewards", text: "The usual 10 Shiny for a 90% defence, and a one-time winter trophy for a 90% defence in step 5 or a later Frostmaw raid, or for clearing the Ice Throne" },
      { label: "Frozen Wasteland", text: "After step 5 (won or lost) a Frozen Rift opens in the player's yard: a snowflake map of 43 Frostmaw yards, one ring a day, the Ice Throne last. Rings Drift, Gate, Hollow, Keep, then the Ice Throne, each harder and paying more than the last; Drift, Gate and Hollow yards are drawn per player. Every yard has Krampus in its Champion Cage (level 2 in Drift, 3 Gate, 4 Hollow, 5 Keep, the level 6 boss on the Ice Throne), and he keeps his damage between attacks. Clearing the throne wins an owned Krampus." },
      { label: "When it ends", text: "No more steps, the rift and the Wasteland close, and wild raids go back to normal" },
    ],
  },
];

export const catalogueEntry = (event: EventKey): CatalogueEntry => EVENT_CATALOGUE.find((entry) => entry.event === event)!;

/** The weekend's check-in Glimmers when nothing else says (`weekendCoins.ts`). */
export const DEFAULT_CHECKIN_GLIMMERS = WEEKEND_CHECKIN_COINS;
