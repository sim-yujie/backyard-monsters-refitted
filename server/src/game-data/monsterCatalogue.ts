/**
 * The monster catalogue and the Monster Lab's abilities. GENERATED — do not edit
 * by hand; regenerate with `npm run gen:monster-catalogue` from `web/`
 * (`web/tools/gen-monster-catalogue.mjs`).
 *
 * Sources: `client/scripts/CREATURELOCKER.as` (`_mainCreatures`, declared at
 * :100) and `client/scripts/MONSTERLAB.as` (`_powerupProps`, declared at
 * :77); names and descriptions from
 * `server/public/gamestage/assets/english.json`. Decision D7
 * (`docs/design/yard-buildings.md` §4.8) is applied on top: Vorg (C16),
 * Slimeattikus (C17) and Rezghul (C19) are obtainable, Rezghul in locker slot
 * page 4 / order 4; Slimeattikus Mini (C18) stays blocked as C17's spawn. The
 * Inferno roster (IC1-IC9) is its own list, `INFERNO_MONSTER_CATALOGUE`, priced
 * in Sulfur (unlock, training) and Magma (hatching) on the Inferno yard
 * (`docs/design/inferno.md` §2.6). C200 is not included. The Lab also has the
 * revamp's five abilities (Pokey, Octo-ooze, Ichi, Crabatron; owner, 2 Nov 2026;
 * Slimeattikus; owner, 6 Nov 2026).
 *
 * This file exists twice, byte for byte: `web/src/game/monsters/monsterCatalogue.ts`
 * (what the Monsters screen shows) and `server/src/game-data/monsterCatalogue.ts`
 * (what the yard routes charge). A sync test beside each copy fails if they
 * differ, because a price the client shows and the server does not charge is a
 * bug the player pays for. Combat stats are not here: they stay in the shared
 * combat rules and `server/src/game-data/stats/monsterStats.ts`.
 */

/** One paid step: `[putty, seconds]` (Sulfur for an Inferno monster). */
export type PaidStep = readonly [putty: number, seconds: number];

/** One monster: a surface one, or an Inferno one (`IC…`). */
export interface MonsterEntry {
  /** Roster id, `C1`..`C19` or `IC1`..`IC9`. */
  readonly id: string;
  readonly name: string;
  /** The game's own blurb; contains `<br>` and `<b>` markup. */
  readonly description: string;
  /**
   * Locker list place: page 1-4, then `order` within the page
   * (`client/scripts/CREATURELOCKERPOPUP.as:113-120`). 0 for C18, never listed.
   */
  readonly page: number;
  readonly order: number;
  /**
   * The hatchery and housing sort key (`CREATURELOCKER.as:1240`,
   * `client/scripts/HOUSING.as:288`). Not unique: C9 and C17 are both 10, so
   * sort with {@link compareListOrder}, which breaks the tie by locker slot.
   */
  readonly index: number;
  /** Unlock price in putty. */
  readonly resource: number;
  /** Unlock time in seconds. */
  readonly time: number;
  /** Monster Locker level the unlock needs. */
  readonly level: number;
  /** True when the monster is never offered: only C18 after D7. */
  readonly blocked: boolean;
  /** The monster whose death spawns this one (C18 → "C17"), else null. */
  readonly spawnedBy: string | null;
  /**
   * Academy training, entry `i` paying for level `i + 1` → `i + 2`, so the
   * highest level is `trainingCosts.length + 1` (`client/scripts/ACADEMY.as:65-67`).
   */
  readonly trainingCosts: readonly PaidStep[];
  /** Goo per hatch, by academy level (see {@link atLevel}). */
  readonly cResource: readonly number[];
  /** Hatch seconds, by academy level. */
  readonly cTime: readonly number[];
  /** Housing space, by academy level. */
  readonly cStorage: readonly number[];
  /**
   * Moloch's Pit floor whose clear unlocks it (beta 12: Gobbard, IC9, at 10).
   * Such a monster is never sold in the Strongbox; absent for every other one.
   */
  readonly pitFloor?: number;
}

/** One Monster Lab ability; rank `r` (1-3) costs `costs[r - 1]` and gives `effect[r - 1]`. */
export interface LabAbility {
  /** The monster it belongs to. */
  readonly id: string;
  /** Lab list order (`client/scripts/MONSTERLABPOPUP.as:452`). */
  readonly order: number;
  /** The ability's name, e.g. "Teleportation". */
  readonly name: string;
  /**
   * The label the original printed after the effect value, e.g. "Blink Range";
   * how the value is formatted differs per monster
   * (`client/scripts/MONSTERLABPOPUP.as:215-250`).
   */
  readonly effectLabel: string;
  readonly description: string;
  readonly upgradeDescription: string;
  readonly costs: readonly PaidStep[];
  readonly effect: readonly number[];
}

