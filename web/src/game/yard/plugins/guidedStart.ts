import { guideActions, type GuideActions } from "@/api/guide";
import type { Onboarding } from "@/api/types";
import { guideBus, GuideScreen } from "@/game/guide/guideBus";
import { guideSkippable, noteGuideSkip } from "@/game/guide/guideSkip";
import { noteRetry } from "@/game/guide/practiceRetry";
import { housedCount } from "@/game/monsters/housing";
import { isTouchDevice } from "@/game/touchDevice";
import { walkIntoHousing, type MonsterWalkIn } from "@/game/guide/MonsterWalkIn";
import { StagedRaidLayer } from "@/game/guide/StagedRaidLayer";
import { SPAWN_DISTANCE } from "@/game/guide/stagedRaid";
import {
  buildMicroStep,
  CUES,
  dotsFor,
  FREE_POKEYS,
  guideBuildOf,
  GUIDE_BUILDS,
  isGuideStep,
  LINES,
  TOUR,
  type GuideStepName,
} from "@/game/guide/steps";
import { findTarget, registerCanvasTarget, TUT_ATTRIBUTE, tutTarget, TutTarget, type TargetRect } from "@/game/guide/targets";
import { offerGuideTour } from "@/game/guide/tour";
import type { YardBuilding } from "@/game/yard/yardModel";
import { YARD_PLUGINS, type YardMounts, type YardPlugin } from "@/game/yard/yardPlugins";
import { GuideOverlay, type GuideStep } from "@/ui/guide/GuideOverlay";
import type { BobAction } from "@/ui/guide/BobBubble";
import "@/ui/styles/guide-start.css";

/**
 * Own-yard plugin for the new-player tutorial's guided start package (b): Bob's steps on the
 * own yard and the staged raid (`docs/design/tutorial.md` §2, §4).
 * Issue #227.
 *
 * The server holds the macro step (`onboarding.guide.step`, on every yard
 * answer) and makes every grant; this runner only shows Bob for that step,
 * works out the micro step from what is on screen, and calls the guide's
 * routes when the player has done what he asked. A reload resumes at the
 * server's step. A refusal means the screen fell behind the server: the yard
 * is re-read and Bob carries on from the step it says.
 *
 * The yard part is steps 1 to 13 and 17 to 19; Map Room 1 runs 13 to 16
 * (`game/guide/mr1Guide.ts`) and the attack scene the practice attack
 * (`game/attack/plugins/practice.ts`). Main yard only. While the guided start
 * is not running, the plugin offers Help's tour instead (Q5).
 */

/** The place line where the building follows the pointer and a click builds it. */
const PLACE_BY_CLICK = "Move it onto the grass and click to build it there.";

/** How often the screen is looked at again for the micro step, ms. */
const POLL_MS = 250;
/** A collect step whose button never shows (nothing to bank) offers Next after this, ms. */
const COLLECT_FALLBACK_MS = 3000;
/** Skip appears in the raid after this, ms (§4). */
const RAID_SKIP_MS = 3000;
/** How long home waits before asking how an unsettled practice attack went, ms. */
const ATTACK_SETTLE_MS = 1500;

/** The Town Hall and the guide's buildings, by type. */
const TOWN_HALL = 14;
const SNIPER = GUIDE_BUILDS["build-sniper"]!.type;
const HOUSING = GUIDE_BUILDS["build-housing"]!.type;

const centreOf = (building: YardBuilding): { x: number; y: number } => ({
  x: building.x + building.footprint[0] / 2,
  y: building.y + building.footprint[1] / 2,
});

/** What Bob shows, with the key that says whether it changed. */
interface View {
  key: string;
  step: GuideStep | null;
  /** Called after the step is on screen (to tag a bubble button as the target). */
  after?: () => void;
}

/** The target name the bubble's own Finish now button is tagged with. */
const GUIDE_FINISH = "guide-finish";

/**
 * The ground the raid or the Pokeys' walk-in plays on, as a canvas target:
 * Bob's spotlight leaves it undimmed so the player can watch them.
 */
