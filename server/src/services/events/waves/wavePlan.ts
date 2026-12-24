import { CATAPULT_WARN_TICKS, RAID_MAX_SECONDS, catapultBomb, ticks, type RaidEvent, type Roster } from "../../../game-rules/combat/index.js";
import { RAID_MAP_WIDTH } from "../../raids/raidArmy.js";
import { raidLanding } from "../../raids/raidPlan.js";
import { harderGroup } from "./waveTalk.js";
import type { WaveChampionGroup, WaveEventDefinition } from "./waveTypes.js";

/**
 * Planning one wave of a wave event (beta 10): the event's table turned into
 * the raid's spawn events, which the server fights once (`waveFight.ts`) and
 * the client plays back. Pure.
 *
 * As Flash's `SPECIALEVENT.SendWave` (`SPECIALEVENT_WM1.as:938-992`): the
 * whole wave comes in turned by one random quarter turn (`_randomDirection`,
 * 0, 90, 180 or 270 degrees); each group lands in a disc a quarter of the map
 * wide (`_loc1_[0][3] = _mapWidth * 0.25`), `800 + spread/2` out on its
 * bearing, as `WMATTACK.SpawnA` placed it (the emergence raid's rule,
 * `inferno/emergenceRaid.ts`). Each group lands at its own time.
 *
 * One difference: Flash sent the next group early once the field was clear
 * (`CREEPS._creepCount == 0`); here every group lands on its own timer, the
 * longest Flash would have waited.
 */

/** Flash's group spread: a quarter of the 800-wide map. */
export const WAVE_SPREAD = RAID_MAP_WIDTH * 0.25;

/**
 * Turns a champion group into a spawn event: raid-core's champion raider
 * (`RaidEvent.champion`, merged into revamp 27 Nov 2026), landing in the
 * group's disc at its time, at the table's level, food bonus and health
 * (Flash's `{ guardian, level, foodbonus, health }`). A spawner may still
 * answer null (tests, or a champion the rules cannot draw) and the wave runs
 * without it.
 */
export type ChampionSpawner = (group: WaveChampionGroup, at: { t: number; x: number; y: number; r: number }) => RaidEvent | null;

/** The champion seam: the group as a champion raider. */
export const championRaidEvent: ChampionSpawner = (group, at) => ({
  kind: "raid",
  t: at.t,
  x: at.x,
  y: at.y,
  r: at.r,
  monsters: {},
  champion: { t: group.guardian, l: group.level, fb: group.foodbonus, hp: group.health },
});

export interface WavePlanInput {
  readonly event: WaveEventDefinition;
  /** 1-based. */
  readonly wave: number;
  /** The wave's quarter turn, 0-3 (Flash's `_randomDirection / 90`). */
  readonly quarter: number;
  readonly champions?: ChampionSpawner;
  /**
   * The Town Hall level of the yard attacked, which sizes the event's catapult
   * shots (`WaveEventDefinition.catapult`). Absent: the wave comes without them.
   */
  readonly townHall?: number;
  /** The player trash talked the boss: every group one step stronger (`waveTalk.ts`). */
  readonly harder?: boolean;
}

export interface WavePlan {
  readonly events: readonly RaidEvent[];
  /** Every monster in the wave, by id (champions not counted). */
  readonly army: Roster;
  /** The degrees the wave was turned by. */
  readonly turn: number;
  /** The last spawn's tick, or the last catapult shot's landing if later: the fight does not end before it (`BattleOptions.raidSpawnsUntil`). */
  readonly lastSpawnTick: number;
  /** Champion groups the seam could not spawn yet. */
  readonly championsSkipped: number;
}

/** The plan of wave `wave`, or null for a wave the event does not have. */
export const planWave = (input: WavePlanInput): WavePlan | null => {
  const table = input.event.waves[input.wave - 1];
  if (!table) return null;
  const groups = input.harder ? table.map(harderGroup) : table;
  const turn = (((Math.trunc(input.quarter) % 4) + 4) % 4) * 90;
  const champions = input.champions ?? championRaidEvent;
  const events: RaidEvent[] = [];
  const army: Record<string, number> = {};
  let lastSpawnTick = 0;
  let championsSkipped = 0;
  for (const group of groups) {
    const t = ticks(group.at);
    const bearing = (group.bearing + turn) % 360;
    const landing = raidLanding(bearing, RAID_MAP_WIDTH + WAVE_SPREAD / 2, WAVE_SPREAD / 2);
    if (group.kind === "champion") {
      const spawned = champions(group, { t, ...landing });
      if (!spawned) {
        championsSkipped += 1;
        continue;
      }
      events.push(spawned);
    } else {
      if (group.count <= 0) continue;
      army[group.monster] = (army[group.monster] ?? 0) + group.count;
      events.push({
        kind: "raid",
        t,
        x: landing.x,
        y: landing.y,
        r: landing.r,
        monsters: { [group.monster]: group.count },
        level: group.level,
        ...(group.rank > 0 ? { rank: group.rank } : {}),
        ...(group.rage > 0 ? { rage: group.rage } : {}),
      });
    }
    lastSpawnTick = Math.max(lastSpawnTick, t);
  }
  // The catapult: aimed by the rules when each circle appears, at the biggest
  // group of towers standing then, so a shot here is only its time and bomb.
  if (input.townHall !== undefined) {
    for (const row of input.event.catapult ?? []) {
      if (input.wave < row.from || input.wave > row.to) continue;
      for (const { at, shot } of row.shots) {
        const t = ticks(at);
        events.push({ kind: "raid", t, x: 0, y: 0, r: 0, monsters: {}, shot: catapultBomb(shot, input.townHall) });
        lastSpawnTick = Math.max(lastSpawnTick, t + CATAPULT_WARN_TICKS);
      }
    }
  }
  return { events, army, turn, lastSpawnTick, championsSkipped };
};

/**
 * Whether a wave's fight was a win (Flash's `WMATTACK` clean-up for an event,
 * `WMATTACK.as:851-858`): more than 10% of the yard still standing
 * (`_loc3_ <= _loc4_ * 0.1` is a loss) and the fight over before the raiders'
 * 10-minute backstop (`RAID_MAX_SECONDS` from the first tick, the engine's
 * `retreatAt`). A fight ends before it when no raider is left or when the
 * raid timer ends it (`RAID_QUIET_SECONDS`, `RAID_AFTER_LAST_WAVE_SECONDS`):
 * a wave the timer ends with raiders still standing counts as won, the
 * defender held out (owner, desk raidtimer2 "wmi = won", 20 Dec 2026); its
 * raiders walk off. Only a fight that ran to the backstop is lost for its
 * raiders, as before the raid timer. A surrendered wave is lost whatever this
 * says (`landWave`). The same rule reads an outcome stored before the raid
 * timer, which has no `raidersLeft`.
 */
export const WAVE_WIN_HEALTH = 0.1;

export const waveBeaten = (outcome: { readonly ticks: number; readonly healthShare: number }): boolean =>
  outcome.healthShare > WAVE_WIN_HEALTH && outcome.ticks < ticks(RAID_MAX_SECONDS);

/** Total monsters in a wave, for the HUD's preview. */
export const waveSize = (event: WaveEventDefinition, wave: number): number =>
  (event.waves[wave - 1] ?? []).reduce((sum, group) => sum + (group.kind === "creep" ? group.count : 1), 0);
