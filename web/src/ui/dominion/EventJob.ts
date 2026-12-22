import type { PracticeAction, PracticeView } from "@/api/dominionTypes";
import { yardRefusal } from "@/api/yard";
import type { YardActionResult } from "@/game/yard/YardStore";
import type { Yard, YardBuilding } from "@/game/yard/yardModel";
import type { MonstersFocus, MonstersTabId } from "@/ui/monsters/monstersTab";

/** Dominion jobs read the latest event snapshot and can only issue event orders. */
export interface EventJobContext {
  readonly state: () => PracticeView;
  readonly building: YardBuilding;
  readonly yard: () => Yard;
  readonly pending: () => boolean;
  readonly practice?: boolean;
  /** Sends an order. A refusal shows as a notice over the yard. */
  readonly command: (action: PracticeAction) => Promise<void>;
  /** Sends an order for a window that says itself what came of it. Throws the refusal. */
  readonly request: (action: PracticeAction) => Promise<PracticeView>;
  readonly open: (id: MonstersTabId, focus?: MonstersFocus) => void;
  /** Starts moving monsters out of the open yard. Housing offers it when this is set. */
  readonly moveMonsters?: () => void;
}

export const refused = <Report>(message: string): YardActionResult<Report> => ({
  ok: false, refusal: { reason: "event", detail: {}, message, local: true },
});

/** One order in the shape the normal game's windows expect of a yard request. */
export async function eventOrder<Report>(
  ctx: EventJobContext, blocked: string | null, action: PracticeAction, reportOf: (view: PracticeView) => Report | undefined,
): Promise<YardActionResult<Report>> {
  if (blocked) return refused(blocked);
  if (ctx.pending()) return refused("Please wait for the previous order.");
  try {
    const report = reportOf(await ctx.request(action));
    return report === undefined ? refused("The event did not return a result.") : { ok: true, report, completed: [] };
  } catch (error) {
    return { ok: false, refusal: yardRefusal(error) };
  }
}
