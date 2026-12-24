import type {
  CatalogueEvent,
  EventKind,
  NumberField,
  Numbers,
  Repeat,
  RunView,
  ScheduleView,
  WeekendRunInfo,
} from "./eventsApi";

/**
 * The contract's busy state (agent-handoffs/events-api.md §6): 4 running, 15
 * coming up, 2 not scheduled, "now" = Mon 30 Nov 2026, 20:00 Singapore. Made-up
 * numbers. Used by the tests and by the page's dev-only mock
 * (`?eventsMock=1`, never in a production build).
 */

export const NOW = 1_796_040_000;

const g = (key: string, label: string, extra: Partial<NumberField> = {}): NumberField => ({
  key,
  label,
  unit: "Glimmers",
  scale: 1,
  min: 0,
  max: 1000,
  ...extra,
});

const wave = (event: string, name: string, blurb: string, numbers: NumberField[], defaults: Numbers, facts: CatalogueEvent["facts"], usualHours = 168): CatalogueEvent => ({
  event,
  name,
  kind: "wave",
  kindLabel: "Wave event",
  blurb,
  usualHours,
  minHours: 72,
  maxHours: 720,
  defaultRepeat: "once",
  allowedRepeats: ["once", "weekly", "monthly", "yearly"],
  onlyOneAtATime: true,
  numbers,
  defaults,
  facts,
});

const wmiNumbers = [
  g("waveGlimmers", "Glimmers for each wave beaten", { notFinal: true }),
  g("totemWaveGlimmers", "Glimmers for a totem wave (1, 10, 20, 30)", { notFinal: true }),
  g("bonusGlimmers", "Glimmers for the 2 bonus waves", { parts: ["Bonus 1", "Bonus 2"], notFinal: true }),
];
const wmiDefaults = { waveGlimmers: 5, totemWaveGlimmers: 20, bonusGlimmers: [40, 60] };
const wmiFacts = [{ label: "Waves", text: "30 waves + 2 bonus waves (wave contents are set in code)" }];

const holiday = (event: string, name: string, tiers: number[]): CatalogueEvent => ({
  event,
  name,
  kind: "calendar",
  kindLabel: "Holiday calendar",
  blurb: "A login calendar with a daily gift and a prize ladder.",
  usualHours: 336,
  minHours: 336,
  maxHours: 1440,
  defaultRepeat: "yearly",
  allowedRepeats: ["once", "yearly"],
  onlyOneAtATime: false,
  numbers: [
    g("dayGlimmers", "Glimmers for each day claimed"),
    g("tierGlimmers", "Glimmers for each ladder tier", { parts: ["Tier 1", "Tier 2", "Tier 3", "Tier 4"] }),
  ],
  defaults: { dayGlimmers: 15, tierGlimmers: tiers },
  facts: [{ label: "Gifts", text: "14 daily gifts; a longer run gives catch-up days, no new gifts after day 14" }],
});