export const MONSTER_CATALOGUE: readonly MonsterEntry[] = [
  // C1 Pokey — CREATURELOCKER.as:101
  {
    id: "C1",
    name: "Pokey",
    description: "Like a swarm of ants, a roaming pack of Pokeys can devour a grown cow in less than five minutes.<br><b>Favorite Target:</b> Anything",
    page: 1,
    order: 1,
    index: 1,
    resource: 4000,
    time: 600,
    level: 1,
    blocked: false,
    spawnedBy: null,
    trainingCosts: [[4000, 7200], [8000, 10800], [12000, 18000], [16000, 28800], [22000, 43200]],
    cResource: [250, 450, 675, 800, 1000, 1250],
    cTime: [15, 10, 8, 7, 6, 5],
    cStorage: [10, 10, 10, 9, 8, 7],
  },
  // C2 Octo-ooze — CREATURELOCKER.as:126
  {
    id: "C2",
    name: "Octo-ooze",
    description: "The slimy Octoooze soaks up fire power like a sponge so other monsters can wreak havoc.<br><b>Favorite Target:</b> Defensive Towers",
    page: 1,
    order: 2,
    index: 2,
    resource: 8000,
    time: 3600,
    level: 1,
    blocked: false,
    spawnedBy: null,
    trainingCosts: [[8000, 14400], [16000, 21600], [24000, 36000], [48000, 57600], [64000, 86400]],
    cResource: [500, 900, 1350, 1800, 2100, 2500],
    cTime: [15, 16],
    cStorage: [10],
  },
  // C3 Bolt — CREATURELOCKER.as:150
  {
    id: "C3",
    name: "Bolt",
    description: "Bolt is fast as lightning and can run ahead of your other monsters to munch on buildings with its razor sharp teeth.<br><b>Favorite Target:</b> Harvesters, Town Halls and Silos",
    page: 1,
    order: 3,
    index: 3,
    resource: 16000,
    time: 7200,
    level: 1,
    blocked: false,
    spawnedBy: null,
    trainingCosts: [[16000, 14400], [32000, 21600], [48000, 28800], [96000, 43200], [144000, 57600]],
    cResource: [350, 675, 1015, 1400, 1800, 2400],
    cTime: [23],
    cStorage: [15],
  },
  // C4 Fink — CREATURELOCKER.as:175
  {
    id: "C4",
    name: "Fink",
    description: "Found deep inside Amazonia, Fink's chemo-receptors make its attacks deadly accurate.<br><b>Favorite Target:</b> Anything",
    page: 1,
    order: 4,
    index: 4,
    resource: 32000,
    time: 14400,
    level: 1,
    blocked: false,
    spawnedBy: null,
    trainingCosts: [[32000, 28800], [64000, 43200], [96000, 64800], [128000, 86400], [160000, 108000]],
    cResource: [1500, 2250, 3375, 4800, 7200, 10000],
    cTime: [100, 100, 100, 100, 90, 90],
    cStorage: [20],
  },
  // C5 Eye-ra — CREATURELOCKER.as:200; beta 10 sets cTime
  {
    id: "C5",
    name: "Eye-ra",
    description: "Warning: Eye-ra's chemical makeup combusts within close proximity to walls.<br><b>Favorite Target:</b> Walls",
    page: 2,
    order: 1,
    index: 5,
    resource: 64000,
    time: 28800,
    level: 2,
    blocked: false,
    spawnedBy: null,
    trainingCosts: [[64000, 18000], [128000, 25200], [192000, 43200], [384000, 86400], [512000, 129600]],
    cResource: [5000, 15000, 30000, 45000, 60000, 80000],
    cTime: [900],
    cStorage: [60],
  },
  // C6 Ichi — CREATURELOCKER.as:226; beta 10 sets cResource, cTime
  {
    id: "C6",
    name: "Ichi",
    description: "Discovered on the peak of Mt. Fuji, Ichi is one of the deadliest monsters and can withstand intense damage from towers and traps.<br><b>Favorite Target:</b> Defensive Towers",
    page: 2,
    order: 2,
    index: 6,
    resource: 128000,
    time: 57600,
    level: 2,
    blocked: false,
    spawnedBy: null,
    trainingCosts: [[128000, 43200], [256000, 64800], [409600, 86400], [640000, 172800], [820000, 259200]],
    cResource: [5500, 6188, 9284, 12320, 17600, 26400],
    cTime: [120, 120, 108],
    cStorage: [20],
  },
  // C7 Bandito — CREATURELOCKER.as:250; beta 10 sets cResource, cTime
  {
    id: "C7",
    name: "Bandito",
    description: "Bandito's thick exoskeleton and impeccable accuracy make it the perfect monster assassin.<br><b>Favorite Target:</b> Anything",
    page: 2,
    order: 3,
    index: 7,
    resource: 256000,
    time: 100800,
    level: 2,
    blocked: false,
    spawnedBy: null,
    trainingCosts: [[256000, 43200], [512000, 57600], [756000, 86400], [1024000, 129600], [1440000, 172800]],
    cResource: [2000, 3600, 5400, 7000, 8960, 11520],
    cTime: [150, 150, 150, 150, 120, 120],
    cStorage: [20],
  },
  // C8 Fang — CREATURELOCKER.as:275; beta 10 sets cResource
  {
    id: "C8",
    name: "Fang",
    description: "Fang's bite releases a toxic venom which liquidates any target.<br><b>Favorite Target:</b> Anything",
    page: 2,
    order: 4,
    index: 8,
    resource: 512000,
    time: 144000,
    level: 2,
    blocked: false,
    spawnedBy: null,
    trainingCosts: [[512000, 43200], [512000, 57600], [756000, 86400], [1024000, 129600], [1440000, 172800]],
    cResource: [10800, 16200, 24300, 36300, 48000, 60000],
    cTime: [450, 350, 250, 225, 195, 195],
    cStorage: [30],
  },
  // C9 Brain — CREATURELOCKER.as:300
  {
    id: "C9",
    name: "Brain",
    description: "Cunning and greedy, Brain's pulsating cerebral cortex and high intelligence make him perfect for looting resources.<br><b>Favorite Target:</b> Harvesters, Town Halls and Silos",
    page: 3,
    order: 1,
    index: 10,
    resource: 1024000,
    time: 187200,
    level: 3,
    blocked: false,
    spawnedBy: null,
    trainingCosts: [[1024000, 43200], [2056000, 57600], [2870000, 72000], [4500000, 144000], [6000000, 216000]],
    cResource: [12000, 20250, 30375, 35000, 50000, 75000],
    cTime: [342],
    cStorage: [30],
  },
  // C10 Crabatron — CREATURELOCKER.as:325; beta 10 sets cResource, cTime
  {
    id: "C10",
    name: "Crabatron",
    description: "Using its claws to snap towers like twigs, Crabatron strikes fear into the heart of its enemies.<br><b>Favorite Target:</b> Defensive Towers",
    page: 3,
    order: 3,
    index: 11,
    resource: 2048000,
    time: 208800,
    level: 3,
    blocked: false,
    spawnedBy: null,
    trainingCosts: [[2048000, 43200], [3000000, 64800], [4400000, 86400], [6000000, 172800], [7500000, 259200]],
    cResource: [22500, 33750, 50625, 56250, 67500, 90000],
    cTime: [300],
    cStorage: [40],
  },
  // C11 Project X — CREATURELOCKER.as:349; beta 10 sets cTime
  {
    id: "C11",
    name: "Project X",
    description: "A government experiment gone terribly wrong, Project X is programmed to attack defense towers in battle.<br><b>Favorite Target:</b> Defensive Towers",
    page: 3,
    order: 4,
    index: 12,
    resource: 4096000,
    time: 223200,
    level: 3,
    blocked: false,
    spawnedBy: null,
    trainingCosts: [[4096000, 86400], [7000000, 129600], [12000000, 172800], [18000000, 345600], [24000000, 460800]],
    cResource: [60000, 90000, 135000, 180000, 234000, 280000],
    cTime: [1000],
    cStorage: [70],
  },
  // C12 D.A.V.E. — CREATURELOCKER.as:374; beta 10 sets cResource, cTime
  {
    id: "C12",
    name: "D.A.V.E.",
    description: "D.A.V.E. only listens to its master and has a habit of completely destroying bases.<br><b>Favorite Target:</b> Anything",
    page: 4,
    order: 3,
    index: 16,
    resource: 8192000,
    time: 259200,
    level: 4,
    blocked: false,
    spawnedBy: null,
    trainingCosts: [[8192000, 172800], [10000000, 259200], [12200000, 345600], [19200000, 518400], [28000000, 691200]],
    cResource: [112500, 168750, 253125, 330000, 450000, 600000],
    cTime: [2400],
    cStorage: [160],
  },
  // C13 Wormzer — CREATURELOCKER.as:399; beta 10 sets cResource, cTime, cStorage
  {
    id: "C13",
    name: "Wormzer",
    description: "Wormzer utilizes his burrowing ability to launch surprise attacks and evade even the toughest walled defense.<br><b>Favorite Target:</b> Anything",
    page: 4,
    order: 2,
    index: 15,
    resource: 4096000,
    time: 223200,
    level: 4,
    blocked: false,
    spawnedBy: null,
    trainingCosts: [[4096000, 86400], [8192000, 172800], [8192000, 259200], [8192000, 345600], [12800000, 460800]],
    cResource: [12000, 15000, 18000, 21000, 24000, 28500],
    cTime: [800],
    cStorage: [40],
  },
  // C14 Teratorn — CREATURELOCKER.as:426; beta 10 sets cTime
  {
    id: "C14",
    name: "Teratorn",
    description: "With its swift wings and fiery breath, the flying Teratorn rains death from above.<br><b>Favorite Target:</b> Anything",
    page: 4,
    order: 1,
    index: 14,
    resource: 4096000,
    time: 216000,
    level: 4,
    blocked: false,
    spawnedBy: null,
    trainingCosts: [[4096000, 129600], [7000000, 194400], [10000000, 288000], [16000000, 489600], [24000000, 648000]],
    cResource: [70000, 95000, 145000, 200000, 300000, 400000],
    cTime: [1260, 1344, 1428, 1512, 1596, 1680],
    cStorage: [70],
  },
  // C15 Zafreeti — CREATURELOCKER.as:455; beta 10 sets resource, trainingCosts
  {
    id: "C15",
    name: "Zafreeti",
    description: "From deep within the Sahara, comes the mystical Zafreeti healer.",
    page: 3,
    order: 5,
    index: 13,
    resource: 4334400,
    time: 216000,
    level: 3,
    blocked: false,
    spawnedBy: null,
    trainingCosts: [[4334400, 129600], [5460000, 194400], [8400000, 288000], [12600000, 489600]],
    cResource: [120000, 180000, 256000, 324000, 468000],
    cTime: [2400],
    cStorage: [200],
  },
  // C16 Vorg — CREATURELOCKER.as:485; D7 sets blocked
  {
    id: "C16",
    name: "Vorg",
    description: "Hatched in giant hives deep inside the asteroid belt, Vorg are flying alien healers with a penchant for mischief.",
    page: 2,
    order: 5,
    index: 9,
    resource: 384000,
    time: 129600,
    level: 2,
    blocked: false,
    spawnedBy: null,
    trainingCosts: [[384000, 86400], [384000, 129600], [512000, 172800], [768000, 216000], [1024000, 259200]],
    cResource: [16000, 25000, 38500, 62500, 75000, 90000],
    cTime: [1200],
    cStorage: [60],
  },
  // C17 Slimeattikus — CREATURELOCKER.as:517; D7 sets blocked; beta 10 sets cResource
  {
    id: "C17",
    name: "Slimeattikus",
    description: "An unholy biological terror birthed in the Bangweulu Swamps of Zambia, the Slimeattikus dissolves foes on contact and fissions when attacked.<br><b>Favorite Target:</b> Anything",
    page: 3,
    order: 2,
    index: 10,
    resource: 2048000,
    time: 129600,
    level: 3,
    blocked: false,
    spawnedBy: null,
    trainingCosts: [[2560000, 86400], [3840000, 129600], [4096000, 172800], [6250000, 216000], [8500000, 288000]],
    cResource: [18900, 28350, 42525, 63000, 87500, 105000],
    cTime: [500, 450, 400, 350, 300, 250],
    cStorage: [40],
  },
  // C18 Slimeattikus (mini) — CREATURELOCKER.as:544; beta 10 sets cResource
  {
    id: "C18",
    name: "Slimeattikus (mini)",
    description: "",
    page: 0,
    order: 0,
    index: 0,
    resource: 2048000,
    time: 129600,
    level: 3,
    blocked: true,
    spawnedBy: "C17",
    trainingCosts: [[2560000, 86400], [3840000, 129600], [4096000, 172800], [6250000, 216000], [8500000, 288000]],
    cResource: [18900, 28350, 42525, 63000, 87500, 105000],
    cTime: [500, 450, 400, 350, 300, 250],
    cStorage: [40],
  },
  // C19 Rezghul — CREATURELOCKER.as:570; D7 sets blocked, page, order; beta 10 sets cResource, cTime, resource, trainingCosts
  {
    id: "C19",
    name: "Rezghul",
    description: "This mighty monster can bring fellow monsters back from the dead at will, making Rezghul the perfect addition to any Backyard barrage. ",
    page: 4,
    order: 4,
    index: 17,
    resource: 2048000,
    time: 129600,
    level: 3,
    blocked: false,
    spawnedBy: null,
    trainingCosts: [[9600000, 86400], [11400000, 129600], [13200000, 172800], [15000000, 216000], [16800000, 259200]],
    cResource: [600000],
    cTime: [3000],
    cStorage: [250],
  },
];

