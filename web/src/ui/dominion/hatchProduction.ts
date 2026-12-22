import type { ArmyView, PracticeView, PracticeYard } from "@/api/dominionTypes";
import type { MonstersSave } from "@/api/types";
import { hatchTime, housingSpace, maxTrainingLevel } from "@/game/monsters/monsterCatalogue";
import { HATCHERY_TYPE } from "@/game/monsters/hatchPlan";

/** The event server assigns its production slots to home hatcheries in ascending ID order. */
export const hatcheryIds = (buildings: readonly { id: number; type: number }[]) =>
  buildings.filter(b => b.type === HATCHERY_TYPE).map(b => b.id).sort((a, b) => a - b);

/** Occupied slots precede waiting stacks. Even a paused slot consumes its queue entry. */
export function production(army: ArmyView) {
  let offset = 0;
  const lines = (army.hatcheries ?? Array.from({ length: 5 }, (_, i) => ({
    working: true, occupied: (army.queue[i]?.readyAt ?? 0) > 0,
  }))).map(line => ({ working: line.working, row: line.occupied ? army.queue[offset++] : undefined }));
  const waiting = army.queue.slice(offset);
  const free = waiting.length ? 0 : lines.filter(line => line.working && !line.row).length;
  return { lines, waiting, free };
}

/** Feed the same slot state to the native yard animation clock as to the Hatch tab. */
export function hatchWork(view: PracticeView, tile: PracticeYard): MonstersSave {
  if (!tile.mine || tile.kind !== "main" || view.preparing || view.now >= view.endsAt) return {};
  const hid = hatcheryIds(Object.values(tile.buildingdata).map(({ id, t }) => ({ id, type: t })));
  const { lines } = production(view.army);
  const h: NonNullable<MonstersSave["h"]> = [];
  const hstage: number[] = [];
  for (let index = 0; index < hid.length; index++) {
    const line = lines[index];
    const row = line?.row;
    // readyAt is already accelerated. A later snapshot assigns the next queued monster.
    const seconds = row ? Math.max(0, Math.min(row.readyAt, view.endsAt) - view.now) : 0;
    h.push([row?.id ?? "", seconds]);
    hstage.push(!row || !line.working ? 0 : seconds > 0 ? 1 : 2);
  }
  return { saved: view.now, hid, h, hstage };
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

