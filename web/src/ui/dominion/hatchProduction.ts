import type { PracticeView, PracticeYard, YardArmy } from "@/api/dominionTypes";
import type { MonstersSave } from "@/api/types";
import { hatchTime, housingSpace, maxTrainingLevel } from "@/game/monsters/monsterCatalogue";

/** One of the viewer's own yards, by its cell. */
export const armyAt = (view: PracticeView, cell: number): YardArmy | undefined =>
  view.armies.find(army => army.cell === cell);

/** Feed the same Hatcheries to the native yard animation clock as to the Hatch tab. */
export function hatchWork(view: PracticeView, tile: PracticeYard): MonstersSave {
  const army = tile.mine && !view.preparing && view.now < view.endsAt ? armyAt(view, tile.id) : undefined;
  if (!army) return {};
  // readyAt is already accelerated. A later snapshot assigns the next queued monster.
  const lines = army.hatcheries.map(({ id, working, hatching }) => {
    const seconds = hatching ? Math.max(0, Math.min(hatching.readyAt, view.endsAt) - view.now) : 0;
    return { id, monster: hatching?.id ?? "", seconds, stage: !hatching || !working ? 0 : seconds > 0 ? 1 : 2 };
  });
  return {
    saved: view.now, hid: lines.map(({ id }) => id),
    h: lines.map(({ monster, seconds }) => [monster, seconds]), hstage: lines.map(({ stage }) => stage),
  };
}

export const hatchDuration = (id: string, level = maxTrainingLevel(id)): number => Math.max(1, Math.ceil((hatchTime(id, level) ?? 1) / 10));

/** Forecast a uniform batch when none of its hatcheries will stall for space. */
export const batchReadyAt = (state: PracticeView): number | null => {
  const { army, now } = state;
  const id = army.queue[0]?.id;
  if (army.hatcheries?.some(h => h.occupied && !h.working)) return null;
  if (!id || army.queue.some((row) => row.id !== id || (row.readyAt !== 0 && row.readyAt <= now))) return null;
  const space = housingSpace(id, maxTrainingLevel(id)) ?? 0;
  const count = army.queue.reduce((sum, row) => sum + row.count, 0);
  if (army.used + space * count > army.capacity) return null;
  const finishes = army.queue.flatMap(({ readyAt, count }) => readyAt > now ? Array<number>(count).fill(readyAt) : []);
  if (finishes.length === 0) return null;
  const waiting = army.queue.reduce((sum, row) => sum + (row.readyAt === 0 ? row.count : 0), 0);
  if (waiting && army.hccWorking === false) return null;
  const seconds = hatchDuration(id);
  for (let i = 0; i < waiting; i++) {
    const first = finishes.indexOf(Math.min(...finishes));
    finishes[first]! += seconds;
  }
  return Math.max(...finishes);
};

