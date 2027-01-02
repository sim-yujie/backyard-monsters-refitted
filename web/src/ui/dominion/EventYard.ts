import type { PracticeView } from "@/api/dominionTypes";
import type { Scene, SceneContext } from "@/app/SceneManager";
import type { YardPlanner } from "@/app/scenes/YardPlanner";
import { Camera } from "@/game/Camera";
import type { WorkSource } from "@/game/yard/buildingWork";
import { HatchWalkLayer } from "@/game/yard/HatchWalkLayer";
import { playEffect } from "@/game/sound/sound";
import { YardInput } from "@/game/yard/YardInput";
import { YardRenderer, YardView } from "@/game/yard/YardRenderer";
import { readYard, type Yard } from "@/game/yard/yardModel";
import { isEmptyOutpost } from "@/game/yard/ownYards";
import { yardLifeOf } from "@/game/yard/yardLifeModel";
import { Notices } from "@/ui/maproom/Notices";
import { costAmounts } from "@/ui/resourceIcon";
import { isPopupOver } from "@/ui/Popup";
import { prefersReducedMotion } from "@/ui/reducedMotion";
import { dataOf, eventYardLoad, eventYardWork } from "./eventYardLoad";
import { armyAt } from "./hatchProduction";
import { hatchWalks } from "./hatchWalks";
import type { Dominion } from "./Dominion";
import { EventHud } from "./EventHud";
import { openDominionPlanner } from "./Planner";
import { BuildingMenu } from "./BuildingMenu";
import { RepairOffer } from "./RepairOffer";

export class EventYard implements Scene {
  private ctx!: SceneContext;
  private readonly renderer = new YardRenderer();
  private readonly walks = new HatchWalkLayer(this.renderer);
  private previous?: PracticeView;
  private work: WorkSource | null = null;
  private now = () => Math.floor(this.work?.now() ?? this.game.state.now);
  private readonly notices = new Notices();
  private hud!: EventHud;
  private input!: YardInput;
  private camera!: Camera;
  private yard!: Yard;
  private planner: YardPlanner | null = null;
  private repairs!: RepairOffer;
  private menu: BuildingMenu | undefined;
  private size = { width: 1, height: 1 };
  private inset = { top: 70, bottom: 80 };
  private mounted = false;
  private nextTick = 0;
  private nextRefresh = Infinity;
  private shown = "";
  constructor(private readonly game: Dominion) {}

  enter(ctx: SceneContext) {
    const game = this.game;
    this.ctx = ctx;
    this.size = { width: ctx.width, height: ctx.height };
    ctx.stage.addChild(this.renderer.root);
    this.renderer.attach(ctx.renderer);
    this.renderer.setAmbient(true);
    this.notices.mount(ctx.overlay.content);
    this.notices.element.classList.add("yard-notices");
    this.drawYard();
    this.camera = new Camera({ bounds: this.renderer.worldSize(), minZoom: 0.05, maxZoom: 2.5, zoom: 0.9 });
    this.camera.resize(ctx.width, ctx.height);
    this.camera.attach(ctx.canvas);
    this.fit(true);
    this.input = new YardInput({
      camera: this.camera, canvas: ctx.canvas, pick: (x, y) => this.renderer.pick(x, y),
      onHover: (over, mouse) => {
        if (this.planner || this.menu?.busy) return;
        this.renderer.setHovered(over);
        this.renderer.setRangeHover(mouse ? over : null);
      },
      onSelect: b => { if (!this.planner && !game.busy && !this.menu?.busy) this.menu?.select(b); },
      onCancel: () => { if (!this.planner) this.menu?.select(null); },
      onZoomReset: () => this.fit(true),
      onZoomStep: this.zoomStep,
    });
    this.input.attach();
    this.hud = new EventHud({
      mode: game.mode, onReturn: game.leave, onSignOut: game.signOut,
      onSelectYard: game.scout, onMap: game.map,
      onStart: () => game.run({ kind: "start" }),
      onLayout: this.layout, onBuild: () => this.menu?.build(), onKits: () => this.menu?.kits(),
      onActivity: game.showActivity, onTime: () => game.panels.show("clock"),
      onBoard: () => game.panels.show("standings"),
      onAttack: () => game.attack(game.state.yard!.id),
      now: () => this.now(),
      onZoom: this.zoomStep,
    }).mount(ctx.overlay.content);
    this.mounted = true;
    // The layout check opens a building's window by its id, as in the normal yard (YardScene).
    if (import.meta.env.DEV || import.meta.env.VITE_LAYOUT_CHECK === "1") {
      Object.assign(window, {
        __yardBuildings: () => this.yard.buildings.map(({ id, type, level, name }) => ({ id, type, level, name })),
        __yardSelect: (id: number) => {
          const building = this.yard.buildings.find(b => b.id === id);
          if (building) this.menu?.select(building);
          return !!building;
        },
      });
    }
    this.repairs = new RepairOffer({
      state: () => game.state, container: ctx.overlay.modal, start: () => {
        playEffect("repair1");
        this.repair();
      },
      busy: () => !!this.planner || !!this.menu?.busy || isPopupOver(document.body) || !!document.querySelector("dialog[open]"),
    });
    this.updateControls();
    // As in the normal game, an outpost taken over with nothing on it asks for its Starter Kit.
    if (game.arrived(game.state.yard!.id) && isEmptyOutpost(this.yard)) this.menu?.kits();
    game.onChange(action => {
      if (action.kind === "scout" || action.kind === "reset" || this.planner) return;
      if (!game.state.yard) { game.map(); return; }
      this.drawYard();
      this.updateControls();
      if (action.kind === "refresh") game.panels.render();
      if (game.state.now >= game.state.endsAt) game.panels.show("standings");
    });
    if (game.state.now >= game.state.endsAt) game.panels.show("standings");
  }