/**
 * The Inferno roster, `IC1`..`IC9`: unlocked in the Inferno's Monster Locker
 * (Gobbard, IC9, by clearing Moloch's Pit floor 10 instead) and trained in its
 * Academy for Sulfur, hatched in its Incubators for Magma.
 */
export const INFERNO_MONSTER_CATALOGUE: readonly MonsterEntry[] = [
  // IC1 Spurtz — CREATURELOCKER.as:604
  {
    id: "IC1",
    name: "Spurtz",
    description: "Born in the magma pits that dot the Inferno landscape, Spurtz is a hothead who will attack anything in its path.",
    page: 1,
    order: 1,
    index: 1,
    resource: 2400,
    time: 3600,
    level: 1,
    blocked: false,
    spawnedBy: null,
    trainingCosts: [[2400, 3600], [4800, 7200], [7200, 10800], [9600, 14400], [14400, 21600]],
    cResource: [500, 1000, 2000, 4000, 6000, 10000],
    cTime: [15, 10, 8, 7, 6, 5],
    cStorage: [15],
  },
  // IC2 Zagnoid — CREATURELOCKER.as:629
  {
    id: "IC2",
    name: "Zagnoid",
    description: "Zagnoid may look like a science experiment gone wrong, but it's actually highly adapted to the sulfuric fumes that permeate Inferno. It has a keen sense of smell that leads it directly to defensive towers.",
    page: 1,
    order: 2,
    index: 2,
    resource: 4800,
    time: 14400,
    level: 1,
    blocked: false,
    spawnedBy: null,
    trainingCosts: [[4800, 14400], [9600, 28800], [14400, 43200], [19200, 57600], [28800, 86400]],
    cResource: [2500, 4000, 8000, 12000, 16000, 20000],
    cTime: [15, 16, 16, 16, 16, 16],
    cStorage: [15],
  },
  // IC3 Malphus — CREATURELOCKER.as:679
  {
    id: "IC3",
    name: "Malphus",
    description: "The \"sneaker\" of Inferno, Malphus always looks like it's plotting someone's demise. Its multiple legs enable it to move fast and leap over walls. Protect your harvesters and Resource Pods from this one.",
    page: 2,
    order: 2,
    index: 4,
    resource: 76800,
    time: 64800,
    level: 2,
    blocked: false,
    spawnedBy: null,
    trainingCosts: [[76800, 64800], [153600, 129600], [230400, 194400], [307200, 259200], [460800, 388800]],
    cResource: [3000, 3500, 4100, 4800, 5500, 7000],
    cTime: [100, 100, 90, 90, 90, 90],
    cStorage: [15],
  },
  // IC4 Valgos — CREATURELOCKER.as:653
  {
    id: "IC4",
    name: "Valgos",
    description: "Valgos is made for burrowing through the ashy debris of Inferno. Its massive jaws enable it to crunch through and swallow walls with little effort.",
    page: 2,
    order: 1,
    index: 3,
    resource: 38400,
    time: 64800,
    level: 2,
    blocked: false,
    spawnedBy: null,
    trainingCosts: [[38400, 64800], [76800, 129600], [115200, 194400], [153600, 259200], [230400, 388800]],
    cResource: [31000, 35000, 39000, 44000, 50000, 55000],
    cTime: [450, 350, 250, 225, 195, 195],
    cStorage: [30],
  },
  // IC5 Balthazar — CREATURELOCKER.as:704
  {
    id: "IC5",
    name: "Balthazar",
    description: "Nocturnal by nature, Balthazar thrives in the dark caverns of Inferno. Its wings give it the ability to swoop in on unsuspecting enemies to land deadly attacks.",
    page: 3,
    order: 1,
    index: 5,
    resource: 614400,
    time: 86400,
    level: 3,
    blocked: false,
    spawnedBy: null,
    trainingCosts: [[614400, 86400], [1228800, 172800], [1843200, 259200], [2457600, 345600], [3686400, 518400]],
    cResource: [88000, 104000, 161000, 249000, 327000, 487000],
    cTime: [1800, 1920, 2040, 2160, 2280, 2400],
    cStorage: [40],
  },
  // IC6 Grokus — CREATURELOCKER.as:731
  {
    id: "IC6",
    name: "Grokus",
    description: "Grokus is easily identified by the crystalline structures that protrude from the top of its head. Slow-moving, but powerful, it uses its tentacles to efficiently suck resources from Pods and producers.",
    page: 3,
    order: 2,
    index: 6,
    resource: 1228800,
    time: 86400,
    level: 3,
    blocked: false,
    spawnedBy: null,
    trainingCosts: [[1228800, 86400], [2457600, 172800], [3686400, 259200], [4915200, 345600], [7372800, 518400]],
    cResource: [80000, 105000, 135000, 175000, 210000, 325000],
    cTime: [1800, 1800, 1800, 1800, 1800, 1800],
    cStorage: [50],
  },
  // IC7 Sabnox — CREATURELOCKER.as:755
  {
    id: "IC7",
    name: "Sabnox",
    description: "With heat resistant skin and an aerodynamic body, Sabnox can traverse the magma flows of Inferno as easily as the ashy terrain. Its ability to spit fire from a distance makes it deadly to defensive towers.",
    page: 3,
    order: 3,
    index: 7,
    resource: 2457600,
    time: 172800,
    level: 3,
    blocked: false,
    spawnedBy: null,
    trainingCosts: [[2457600, 172800], [4915200, 345600], [7372800, 518400], [9830400, 691200], [14745600, 1036800]],
    cResource: [60000, 90000, 145000, 200000, 330000, 450000],
    cTime: [1384, 1384, 1384, 1384, 1384, 1384],
    cStorage: [80],
  },
  // IC8 King Wormzer — CREATURELOCKER.as:781
  {
    id: "IC8",
    name: "King Wormzer",
    description: "A highly evolved version of the Wormzer, King Wormzer is uglier and meaner than its cousins. Its burrowing abilities and armored body make it deadly to anything that has the misfortune to get in its way.",
    page: 4,
    order: 1,
    index: 8,
    resource: 4915200,
    time: 259200,
    level: 4,
    blocked: false,
    spawnedBy: null,
    trainingCosts: [[4915200, 259200], [7268000, 518400], [9296000, 777600], [13624000, 1036800], [19248000, 1555200]],
    cResource: [425000, 476000, 580000, 700000, 910000, 1204000],
    cTime: [2700],
    cStorage: [100],
  },
  // IC9 Gobbard — revamp (beta 12, owner, 13 Dec 2026)
  {
    id: "IC9",
    name: "Gobbard",
    description: "A siege-mortar toad from the floor of Moloch's Pit. Gobbard gulps magma into its throat pouch and lobs it in a high arc over walls at any building up to 280 away; the blob splashes whatever stands next to where it lands. Slow and soft up close: keep it behind the front.",
    page: 4,
    order: 2,
    index: 9,
    resource: 0,
    time: 0,
    level: 1,
    blocked: false,
    spawnedBy: null,
    trainingCosts: [],
    cResource: [90000],
    cTime: [1800],
    cStorage: [80],
    pitFloor: 10,
  },
];

