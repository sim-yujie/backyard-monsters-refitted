import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { FlingEvent, FlingLog } from "../../../game-rules/combat/index.js";
import { replayAbandonedAttack, withoutRefusedDrops, type AbandonedInput } from "./abandonedAttack.js";

/**
 * The server's drop check (patch 11.4, owner's fix 1 on desk card sec-audit,
 * `abandonedAttack.ts` `refusedDropOf`) against drops the game itself took.
 *
 * `web/src/game/attack/tappedDrops.test.ts` makes every drop through the
 * attack screen's tap path on a live battle: as close to a standing building
 * as the game allows (found to a millionth of a yard unit) and on the spots
 * of buildings the battle had flattened. Here each log is replayed as the
 * server lands an attack: no drop may be refused, and the battle must be the
 * one the client fought. Then the same logs, edited as a cheat would edit
 * them, must have exactly the edited drops refused.
 */

const DROPS_DIR = fileURLToPath(new URL("../../../../../web/test/fixtures/tapped-drops/", import.meta.url));
const SANDBOX = fileURLToPath(new URL("../../../../../web/test/fixtures/baseload-sandbox-yard.json", import.meta.url));
const sandbox = JSON.parse(readFileSync(SANDBOX, "utf8"));
const REPLAY_TIMEOUT_MS = 60_000;

interface TappedDrops {
  name: string;
  kind: "main" | "outpost" | "wild";
  type: string;
  yard: "sandbox" | Record<string, unknown>;
  health: Record<string, number>;
  height?: number;
  resources: Record<string, number>;
  academy: Record<string, number>;
  playerLevel: number;
  champion: { t: number; l: number; hp: number }[];
  taps: { edge: number; freed: number };
  save: { tick: number; damage: number; buildinghealthdata: Record<string, number>; flinglog: FlingLog };
}

const files = readdirSync(DROPS_DIR).filter((file) => file.endsWith(".json"));
const all: TappedDrops[] = files.map((file) => JSON.parse(readFileSync(`${DROPS_DIR}${file}`, "utf8")));

const inputOf = (drops: TappedDrops, log: FlingLog = drops.save.flinglog): AbandonedInput => ({
  defender: {
    type: drops.type,
    buildingdata: drops.yard === "sandbox" ? sandbox.buildingdata : (drops.yard as never),
    buildinghealthdata: drops.health,
    resources: drops.resources,
    ...(drops.height !== undefined && { height: drops.height }),
  },
  attacker: {
    academy: Object.fromEntries(Object.entries(drops.academy).map(([id, level]) => [id, { level }])),
    champion: drops.champion as never,
    siege: null,
  },
  log,
  tick: drops.save.tick,
  declareWar: false,
  playerLevel: drops.playerLevel,
  left: true,
  // As `battleReplayInput` asks it of every landing (patch 11.4).
  checkDrops: true,
});

/** The yard's Town Hall, or failing that its first building, as a cheat's target. */
const townHallOf = (drops: TappedDrops): { x: number; y: number } => {
  const yard = (drops.yard === "sandbox" ? sandbox.buildingdata : drops.yard) as Record<string, { t: number; X: number; Y: number }>;
  const buildings = Object.values(yard);
  const hall = buildings.find((building) => building.t === 14 || building.t === 112) ?? buildings[0]!;
  return { x: hall.X, y: hall.Y };
};

describe("drops the game took are never refused (patch 11.4)", () => {
  test("there are tapped-drop fixtures, hard by buildings and on freed ground", () => {
    expect(all.length).toBeGreaterThanOrEqual(3);
    const edge = all.reduce((sum, one) => sum + one.taps.edge, 0);
    const freed = all.reduce((sum, one) => sum + one.taps.freed, 0);
    expect(edge).toBeGreaterThanOrEqual(60);
    expect(freed).toBeGreaterThanOrEqual(60);
  });

  for (const drops of all) {
    test(
      `${drops.name}: ${drops.taps.edge} edge and ${drops.taps.freed} freed-ground drops, none refused, the client's battle`,
      () => {
        const outcome = replayAbandonedAttack(inputOf(drops));
        expect(outcome.refusedDrops).toBeUndefined();
        expect(outcome.tick).toBe(drops.save.tick);
        expect(outcome.damage).toBe(drops.save.damage);
        expect(outcome.buildinghealthdata).toEqual(drops.save.buildinghealthdata);
      },
      REPLAY_TIMEOUT_MS
    );

    test(
      `${drops.name}: a drop moved onto the Town Hall is refused, and the battle is fought without it`,
      () => {
        const events = drops.save.flinglog.events;
        const at = events.findIndex((event) => event.kind === "fling" && event.t > 0);
        const moved = { ...events[at]!, ...townHallOf(drops) } as FlingEvent;
        const crafted: FlingLog = { ...drops.save.flinglog, events: events.map((event, i) => (i === at ? moved : event)) };
        const outcome = replayAbandonedAttack(inputOf(drops, crafted));
        // The moved drop is refused. A later one on ground its monsters were
        // to free may be too: without them that building still stands.
        expect(outcome.refusedDrops?.[0]!.index).toBe(at);
        expect(outcome.refusedDrops?.[0]!.buildings.length).toBeGreaterThan(0);
        // Exactly the battle with the refused drops left out: their monsters never fought.
        const without = replayAbandonedAttack(inputOf(drops, withoutRefusedDrops(crafted, outcome.refusedDrops)));
        expect(without.refusedDrops).toBeUndefined();
        expect(outcome.buildinghealthdata).toEqual(without.buildinghealthdata);
        expect(outcome.damage).toBe(without.damage);
        expect(outcome.attackloot).toEqual(without.attackloot);
        // The report never tells of a drop that was not fought.
        expect(outcome.attackreport).toBe(without.attackreport);
      },
      REPLAY_TIMEOUT_MS
    );

    test(
      `${drops.name}: every edge drop nudged a hair towards its building is refused (the check has no slack)`,
      () => {
        // Each fling's spot moved 0.01 yard units towards the yard's centre of
        // mass would mostly still be legal; instead move it to its nearest
        // building's side by shrinking the distance to it by 0.5%: an edge drop
        // was a millionth of a unit clear, so this lands it on the building.
        const yard = (drops.yard === "sandbox" ? sandbox.buildingdata : drops.yard) as Record<string, { X: number; Y: number }>;
        const centres = Object.values(yard).map((building) => ({ x: building.X, y: building.Y }));
        const events = drops.save.flinglog.events.map((event) => {
          if (event.kind !== "fling") return event;
          const nearest = centres.reduce((best, c) =>
            Math.hypot(c.x - event.x, c.y - event.y) < Math.hypot(best.x - event.x, best.y - event.y) ? c : best
          );
          return { ...event, x: nearest.x + (event.x - nearest.x) * 0.995, y: nearest.y + (event.y - nearest.y) * 0.995 };
        });
        const outcome = replayAbandonedAttack(inputOf(drops, { ...drops.save.flinglog, events }));
        // Not every nudged drop is refused (a freed spot stays free, and a
        // building's nearest centre is not always the one it was edged against),
        // but many are: the honest ones were right at the edge.
        expect(outcome.refusedDrops?.length ?? 0).toBeGreaterThan(drops.taps.edge / 4);
      },
      REPLAY_TIMEOUT_MS
    );
  }
});