  private drawYard() {
    const state = this.game.state;
    const tile = state.yard!;
    const load = eventYardLoad(state, tile);
    // Use one clock for the renderer and the Hatch tab. Reopening the planner
    // or a building on the same snapshot must not restart the countdown.
    if (this.previous !== state) this.work = eventYardWork(state, load);
    this.renderer.setWork(this.work);
    // The normal yard's bars over its repairs, with the time left. Nobody else's yard gets any.
    this.renderer.setJobClock(tile.mine ? this.now : null);
    const key = JSON.stringify([tile.kind, tile.mine, tile.buildingdata, tile.buildinghealthdata]);
    if (this.shown !== key) {
      this.walks.destroy();
      this.yard = readYard(load, { foreign: !tile.mine });
      this.renderer.show(this.yard);
      this.shown = key;
    } else if (this.previous && !document.hidden && !prefersReducedMotion() && this.renderer.view === YardView.ISO) {
      for (const walk of hatchWalks(this.previous, state)) this.walks.start(this.yard, walk);
    }
    this.previous = state;
    this.renderer.setLife(yardLifeOf(load, this.yard, tile.mine ? "own" : "visit"));
  }

  private updateControls() {
    const state = this.game.state;
    this.hud.update(state, { editing: !!this.planner, unseen: this.game.unseen });
    this.offerTraps();
    this.repairs.update();
    this.positionNotices();
    if (!this.menu?.refreshPlacement(state, this.yard) && !this.menu?.refreshJob(state, this.yard) && !this.menu?.refreshBuild(state, this.yard)) {
      this.menu?.destroy();
      this.menu = new BuildingMenu({
        now: this.now, refresh: this.refresh, map: this.game.map, moveMonsters: () => this.game.moveMonsters(state.yard!.id, "out"), context: this.ctx, renderer: this.renderer, camera: this.camera, yard: this.yard, state, notices: this.notices,
        prep: !!state.preparing || state.now >= state.endsAt,
        command: this.game.command, order: this.game.order, layout: this.layout, practice: this.game.mode === "practice", repair: this.repair, rebuildTraps: this.rebuildTraps,
      });
    }
    const due = (armyAt(state, state.yard!.id)?.hatcheries ?? [])
      .map(({ hatching }) => hatching?.readyAt ?? 0).filter(t => t > state.now);
    this.nextRefresh = state.preparing || state.now >= state.endsAt ? Infinity :
      performance.now() + Math.max(0, Math.min(state.now + 15, state.endsAt, ...due) - this.now()) * 1000;
  }

  private zoomStep = (direction: number) =>
    this.camera.zoomBy(1.2 ** direction, { x: this.size.width / 2, y: this.size.height / 2 });

  private refresh = () => this.game.run({ kind: "refresh", inspect: this.game.state.yard!.id });

  private rebuildTraps = () => this.game.run({ kind: "rebuild-traps", cell: this.game.state.yard!.id });

  private trapsOffered = "";
  /** Fired traps leave no building to tap, so the yard says it once per visit. */
  private offerTraps() {
    const { yard, now, endsAt, preparing } = this.game.state;
    const fired = yard?.mine && !preparing && now < endsAt ? yard.firedTraps : undefined;
    const key = fired ? `${yard!.id}:${fired.count}` : "";
    if (key === this.trapsOffered) return;
    this.trapsOffered = key;
    if (!fired) return this.notices.clear("dominion-traps");
    const words = document.createElement("span");
    words.className = "dominion-traps-notice";
    words.append(`${fired.count} ${fired.count === 1 ? "trap has" : "traps have"} fired.`, costAmounts(fired.cost) ?? "");
    this.notices.show("dominion-traps", words, {
      level: "info", timeoutMs: 15_000, actionLabel: "Rebuild",
      onAction: () => {
        this.notices.clear("dominion-traps");
        // Offered again if the order is refused.
        this.trapsOffered = "";
        this.rebuildTraps();
      },
    });
  }