export const LAB_ABILITIES: readonly LabAbility[] = [
  // C1 Pokey — revamp (owner, 2 Nov 2026)
  {
    id: "C1",
    order: 1,
    name: "Swarm",
    effectLabel: "Swarm Attack Speed",
    description: "When 5 or more Pokeys attack the same target, each one attacks faster.",
    upgradeDescription: "Swarming Pokeys attack even faster.",
    costs: [[24000, 86400], [36000, 86400], [54000, 86400]],
    effect: [0.1, 0.2, 0.3],
  },
  // C2 Octo-ooze — revamp (owner, 2 Nov 2026)
  {
    id: "C2",
    order: 2,
    name: "Weakening Ooze",
    effectLabel: "Killer's Damage Cut",
    description: "Whatever kills Octo-ooze is covered in ooze and deals less damage for 5 seconds.",
    upgradeDescription: "The ooze weakens the killer more.",
    costs: [[32000, 86400], [48000, 86400], [72000, 86400]],
    effect: [0.05, 0.1, 0.15],
  },
  // C3 Bolt — MONSTERLAB.as:78
  {
    id: "C3",
    order: 3,
    name: "Teleportation",
    effectLabel: "Blink Range",
    description: "Adds the ability to blink increasing speed.",
    upgradeDescription: "Blinks faster and more frequently.",
    costs: [[48000, 86400], [72000, 86400], [108000, 86400]],
    effect: [150, 300, 450],
  },
  // C4 Fink — MONSTERLAB.as:89
  {
    id: "C4",
    order: 4,
    name: "Claws",
    effectLabel: "Extra Target(s)",
    description: "Fink uses all of his claws to slaughter multiple buildings and monsters surrounding him.",
    upgradeDescription: "Fink can attack more targets simultaneously.",
    costs: [[96000, 108000], [128000, 108000], [144000, 108000]],
    effect: [1, 2, 3],
  },
  // C6 Ichi — revamp (owner, 2 Nov 2026)
  {
    id: "C6",
    order: 5,
    name: "Thorns",
    effectLabel: "Damage Reflected",
    description: "Ichi reflects part of the damage it takes back at whatever hit it.",
    upgradeDescription: "Ichi reflects more of the damage it takes.",
    costs: [[500000, 108000], [750000, 108000], [1125000, 108000]],
    effect: [0.07, 0.1, 0.13],
  },
  // C7 Bandito — MONSTERLAB.as:100
  {
    id: "C7",
    order: 6,
    name: "Whirlwind",
    effectLabel: "Whirlwind",
    description: "Attacks multiple enemies around him.",
    upgradeDescription: "Attacks multiple enemies around him.",
    costs: [[1000000, 115200], [1500000, 115200], [2000000, 115200]],
    effect: [1, 1.5, 2],
  },
  // C8 Fang — MONSTERLAB.as:111
  {
    id: "C8",
    order: 7,
    name: "Venom",
    effectLabel: "Venom Damage",
    description: "Fang injects venom into the veins of his enemies, which continues to cause damage well after the bite.",
    upgradeDescription: "Increases potency of Fang's venom, causing more damage over time.",
    costs: [[2000000, 129600], [3000000, 129600], [4500000, 129600]],
    effect: [0.1, 0.2, 0.3],
  },
  // C5 Eye-ra — MONSTERLAB.as:122
  {
    id: "C5",
    order: 8,
    name: "Airburst",
    effectLabel: "Airburst Bonus",
    description: "Eye-ra launches himself up dealing partial damage to air units and increased splash range and damage to ground targets.",
    upgradeDescription: "Increases Eye-ra's damage and ground splash radius.",
    costs: [[3560000, 172800], [4120000, 194400], [5120000, 216000]],
    effect: [0.2, 0.3, 0.4],
  },
  // C9 Brain — MONSTERLAB.as:133
  {
    id: "C9",
    order: 9,
    name: "Invisibility",
    effectLabel: "s Cloak Delay",
    description: "Gives the Brain the ability to turn invisible causing towers not to attack it.",
    upgradeDescription: "Increases the duration of invisibility.",
    costs: [[3000000, 172800], [4500000, 172800], [6000000, 172800]],
    effect: [0, 4, 8],
  },
  // C10 Crabatron — revamp (owner, 2 Nov 2026)
  {
    id: "C10",
    order: 10,
    name: "Critical Hits",
    effectLabel: "Critical Hit Chance",
    description: "Crabatron's hits have a chance to do double damage.",
    upgradeDescription: "Raises the chance of a critical hit.",
    costs: [[5000000, 216000], [7500000, 216000], [11250000, 216000]],
    effect: [0.1, 0.15, 0.2],
  },
  // C17 Slimeattikus — revamp (beta 7, owner, 6 Nov 2026)
  {
    id: "C17",
    order: 11,
    name: "Split",
    effectLabel: "Split Copies",
    description: "When it dies, it splits into smaller copies of itself.",
    upgradeDescription: "More copies, or tougher ones.",
    costs: [[6000000, 216000], [9000000, 216000], [13500000, 216000]],
    effect: [0.25, 0.35, 0.35],
  },
  // C11 Project X — MONSTERLAB.as:144
  {
    id: "C11",
    order: 12,
    name: "Acid Spores",
    effectLabel: "Acid Damage",
    description: "Adds the ability to unleash acid when the Project X dies.",
    upgradeDescription: "Add more damage from acid.",
    costs: [[8000000, 259200], [12000000, 259200], [18000000, 259200]],
    effect: [1, 2, 3],
  },
  // C13 Wormzer — MONSTERLAB.as:166
  {
    id: "C13",
    order: 13,
    name: "Splash Damage",
    effectLabel: "Splash Damage",
    description: "Adds the ability to do extra splash damage when Wormzer pops up.",
    upgradeDescription: "Additional damage when popping up.",
    costs: [[10000000, 345600], [15000000, 345600], [22500000, 345600]],
    effect: [1, 2, 3],
  },
  // C14 Teratorn — MONSTERLAB.as:177
  {
    id: "C14",
    order: 14,
    name: "Ricochet",
    effectLabel: "Fireball Bounces",
    description: "Adds the ability for attacks to bounce off of buildings doing damage to multiple targets.",
    upgradeDescription: "Increases the number of targets struck.",
    costs: [[12000000, 432000], [18000000, 432000], [27000000, 432000]],
    effect: [1, 2, 3],
  },
  // C12 D.A.V.E. — MONSTERLAB.as:155
  {
    id: "C12",
    order: 15,
    name: "Rockets",
    effectLabel: "Rocket Range",
    description: "Gives D.A.V.E. the ability to fire rockets increasing the damage he does.",
    upgradeDescription: "Increases the range of DAVES rockets.",
    costs: [[15000000, 518400], [22500000, 518400], [33750000, 518400]],
    effect: [140, 180, 220],
  },
];