export const CATALOGUE: CatalogueEvent[] = [
  wave("wmi1", "Wild Monster Invasion", "30 waves of wild monsters attack each player's own yard.", wmiNumbers, wmiDefaults, wmiFacts),
  wave("wmi2", "Wild Monster Invasion 2", "The second invasion: 30 tougher waves on each player's own yard.", wmiNumbers, wmiDefaults, wmiFacts),
  wave(
    "carnage",
    "Creature Carnage",
    "Players attack Creature Carnage yards from the Events card.",
    [g("yardGlimmers", "Glimmers for each yard beaten", { parts: Array.from({ length: 10 }, (_, i) => `Yard ${i + 1}`), notFinal: true })],
    { yardGlimmers: [10, 10, 15, 15, 20, 20, 25, 25, 30, 50] },
    [{ label: "Who can play", text: "Town Hall 2 to 4; 10 yards; trophy for all 10" }],
  ),
  wave(
    "brukwar",
    "Brukkarg War",
    "Players fight through Brukkarg yards, wave by wave.",
    [
      g("yardGlimmers", "Glimmers for beating Yards 1 to 4 (beating Yard 5 gives the event prize: a Spurtz Cannon, a better cannon or a crystal)", { parts: ["Yard 1", "Yard 2", "Yard 3", "Yard 4"] }),
      g("bonusYardGlimmers", "Glimmers for the 3 bonus yards", { parts: ["Bonus 1", "Bonus 2", "Bonus 3"] }),
      g("waveGlimmers", "Glimmers for each wave beaten", { notFinal: true }),
    ],
    { yardGlimmers: [15, 20, 25, 30], bonusYardGlimmers: [40, 60, 80], waveGlimmers: 0 },
    [{ label: "Waves", text: "25 waves; every 5 beaten opens the next of 5 yards" }],
    120,
  ),
  {
    event: "madness",
    name: "Monster Madness",
    kind: "madness",
    kindLabel: "Takeover goal",
    blurb: "Each player takes over outposts to reach their own points goal.",
    usualHours: 168,
    minHours: 72,
    maxHours: 720,
    defaultRepeat: "once",
    allowedRepeats: ["once", "weekly", "monthly", "yearly"],
    onlyOneAtATime: false,
    numbers: [{ key: "goal", label: "Goal for each player", unit: "million points", scale: 1_000_000, min: 1_000_000, max: 1_000_000_000 }],
    defaults: { goal: 100_000_000 },
    facts: [
      { label: "Scoring", text: "Each Map Room 2 outpost scores once a run" },
      { label: "Days to claim after it ends", text: "7 days (other events can still run during these days)" },
    ],
  },
  {
    event: "weekend",
    name: "Weekend boosts",
    kind: "weekend",
    kindLabel: "Weekend boost",
    blurb: "One boost every weekend, taking turns.",
    usualHours: 48,
    minHours: 1,
    maxHours: 72,
    defaultRepeat: "weekly",
    allowedRepeats: ["weekly"],
    onlyOneAtATime: false,
    numbers: [],
    defaults: {},
    facts: [],
  },
  {
    event: "krallen",
    name: "Krallen Hunt",
    kind: "krallen",
    kindLabel: "Monthly hunt",
    blurb: "Take loot in attacks before the hunt ends to win Krallen, or raise her a level.",
    usualHours: 408,
    minHours: 168,
    maxHours: 744,
    defaultRepeat: "monthly",
    allowedRepeats: ["once", "weekly", "monthly", "yearly"],
    onlyOneAtATime: false,
    numbers: [
      {
        key: "goals",
        label: "Loot goal by Krallen level",
        unit: "million loot",
        scale: 1_000_000,
        parts: ["No Krallen", "L1", "L2", "L3", "L4+"],
        min: 1_000_000,
        max: 5_000_000_000,
      },
    ],
    defaults: { goals: [60_000_000, 90_000_000, 150_000_000, 250_000_000, 300_000_000] },
    facts: [
      { label: "Who can play", text: "Town Hall 6 and up, guided start done" },
      { label: "Prizes", text: "Krallen (or her next level) at the goal; her loot aura at 3x the goal, until the next hunt ends" },
      { label: "Days to claim after it ends", text: "7 days" },
      { label: "Minimum", text: "A Krallen owner who ends below half the goal loses a level" },
    ],
  },
  holiday("halloween", "Halloween", [20, 35, 55, 80]),
  holiday("thanksgiving", "Thanksgiving", [20, 135, 55, 80]),
  holiday("christmas", "Christmas", [20, 135, 55, 80]),
  {
    event: "frostmaw",
    name: "Frostmaw (Christmas)",
    kind: "frost",
    kindLabel: "5-day story event",
    blurb:
      "Every player gets 5 steps, one a day: a snowstorm, a watcher in the snow, then 3 frost raids, the last led by Krampus. After that, some wild raids are Frostmaw's. Can run alongside the Christmas calendar.",
    usualHours: 336,
    minHours: 120,
    maxHours: 1440,
    defaultRepeat: "yearly",
    allowedRepeats: ["once", "yearly"],
    onlyOneAtATime: false,
    numbers: [
      { key: "gapHours", label: "Time between steps", unit: "hours", scale: 1, min: 1, max: 168, hint: "23 hours, not 24, so a player who comes back at the same time each day gets the next step." },
      { key: "chance", label: "Frostmaw raid chance after step 5", unit: "%", scale: 1, min: 0, max: 100, hint: "Once a player has done all 5 steps, this share of their wild raids are Frostmaw's until the event ends." },
    ],
    defaults: { gapHours: 23, chance: 50 },
    facts: [
      { label: "Who", text: "Every player who has finished the tutorial" },
      { label: "Steps", text: "Step 1: snowstorm · Step 2: watcher · Steps 3-5: frost raids" },
      { label: "Boss", text: "Krampus at level 6: leads step 5 and every later Frostmaw raid" },
      { label: "Rewards", text: "The usual 10 Shiny for a 90% defence, and a one-time winter trophy for beating step 5" },
      { label: "When it ends", text: "No more steps, and wild raids go back to normal" },
    ],
  },
];

