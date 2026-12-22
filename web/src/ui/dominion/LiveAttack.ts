import { ApiError, type RequestOptions } from "@/api/http";
import type { LiveDominionAttack, LiveFlingEvent, PracticeAction, PracticeView, PracticeYard, Stock } from "@/api/dominionTypes";
import type { BaseLoadResponse, ChampionSaveEntry } from "@/api/types";
import type { Scene, SceneContext } from "@/app/SceneManager";
import { AttackScene } from "@/app/scenes/AttackScene";
import type { AttackPlugin } from "@/game/attack/attackPlugins";
import { describeOutcome, flungChampionsOf, flungOf, summariseAttack } from "@/game/attack/attackSave";
import type { AttackTarget } from "@/game/attack/attackTarget";
import { createArmyPlugin } from "@/game/attack/plugins/army";
import { battlePlugin } from "@/game/attack/plugins/battle";
import { createDropPlugin } from "@/game/attack/plugins/drop";
import type { FlingEvent, FlingLog } from "@/game/combat/rules";
import { INFERNO_LISTED_MONSTERS, LISTED_MONSTERS, labAbility, maxTrainingLevel } from "@/game/monsters/monsterCatalogue";
import { EndAttackPanel } from "@/ui/attack/EndAttackPanel";
import { formatAmount } from "@/ui/format";
import { Notices } from "@/ui/maproom/Notices";
import { dataOf, terrainOf } from "./eventYardLoad";

export interface DominionAttackOptions {
  readonly request: (action: PracticeAction, revision: number, options?: RequestOptions) => Promise<PracticeView>;
  readonly view: PracticeView;
  readonly cell: number;
  readonly onView: (updated: PracticeView) => void;
  readonly onUnavailable?: (message: string) => void;
  readonly onCapture?: (updated: PracticeView) => void;
  readonly returnScene: string;
}

export interface DominionReplayOptions {
  readonly battle: NonNullable<PracticeView["lastBattle"]>;
  readonly returnScene: string;
}

const MONSTERS = [...LISTED_MONSTERS, ...INFERNO_LISTED_MONSTERS];
const LEVELS = Object.fromEntries(MONSTERS.map(({ id }) => [id, maxTrainingLevel(id)]));
const RANKS = Object.fromEntries(MONSTERS.map(({ id }) => [id, labAbility(id)?.costs.length ?? 0]));
const MAIN_YARD_EXPANSION = 6;

const loadOf = (yard: PracticeYard, resources: Stock, currenttime: number, defence: unknown): BaseLoadResponse => ({
  error: 0,
  id: 0,
  basesaveid: 0,
  baseid: `dominion-${yard.id}`,
  worldsize: [32, 32],
  currenttime,
  savetime: currenttime,
  name: yard.name,
  basename: yard.name,
  type: yard.kind === "wild" ? "tribe" : yard.kind,
  buildingdata: dataOf(yard),
  buildinghealthdata: yard.buildinghealthdata,
  ...terrainOf(yard),
  ...(yard.kind === "main" ? { storedata: { ENL: { q: MAIN_YARD_EXPANSION } } } : {}),
  resources,
  defenderforces: defence,
});

const championOf = ({ t, l, hp, pl, fb, s }: LiveDominionAttack["attackerChampions"][number]): ChampionSaveEntry => ({
  t, l, hp, pl: pl ?? 0, fb: fb ?? 0, ft: 0, fd: 0, status: 0, s,
});

const targetOf = (attack: LiveDominionAttack, storageCap: number): AttackTarget => ({
  baseid: `dominion-${attack.cell}`,
  name: attack.yard.name,
  kind: attack.yard.kind,
  cell: { col: attack.yard.x, row: attack.yard.y },
  load: {
    ...loadOf(attack.yard, attack.resources, attack.startedAt, attack.defence),
    attackerhealth: Object.fromEntries(attack.attackerChampions.map(({ t, hp }) => [t, hp])),
  },
  roster: {
    champions: attack.attackerChampions.map(championOf),
    monsters: attack.housed,
    levels: LEVELS,
    ranks: RANKS,
    resources: attack.attackerResources,
    storageCap,
    sources: [],
    siege: null,
    flingerLevel: attack.flingerLevel ?? 4,
    catapultLevel: attack.catapultLevel,
  },
});