  /** Waits its turn: a refresh on the way must not swallow it. */
  private repair = () => void this.game.order({ kind: "repair", cell: this.game.state.yard!.id }).catch(this.game.warn);

  private layout = () => {
    if (this.planner) return this.planner.requestExit();
    const tile = this.game.state.yard!;
    if (!tile.mine || this.game.busy || this.game.state.now >= this.game.state.endsAt) return;
    this.menu?.destroy();
    this.menu = undefined;
    this.renderer.setSelected(null);
    this.renderer.setHovered(null);
    this.renderer.setRangeHover(null);
    this.walks.destroy();
    this.renderer.setLifeHidden(true);
    this.hud.update(this.game.state, { editing: true });
    const prefix = this.game.mode === "practice" ? "practice" : "season-" + this.game.state.startsAt;
    this.planner = openDominionPlanner({
      scope: prefix + (tile.kind === "main" ? ".home" : ".post-" + tile.id),
      yard: this.yard, renderer: this.renderer, camera: this.camera, canvas: this.ctx.canvas,
      overlay: this.ctx.overlay.content, notices: this.notices, readOnlyToolbar: this.hud.hud.element,
      apply: async positions => {
        const result = await this.game.command({ kind: "layout", positions, cell: tile.id });
        return { buildingdata: dataOf(result.yard!), buildinghealthdata: result.yard!.buildinghealthdata };
      },
      onView: view => {
        this.renderer.setView(view);
        this.camera.setBounds(this.renderer.worldSize());
        this.fit(true);
      },
      onInset: inset => { this.inset = inset; this.fit(false); },
      onExit: this.closePlanner, onApplied: this.closePlanner,
    });
  };

  private closePlanner = () => {
    if (!this.mounted) return;
    this.planner?.destroy();
    this.planner = null;
    this.renderer.setLifeHidden(false);
    this.renderer.setView(YardView.ISO);
    this.shown = "";
    this.drawYard();
    this.camera.setBounds(this.renderer.worldSize());
    this.inset = { top: 70, bottom: 80 };
    this.fit(false);
    this.updateControls();
  };

  private positionNotices() {
    const bottom = this.hud.bottom;
    this.game.setNoticeInset(bottom);
    this.notices.setTopInset(Math.ceil(bottom) + 5);
  }

  private fit(reset: boolean) {
    const { width, height } = this.size;
    const rect = this.renderer.fitRect();
    const zoom = Math.max(0.05, Math.min(width / rect.width, (height - this.inset.top - this.inset.bottom) / rect.height, 2.5));
    this.camera.setMinZoom(zoom);
    if (reset) {
      this.camera.zoom = zoom;
      this.camera.setPosition(rect.x + rect.width / 2 - width / 2 / zoom,
        rect.y + rect.height / 2 - (height + this.inset.top - this.inset.bottom) / 2 / zoom);
    }
    this.camera.dirty = true;
  }

  resize(width: number, height: number) {
    const previous = this.size;
    this.size = { width, height };
    if (this.mounted && !this.planner) this.positionNotices();
    if (this.camera) {
      const center = this.camera.screenToWorld({ x: previous.width / 2, y: previous.height / 2 });
      const fitted = !this.planner && this.camera.zoom === this.camera.minZoom;
      this.camera.resize(width, height);
      this.fit(fitted);
      if (!fitted) this.camera.setPosition(center.x - width / 2 / this.camera.zoom, center.y - height / 2 / this.camera.zoom);
    }
  }

  update(dt: number) {
    if (!this.mounted) return;
    const camera = this.camera;
    if (camera.dirty) {
      camera.dirty = false;
      this.renderer.root.scale.set(camera.zoom);
      this.renderer.root.position.set(-camera.position.x * camera.zoom, -camera.position.y * camera.zoom);
      this.renderer.setZoom(camera.zoom);
      this.menu?.setZoom(camera.zoom);
    }
    const rect = camera.visibleWorldRect();
    this.renderer.draw({ x: rect.left, y: rect.top, width: rect.right - rect.left, height: rect.bottom - rect.top }, dt);
    if (performance.now() >= this.nextTick) {
      this.nextTick = performance.now() + 1000;
      this.menu?.tick();
    }
    if (performance.now() >= this.nextRefresh && !document.hidden && !this.planner && !this.game.busy &&
        !this.menu?.interacting && !this.game.panels.holdRefresh) {
      this.nextRefresh = performance.now() + 15000;
      this.refresh();
    }
  }

  exit() {
    this.mounted = false;
    this.planner?.destroy();
    this.menu?.destroy();
    this.repairs?.destroy();
    this.hud?.destroy();
    this.input?.detach();
    this.camera?.detach();
    this.walks.destroy();
    this.renderer.destroy();
    this.notices.destroy();
  }
}
