import type { PracticeAction, PracticeView, YardArmy } from "@/api/dominionTypes";
import type { HccPresetSaveReport, HatcheryActions } from "@/api/yardHatchery";
import { priceOf, spaceOf, type HatchMonster, type HatchYard } from "@/game/monsters/hatchPlan";
import { INFERNO_LISTED_MONSTERS, LISTED_MONSTERS, maxTrainingLevel } from "@/game/monsters/monsterCatalogue";
import { HatchTab } from "@/ui/monsters/HatchTab";
import { eventOrder, refused, type EventJobContext } from "./EventJob";
import { eventYardLoad, NO_ARMY } from "./eventYardLoad";
import { armyAt, hatchDuration } from "./hatchProduction";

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

const stacksOf = (queue: YardArmy["hatcheries"][number]["queue"]): HatchYard["shared"] =>
  queue.map(({ id, count }) => [id, count, levels[id] ?? 1]);

function hatchYardOf(view: PracticeView, army: Pick<YardArmy, "housed" | "capacity" | "hatcheries" | "hcc">): HatchYard {
  return {
    hatcheries: army.hatcheries.map(({ id, level, working, hatching, queue, stacks }) => {
      const stalled = hatching?.stalled === true;
      const countdown = hatching && !stalled ? Math.max(0, hatching.readyAt - view.now) : 0;
      return {
        id, level, monster: hatching?.id ?? null, paidLevel: hatching ? levels[hatching.id] ?? 1 : 0,
        countdown, stage: !hatching ? 0 : stalled ? 2 : 1,
        queue: stacksOf(queue), stackLimit: stacks, canTake: working, works: working,
        state: !working ? "damaged" : !hatching ? "idle" : stalled ? "stalled" : "producing",
        endsAt: working && hatching && !stalled ? hatching.readyAt : null,
      };
    }),
    hcc: army.hcc && { id: 0, level: army.hcc.level, works: army.hcc.working },
    shared: army.hcc ? stacksOf(army.hcc.queue) : [],
    housed: army.housed, levels, capacity: army.capacity, goo: view.resources.r4, magma: null,
  };
}

const queued = ({ hatcheries, hcc }: YardArmy): number =>
  [...(hcc?.queue ?? []), ...hatcheries.flatMap(one => one.queue)].reduce((sum, { count }) => sum + count, 0) +
  hatcheries.filter(one => one.hatching).length;

interface HatcheryOptions {
  now: () => number;
  /** Fetches the open yard again. */
  refresh: () => void;
  upgrade: (id: number) => void;
}

/**
 * The Hatch tab of the open yard, on its own Hatcheries, queues and Housing.
 * As in Map Room 2, the home Control Center at level 3 can also show and run an
 * outpost that has one, without leaving home.
 */
export class Hatchery extends HatchTab {
  constructor(ctx: EventJobContext, { now, refresh, upgrade }: HatcheryOptions) {
    let chosen: number | null = null;
    /** The outpost run from home, while it is still the player's and has a Control Center. */
    const remote = (): number | null => chosen !== null && armyAt(ctx.state(), chosen)?.hcc ? chosen : null;
    const here = () => ctx.state().yard!;
    const cell = () => remote() ?? here().id;
    /** The server takes an order without a cell for the home yard. */
    const place = () => ({
      ...(cell() !== ctx.state().home && { cell: cell() }),
      ...(remote() !== null && { remote: true }),
    });
    const blocked = () => {
      const state = ctx.state();
      if (state.preparing) return "Hatching opens when the event starts.";
      if (now() >= state.endsAt) return "The event has ended.";
      return null;
    };
    const order = <Report>(action: PracticeAction, reportOf: (view: PracticeView) => Report | undefined) =>
      eventOrder(ctx, blocked(), action, reportOf);
    const home = () => {
      const state = ctx.state();
      return {
        ...eventYardLoad(state, here()),
        hccpresets: { home: state.army.hatchPresets ?? [], out: state.army.outPresets ?? [] },
      };
    };
    const kind = () => cell() === ctx.state().home ? "main" : "outpost";
    const actions: HatcheryActions = {
      add: (hatchery, id, count) => order({ kind: "hatch", ...place(), hatchery, id, count }, view => view.hatchResult),
      remove: (hatchery, slot, count, stacks, monster) => order(
        { kind: "hatch-remove", ...place(), hatchery, slot, count, ...(stacks && { stacks }), ...(monster && { monster }) },
        view => view.hatchRemoveResult,
      ),
      clear: hatchery => order({ kind: "hatch-clear", ...place(), hatchery }, view => view.hatchClearResult),
      presetSave: (slot, stacks) => {
        const list = kind() === "main" ? "home" : "out";
        return order<HccPresetSaveReport>({ kind: "hatch-preset-save", ...place(), slot, stacks }, ({ army }) => ({
          list, slot, preset: (list === "home" ? army.hatchPresets : army.outPresets)?.[slot] ?? [],
        }));
      },
      presetSend: slot => order({ kind: "hatch-preset-send", ...place(), slot }, view => view.hatchPresetResult),
      finish: async () => refused("Shiny spending is disabled in Dominion."),
      overdrive: async () => refused("Dominion already hatches at 10× speed."),
    };
    super({
      showTab: ctx.open,
      event: {
        actions, blocked, home, upgrade,
        pending: ctx.pending,
        yard: () => hatchYardOf(ctx.state(), armyAt(ctx.state(), cell()) ?? NO_ARMY),
        rows: () => rows,
        seconds: hatchDuration,
        store: {
          get save() { return remote() === null ? home() : { ...home(), type: "outpost" }; },
          get yard() { return ctx.yard(); },
          get kind() { return kind(); },
          get baseid() { return "dominion-" + cell(); },
          get caps() {
            const cap = ctx.state().cap;
            return { r1: cap, r2: cap, r3: cap, r4: cap };
          },
          credits: 0,
          now,
        },
        remote: {
          current: () => remote()?.toString() ?? null,
          go: baseid => { chosen = baseid === null ? null : Number(baseid); },
        },
        yards: () => {
          const { armies, cells } = ctx.state();
          return armies.map(army => {
            const at = cells.find(({ id }) => id === army.cell);
            return {
              kind: army.kind, baseid: String(army.cell), pinned: false, hcc: army.hcc?.level ?? 0, queued: queued(army),
              title: army.kind === "main" ? "Dominion Yard" : at ? `Outpost (${at.x}, ${at.y})` : "Outpost",
            };
          });
        },
        // The open yard refreshes itself as its own monsters finish.
        refresh: () => { if (remote() !== null) refresh(); },
      },
    });
  }
}