const GUIDE_SCENE = "guide-scene";

/** The yard's controls the raid's hole stays clear of: the dock, Collect all, the yard switcher. */
const SCENE_CLEAR_OF = '[data-tut^="dock-"], [data-tut="collect-all"], [data-tut="yard-switcher"]';

export class GuidedStartRunner {
  private readonly overlay: GuideOverlay;
  private readonly actions: GuideActions;
  private readonly unsubscribe: (() => void)[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private shownKey: string | null = null;
  private busy = false;
  private asking = false;
  private destroyed = false;

  // What the screen is doing, from the guide bus.
  private menuOpen = false;
  private carrying: number | null = null;

  // Local sub-states the server does not need.
  private collected = false;
  private collectSince: number | null = null;
  private raid: StagedRaidLayer | null = null;
  private raidOver = false;
  private raidSkippable = false;
  private raidTimer: ReturnType<typeof setTimeout> | null = null;
  private walkIn: MonsterWalkIn | null = null;
  /** The army answer came back: Bob says his Pokeys line until Next. */
  private pokeysLine = false;
  /** The gift was asked for at this step already (a refusal is not asked again). */
  private armyTried = false;
  /** The practice attack's result was asked for, back home at `attack` (once per yard). */
  private attackAsked = false;
  private attackTimer: ReturnType<typeof setTimeout> | null = null;
  /** The Goals panel is open (`screen` / `screenClosed` "goals"). */
  private goalsOpen = false;
  private goalsSeen = false;
  private tour: number | null = null;
  private tourRaid: StagedRaidLayer | null = null;
  private withdrawTour: (() => void) | null = null;

  constructor(private readonly mounts: YardMounts) {
    this.overlay = new GuideOverlay(mounts.overlay.guide);
    this.actions = guideActions(mounts.store);
  }

  start(): void {
    const { store } = this.mounts;
    this.unsubscribe.push(
      registerCanvasTarget(GUIDE_SCENE, () => this.sceneRect()),
      store.subscribe(() => this.render()),
      guideBus.on("buildMenu", ({ open }) => {
        this.menuOpen = open;
        this.render();
      }),
      guideBus.on("carry", ({ type }) => {
        this.carrying = type;
        this.render();
      }),
      guideBus.on("panel", () => this.render()),
      guideBus.on("banked", () => {
        if (this.step() === "collect") this.collected = true;
        this.render();
      }),
      // The Goals panel (package a) says when it opens and closes.
      guideBus.on("screen", ({ id }) => {
        if (id !== GuideScreen.GOALS) return;
        this.goalsOpen = true;
        void this.goalsOpened();
        this.render();
      }),
      guideBus.on("screenClosed", ({ id }) => {
        if (id !== GuideScreen.GOALS) return;
        this.goalsOpen = false;
        this.render();
      }),
    );
    this.timer = setInterval(() => this.render(), POLL_MS);
    this.render();
  }

  destroy(): void {
    this.destroyed = true;
    for (const off of this.unsubscribe) off();
    this.unsubscribe.length = 0;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    if (this.raidTimer !== null) clearTimeout(this.raidTimer);
    if (this.attackTimer !== null) clearTimeout(this.attackTimer);
    this.raid?.destroy();
    this.raid = null;
    this.tourRaid?.destroy();
    this.tourRaid = null;
    this.walkIn?.destroy();
    this.walkIn = null;
    this.withdrawTour?.();
    this.withdrawTour = null;
    this.overlay.destroy();
  }

  /** Where the raid or the walk-in plays, on screen; null while neither does. */
  private sceneRect(): TargetRect | null {
    const box = this.raid?.worldBox() ?? this.tourRaid?.worldBox() ?? this.walkIn?.worldBox() ?? null;
    // No canvas or camera (a yard not drawn yet, or a test's stand-in): nothing on screen to find.
    const { camera, canvas } = this.mounts as Partial<YardMounts>;
    if (!box || !camera || !canvas) return null;
    const bounds = canvas.getBoundingClientRect();
    const topLeft = camera.worldToScreen({ x: box.x, y: box.y });
    const bottomRight = camera.worldToScreen({ x: box.x + box.width, y: box.y + box.height });
    const hole = {
      left: Math.max(bounds.left, bounds.left + topLeft.x),
      top: Math.max(bounds.top, bounds.top + topLeft.y),
      right: Math.min(bounds.right, bounds.left + bottomRight.x),
      bottom: Math.min(bounds.bottom, bounds.top + bottomRight.y),
    };
    // The yard's own controls stay locked under the dim (Q16): the hole stops short of them.
    for (const control of document.querySelectorAll<HTMLElement>(SCENE_CLEAR_OF)) {
      const rect = control.getBoundingClientRect();
      if (rect.width === 0 || rect.right <= hole.left || rect.left >= hole.right) continue;
      if (rect.bottom <= hole.top || rect.top >= hole.bottom) continue;
      if (rect.left > (hole.left + hole.right) / 2) hole.right = Math.min(hole.right, rect.left - 6);
      else hole.bottom = Math.min(hole.bottom, rect.top - 6);
    }
    if (hole.right <= hole.left || hole.bottom <= hole.top) return null;
    return { left: hole.left, top: hole.top, width: hole.right - hole.left, height: hole.bottom - hole.top };
  }

  /* ── Reading the server's step ───────────────────────────────────────── */

  private onboarding(): Onboarding | undefined {
    return this.mounts.store.save.onboarding;
  }

  /** The step while the guide runs; null when it is over or never ran. */
  private step(): GuideStepName | null {
    const guide = this.onboarding()?.guide;
    if (!guide) return null;
    if (guide.state === "pending") return "welcome";
    if (guide.state !== "active") return null;
    return isGuideStep(guide.step) ? guide.step : null;
  }

  private building(id: number | undefined): YardBuilding | null {
    return id === undefined ? null : this.mounts.store.building(id);
  }

  private firstOfType(type: number): YardBuilding | null {
    return this.mounts.store.yard.buildings.find((one) => one.type === type) ?? null;
  }

  /* ── Drawing ─────────────────────────────────────────────────────────── */

  private render(): void {
    // A route answering after the yard closed must not bring Bob back on a torn-down overlay.
    if (this.destroyed || this.tour !== null) return;
    noteGuideSkip(this.onboarding());
    const step = this.step();
    this.offerTour(step === null);
    if (step === null || this.mounts.scene.plannerOpen()) {
      this.show({ key: "none", step: null });
      return;
    }
    if (this.asking) return;
    // A screen Bob does not run (the Goals panel) is open: he waits out of its way.
    if (this.goalsOpen) {
      this.show({ key: "aside", step: null });
      return;
    }
    if (step !== "pokeys") this.armyTried = false;
    this.show(this.viewFor(step));
  }

  private show(view: View): void {
    // Where the guide stands, for the tutorial walk in CI (web/e2e/tutorial):
    // the server's macro step (or the guide's state once it is over) and the micro step shown.
    const layer = this.mounts.overlay.guide;
    layer.dataset["guideStep"] = this.step() ?? this.onboarding()?.guide?.state ?? "none";
    layer.dataset["guideView"] = view.key;
    // Skip comes and goes with the server's word, so it is part of what is shown.
    const key = `${view.key}${guideSkippable() ? ":skip" : ""}`;
    if (key === this.shownKey) return;
    this.shownKey = key;
    if (!view.step) {
      this.overlay.hide();
      return;
    }
    this.overlay.show(view.step);
    view.after?.();
  }

  /**
   * Bob's line with the step's dots, and Skip only for an account whose guide
   * started before Skip was taken away (owner, 11 Dec 2026: the guided start
   * comes first and cannot be skipped).
   */
  private line(step: GuideStepName, line: Omit<GuideStep, "dots" | "skip">): GuideStep {
    return {
      ...line,
      dots: dotsFor(step),
      ...(guideSkippable() && { skip: { label: "Skip", onClick: () => this.askSkip() } }),
    };
  }

  private next(label: string, run: () => void): BobAction[] {
    return [{ label, primary: true, onClick: run }];
  }

  private viewFor(step: GuideStepName): View {
    switch (step) {
      case "welcome":
        return {
          key: "welcome",
          step: this.line(step, {
            text: LINES.welcome(this.mounts.store.save.name ?? ""),
            actions: this.next("Next", () => this.advance("welcome")),
          }),
        };
      case "collect":
        return this.collectView();
      case "build-sniper":
      case "build-housing":
      case "build-maproom":
      case "build-flinger":
        return this.buildView(step);
      case "finish-sniper":
      case "finish-housing":
      case "finish-maproom":
      case "finish-flinger":
        return this.finishView(step);
      case "raid":
        return this.raidView();
      case "pokeys":
        return this.pokeysView();
      case "attack":
      case "attack-result":
        return this.attackBackView(step);
      case "open-map":
      case "pick-camp":
        return {
          key: `map:${step}`,
          step: this.line(step, {
            text: step === "open-map" ? LINES.openMap : LINES.mapAgain,
            cue: CUES.openMap!,
            target: TutTarget.DOCK_MAP,
          }),
        };
      case "home-goals":
        return this.goalsView();
      case "finish-now":
        return {
          key: "finish-now",
          step: this.line(step, {
            text: LINES.finishNow,
            cue: CUES.finishNow!,
            target: TutTarget.HUD_SHINY,
            actions: this.next("Next", () => this.advance("finish-now")),
          }),
        };
      case "protection":
        return {
          key: "protection",
          step: this.line(step, {
            text: LINES.protection,
            cue: CUES.protection!,
            actions: this.next("Finish", () => this.advance("protection")),
          }),
        };
    }
  }

  private collectView(): View {
    if (this.collected) {
      return {
        key: "collect:done",
        step: this.line("collect", {
          text: LINES.collected,
          cue: CUES.collected!,
          actions: this.next("Next", () => this.advance("collect")),
        }),
      };
    }
    const shown = findTarget(TutTarget.COLLECT_ALL) !== null;
    if (shown) this.collectSince = null;
    else this.collectSince ??= Date.now();
    // Nothing to collect (the Snapper is empty): Bob does not wait on a button that is not there.
    const stuck = !shown && this.collectSince !== null && Date.now() - this.collectSince > COLLECT_FALLBACK_MS;
    return {
      key: `collect:${stuck ? "stuck" : "wait"}`,
      step: this.line("collect", {
        text: LINES.collect,
        cue: CUES.collect!,
        target: TutTarget.COLLECT_ALL,
        ...(stuck && { actions: this.next("Next", () => this.advance("collect")) }),
      }),
    };
  }

  private buildView(step: GuideStepName): View {
    if (this.pokeysLine) return this.pokeysView();
    const build = guideBuildOf(step)!;
    const picked =
      document.querySelector(`.build-tile[data-type="${build.type}"][aria-pressed="true"]`) !== null &&
      findTarget(TutTarget.BUILD_GO) !== null;
    const micro = buildMicroStep(build, {
      carrying: this.mounts.scene.carrying() ? this.carrying : null,
      menuOpen: this.menuOpen,
      picked,
      cardShown: findTarget(`${TutTarget.BUILD_CARD}${build.type}`) !== null,
      touch: isTouchDevice(),
    });
    // A desktop places with a click and shows no Build here: point at the building in hand.
    const here = micro.key !== "place" || findTarget(TutTarget.BUILD_HERE) !== null;
    return {
      key: `${step}:${micro.key}:${here}`,
      step: this.line(step, {
        text: here ? micro.text : PLACE_BY_CLICK,
        cue: micro.cue,
        target: here ? micro.target : TutTarget.CARRY_GHOST,
        block: micro.block,
      }),
    };
  }

  private finishView(step: GuideStepName): View {
    const build = guideBuildOf(step)!;
    const buildingCue = { kind: "building", type: build.type } as const;
    const id =
      this.onboarding()?.guide.building ??
      this.mounts.store.yard.buildings.find((one) => one.type === build.type && one.countdown?.kind === "build")?.id;
    const building = this.building(id);
    if (!building || id === undefined) {
      // The answer is on its way, or the yard is behind: read it again.
      return { key: `${step}:wait`, step: this.line(step, { text: build.lines.finishTap, cue: buildingCue }) };
    }
    if (this.mounts.scene.selectedBuilding() !== id) {
      return {
        key: `${step}:tap:${id}`,
        step: this.line(step, {
          text: build.lines.finishTap,
          cue: buildingCue,
          target: `${TutTarget.BUILDING}${id}`,
        }),
        after: () => {
          const centre = centreOf(building);
          this.mounts.scene.centreOn(centre.x, centre.y);
        },
      };
    }
    return {
      key: `${step}:finish:${id}`,
      step: this.line(step, {
        text: build.lines.finishNow,
        cue: build.finishCue,
        target: GUIDE_FINISH,
        // From the right, so the hand does not cover Bob's own words.
        side: "right",
        actions: this.next("Finish now (free)", () => void this.finish(id)),
      }),
      after: () => this.tagFinishButton(),
    };
  }

  /** The bubble's Finish now is what the hand points at. */
  private tagFinishButton(): void {
    const button = this.mounts.overlay.guide.querySelector<HTMLElement>(".guide-bob__action.btn--primary");
    if (button) tutTarget(button, GUIDE_FINISH);
  }

  private raidView(): View {
    if (this.raidOver) {
      return {
        key: "raid:end",
        step: this.line("raid", {
          text: LINES.raidEnd,
          actions: this.next("Next", () => this.advance("raid")),
        }),
      };
    }
    const tower = this.firstOfType(SNIPER);
    if (!tower) return { key: "raid:wait", step: this.line("raid", { text: LINES.raidStart }) };
    if (!this.raid) this.startRaid(tower);
    const text = document.createDocumentFragment();
    const banner = document.createElement("strong");
    banner.className = "guide-raid__banner";
    banner.textContent = LINES.raidBanner;
    text.append(banner, document.createElement("br"), LINES.raidStart);
    return {
      key: `raid:play:${this.raidSkippable}`,
      step: this.line("raid", {
        text,
        target: GUIDE_SCENE,
        ...(this.raidSkippable && {
          actions: [{ label: "Skip the raid", onClick: () => this.raid?.skip() }],
        }),
      }),
    };
  }

  private startRaid(tower: YardBuilding): void {
    const hall = this.firstOfType(TOWN_HALL);
    const centre = centreOf(tower);
    this.centreOnRaid(centre, hall);
    this.raid = new StagedRaidLayer(this.mounts.renderer, centre, hall ? centreOf(hall) : null, () => {
      this.raidOver = true;
      this.shownKey = null;
      this.render();
    });
    this.raid.start();
    this.raidTimer = setTimeout(() => {
      this.raidSkippable = true;
      this.render();
    }, RAID_SKIP_MS);
  }

  /** The camera between the tower and where the oozes come from, so the whole walk is in view. */
  private centreOnRaid(tower: { x: number; y: number }, hall: YardBuilding | null): void {
    const from = hall ? centreOf(hall) : { x: tower.x - 1, y: tower.y };
    const dx = tower.x - from.x;
    const dy = tower.y - from.y;
    const length = Math.hypot(dx, dy) || 1;
    const ahead = SPAWN_DISTANCE / 2;
    this.mounts.scene.centreOn(tower.x + (dx / length) * ahead, tower.y + (dy / length) * ahead);
  }

  private pokeysView(): View {
    if (this.pokeysLine) {
      return {
        key: "pokeys:line",
        step: this.line("pokeys", {
          text: LINES.pokeys,
          cue: CUES.pokeys!,
          target: this.walkIn?.worldBox() ? GUIDE_SCENE : this.walkInTarget(),
          actions: this.next("Next", () => {
            this.pokeysLine = false;
            this.shownKey = null;
            this.render();
          }),
        }),
      };
    }
    if (!this.busy && !this.armyTried) void this.army();
    return { key: "pokeys:wait", step: this.line("pokeys", { text: LINES.pokeys, cue: CUES.pokeys! }) };
  }

  /**
   * Home with the practice attack not settled (tutorial-fix, 14 Dec 2026):
   * the game was closed or reloaded mid-fight, or closed on the end panel.
   * At `attack` the server's copy of the camp decides at once (a win goes to
   * Goals, which also frees players who won and closed the game before the
   * landing moved the guide on); at `attack-result` Bob offers the free retry
   * here, and Try again opens the map with the camp glowing, so nobody has to
   * find the Map button.
   */
  private attackBackView(step: "attack" | "attack-result"): View {
    if (step === "attack") {
      if (!this.busy && !this.attackAsked) {
        this.attackAsked = true;
        // A moment for an attack's last save, sent as the page went, to land first.
        this.attackTimer = setTimeout(() => {
          this.attackTimer = null;
          if (!this.destroyed && this.step() === "attack") void this.call(() => this.actions.advance("attack"));
        }, ATTACK_SETTLE_MS);
      }
      return { key: "attack:check", step: this.line(step, { text: LINES.checking }) };
    }
    return {
      key: "attack:retry",
      step: this.line(step, {
        text: LINES.retryHome,
        cue: CUES.retryHome!,
        mood: "worried",
        actions: this.next("Try again", () => void this.retryPractice()),
      }),
    };
  }

  /** Bob's free retry from home: 15 Pokeys and the camp at full health, then the map. */
  private async retryPractice(): Promise<void> {
    const ok = await this.call(() => this.actions.army());
    if (ok) noteRetry();
    if (ok && this.step() === "pick-camp") this.mounts.scene.openMap();
  }

  private walkInTarget(): string | null {
    const housing = this.firstOfType(HOUSING);
    return housing ? `${TutTarget.BUILDING}${housing.id}` : null;
  }

  private goalsView(): View {
    // Opened once already: the advance is on its way.
    if (this.goalsSeen) return { key: "goals:seen", step: null };
    if (!findTarget(TutTarget.DOCK_GOALS)) {
      return {
        key: "goals:nobutton",
        step: this.line("home-goals", {
          text: LINES.homeGoalsNoButton,
          cue: CUES.homeGoalsNoButton!,
          actions: this.next("Next", () => this.advance("home-goals")),
        }),
      };
    }
    // Folded into the More fan (the dock since patch 11.6): the hand points at More, and so do Bob's words.
    if (findTarget(TutTarget.DOCK_GOALS)?.element?.getAttribute(TUT_ATTRIBUTE) === TutTarget.DOCK_MORE) {
      return {
        key: "goals:more",
        step: this.line("home-goals", { text: LINES.homeGoalsMore, cue: CUES.homeGoalsMore!, target: TutTarget.DOCK_GOALS }),
      };
    }
    return {
      key: "goals:point",
      step: this.line("home-goals", { text: LINES.homeGoals, cue: CUES.homeGoals!, target: TutTarget.DOCK_GOALS }),
    };
  }

  /* ── Skip ────────────────────────────────────────────────────────────── */

  private askSkip(): void {
    this.asking = true;
    this.shownKey = "skip-ask";
    this.overlay.show({
      text: LINES.skipAsk,
      mood: "worried",
      actions: [
        {
          label: "Keep going",
          onClick: () => {
            this.asking = false;
            this.shownKey = null;
            this.render();
          },
        },
        {
          label: "Skip",
          primary: true,
          onClick: () => {
            this.asking = false;
            void this.call(() => this.actions.skip());
          },
        },
      ],
    });
  }

  /* ── Routes ──────────────────────────────────────────────────────────── */

  /** Runs one guide route; a refusal re-reads the yard so Bob follows the server. */
  private async call(run: () => Promise<{ ok: boolean }>): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    try {
      const result = await run();
      if (!result.ok) await this.mounts.store.refresh();
      return result.ok;
    } finally {
      this.busy = false;
      this.shownKey = null;
      this.render();
    }
  }