const byEvent = (event: string): CatalogueEvent => CATALOGUE.find((e) => e.event === event)!;

interface RunInput {
  ref: string;
  event: string;
  name?: string;
  startsAt: number;
  endsAt: number;
  repeat?: Repeat;
  numbers?: Numbers;
  cancelled?: boolean;
  changedAlone?: boolean;
  weekend?: WeekendRunInfo;
  playersToday?: number | null;
  madness?: RunView["live"] extends infer L ? (L extends { madness: infer M } ? M : never) : never;
  claimUntil?: number | null;
  edit?: RunView["edit"];
  editNote?: string;
}

const BOOST_LINES: Record<string, [string, string]> = {
  builders: ["Builder's Weekend", "Upgrades cost 30% less"],
  plunder: ["Tribe Plunder", "Wild tribes give 30% more loot"],
  study: ["Study Weekend", "Academy and Lab 30% faster"],
  hatch: ["Hatch Rush", "Hatching 30% faster"],
};

export const run = (input: RunInput, now = NOW): RunView => {
  const e = byEvent(input.event);
  const status = input.startsAt <= now && now < input.endsAt ? "running" : input.endsAt <= now ? "ended" : "upcoming";
  return {
    ref: input.ref,
    seriesId: input.ref.split(".")[0]!,
    event: input.event,
    name: input.name ?? e.name,
    kind: e.kind as EventKind,
    kindLabel: e.kindLabel,
    gameId: `${input.event}-${input.startsAt}`,
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    hours: Math.round((input.endsAt - input.startsAt) / 3600),
    repeat: input.repeat ?? e.defaultRepeat,
    status,
    cancelled: input.cancelled ?? false,
    edit: input.edit ?? (status === "running" ? "locked" : status === "ended" ? "ended" : "open"),
    editNote: input.editNote ?? null,
    changedAlone: input.changedAlone ?? false,
    numbers: input.numbers ?? e.defaults,
    claimUntil: input.claimUntil ?? null,
    weekend: input.weekend ?? null,
    live:
      status === "running"
        ? { playersToday: input.playersToday === undefined ? 0 : input.playersToday, today: "2026-11-30", madness: input.madness ?? null }
        : null,
  };
};

const wk = (n: number, startsAt: number, boost: string, how: WeekendRunInfo["how"] = "rotation", rotationBoost = boost): RunView =>
  run({
    ref: `weekend.${n}`,
    event: "weekend",
    name: BOOST_LINES[boost]![0],
    startsAt,
    endsAt: startsAt + 48 * 3600,
    repeat: "weekly",
    cancelled: how === "skipped",
    changedAlone: how === "swapped",
    weekend: {
      boost: boost as WeekendRunInfo["boost"],
      how,
      rotationBoost: rotationBoost as WeekendRunInfo["boost"],
      percent: 30,
      line: BOOST_LINES[boost]![1],
      announceAt: startsAt - 24 * 3600,
      checkinGlimmers: 50,
    },
  });

