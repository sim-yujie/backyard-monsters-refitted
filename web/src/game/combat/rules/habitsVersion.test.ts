import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { replayAttack } from "./replay.js";
import type { CombatBuildingDataMap, FlingLog } from "./types.js";

/**
 * Patch 9.3: Korath's habit row changed (his quake habit could never wake;
 * owner, 29 Nov 2026), so his old row is kept for logs stamped `hv` 1
 * (`habits.ts`, `OLDER_ROWS`). These are Korath battles stamped `hv` 1,
 * each fingerprinted on the rules before the change (origin/main, beta 9.2):
 * they must play to exactly the same outcome, checkpoints and lessons
 * included, after it.
 */

const KORATH = 4;
const RESOURCES = { r1: 1_000_000, r2: 1_000_000, r3: 0, r4: 0 };

const harvester = (id: number, x: number, y: number) => ({ id, t: 1, l: 5, X: x, Y: y, st: 5000 });
const sniper = (id: number, x: number, y: number, l = 1) => ({ id, t: 21, l, X: x, Y: y });

/** Packed harvesters away from a lone one, towers either side, an Aerial Defense. */
const MIXED: CombatBuildingDataMap = {
  "1": harvester(1, 200, 200),
  "2": harvester(2, -300, -300),
  "3": harvester(3, -390, -300),
  "4": harvester(4, -300, -390),
  "5": harvester(5, -390, -390),
  "6": sniper(6, -200, 260, 3),
  "7": sniper(7, 300, -150),
  "8": { id: 8, t: 14, l: 3, X: 120, Y: -260 },
  "9": { id: 9, t: 6, l: 2, X: 0, Y: 380 },
};

/** Where each habit changes the pick (`habits.test.ts`). */
const PACKED: CombatBuildingDataMap = {
  "1": harvester(1, 200, 200),
  "2": harvester(2, -300, -300),
  "3": harvester(3, -390, -300),
  "4": harvester(4, -300, -390),
  "5": harvester(5, -390, -390),
};
const TOWERS: CombatBuildingDataMap = { "1": sniper(1, -200, -200), "2": sniper(2, 180, 180) };
const SPREAD: CombatBuildingDataMap = {
  "1": harvester(1, 40, 40),
  "2": sniper(2, 300, 300),
  "3": harvester(3, -380, -380),
};
const COVERED: CombatBuildingDataMap = {
  "1": { id: 1, t: 14, l: 5, X: 250, Y: 250 },
  "2": sniper(2, 400, 300, 5),
  "3": harvester(3, -380, -380),
};

interface Case {
  readonly name: string;
  readonly yard: CombatBuildingDataMap;
  readonly stance: "offensive" | "defensive" | "hybrid";
  readonly h: Record<string, number>;
  readonly level: number;
  readonly power?: number;
  readonly hp?: number;
  readonly army?: boolean;
}

const CASES: readonly Case[] = [
  { name: "hybrid quake, with his quake", yard: PACKED, stance: "hybrid", h: { quake: 150 }, level: 5, power: 3 },
  {
    name: "hybrid quake beside the rest",
    yard: MIXED,
    stance: "hybrid",
    h: { quake: 75, tower: -75, hall: 75, loot: 75 },
    level: 5,
    power: 3,
  },
  { name: "hybrid, no power (live)", yard: MIXED, stance: "hybrid", h: { hall: 75, loot: 75, tower: -75 }, level: 2 },
  {
    name: "offensive quake, gun, aerial",
    yard: MIXED,
    stance: "offensive",
    h: { quake: 100, gun: 100, aerial: 100 },
    level: 6,
    power: 3,
    army: true,
  },
  { name: "offensive guard (not in the old row)", yard: TOWERS, stance: "offensive", h: { guard: 100 }, level: 2, army: true },
  {
    name: "defensive guard and quake",
    yard: PACKED,
    stance: "defensive",
    h: { guard: 50, quake: 150 },
    level: 5,
    power: 3,
  },
  { name: "defensive near (not in the old row)", yard: SPREAD, stance: "defensive", h: { near: 100 }, level: 2, hp: 600 },
  { name: "hybrid careful (not in the old row)", yard: COVERED, stance: "hybrid", h: { careful: 150 }, level: 2, hp: 1000 },
];

const logOf = (fight: Case): FlingLog => ({
  v: 1,
  seed: 93001,
  events: [
    ...(fight.army ? [{ kind: "fling" as const, t: 0, x: 330, y: 330, r: 50, monsters: { C1: 10 } }] : []),
    {
      kind: "fling" as const,
      t: fight.army ? 200 : 0,
      x: 0,
      y: 0,
      r: 100,
      monsters: {},
      champion: {
        t: KORATH,
        l: fight.level,
        ...(fight.power ? { pl: fight.power } : {}),
        s: fight.stance,
        hv: 1,
        h: fight.h,
        ...(fight.hp ? { hp: fight.hp } : {}),
      },
    },
  ],
});

const fingerprint = (fight: Case): string => {
  const outcome = replayAttack({
    buildingdata: fight.yard,
    buildinghealthdata: {},
    resources: RESOURCES,
    log: logOf(fight),
    tailTicks: 6000,
    learn: true,
    // Fought on 9.2's rules, before patch 9.6 took Korath's powers away.
    powerlessKorath: false,
  });
  return createHash("sha256").update(JSON.stringify(outcome)).digest("hex").slice(0, 16);
};

/** Fingerprinted on origin/main (v2.0.0-beta.9.2), before Korath's row changed. */
const GOLDEN: Readonly<Record<string, string>> = {
  "hybrid quake, with his quake": "b65068e29bf6a9c1",
  "hybrid quake beside the rest": "5373c8b37a860aaa",
  "hybrid, no power (live)": "7fdcf208e5790be5",
  "offensive quake, gun, aerial": "2aba54d4812f201e",
  "offensive guard (not in the old row)": "05cdd05cb75b8bdd",
  "defensive guard and quake": "284adcb8425b608e",
  "defensive near (not in the old row)": "f501f4d4d030e663",
  "hybrid careful (not in the old row)": "3e89960559593f41",
};

describe("Korath logs stamped hv 1 replay as fought (patch 9.3)", () => {
  for (const fight of CASES) {
    it(fight.name, () => {
      expect(fingerprint(fight)).toBe(GOLDEN[fight.name]);
    });
  }
});
