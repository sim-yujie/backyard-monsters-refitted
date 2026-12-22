import type { PracticeAction, PracticeView } from "@/api/dominionTypes";
import { yardRefusal } from "@/api/yard";
import type { HccPresetSaveReport, HatcheryActions } from "@/api/yardHatchery";
import { HCC_MAX_LEVEL, priceOf, spaceOf, type HatchMonster, type HatchYard } from "@/game/monsters/hatchPlan";
import { INFERNO_LISTED_MONSTERS, LISTED_MONSTERS, maxTrainingLevel } from "@/game/monsters/monsterCatalogue";
import type { YardActionResult } from "@/game/yard/YardStore";
import { HatchTab } from "@/ui/monsters/HatchTab";
import type { EventJobContext } from "./EventJob";
import { eventYardLoad } from "./eventYardLoad";
import { hatchDuration, hatcheryIds, production } from "./hatchProduction";

/** Surface monsters only: Inferno monsters can't be hatched in Dominion. */
const rows: HatchMonster[] = LISTED_MONSTERS.map(monster => {
  const level = maxTrainingLevel(monster.id);
  return {
    monster, level, price: priceOf(monster.id, level), seconds: hatchDuration(monster.id, level),
    space: spaceOf(monster.id, level), state: { kind: "ready" }, magma: false,
  };
});
/** An older world may still have Inferno monsters queued or housed. */
const levels = Object.fromEntries([...LISTED_MONSTERS, ...INFERNO_LISTED_MONSTERS].map(({ id }) => [id, maxTrainingLevel(id)]));

function eventHatchYard(view: PracticeView): HatchYard {
  const army = view.army;
  const { lines, waiting } = production(army);
  const homeHatcheries = view.yard?.kind === "main" && view.yard.mine
    ? hatcheryIds(Object.values(view.yard.buildingdata).map(b => ({ id: b.id, type: b.t })))
    : [];
  const hatcheries = lines.map(({ working, row }, index): HatchYard["hatcheries"][number] => {
    const id = army.hatcheries?.[index]?.id ?? homeHatcheries[index] ?? index - lines.length;
    const countdown = working && row ? Math.max(0, row.readyAt - view.now) : 0;
    const stage = row ? !working || countdown > 0 ? 1 : 2 : 0;
    return {
      id, level: 3, monster: row?.id ?? null, paidLevel: row ? levels[row.id] ?? 1 : 0,
      countdown, stage, queue: [], stackLimit: 0, canTake: working, works: working,
      state: !working ? "damaged" : stage === 1 ? "producing" : stage === 2 ? "stalled" : "idle",
      endsAt: countdown > 0 && row ? row.readyAt : null,
    };
  });
  return {
    hatcheries, hcc: { id: 0, level: HCC_MAX_LEVEL, works: army.hccWorking !== false },
    shared: waiting.map(row => [row.id, row.count, levels[row.id] ?? 1]),
    housed: army.housed, levels, capacity: army.capacity, goo: view.resources.r4, magma: null,
  };
}

const refused = <Report>(message: string): YardActionResult<Report> => ({
  ok: false, refusal: { reason: "event", detail: {}, message, local: true },
});

interface HatcheryOptions {
  now: () => number;
  command: (action: PracticeAction) => Promise<PracticeView>;
  scout?: (cell: number) => void;
}

/** The main-yard Hatch tab, fed from the event's pooled queue and event-only commands. */
export class Hatchery extends HatchTab {
  constructor(ctx: EventJobContext, { now, command, scout }: HatcheryOptions) {
    const blocked = () => {
      const state = ctx.state();
      if (state.preparing) return "Hatching opens when the event starts.";
      if (now() >= state.endsAt) return "The event has ended.";
      return null;
    };
    const order = async <Report>(
      action: PracticeAction,
      reportOf: (view: PracticeView) => Report | undefined,
    ): Promise<YardActionResult<Report>> => {
      const reason = blocked();
      if (reason) return refused(reason);
      if (ctx.pending()) return refused("Please wait for the previous order.");
      try {
        const report = reportOf(await command(action));
        return report === undefined
          ? refused("The event did not return a hatchery result.")
          : { ok: true, report, completed: [] };
      } catch (error) {
        return { ok: false, refusal: yardRefusal(error) };
      }
    };
    const actions: HatcheryActions = {
      add: (_target, id, count) => order({ kind: "hatch", id, count }, view => view.hatchResult),
      remove: (hatchery, slot, count, monster) => order(
        { kind: "hatch-remove", hatchery, slot, count, ...(monster && { monster }) },
        view => view.hatchRemoveResult,
      ),
      clear: () => order({ kind: "hatch-clear" }, view => view.hatchClearResult),
      presetSave: (slot, stacks) => order<HccPresetSaveReport>(
        { kind: "hatch-preset-save", slot, stacks },
        view => ({ list: "home", slot, preset: view.army.hatchPresets?.[slot] ?? [] }),
      ),
      presetSend: slot => order({ kind: "hatch-preset-send", slot }, view => view.hatchPresetResult),
      finish: async () => refused("Shiny spending is disabled in Dominion."),
      overdrive: async () => refused("Dominion already hatches at 10× speed."),
    };
    super({
      showTab: ctx.open,
      event: {
        actions,
        blocked, pending: ctx.pending,
        yard: () => eventHatchYard(ctx.state()),
        rows: () => rows,
        seconds: hatchDuration,
        store: {
          get save() {
            const state = ctx.state();
            return {
              ...eventYardLoad(state, state.yard!),
              hccpresets: { home: state.army.hatchPresets ?? [] },
            };
          },
          get yard() { return ctx.yard(); },
          get kind() { return ctx.yard().kind; },
          get baseid() { return "dominion-" + ctx.state().home; },
          get caps() {
            const cap = ctx.state().cap;
            return { r1: cap, r2: cap, r3: cap, r4: cap };
          },
          credits: 0,
          now,
        },
        location: {
          current: () => String(ctx.state().yard?.id ?? ctx.state().home),
          go: baseid => scout?.(Number(baseid)),
          yards: () => ctx.state().cells.flatMap(cell => {
            if (!cell.mine || cell.kind === "wild") return [];
            return [{ kind: cell.kind, baseid: String(cell.id), title: cell.kind === "main" ? "Event Yard" : cell.name }];
          }).sort((a, b) => Number(a.kind === "outpost") - Number(b.kind === "outpost")),
        },
      },
    });
  }
}