/**
 * The Infernal Monster Lab's abilities (beta 9, owner, 21 Nov 2026), one per
 * Inferno monster, researched in the Inferno yard's Lab for Sulfur. Balthazar
 * (IC5) has two ranks; the others three.
 */
export const INFERNO_LAB_ABILITIES: readonly LabAbility[] = [
  // IC1 Spurtz — revamp (beta 9, owner, 21 Nov 2026)
  {
    id: "IC1",
    order: 1,
    name: "Fury",
    effectLabel: "Most Speed and Damage",
    description: "Spurtz gets faster and hits harder every second it fights.",
    upgradeDescription: "Spurtz builds up its fury faster and further.",
    costs: [[25000, 86400], [37500, 86400], [56250, 86400]],
    effect: [0.05, 0.08, 0.2],
  },
  // IC2 Zagnoid — revamp (beta 9, owner, 21 Nov 2026)
  {
    id: "IC2",
    order: 2,
    name: "Regeneration",
    effectLabel: "Health Healed per Second",
    description: "Zagnoid heals a little of its health every second.",
    upgradeDescription: "Zagnoid heals faster.",
    costs: [[50000, 86400], [75000, 86400], [112500, 86400]],
    effect: [0.01, 0.015, 0.02],
  },
  // IC3 Malphus — revamp (beta 9, owner, 21 Nov 2026)
  {
    id: "IC3",
    order: 3,
    name: "Dodge",
    effectLabel: "Dodge Chance",
    description: "Malphus has a chance to dodge any hit: towers, monsters, traps and splashes.",
    upgradeDescription: "Malphus dodges more often.",
    costs: [[400000, 108000], [600000, 108000], [900000, 108000]],
    effect: [0.1, 0.2, 0.3],
  },
  // IC4 Valgos — revamp (beta 9, owner, 21 Nov 2026)
  {
    id: "IC4",
    order: 4,
    name: "Wall Crusher",
    effectLabel: "Extra Walls Hit",
    description: "Each blow Valgos lands on a wall also hits other walls next to it.",
    upgradeDescription: "Valgos hits more walls at once.",
    costs: [[800000, 108000], [1200000, 108000], [1800000, 108000]],
    effect: [1, 2, 3],
  },
  // IC5 Balthazar — revamp (beta 9, owner, 21 Nov 2026)
  {
    id: "IC5",
    order: 5,
    name: "Monster Hunter",
    effectLabel: "Damage to Monsters",
    description: "Balthazar hits monsters harder.",
    upgradeDescription: "Balthazar hits monsters even harder.",
    costs: [[2000000, 172800], [3000000, 172800]],
    effect: [2, 3],
  },
  // IC6 Grokus — revamp (beta 9, owner, 21 Nov 2026)
  {
    id: "IC6",
    order: 6,
    name: "Shockwave",
    effectLabel: "Splash on Buildings",
    description: "Grokus's blows shake the buildings around its target too.",
    upgradeDescription: "A bigger, stronger shockwave.",
    costs: [[3000000, 216000], [4500000, 216000], [6750000, 216000]],
    effect: [0.3, 0.45, 0.6],
  },
  // IC7 Sabnox — revamp (beta 9, owner, 21 Nov 2026)
  {
    id: "IC7",
    order: 7,
    name: "Burn",
    effectLabel: "Burn per Second",
    description: "Sabnox sets what it hits on fire for 4 seconds. A new hit restarts the fire; fires do not stack.",
    upgradeDescription: "Sabnox's fire burns hotter.",
    costs: [[4500000, 259200], [6750000, 259200], [10125000, 259200]],
    effect: [0.1, 0.2, 0.3],
  },
  // IC8 King Wormzer — revamp (beta 9, owner, 21 Nov 2026)
  {
    id: "IC8",
    order: 8,
    name: "Quake Splash",
    effectLabel: "Splash Damage",
    description: "King Wormzer's blows splash the buildings around it.",
    upgradeDescription: "A wider, stronger splash.",
    costs: [[6000000, 345600], [9000000, 345600], [13500000, 345600]],
    effect: [1, 2, 4],
  },
];

