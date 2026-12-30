import { ApiError, NetworkError } from "@/api/http";
import { tribeAttackLoad } from "@/api/inferno";
import { SceneName } from "@/app/sceneName";
import type { AttackPlugin } from "@/game/attack/attackPlugins";
import { setAttackTarget, type AttackTarget } from "@/game/attack/attackTarget";
import type { AttackSession, AttackSpeed } from "@/game/attack/AttackSession";
import { testArmyPlugin } from "@/game/attack/plugins/army";
import { createAwakePlugin } from "@/game/attack/plugins/awake";
import { battlePlugin } from "@/game/attack/plugins/battle";
import { testDropPlugin } from "@/game/attack/plugins/drop";
import { TICKS_PER_SECOND } from "@/game/combat/rules";
import { tribeRoster } from "@/game/inferno/tribeEntry";
import { HOUSING_BUNKER_TYPE } from "@/game/monsters/housing";
import { landTest, loadFloors, startTest, type AttackBody, type FloorList } from "./api";
import { landAttack, loadLog, openRun, resetFloor, saveLog, type FloorLog, type FloorRun } from "./floorLog";
import { ResultPopup } from "./ResultPopup";
import { armyOf, levelsOf, loadSetup, roomOf, saveSetup, type Setup } from "./setup";

/** How often a finished battle is asked whether its last splats have played out, and the longest it waits. */
const SETTLE_POLL_MS = 200;
const SETTLE_MOST_MS = 6000;

const store = (kind: "localStorage" | "sessionStorage"): Storage | null => {
  try {
    return window[kind];
  } catch {
    return null;
  }
};

/** What went wrong, in the page's words. */
export const troubleText = (caught: unknown): string => {
  if (caught instanceof NetworkError) return "Could not reach the test server.";
  if (caught instanceof ApiError && caught.status === 404)
    return "This server has no Pit test: it needs ENV=local and PIT_PLAYTEST=on.";
  return caught instanceof Error ? caught.message : "Something went wrong.";
};

/**
 * The Pit test page between its two screens: the setup, the log and the
 * fight in hand. The server is asked for a floor to fight and fights the
 * battle again when it is over, by the pit's own rules; everything it says is
 * kept here, in the browser (`floorLog.ts`).
 */
export class PitTest {
  setup: Setup;
  log: FloorLog;
  floors: FloorList | null = null;
  /** The speed picked last: the next attack starts at it. */
  private speed: AttackSpeed = 1;
  private fight: { readonly setup: Setup; readonly body: AttackBody } | null = null;

  constructor(private readonly goTo: (scene: string) => void) {
    this.setup = loadSetup(store("localStorage"));
    this.log = loadLog(store("sessionStorage"));
  }

  change(setup: Setup): void {
    this.setup = setup;
    saveSetup(setup, store("localStorage"));
  }

  async load(): Promise<FloorList> {
    this.floors = await loadFloors();
    if (!this.floors.floors.some((one) => one.floor === this.setup.floor)) {
      this.change({ ...this.setup, floor: this.floors.floors[0]?.floor ?? 1 });
    }
    return this.floors;
  }

  /** The next (1) or previous (-1) floor that has a yard, or null at the end. */
  floorBeside(step: 1 | -1): number | null {
    const floors = this.floors?.floors ?? [];
    return floors[floors.findIndex((one) => one.floor === this.setup.floor) + step]?.floor ?? null;
  }

  reset(floor: number): void {
    this.keep(resetFloor(this.log, floor));
  }

  forget(): void {
    this.keep([]);
  }

  private keep(log: FloorLog): void {
    this.log = log;
    saveLog(log, store("sessionStorage"));
  }

  /** Starts an attack with the setup as it stands: the army is full again each time. */
  async attack(): Promise<void> {
    const setup = this.setup;
    const body: AttackBody = {
      floor: setup.floor,
      kept: openRun(this.log, setup.floor)?.kept ?? null,
      army: armyOf(setup),
      levels: levelsOf(setup),
      room: roomOf(setup),
    };
    const start = await startTest(body);
    const roster = tribeRoster(start, {
      monsters: { housed: body.army },
      buildingdata: Object.fromEntries(setup.compounds.map((l, id) => [String(id), { t: HOUSING_BUNKER_TYPE, l, id, X: 0, Y: 0 }])),
    });
    const target: AttackTarget = {
      baseid: String(start.base.baseid),
      kind: "wild",
      // Short: the attack strip has little room on an iPad and a phone.
      name: `Pit floor ${setup.floor}`,
      roster,
      load: tribeAttackLoad(start),
      infernoTribe: true,
      pitFloor: setup.floor,
      pitTest: true,
    };
    this.fight = { setup, body };
    setAttackTarget(target);
    this.goTo(SceneName.ATTACK);
  }

  /** The attack screen's packages: a real attack's army, drops and battle; its save is replaced by {@link end}. */
  plugins(): readonly AttackPlugin[] {
    return [testArmyPlugin, testDropPlugin, battlePlugin, createAwakePlugin(), this.end];
  }

  /** The end of a test attack: the server's own battle of it, then the result. */
  private readonly end: AttackPlugin = ({ session, modal, presentation }) => {
    const fight = this.fight;
    if (!fight) return undefined;
    session.setSpeed(this.speed);
    let left = false;
    let seen = false;
    let timer: number | null = null;
    let popup: ResultPopup | null = null;

    const show = (): void => {
      if (left) return;
      // Nothing was sent: no attack was spent, as in the game.
      if (!session.hasActed()) {
        this.goTo(SceneName.YARD);
        return;
      }
      popup = new ResultPopup(modal, {
        again: () => this.attack(),
        change: () => this.goTo(SceneName.YARD),
        reset: () => {
          this.reset(fight.setup.floor);
          this.goTo(SceneName.YARD);
        },
        next: this.floorBeside(1) === null ? null : () => {
          this.change({ ...this.setup, floor: this.floorBeside(1)! });
          this.goTo(SceneName.YARD);
        },
        log: () => this.log,
      });
      void land(popup);
    };

    const land = async (into: ResultPopup): Promise<void> => {
      into.wait();
      try {
        const run = await this.land(session, fight);
        if (!left) into.show(run.run, run.refused, this.floors?.win ?? 90);
      } catch (caught) {
        if (!left) into.fail(troubleText(caught), () => void land(into));
      }
    };

    const stop = session.subscribe((state) => {
      this.speed = state.speed;
      if (state.phase !== "ended" || seen) return;
      seen = true;
      const since = performance.now();
      timer = window.setInterval(() => {
        if (presentation.playing() && performance.now() - since < SETTLE_MOST_MS) return;
        window.clearInterval(timer!);
        show();
      }, SETTLE_POLL_MS);
    });
    return () => {
      left = true;
      stop();
      if (timer !== null) window.clearInterval(timer);
      popup?.close();
    };
  };

  private async land(
    session: AttackSession,
    fight: { readonly setup: Setup; readonly body: AttackBody },
  ): Promise<{ run: FloorRun; refused: number }> {
    const { tick } = session.state();
    const landed = await landTest({ ...fight.body, flinglog: session.flingLog(), tick });
    const { log, run } = landAttack(this.log, {
      setup: fight.setup,
      levels: fight.body.levels,
      sent: landed.flung,
      died: landed.died,
      damage: landed.damage,
      won: landed.won,
      kept: landed.kept,
      seconds: tick / TICKS_PER_SECOND,
    });
    this.keep(log);
    return { run, refused: landed.refused };
  }
}