const wireEvents = (events: readonly FlingEvent[]): LiveFlingEvent[] => events.flatMap((event): LiveFlingEvent[] => {
  if (event.kind === "siege") return [];
  if (event.kind !== "fling") return [event];
  const { t, x, y, r, monsters, champion } = event;
  return [{
    kind: "fling", t, x, y, r, monsters,
    ...(champion && { champion: { t: champion.t, ...(champion.s && { s: champion.s }) } }),
  }];
});

/** Native attack panels use these callbacks to settle event orders and show the saved outcome. */
const liveSettlement = (options: DominionAttackOptions, attack: LiveDominionAttack, first: PracticeView): AttackPlugin =>
  ({ session, notices, modal, goToMap, showResources, presentation }) => {
    let latest = first;
    let pending = false;
    let stopped = false;
    let finished = false;
    let attempted = 0;
    let confirmed = 0;
    let report: EndAttackPanel | null = null;
    let showReport: number | undefined;
    let closedEmpty = false;
    let retry: number | undefined;

    const showClaim = (view: PracticeView) => {
      const yard = view.yard;
      if (!yard?.canCapture || yard.id !== attack.cell || !report) return;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn btn--primary";
      button.textContent = `Take over · ${formatAmount(yard.captureCost)} each`;
      button.disabled = Object.values(view.resources).some(amount => amount < yard.captureCost);
      button.addEventListener("click", () => {
        button.disabled = true;
        void options.request({ kind: "capture", cell: attack.cell }, latest.revision).then(captured => {
          options.onView(captured);
          options.onCapture?.(captured);
          if (!stopped) goToMap();
        }).catch(error => {
          const errorLine = document.createElement("p");
          errorLine.textContent = error instanceof ApiError ? error.message : "Could not capture this outpost.";
          report?.setExtra(errorLine);
        });
      });
      report.setExtra(button);
    };

    const savedReport = () => {
      if (!report || !finished) return;
      const yard = latest.yard;
      report.setSaved({
        note: latest.message || "Battle ended.",
        ...(yard?.id === attack.cell && {
          result: { ...describeOutcome(yard.kind, yard.name.replace(" · Training camp", ""), yard.damage), damage: yard.damage },
        }),
        ...(yard?.shieldUntil && yard.shieldUntil > latest.now && !yard.canCapture
          ? { protectedUntil: yard.shieldUntil, now: latest.now } : {}),
      });
      showClaim(latest);
    };

    const openReport = () => {
      if (report || stopped) return;
      if (presentation.playing()) {
        const since = performance.now();
        showReport = window.setInterval(() => {
          if (presentation.playing() && performance.now() - since < 5500) return;
          window.clearInterval(showReport);
          renderReport();
        }, 100);
      } else renderReport();
    };

    const renderReport = () => {
      if (report || stopped) return;
      report = new EndAttackPanel({
        // An attack that closed by itself was not a retreat; the server's line says why.
        summary: { ...summariseAttack(session), ...(closedEmpty && { endReason: null }) },
        onReturn: goToMap,
        onLeave: goToMap,
        onRetry: () => { report?.setSaving(); flush(); },
      }).mount(modal);
      savedReport();
    };

    const makeOrder = (finish: boolean): PracticeAction => {
      const { tick } = session.state();
      return {
        kind: "attack-progress", cell: attack.cell, attackId: attack.id,
        tick, events: wireEvents(session.flingLog().events), ...(finish && { finish: true }),
      };
    };

    const flush = () => {
      if (stopped || pending || finished) return;
      const state = session.state();
      const finish = state.phase === "ended";
      if (!finish && !session.hasActed()) return;
      window.clearTimeout(retry);
      const order = makeOrder(finish);
      attempted = state.eventCount;
      const abort = new AbortController();
      const timeout = window.setTimeout(() => abort.abort(), 8000);
      pending = true;
      if (finish) openReport();
      void options.request(order, latest.revision, { signal: abort.signal }).then(next => {
        latest = next;
        if (stopped) return;
        options.onView(next);
        if (finish) {
          finished = true;
          showResources(next.resources);
          savedReport();
        } else if (next.attack?.id !== attack.id) {
          // The yard changed, or someone else landed first: nothing here counts any more.
          stopped = true;
          stopLanding();
          const words = next.message || "This attack has ended.";
          if (options.onUnavailable) options.onUnavailable(words);
          else goToMap();
        } else {
          confirmed = attempted;
          session.holdDrops(session.state().eventCount > confirmed);
          notices.clear("dominion-connection");
        }
      }).catch(error => {
        if (stopped) return;
        const message = error instanceof ApiError ? error.message : "Could not reach the Dominion server.";
        if (finish) {
          window.clearInterval(showReport);
          renderReport();
          report?.setFailed({ message, canRetry: true });
        } else {
          notices.show("dominion-connection", `${message} Retrying…`, { level: "warning" });
          retry = window.setTimeout(flush, 2000);
        }
      }).finally(() => {
        window.clearTimeout(timeout);
        pending = false;
        const next = session.state();
        // A Retreat may have landed while a checkpoint was in flight.
        if (!stopped && !finish && (next.phase === "ended" || next.eventCount > attempted)) flush();
      });
    };
    // Until monsters land the server holds nothing for this attack, and closes it soon.
    const landUntil = attack.landBy === undefined ? null : performance.now() + Math.max(0, attack.landBy - first.now) * 1000;
    let landing: number | undefined;
    const stopLanding = () => {
      window.clearInterval(landing);
      landing = undefined;
      notices.clear("dominion-landing");
    };
    const tickLanding = () => {
      const state = session.state();
      if (stopped || landUntil === null || state.phase === "ended" ||
          session.flingLog().events.some(event => event.kind === "fling")) return stopLanding();
      const left = Math.ceil((landUntil - performance.now()) / 1000);
      if (left > 0) {
        notices.show("dominion-landing", `Land monsters within ${left} s, or the attack closes.`, { level: left > 10 ? "info" : "warning" });
        return;
      }
      stopLanding();
      closedEmpty = true;
      session.retreat();
    };
    if (landUntil !== null) {
      landing = window.setInterval(tickLanding, 500);
      tickLanding();
    }
    let checkpointQueued = false;
    const unsubscribe = session.subscribe(state => {
      if (checkpointQueued || finished || (state.phase !== "ended" && state.eventCount <= attempted)) return;
      checkpointQueued = true;
      // One yard tap can send both the selected champion and Krallen. Let the
      // input handler complete both flings before freezing the checkpoint.
      queueMicrotask(() => {
        checkpointQueued = false;
        if (stopped || finished) return;
        session.holdDrops(true);
        flush();
      });
    });
    const heartbeat = window.setInterval(() => {
      if (session.state().phase === "running") flush();
    }, 10_000);
    const onPageHide = () => {
      if (finished || stopped) return;
      void options.request(makeOrder(true), latest.revision, { keepalive: true }).catch(() => {});
    };
    window.addEventListener("pagehide", onPageHide);
    return () => {
      stopped = true;
      stopLanding();
      unsubscribe();
      window.clearInterval(heartbeat);
      window.clearInterval(showReport);
      window.clearTimeout(retry);
      window.removeEventListener("pagehide", onPageHide);
      report?.close();
    };
  };

