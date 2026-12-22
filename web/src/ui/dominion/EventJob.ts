import type { PracticeAction, PracticeView } from "@/api/dominionTypes";
import type { Yard, YardBuilding } from "@/game/yard/yardModel";
import type { MonstersFocus, MonstersTabId } from "@/ui/monsters/monstersTab";

/** Dominion jobs read the latest event snapshot and can only issue event orders. */
export interface EventJobContext {
  readonly state: () => PracticeView;
  readonly building: YardBuilding;
  readonly yard: () => Yard;
  readonly pending: () => boolean;
  readonly practice?: boolean;
  readonly command: (action: PracticeAction) => Promise<void>;
  readonly open: (id: MonstersTabId, focus?: MonstersFocus) => void;
}
