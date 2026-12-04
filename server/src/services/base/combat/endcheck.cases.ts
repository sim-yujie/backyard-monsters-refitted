import { readFileSync, readdirSync } from "node:fs";
import type { AbandonedInput } from "./abandonedAttack.js";
const fixtures = new URL("../../../../../web/test/fixtures/", import.meta.url);
const read = (name: string) =>
  JSON.parse(readFileSync(new URL(name, fixtures), "utf8"));
const sandbox = read("baseload-sandbox-yard.json");
export const goldenCases = readdirSync(new URL("combat/", fixtures))
  .filter((n) => n.endsWith(".json"))
  .map((name) => {
    const f = read(`combat/${name}`);
    const source = f.yard === "sandbox" ? sandbox.buildingdata : f.yard;
    const input: AbandonedInput = {
      defender: {
        type: f.kind,
        kind: f.kind,
        buildingdata: Object.fromEntries(
          Object.entries(source).filter(
            ([id]) => !f.without?.includes(Number(id)),
          ),
        ) as never,
        buildinghealthdata:
          f.yard === "sandbox" ? sandbox.buildinghealthdata : f.health,
        resources: f.yard === "sandbox" ? sandbox.resources : f.resources,
        height: f.height,
      },
      attacker: {
        academy: Object.fromEntries(
          Object.entries(f.levels).map(([id, level]) => [
            id,
            { level, powerup: f.ranks?.[id] ?? 0 },
          ]),
        ),
        champion: [],
        siege: null,
      },
      log: f.log,
      tick: 33600,
      declareWar: false,
      playerLevel: f.playerLevel,
      fightOn: true,
      defence: f.defence
        ? {
            bunkers: {},
            defenderLevels: {},
            defenderChampions: [],
            ...f.defence,
          }
        : undefined,
      fallenBefore: f.log.events.map((_: unknown, i: number) => i),
    };
    return { name, input, fixture: f };
  });
export function randomCase(seed: number): AbandonedInput {
  let state = seed;
  const roll = (n: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state % n;
  };
  const buildingdata: Record<
    string,
    {
      id: number;
      t: number;
      l: number;
      X: number;
      Y: number;
      st: number;
      fort: number;
    }
  > = {};
  const health: Record<string, number> = {};
  const types = [1, 20, 21, 24, 117, 53, 17, 7, 6, 14];
  for (let i = 1; i <= 4 + roll(9); i++) {
    buildingdata[i] = {
      id: i,
      t: types[roll(types.length)]!,
      l: 1 + roll(6),
      X: roll(6) * 100,
      Y: roll(6) * 100,
      st: 10000,
      fort: roll(3),
    };
    if (roll(2)) health[i] = [0, 0.4, 0.5, 1.9, 500.7, 2000][roll(6)]!;
  }
  const monsters = ["C1", "C6", "C12", "C17", "C19", "C20", "C23"];
  const events: AbandonedInput["log"]["events"][number][] = [];
  if (seed % 16 !== 0) {
    events.push({
      kind: "fling",
      t: seed % 3,
      x: 150,
      y: 150,
      r: 100,
      monsters: { [monsters[roll(monsters.length)]!]: 1 + roll(12), C1: 10 },
    });
    events.push({ kind: "bomb", t: seed % 3, x: 100, y: 100, id: "pb1" });
    if (seed % 5 === 0) events.push({ kind: "retreat", t: 20 + roll(200) });
  }
  return {
    defender: {
      type: "main",
      buildingdata,
      buildinghealthdata: health,
      resources: { r1: 100000, r2: 100000, r3: 100000, r4: 100000 },
    },
    attacker: {
      academy: Object.fromEntries(
        monsters.map((id) => [id, { level: 1 + roll(5), powerup: roll(4) }]),
      ),
      champion: [],
      siege: null,
    },
    log: { v: 1, seed, events },
    tick: 33600,
    fightOn: true,
    declareWar: false,
    wholeHealth: seed % 2 === 0,
    wholeZombieHealth: seed % 3 === 0,
    fallenBefore: events.map((_, i) => i),
  };
}