export function createDominionAttack(options: DominionAttackOptions): Scene {
  let active = false;
  let scene: Scene | undefined;
  let notices: Notices | undefined;
  return {
    async enter(context: SceneContext) {
      active = true;
      notices = new Notices();
      notices.mount(context.overlay.content);
      notices.show("dominion-attack", "Opening battle…", { level: "info" });
      try {
        const started = await options.request({ kind: "begin-attack", cell: options.cell }, options.view.revision);
        if (!active) return;
        options.onView(started);
        const attack = started.attack;
        if (!attack) throw new Error("This attack is unavailable.");
        if (attack.tick > 0 || attack.events.length) {
          // A previous tab left this fight open. Settle its confirmed orders before showing the replay.
          const saved = await options.request({
            kind: "attack-progress", cell: attack.cell, attackId: attack.id,
            tick: attack.tick, events: attack.events, finish: true,
          }, started.revision);
          if (!active) return;
          options.onView(saved);
          const battle = saved.lastBattle;
          if (!battle || battle.cell !== attack.cell) {
            context.goTo(options.returnScene);
            return;
          }
          scene = createDominionReplay({ battle, returnScene: options.returnScene });
        } else {
          const target = targetOf(attack, started.cap);
          const isolated = { target, returnScene: options.returnScene, seed: attack.seed };
          scene = new AttackScene([
            createArmyPlugin({ isolated: true }), createDropPlugin({ isolated: true }), battlePlugin,
            liveSettlement(options, attack, started),
          ], { isolated });
        }
        notices.destroy();
        notices = undefined;
        await scene.enter?.(context);
      } catch (error) {
        if (!active) return;
        notices?.clear("dominion-attack");
        notices ??= new Notices().mount(context.overlay.content);
        const text = error instanceof ApiError || error instanceof Error ? error.message : "Could not open the battle.";
        if (options.onUnavailable) {
          options.onUnavailable(text);
          return;
        }
        notices.show("dominion-attack", text, {
          actionLabel: "Return to map",
          onAction: () => context.goTo(options.returnScene),
        });
      }
    },
    update(delta) { scene?.update?.(delta); },
    resize(width, height) { scene?.resize?.(width, height); },
    exit() {
      active = false;
      notices?.destroy();
      scene?.exit?.();
    },
  };
}

