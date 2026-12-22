import { walkOutOfHatchery, type MonsterWalkIn } from "@/game/guide/MonsterWalkIn";
import type { YardRenderer } from "./YardRenderer";
import type { Yard } from "./yardModel";

/** One walk to start: who, how many, from where, and what the pens may show meanwhile. */
export interface HatchWalk {
  readonly monster: string;
  readonly count: number;
  /** Hatchery building ids to walk from, best first; the first one on the yard is used. */
  readonly hatcheries: readonly number[];
  /** The most of `monster` the pens show while they walk. */
  readonly cap: number;
}

export type HatchWalkRenderer = Pick<YardRenderer, "standAmongBuildings" | "leaveBuildings" | "yardToWorld" | "holdLife" | "view">;

/** The same walking sprites and pen holds for the normal store and event snapshots. */
export class HatchWalkLayer {
  private readonly walks = new Set<MonsterWalkIn>();

  constructor(private readonly renderer: HatchWalkRenderer) {}

  /** How many walks are under way, for tests. */
  get walking(): number {
    return this.walks.size;
  }

  destroy(): void {
    const walks = [...this.walks];
    this.walks.clear();
    for (const walk of walks) walk.destroy();
  }

  start(yard: Yard, planned: HatchWalk): void {
    const { renderer } = this;
    const release = renderer.holdLife(planned.monster, planned.cap);
    for (const hatchery of planned.hatcheries) {
      let walk: MonsterWalkIn | null = null;
      walk = walkOutOfHatchery(renderer, yard, hatchery, planned.monster, planned.count, () => {
        release();
        // Over by itself: take it down. Over because `destroy` took it down: already gone.
        const done = walk;
        if (done && this.walks.delete(done)) queueMicrotask(() => done.destroy());
      });
      if (walk) {
        this.walks.add(walk);
        return;
      }
    }
    release();
  }
}
