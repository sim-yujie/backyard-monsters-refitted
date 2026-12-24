/**
 * Event yard attack check (beta 12, brukkarg-play): fights real armies
 * against the Brukkarg War yards, offline, with the server's attack replay
 * (`replayAttack`), and prints how many attacks each army needs to bring
 * the yard to 90% damage (`yardWon`; Brukkarg War, beta 13), the yard's
 * damage carried from one attack to the next as the event keeps it for a day
 * (`yardStore.ts`).
 *
 *   bun src/scripts/yard-attack-sim.ts <armies.jsonl> [--yards 901,902] [--attacks 6] [--rules now|no-mist|before]
 *
 * `--rules no-mist` leaves the poison mist out; `before` is beta 12's event:
 * won when the Town Hall falls, with no powers, no Strangler Vine and no
 * scrambled copy. To try other numbers, which change nothing in the game:
 * `--mist 0.025` sets the poison's share, `--win hall|damage` the rule a yard
 * is beaten by, `--vines no` leaves the Strangler Vines out, and `--towers same`
 * keeps the fifth yard's towers at their own level.
 *
 * `armies.jsonl`: one JSON object per line: `attacker`, `th`, `monsters`
 * (`{ C2: { f: 67, l: 5 } }`, flung count and level) and `champions`
 * (`[{ c: "G3", l: 2 }]`), as `bym.monster_usage` keeps them. Each attacker's
 * biggest army is used. The army lands in one spot outside the yard on the
 * side that does best (of four), one fling per Flinger load, a second apart.
 * A tuning aid only: it touches no database and plays simpler than a person.
 */
import { readFileSync } from "node:fs";

import {
  academyRanks,
  brukkargPowersOf,
  defenderForcesOf,
  replayAttack,
  ROOT_TOWER_TYPE,
  TICKS_PER_SECOND,
  VICTORY_THRESHOLD,
  type FlingEvent,
} from "../game-rules/combat/index.js";
import { MONSTER_PROPS } from "../game-rules/combat/combatStatsData.js";
import { EVENT_YARDS_MAP } from "../game-data/tribes/events/index.js";
import { copyOfOwnYard } from "../services/events/yards/ownYardCopy.js";
import type { SaveData } from "../types/EntityData.js";

const TOWN_HALL = 14;

interface ArmyLine {
  attacker: number;
  th: number;
  monsters: Record<string, { f: number; l: number }>;
  champions?: { c: string; l: number }[];
  academy?: unknown;
}

const arg = (name: string, fallback: string): string => {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] : fallback;
};

const sizeOf = (id: string): number => (MONSTER_PROPS as Record<string, { props: { cStorage?: readonly number[] } }>)[id]?.props.cStorage?.[0] ?? 10;

/** Housing an army takes. */
export const armySpace = (army: ArmyLine): number =>
  Object.entries(army.monsters).reduce((sum, [id, row]) => sum + row.f * sizeOf(id), 0);

/** The four drop spots: just outside the yard's buildings on each side of its Town Hall. */
const dropSpots = (yard: SaveData): { x: number; y: number }[] => {
  const buildings = Object.values(yard.buildingdata as Record<string, { X: number; Y: number; t: number }>);
  const hall = buildings.find((b) => b.t === TOWN_HALL) ?? { X: 0, Y: 0 };
  const reach = Math.max(...buildings.map((b) => Math.hypot(b.X - hall.X, b.Y - hall.Y)));
  return [0, 90, 180, 270].map((deg) => {
    const rad = (deg * Math.PI) / 180;
    return { x: Math.round(hall.X + Math.cos(rad) * (reach + 80)), y: Math.round(hall.Y + Math.sin(rad) * (reach + 80)) };
  });
};

/** One ordinary champion (an owned Krampus is one, G7) and Krallen (G5) on top, as the game lets go (`AttackSession.championBlock`). */
const championsSent = (army: ArmyLine): { c: string; l: number }[] => {
  const all = army.champions ?? [];
  return [all.find((one) => /^G[1-47]$/.test(one.c)), all.find((one) => one.c === "G5")].filter((one) => one !== undefined);
};

/** The fling log: the army in Flinger-sized loads, a second apart, then the champions. */
const flingLog = (army: ArmyLine, at: { x: number; y: number }, load: number) => {
  const events: FlingEvent[] = [];
  let t = 0;
  for (const [id, row] of Object.entries(army.monsters)) {
    let left = row.f;
    const per = Math.max(1, Math.floor(load / sizeOf(id)));
    while (left > 0) {
      const n = Math.min(per, left);
      events.push({ kind: "fling", t, x: at.x, y: at.y, r: Math.max(200, (n * sizeOf(id)) / 4) / 2, monsters: { [id]: n } });
      left -= n;
      t += TICKS_PER_SECOND;
    }
  }
  for (const champ of championsSent(army)) {
    events.push({ kind: "fling", t, x: at.x, y: at.y, r: 100, monsters: {}, champion: { t: Number(champ.c.slice(1)), l: champ.l } });
    t += TICKS_PER_SECOND;
  }
  return { v: 1 as const, seed: 4242, events };
};

type SimRules = "now" | "no-mist" | "before";

/** What a run changes from its rules. */
interface SimTweaks {
  readonly mist?: number;
  readonly win?: "hall" | "damage";
  readonly vines?: boolean;
}

/** A yard as beta 12 had it: no Strangler Vine. */
const withoutVines = (yard: SaveData): SaveData => ({
  ...yard,
  buildingdata: Object.fromEntries(
    Object.entries(yard.buildingdata as Record<string, { t: number }>).filter(([, b]) => b.t !== ROOT_TOWER_TYPE),
  ),
}) as SaveData;