const MONSTERS_BY_ID: ReadonlyMap<string, MonsterEntry> = new Map(
  [...MONSTER_CATALOGUE, ...INFERNO_MONSTER_CATALOGUE].map((entry) => [entry.id, entry]),
);

const ABILITIES_BY_ID: ReadonlyMap<string, LabAbility> = new Map(
  [...LAB_ABILITIES, ...INFERNO_LAB_ABILITIES].map((ability) => [ability.id, ability]),
);

/**
 * The catalogue entry for `id`, surface or Inferno, or undefined for an id in
 * neither (C200, junk).
 */
export const monsterEntry = (id: string): MonsterEntry | undefined => MONSTERS_BY_ID.get(id);

/** The lab ability for `id`, or undefined for the monsters that have none. */
export const labAbility = (id: string): LabAbility | undefined => ABILITIES_BY_ID.get(id);

/**
 * Orders monsters as the hatchery and housing lists do: by `index`, ties broken
 * by locker page and order (C9 before C17).
 */
export const compareListOrder = (a: MonsterEntry, b: MonsterEntry): number =>
  a.index - b.index || a.page - b.page || a.order - b.order;

/** Every monster a player can unlock, hatch and house, in list order. */
export const LISTED_MONSTERS: readonly MonsterEntry[] = MONSTER_CATALOGUE.filter(
  (entry) => !entry.blocked,
).sort(compareListOrder);