  private advance(from: GuideStepName): void {
    if (from === "collect") this.collected = false;
    if (from === "raid") {
      this.raid?.destroy();
      this.raid = null;
    }
    void this.call(() => this.actions.advance(from));
  }

  private async finish(id: number): Promise<void> {
    const ok = await this.call(() => this.actions.finish(id));
    if (ok) this.mounts.scene.closePanel();
  }

  private async army(): Promise<void> {
    this.armyTried = true;
    this.busy = true;
    try {
      const result = await this.actions.army();
      if (!result.ok) {
        await this.mounts.store.refresh();
        return;
      }
      this.pokeysLine = true;
      this.playWalkIn(Math.max(result.report.added, 1));
    } finally {
      this.busy = false;
      this.shownKey = null;
      this.render();
    }
  }

  /**
   * Bob's Pokeys walk in from the yard's edge to the Housing. The server has
   * housed them already, so the pen leaves them out until they get there (#228).
   */
  private playWalkIn(count: number): void {
    const housing = this.firstOfType(HOUSING);
    if (!housing) return;
    this.walkIn?.destroy();
    const { renderer, store } = this.mounts;
    const walking = Math.min(count, FREE_POKEYS);
    const release = renderer.holdLife("C1", housedCount(store.save, "C1") - walking);
    this.walkIn = walkIntoHousing(renderer, store.yard, "C1", walking, release);
    if (!this.walkIn) release();
    const to = centreOf(housing);
    this.mounts.scene.centreOn(to.x, to.y);
  }