/** The §6 busy schedule, as a fresh copy. */
export const busySchedule = (): ScheduleView => {
  const running = [
    run({ ref: "krallen.0", event: "krallen", startsAt: 1794700800, endsAt: 1796083200, repeat: "monthly", playersToday: 97, claimUntil: 1796688000, editNote: "Running: locked until it ends Tue 1 Dec, 08:00." }),
    run({ ref: "thanksgiving.0", event: "thanksgiving", startsAt: 1795046400, endsAt: 1796256000, repeat: "yearly", playersToday: 286, claimUntil: 1796256000, editNote: "Running: locked until it ends Thu 3 Dec, 08:00." }),
    run({
      ref: "madness-s1.0",
      event: "madness",
      startsAt: 1795780800,
      endsAt: 1796385600,
      repeat: "once",
      playersToday: 188,
      claimUntil: 1796990400,
      madness: { goal: 100_000_000, players: 240, reached: 12, best: 140_600_000, total: 2_950_000_000 },
      editNote: "Running: locked until it ends Fri 4 Dec, 20:00.",
    }),
    run({ ref: "wmi1-s1.0", event: "wmi1", startsAt: 1795865400, endsAt: 1796470200, repeat: "once", playersToday: 214, editNote: "Running: locked until it ends Sat 5 Dec, 19:30." }),
  ];
  const upcoming = [
    wk(3, 1796428800, "hatch"),
    wk(4, 1797033600, "study", "swapped", "builders"),
    run({ ref: "krallen.1", event: "krallen", startsAt: 1797292800, endsAt: 1798761600, repeat: "monthly" }),
    run({ ref: "brukwar-s1.0", event: "brukwar", startsAt: 1797508800, endsAt: 1797940800, repeat: "once" }),
    run({ ref: "frostmaw.0", event: "frostmaw", startsAt: 1797609600, endsAt: 1798819200, repeat: "yearly" }),
    wk(5, 1797638400, "plunder"),
    run({ ref: "christmas.0", event: "christmas", startsAt: 1798156800, endsAt: 1799366400, repeat: "yearly" }),
    wk(6, 1798243200, "study", "skipped"),
    wk(7, 1798848000, "hatch"),
    wk(8, 1799452800, "builders"),
    run({ ref: "krallen.2", event: "krallen", startsAt: 1799971200, endsAt: 1801440000, repeat: "monthly" }),
    wk(9, 1800057600, "plunder"),
    wk(10, 1800662400, "study"),
    run({ ref: "halloween.1", event: "halloween", startsAt: 1824681600, endsAt: 1825891200, repeat: "yearly" }),
    run({ ref: "thanksgiving.1", event: "thanksgiving", startsAt: 1826582400, endsAt: 1827792000, repeat: "yearly" }),
  ];
  return {
    now: NOW,
    version: 17,
    source: "stored",
    updatedAt: "2026-11-30T09:12:00.000Z",
    updatedBy: 504,
    timeZone: "Asia/Singapore",
    catalogue: CATALOGUE,
    running,
    upcoming,
    ended: [],
    notScheduled: ["wmi2", "carnage"].map((id) => {
      const e = byEvent(id);
      return { event: e.event, name: e.name, kind: e.kind, kindLabel: e.kindLabel, usualHours: e.usualHours };
    }),
    weekend: {
      on: true,
      rules: {
        rotation: ["builders", "plunder", "study", "hatch"],
        percent: { builders: 30, plunder: 30, study: 30, hatch: 30 },
        hours: 48,
        announceHours: 24,
        checkinGlimmers: 50,
        startDay: "Saturday",
        startTime: "08:00",
      },
      appliesFrom: 1796428800,
      boosts: (["builders", "plunder", "study", "hatch"] as const).map((id) => ({
        id,
        name: BOOST_LINES[id]![0],
        line: BOOST_LINES[id]![1].replace("30", "{p}"),
      })),
      limits: { minPercent: 1, maxPercent: 90, minHours: 1, maxHours: 72, maxAnnounceHours: 72, maxCheckinGlimmers: 1000, maxRotation: 12 },
    },
    liveCount: running.length,
    earliestStart: Math.ceil((NOW + 3600) / 300) * 300,
    limits: { minLeadSeconds: 3600, waveCheckYears: 5, upcomingDays: 400, weekendRows: 12 },
  };
};