/** True for a surface monster a player can unlock, hatch and house. */
export const isListed = (id: string): boolean =>
  !isInfernoMonster(id) && monsterEntry(id)?.blocked === false;

/** True for an Inferno roster id (`IC…`), known to the catalogue or not. */
export const isInfernoMonster = (id: string): boolean => /^IC\d+$/.test(id);

/** Every Inferno monster, in list order (`index`). */
export const INFERNO_LISTED_MONSTERS: readonly MonsterEntry[] = [
  ...INFERNO_MONSTER_CATALOGUE,
].sort(compareListOrder);

/** True for an Inferno monster a player can unlock, hatch and house in the Inferno. */
export const isInfernoListed = (id: string): boolean =>
  isInfernoMonster(id) && monsterEntry(id) !== undefined;

/**
 * The value of a per-level ladder at academy `level`: `ladder[level - 1]`,
 * clamped to the last entry when the level runs past the ladder, as
 * `CREATURES.GetProperty` does (`client/scripts/CREATURES.as:74-80`). A level
 * below 1 reads as 1.
 */
export const atLevel = (ladder: readonly number[], level: number): number => {
  const clamped = Math.min(Math.max(Math.trunc(level), 1), ladder.length);
  return ladder[clamped - 1] ?? 0;
};

/** Goo to hatch one `id` at academy `level`; undefined for an unknown id. */
export const hatchCost = (id: string, level: number): number | undefined => {
  const entry = monsterEntry(id);
  return entry && atLevel(entry.cResource, level);
};

/** Seconds to hatch one `id` at academy `level`; undefined for an unknown id. */
export const hatchTime = (id: string, level: number): number | undefined => {
  const entry = monsterEntry(id);
  return entry && atLevel(entry.cTime, level);
};

/** Housing space one `id` takes at academy `level`; undefined for an unknown id. */
export const housingSpace = (id: string, level: number): number | undefined => {
  const entry = monsterEntry(id);
  return entry && atLevel(entry.cStorage, level);
};

/** The highest academy level `id` can reach; 0 for an unknown id. */
export const maxTrainingLevel = (id: string): number => {
  const entry = monsterEntry(id);
  return entry ? entry.trainingCosts.length + 1 : 0;
};

/**
 * What training `id` from academy `level` to `level + 1` costs, or undefined
 * when it is already at its highest level or the id is unknown.
 */
export const trainingStep = (id: string, level: number): PaidStep | undefined =>
  monsterEntry(id)?.trainingCosts[level - 1];

/** What researching rank `rank` (1-3) of `id`'s lab ability costs, or undefined. */
export const labStep = (id: string, rank: number): PaidStep | undefined =>
  labAbility(id)?.costs[rank - 1];