  private async goalsOpened(): Promise<void> {
    if (this.step() !== "home-goals" || this.goalsSeen) return;
    this.goalsSeen = true;
    await this.call(() => this.actions.advance("home-goals"));
  }

  /* ── The Help tour (Q5) ──────────────────────────────────────────────── */

  private offerTour(on: boolean): void {
    if (on && !this.withdrawTour) this.withdrawTour = offerGuideTour(() => this.startTour());
    else if (!on && this.withdrawTour) {
      this.withdrawTour();
      this.withdrawTour = null;
    }
  }

  private startTour(): void {
    this.tour = 0;
    this.showTour();
  }

  private showTour(): void {
    const index = this.tour;
    if (index === null) return;
    const stop = TOUR[index];
    if (!stop) {
      this.endTour();
      return;
    }
    if (stop.raid) {
      const tower = this.firstOfType(SNIPER);
      if (tower && !this.tourRaid) {
        const hall = this.firstOfType(TOWN_HALL);
        const centre = centreOf(tower);
        this.centreOnRaid(centre, hall);
        this.tourRaid = new StagedRaidLayer(this.mounts.renderer, centre, hall ? centreOf(hall) : null, () => {
          this.tourRaid?.destroy();
          this.tourRaid = null;
        });
        this.tourRaid.start();
      }
    }
    const last = index === TOUR.length - 1;
    this.shownKey = `tour:${index}`;
    this.overlay.show({
      text: stop.text,
      ...(stop.cue && { cue: stop.cue }),
      target: stop.target && findTarget(stop.target) ? stop.target : null,
      block: false,
      dots: { index, count: TOUR.length },
      skip: { label: "End tour", onClick: () => this.endTour() },
      actions: this.next(last ? "Done" : "Next", () => {
        this.tour = last ? null : index + 1;
        if (last) this.endTour();
        else this.showTour();
      }),
    });
  }

  private endTour(): void {
    this.tour = null;
    this.tourRaid?.destroy();
    this.tourRaid = null;
    this.shownKey = null;
    this.overlay.hide();
    this.render();
  }
}

const plugin: YardPlugin = (mounts) => {
  // The guide is the main yard's: an outpost has none.
  if (mounts.store.kind !== "main") return;
  const runner = new GuidedStartRunner(mounts);
  runner.start();
  return () => runner.destroy();
};

YARD_PLUGINS.push(plugin);