/** Attacks needed to win the yard (null: not within `max`), and the damage after each. */
export const attacksToWin = (served: SaveData, army: ArmyLine, max: number, rules: SimRules = "now", tweaks: SimTweaks = {}, load = 400) => {
  const yard = (tweaks.vines ?? rules !== "before") ? served : withoutVines(served);
  const win = tweaks.win ?? (rules === "before" ? "hall" : "damage");
  const { mist: own, ...towers } = brukkargPowersOf(served.baseid) ?? {};
  const mist = tweaks.mist ?? own;
  const powers = rules === "before" ? undefined : rules === "no-mist" || !mist ? towers : { ...towers, mist };
  const forces = defenderForcesOf({ buildingdata: yard.buildingdata, academy: (yard as { academy?: unknown }).academy, champion: yard.champion });
  const levels = Object.fromEntries(Object.entries(army.monsters).map(([id, row]) => [id, row.l]));
  const hallId = Number(Object.entries(yard.buildingdata as Record<string, { t: number }>).find(([, b]) => b.t === TOWN_HALL)?.[0]);
  let health: Record<string, number> = {};
  const damages: number[] = [];
  for (let attack = 1; attack <= max; attack += 1) {
    let best: { health: Record<string, number>; damage: number; fell: boolean } | null = null;
    for (const spot of dropSpots(yard)) {
      const outcome = replayAttack({
        buildingdata: yard.buildingdata as never,
        buildinghealthdata: health as never,
        resources: yard.resources as never,
        kind: "tribe",
        log: flingLog(army, spot, load),
        levels,
        ranks: academyRanks(army.academy),
        bunkers: forces.bunkers,
        defenderLevels: forces.defenderLevels,
        ...(forces.defenderRanks ? { defenderRanks: forces.defenderRanks } : {}),
        defenderChampions: forces.defenderChampions,
        ...(powers ? { brukkarg: powers } : {}),
      });
      const fell =
        win === "hall"
          ? outcome.destroyedIds.includes(hallId) || (health as Record<string, number>)[hallId] === 0
          : outcome.damage >= VICTORY_THRESHOLD;
      if (!best || (fell && !best.fell) || (fell === best.fell && outcome.damage > best.damage)) {
        best = { health: outcome.health as Record<string, number>, damage: outcome.damage, fell };
      }
    }
    damages.push(best!.damage);
    if (best!.fell) return { attacks: attack, damages };
    health = best!.health;
  }
  return { attacks: null, damages };
};

if (import.meta.main) {
  const lines = readFileSync(process.argv[2], "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as ArmyLine);
  const yards = arg("yards", "901,902,903,904").split(",");
  const max = Number(arg("attacks", "6"));
  const [mist, win, vines] = [arg("mist", ""), arg("win", ""), arg("vines", "")];
  const tweaks: SimTweaks = {
    ...(mist ? { mist: Number(mist) } : {}),
    ...(win ? { win: win as "hall" | "damage" } : {}),
    ...(vines ? { vines: vines !== "no" } : {}),
  };
  const rules = arg("rules", "now") as SimRules;
  // Another set of yards to try (a data file exporting \`brukkargBases\`), for before/after runs.
  const other = arg("module", "");
  const yardMap: ReadonlyMap<string, SaveData> = other
    ? new Map(((await import(other)) as { brukkargBases: SaveData[] }).brukkargBases.map((yard) => [String(yard.baseid), yard]))
    : EVENT_YARDS_MAP;
  const [shard, shards] = arg("shard", "0/1").split("/").map(Number);
  // Each attacker's biggest army.
  const biggest = new Map<number, ArmyLine>();
  for (const line of lines) {
    const had = biggest.get(line.attacker);
    if (!had || armySpace(line) > armySpace(had)) biggest.set(line.attacker, line);
  }
  // `--copy <yards.jsonl>`: the fifth yard, each attacker's own yard as the event copies it.
  const copyFile = arg("copy", "");
  const ownYards = new Map<number, SaveData>();
  if (copyFile) {
    for (const line of readFileSync(copyFile, "utf8").split("\n").filter(Boolean)) {
      const own = JSON.parse(line) as { userid: number; buildingdata: Record<string, Record<string, unknown>>; academy: unknown; champion: unknown };
      const plain = Object.fromEntries(Object.entries(own.buildingdata).map(([id, b]) => [id, { ...b, st: undefined }]));
      const save = { buildingdata: plain, academy: own.academy, champion: own.champion, resources: {} } as unknown as SaveData;
      const copy = structuredClone(rules === "before" ? save : copyOfOwnYard({ baseid: "905" } as SaveData, save as never)) as SaveData;
      if (arg("towers", "") === "same") {
        for (const [id, b] of Object.entries(copy.buildingdata as Record<string, { t: number; l?: number }>)) {
          const was = own.buildingdata[id];
          if (was && b.t !== TOWN_HALL) b.l = Math.max(1, Number(was.l ?? 1));
        }
      }
      ownYards.set(own.userid, { ...copy, baseid: "905" } as SaveData);
    }
  }
  [...biggest.values()].forEach((army, index) => {
    if (index % shards !== shard) return;
    if (Number(arg("minth", "0")) > army.th) return;
    const row: Record<string, unknown> = { attacker: army.attacker, th: army.th, space: armySpace(army) };
    if (copyFile) {
      const own = ownYards.get(army.attacker);
      if (!own) return;
      row["905"] = attacksToWin(own, army, max, rules, tweaks).attacks;
      console.log(JSON.stringify(row));
      return;
    }
    for (const id of yards) {
      const yard = yardMap.get(id)!;
      row[id] = attacksToWin(yard, army, max, rules, tweaks).attacks;
    }
    console.log(JSON.stringify(row));
  });
}