interface DominionReplay extends FlingLog {
  readonly tick: number;
  readonly levels?: typeof LEVELS;
  readonly ranks?: typeof RANKS;
  readonly defence?: unknown;
}

export function createDominionReplay({ battle, returnScene }: DominionReplayOptions): Scene {
  const replay = battle.replay as DominionReplay | undefined;
  if (!replay || !Array.isArray(replay.events)) {
    return { enter: context => context.goTo(returnScene) };
  }
  const target: AttackTarget = {
    baseid: `dominion-${battle.cell}`,
    name: battle.yard.name,
    kind: battle.yard.kind,
    load: loadOf(battle.yard, battle.resources, 0, replay.defence),
    roster: {
      monsters: flungOf(replay.events), levels: replay.levels ?? LEVELS, ranks: replay.ranks ?? RANKS,
      champions: flungChampionsOf(replay.events), flingerLevel: 4, catapultLevel: 0, sources: [], siege: null, resources: null,
    },
  };
  const playback: AttackPlugin = ({ session, dock, goToMap }) => {
    session.playScript(replay.events, replay.tick);
    const skip = document.createElement("button");
    skip.type = "button";
    skip.textContent = "Skip to end";
    skip.className = "btn btn--primary";
    skip.addEventListener("click", () => {
      if (session.state().phase === "ended") goToMap();
      else session.skipToEnd();
    });
    dock.append(skip);
    const unsubscribe = session.subscribe(state => {
      if (state.phase === "ended") skip.textContent = "Return to map";
    });
    return () => { unsubscribe(); skip.remove(); };
  };
  return new AttackScene([battlePlugin, playback], {
    watch: true,
    isolated: { target, returnScene, seed: replay.seed, defending: battle.yard.mine },
  });
}
