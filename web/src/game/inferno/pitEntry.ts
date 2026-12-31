import {
  infernoRefusalOf,
  loadPit,
  startPitAttack,
  tribeAttackLoad,
  type PitAttackStart,
  type PitFloorView,
  type PitResponse,
} from "@/api/inferno";
import { NetworkError } from "@/api/http";
import { isNewVersionRefusal } from "@/api/rulesStamp";
import type { BaseLoadResponse } from "@/api/types";
import type { AttackRoster, AttackTarget } from "@/game/attack/attackTarget";
import { PitScreen } from "@/ui/inferno/PitScreen";
import { pitFloorName, pitRefusal } from "./pitText";
import { housesMonsters, tribeRoster } from "./tribeEntry";

/**
 * The Cinder Pit's window and its Attack (beta 12): the floors from
 * `GET /bm/inferno/pit`, and Attack on the next one starting the server's
 * floor attack (`POST /bm/inferno/attack/start` kind `pit`) and the attack
 * scene on it, fought as a Moloch tribe is (`tribeEntry.ts`).
 */

export interface PitEntryDeps {
  readonly modal: HTMLElement;
  /** The own Inferno yard's load, as it stands now. */
  readonly own: () => BaseLoadResponse;
  readonly notice: (message: string) => void;
  readonly openAttack: (target: AttackTarget) => void;
  readonly api?: {
    readonly pit: () => Promise<PitResponse>;
    readonly start: (baseid: string) => Promise<PitAttackStart>;
  };
}

export const PIT_LOAD_FAILED = "The Cinder Pit could not be loaded. Try again in a moment.";
export const PIT_OFFLINE = "Could not reach the server. Check your connection.";

/** The attack scene's target for a started floor attack. */
export const pitTarget = (start: PitAttackStart, floor: PitFloorView, roster: AttackRoster): AttackTarget => ({
  baseid: floor.baseid,
  kind: "wild",
  name: pitFloorName(floor.floor),
  roster,
  load: tribeAttackLoad(start),
  infernoTribe: true,
  pitFloor: floor.floor,
});

/** Opens the pit's window. Resolves with it once the floors are drawn, or it says why not. */
export const openPit = async (deps: PitEntryDeps): Promise<PitScreen> => {
  const api = { pit: loadPit, start: startPitAttack, ...deps.api };
  const load = async (screen: PitScreen): Promise<void> => {
    try {
      screen.setData((await api.pit()).pit);
    } catch (caught) {
      screen.setStatus(caught instanceof NetworkError ? PIT_OFFLINE : PIT_LOAD_FAILED);
    }
  };
  const attack = async (floor: PitFloorView): Promise<void> => {
    if (!housesMonsters(deps.own())) {
      deps.notice(pitRefusal("noMonsters").text);
      screen.enableAttack();
      return;
    }
    let start: PitAttackStart;
    try {
      start = await api.start(floor.baseid);
    } catch (caught) {
      if (!isNewVersionRefusal(caught)) {
        const refusal = caught instanceof NetworkError ? { text: PIT_OFFLINE, refresh: false } : pitRefusal(infernoRefusalOf(caught));
        deps.notice(refusal.text);
        if (refusal.refresh) await load(screen);
      }
      screen.enableAttack();
      return;
    }
    screen.close();
    deps.openAttack(pitTarget(start, floor, tribeRoster(start, deps.own())));
  };
  const screen: PitScreen = new PitScreen(deps.modal, { attack });
  await load(screen);
  return screen;
};
