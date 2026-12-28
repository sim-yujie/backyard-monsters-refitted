import { openWorkersBusyBox } from "./WorkersBusyBox";
import { tutTarget, TutTarget } from "@/game/guide/targets";
import { guideBus, GuideScreen } from "@/game/guide/guideBus";
import type { Resources, SpeedupItem } from "@/api/types";
import { devDetails } from "@/app/devDetails";
import type { YardRefusal } from "@/api/yard";
import { buildActions } from "@/api/yardBuild";
import { fortifyActions, FortifyKey } from "@/api/yardFortify";
import { topUpPrice } from "@/game/yard/resourcePacks";
import { recycleAction, recycleKey, type RecycleReport } from "@/api/yardRecycle";
import { repairActions } from "@/api/yardRepair";
import { ARM_TRAPS_KEY, armTrapsAction } from "@/api/yardTraps";
import type { BaiterRun } from "@/game/baiter/baiterSession";
import type { RecordedTest } from "@/game/baiter/testHistory";
import type { TestReport } from "@/game/baiter/testReport";
import type { BaiterView } from "@/game/yard/yardIntent";
import { artFolder, resolveArt } from "@/game/yard/buildingArt";
import { fortifyStepsOf, maxLevel, OUTPOST_CORE_TYPE, WALL_TYPES, type YardKind } from "@/game/yard/buildingCosts";
import { isSpurtzCannonType } from "@/game/yard/spurtzReward";
import { housingBuildings, housingTypeOf } from "@/game/monsters/housing";
import { monsterEntry } from "@/game/monsters/monsterCatalogue";
import { SITE_NAME, siteOfType } from "@/game/siege/siege";
import { harvesterNow, isHarvester } from "@/game/yard/harvest";
import type { RecycleOffer } from "@/game/yard/recycle";
import { armOffer } from "@/game/yard/usedTraps";
import { NEED_MORE_PODS, NEED_MORE_SILOS } from "@/game/yard/storage";
import { progressFraction } from "@/game/yard/jobs";
import { repairOffer, type RepairOffer } from "@/game/yard/repair";
import { plannerToolBlock, YARD_PLANNER_TYPE } from "@/game/yard/planner/access";
import { typeName } from "@/game/yard/planner/summary";
import { hallWord } from "./BuildMenu";
import {
  actionKey,
  YardChangeReason,
  type YardActionResult,
  type YardUiBinding,
} from "@/game/yard/YardStore";
import { artStateFor, type Yard, type YardBuilding } from "@/game/yard/yardModel";
import { Panel } from "@/ui/Panel";
import { formatAmount, formatCountdown } from "@/ui/format";
import { icon } from "@/ui/icons";
import { HousingView } from "@/ui/monsters/HousingView";
import { MonstersTabId } from "@/ui/monsters/monstersTab";
import { gameIcon, iconAmount, type GameIconName } from "@/ui/gameIcon";
import {
  costAmounts,
  RESOURCE_KEYS,
  resourceAmount,
  resourceIcon,
  type ResourceIconOptions,
} from "@/ui/resourceIcon";
import { isSurfaceInferno, purseFunds } from "@/game/yard/surfaceInferno";
import { RUNE_JOB, RUNE_NAME, runeEffect, runeLevelText, runesIn } from "@/game/yard/brimstoneRunes";
import { runeAuraRadius, runeHealthPercent, runeSlowPercent } from "@/game/combat/rules";
import { armAllButton } from "./armAll";
import { costFactChips } from "./costFactChips";
import {
  jobOffer,
  panelModel,
  type CancelOffer,
  type FortifyOffer,
  type JobOffer,
  type PanelModel,
  type RandomMoveOffer,
  type SpeedupOffer,
  type UpgradeGate,
  type UpgradeOffer,
} from "./buildingActions";
import {
  buildingHealthLabel,
  buildingInfo,
  unlockText,
  type InfoList,
  type InfoRow,
  type InfoValue,
} from "./buildingInfo";
import { buttonUrl } from "@/game/yard/buildButtonArt";
import { BaiterPanel } from "./BaiterPanel";
import { withChampionsHealed } from "@/game/yard/championModel";
import { RepairBlock } from "./RepairBlock";
import { HealthBar } from "./healthBar";
import { hideWhy, whyWrap } from "./whyBubble";
import { ShinyButton } from "./ShinyButton";
import { describeSeconds } from "./upgradeText";
import { moveToRandomSpot, type RandomMoveResponse } from "@/api/maproom";
import { forgetMapView } from "@/game/maproom/mapFocus";
import { RANDOM_MOVE_TEXT } from "@/game/maproom/randomMove";
import { RandomMoveDialog } from "@/ui/maproom/RandomMoveDialog";
import { weekendChip } from "@/ui/events/weekendUi";

/** What an outpost harvester's panel says in place of its stored amount. */
export const AUTO_BANKING = "Auto-banking: what it makes goes straight to your main yard's storage";

/**
 * One building, and what can be done with it
 * (`docs/design/yard-buildings.md` §3.1 "Building panel").
 *
 * Top to bottom: the building's state, the numbers that matter for its type
 * now and after the next level (`buildingInfo.ts`), then one action block —
 * the running job with its countdown, speed-ups and Cancel, or the next
 * upgrade with its cost, time and the one reason it cannot start — then an
 * Open button for the buildings that are doors (Map Room, Yard Planner, the
 * monster buildings' tabs of the Monsters screen: since 12 Nov 2026 the
 * Champion Cage and Chamber, Monster Juicer and Monster Bunker too, whose
 * controls live in that screen now), and
 * finally Details: every field the save sends, collapsed.
 *
 * What is offered and what it costs is decided in `buildingActions.ts`; this
 * file draws it and runs the store's actions (`YardStore.ts`, "Hooks for the
 * UI work packages"). On a foreign yard there is no store: the panel shows
 * the building's name, its state and what it holds, and offers nothing. It
 * keeps its level and every number that would tell it (health, damage, range,
 * fortification, a running job) to itself (owner report 2026-10-22); the
 * server sends a viewer only the level the art needs anyway
 * (`server/src/services/base/viewMask.ts`), so those numbers would be wrong.
 *
 * ## Shiny and Cancel
 *
 * Shiny spends are irreversible, so each is a {@link ShinyButton}: tap, then
 * tap again. Cancel loses the progress, so it opens one
 * inline confirmation that states the refund, capped by storage as the server
 * caps it. Neither is a modal: the yard stays visible and clickable behind.
 *
 * ## Details
 *
 * The exhaustive field list is kept — the yard is also how the client is
 * checked against the server — but closed by default. Where the wire is
 * silent by convention (an absent `l` means level 1, an absent `hp` full
 * health) it says what the absence means.
 *
 * ## Housing
 *
 * A Housing on the player's own yard is the Housing panel (#170, mock-up
 * R-Housing): one panel in place of the small card and the Monsters screen's
 * tables. Under "Housing" and its level, what lives there (`HousingView`):
 * the space over one block per Housing, this one ringed, and the army as
 * pictures. Then the building's own job,
 * upgrade or repair when it has one, and at the foot "Open Monsters" and a
 * "···" menu with Recycle and the Details.
 *
 * ## The Yard Planner's own door
 *
 * Clicking the Yard Planner offers to open the planner. Design §8, Q5 had
 * entry as a toolbar button only, and that was the wrong call: players click
 * the building expecting it to do something. The toolbar stays the main door;
 * this is the door people actually try.
 */

export interface BuildingPanelOptions {
  onClose: () => void;
  /**
   * The offer to open the layout planner, shown on the Yard Planner building
   * and on nothing else. Left out when the yard has no planner to open.
   */
  planner?: {
    readonly label: string;
    readonly title: string;
    readonly open: () => void;
  };
  /**
   * Opens the layout planner picking walls, with this wall already picked
   * (owner, 2026-11-04): the wall pop-up's Upgrade walls. Left out where there
   * is no planner to open, and the pop-up then says where walls are upgraded.
   */
  upgradeWalls?: (id: number) => void;
  /** Opens the world map, offered on the Map Room. Left out where there is no map to go to. */
  openMap?: () => void;
  /**
   * The player's own yard: its `YardStore`, the scene's hooks and its notice
   * dock. Absent on a foreign yard, which is read-only.
   */
  yard?: YardUiBinding;
  /** Stats and caller-provided actions for an owned yard with its own command transport. */
  inspection?: {
    readonly yard: Yard;
    readonly actions: (building: YardBuilding) => readonly HTMLElement[];
  };
}

/** Words for each job kind, as the heading of the job block. */
/** The fortifiable buildings that are not towers: the Storage Silo, Town Hall and outpost core. */
const NON_TOWER_FORTIFY_TYPES: ReadonlySet<number> = new Set([6, 14, OUTPOST_CORE_TYPE]);

const JOB_HEADING: Readonly<Record<JobOffer["kind"], string>> = {
  build: "Building",
  upgrade: "Upgrading to",
  fortify: "Fortifying",
  rebuild: "Rebuilding",
};

const SPEEDUP_LABEL: Readonly<Record<SpeedupItem, string>> = {
  SP1: "Finish now",
  SP2: "−1 h",
  SP3: "−2 h",
  SP4: "Finish now",
};

type Status = { readonly tone: "good" | "bad"; readonly content: (Node | string)[] };


/** The live parts of the job block, refreshed every second without a redraw. */
interface JobRefs {
  readonly countdown: HTMLElement;
  readonly bar: HTMLElement;
  readonly fill: HTMLElement;
}

/** The side panel's class while the Baiter window stands over it (beta 9 #4). */
export const UNDER_WINDOW = "building-panel--under-window";

export class BuildingPanel {
  readonly element: HTMLElement;
  /** See {@link BuildingPanelOptions.yard}. */
  readonly yard: YardUiBinding | undefined;

  private readonly panel: Panel;
  private readonly info: HTMLDListElement;
  private readonly unlocks: HTMLElement;
  /** The info rows the next level changes, drawn beside Upgrade; none when there is no upgrade to offer. */
  private gains: readonly InfoRow[] = [];
  private readonly actions: HTMLElement;
  /** The Baiter's practice-attack window while it is open (#126, #308). */
  private baiter: BaiterPanel | null = null;
  private readonly status: HTMLElement;
  /** A Housing's level chip beside the title ("Level 6 · max"). */
  private readonly chip: HTMLElement;
  /** A Housing's one-line purpose under the title. */
  private readonly blurb: HTMLElement;
  /** A Housing's space and army (`HousingView`). */
  private readonly housingSlot: HTMLElement;
  private housing: HousingView | null = null;
  /** A Housing's foot: Open Monsters and the "···" menu. */
  private readonly footer: HTMLElement;
  private readonly moreButton: HTMLButtonElement;
  private readonly moreMenu: HTMLElement;
  /** A Housing keeps its Details behind the "···" menu. */
  private detailsShown = false;
  /** The card's ONE health block (owner, desk win-layout1): the bar, or the repair plate. */
  private readonly healthSlot: HTMLElement;
  /** The card's footer: Details on the left, the small red Recycle on the right. */
  private readonly cardFoot: HTMLElement;
  private readonly detailsButton: HTMLButtonElement;
  private readonly recycleSlot: HTMLElement;
  private readonly details: HTMLElement;
  private readonly facts: HTMLDListElement;
  private readonly planner: BuildingPanelOptions["planner"];
  private readonly upgradeWalls: BuildingPanelOptions["upgradeWalls"];
  private readonly openMap: (() => void) | undefined;
  private readonly inspection: BuildingPanelOptions["inspection"];
  private readonly unsubscribe: (() => void) | null;

  private building: YardBuilding | null = null;
  /** Countdown rows in Details, refreshed once a second. */
  private countdowns: { node: HTMLElement; endsAt: number }[] = [];
  private jobRefs: JobRefs | null = null;
  /** The repair block on show, updated once a second. */
  private repairView: RepairBlock | null = null;
  /**
   * One Shiny button per building and action, kept across redraws so an
   * armed button survives the store's answers and the second's tick.
   */
  private readonly shiny = new Map<string, ShinyButton>();
  /** Buttons whose request key disables them while it runs. */
  private pendingButtons: { key: string; button: HTMLButtonElement | ShinyButton }[] = [];
  /** Each Top up button's price as last drawn, by its key: what the second tap sends. */
  private readonly topUpPrices = new Map<string, number>();
  /** The building whose Cancel confirmation is open. */
  private confirmingCancel: number | null = null;
  /** The building whose Recycle confirmation is open. */
  private confirmingRecycle: number | null = null;
  /**
   * Inside a monster building's own window (`ui/monsters/BuildingWindow.ts`,
   * owner 15 Dec 2026): the window's Upgrade tab, so the plain card (a
   * Housing's too: its army is the window's Housing tab) with no frame or
   * title of its own (monster-window.css).
   */
  private hosted = false;

  constructor(options: BuildingPanelOptions) {
    this.planner = options.planner;
    this.upgradeWalls = options.upgradeWalls;
    this.openMap = options.openMap;
    this.yard = options.yard;
    this.inspection = options.inspection;
    this.panel = new Panel({
      title: "Building",
      className: "map-panel building-panel",
      onClose: () => {
        this.dispose();
        options.onClose();
      },
    });
    this.element = this.panel.element;

    this.info = document.createElement("dl");
    this.info.className = "cell-facts building-panel__info";

    this.unlocks = document.createElement("div");
    this.unlocks.className = "building-panel__unlocks";

    this.actions = document.createElement("div");
    this.actions.className = "building-panel__actions";


    this.status = document.createElement("p");
    this.status.className = "building-panel__status";
    this.status.setAttribute("role", "status");
    this.status.hidden = true;

    this.chip = document.createElement("span");
    this.chip.className = "building-panel__chip";
    this.chip.hidden = true;
    this.panel.titlebar.querySelector(".panel__title")?.after(this.chip);

    this.blurb = document.createElement("p");
    this.blurb.className = "building-panel__blurb";
    this.blurb.hidden = true;

    this.housingSlot = document.createElement("div");
    this.housingSlot.className = "building-panel__housing";
    this.housingSlot.hidden = true;

    this.footer = document.createElement("div");
    this.footer.className = "building-panel__foot";
    this.footer.hidden = true;
    const openMonsters = document.createElement("button");
    openMonsters.type = "button";
    openMonsters.className = "btn building-panel__open-monsters";
    openMonsters.append(icon("paw", 18), "Open Monsters");
    openMonsters.title = "The Monsters screen: hatch, juice and house your monsters";
    openMonsters.addEventListener("click", () => {
      const building = this.building;
      if (building) this.yard?.scene.openMonsters?.(MonstersTabId.HOUSING, { buildingId: building.id });
    });
    const more = document.createElement("div");
    more.className = "building-panel__more";
    this.moreButton = document.createElement("button");
    this.moreButton.type = "button";
    this.moreButton.className = "btn building-panel__more-button";
    this.moreButton.setAttribute("aria-haspopup", "true");
    this.moreButton.setAttribute("aria-expanded", "false");
    this.moreButton.append(icon("more", 20));
    this.moreButton.addEventListener("click", () => this.toggleMore(this.moreMenu.hidden));
    this.moreMenu = document.createElement("div");
    this.moreMenu.className = "building-panel__more-menu";
    this.moreMenu.setAttribute("role", "menu");
    this.moreMenu.hidden = true;
    more.append(this.moreButton, this.moreMenu);
    this.footer.append(openMonsters, more);

    this.healthSlot = document.createElement("div");
    this.healthSlot.className = "building-panel__health";
    this.healthSlot.hidden = true;

    // Details folds open under the footer; its button sits in the footer.
    this.details = document.createElement("div");
    this.details.className = "building-panel__details";
    this.details.id = `building-details-${++detailsIds}`;
    this.details.hidden = true;
    this.facts = document.createElement("dl");
    this.facts.className = "cell-facts";
    this.details.append(this.facts);

    this.cardFoot = document.createElement("div");
    this.cardFoot.className = "building-foot";
    this.detailsButton = document.createElement("button");
    this.detailsButton.type = "button";
    this.detailsButton.className = "btn building-panel__summary building-foot__details";
    this.detailsButton.textContent = "Details";
    this.detailsButton.setAttribute("aria-expanded", "false");
    this.detailsButton.setAttribute("aria-controls", this.details.id);
    this.detailsButton.addEventListener("click", () => {
      this.detailsShown = !this.detailsShown;
      this.drawDetailsShown();
      if (this.detailsShown) this.details.scrollIntoView?.({ block: "nearest" });
    });
    this.recycleSlot = document.createElement("div");
    this.recycleSlot.className = "building-foot__recycle";
    this.cardFoot.append(this.detailsButton, this.recycleSlot);

    // No state pill ("INTACT", owner, desk win-layout1): the health block says it.
    this.panel.setContent(
      this.blurb,
      this.healthSlot,
      this.info,
      this.unlocks,
      this.housingSlot,
      this.actions,
      this.footer,
      this.status,
      this.cardFoot,
      this.details,
    );

    // The scene redraws the panel on every change to the yard; only the set
    // of running requests is this panel's own business.
    this.unsubscribe =
      this.yard?.store.subscribe((change) => {
        if (change.reason === YardChangeReason.PENDING) this.syncPending();
      }) ?? null;
  }

  /** See {@link hosted}. Redraws when it changes. */
  setHosted(on: boolean): void {
    if (this.hosted === on) return;
    this.hosted = on;
    this.element.classList.toggle("building-panel--hosted", on);
    this.render();
  }

  get shownBuilding(): YardBuilding | null {
    return this.building;
  }

  show(building: YardBuilding): void {
    const opened = this.building?.id !== building.id;
    if (this.building?.id !== building.id) {
      this.confirmingCancel = null;
      this.confirmingRecycle = null;
      this.setStatus(null);
      // A different building's Shiny buttons are no use and may be armed.
      for (const button of this.shiny.values()) button.destroy();
      this.shiny.clear();
      this.closeBaiter();
      this.toggleMore(false);
      this.detailsShown = false;
      hideWhy();
    }
    this.building = building;
    if (this.isHousing(building)) {
      this.panel.setTitle(building.name);
    } else {
      this.housing?.destroy();
      this.housing = null;
      // A Spurtz Cannon has no levels, only its tier (owner, 30 Nov 2026).
      this.panel.setTitle(
        building.used
          ? `${building.name} · Used`
          : building.level > 0 && this.inspectedYard && !isSpurtzCannonType(building.type)
            ? `${building.name} · Level ${building.level}`
            : building.name,
      );
    }
    this.render();
    // A new building's panel is a screen for the tutorial (issue #227); a damaged one is its repair screen too.
    if (opened) {
      guideBus.emit("screen", { id: GuideScreen.BUILDING, root: this.element, header: this.panel.titlebar });
      if (this.repairView) {
        guideBus.emit("screen", { id: GuideScreen.REPAIR, root: this.element, header: this.panel.titlebar });
      }
    }
  }

  /** Advances the countdowns, the progress bar and the time-priced Shiny. Called once a second by the scene. */
  tick(nowSeconds: number): void {
    const now = this.yard ? this.yard.store.now() : nowSeconds;
    for (const entry of this.countdowns) {
      entry.node.textContent = formatCountdown(entry.endsAt - now);
    }
    this.housing?.tick();
    const building = this.building;
    if (building && this.yard && this.repairView) {
      const store = this.yard.store;
      const offer = repairOffer(building.id, store.save, store.credits, store.now());
      if (!offer || !this.repairView.update(offer)) {
        this.render();
        return;
      }
    }
    const refs = this.jobRefs;
    if (!building || !refs || !this.yard) return;
    const job = jobOffer(building, this.yard.store);
    if (!job) return;
    this.drawJobClock(job, refs);
    this.updateSpeedups(building, job);
  }

  mount(container: HTMLElement): this {
    container.append(this.element);
    return this;
  }

  close(): void {
    this.panel.close();
  }

  /* ── Drawing ────────────────────────────────────────────────────────── */

  private render(): void {
    const building = this.building;
    if (!building) return;

    this.renderInfo(building);
    this.renderHousing(building);
    this.renderActions(building);
    this.renderDetails(building);
  }

  /**
   * A Housing on the own yard: the Housing panel (#170), not the plain card.
   * Still on its first build, it has no working window yet (#281): the plain
   * card's construction info shows instead, as for any other building. On the
   * Inferno yard it is a Compound (the Housing Bunker type, Inferno WP 2.4).
   */
  private isHousing(building: YardBuilding): boolean {
    return (
      !this.hosted &&
      this.yard !== undefined &&
      building.type === housingTypeOf(this.yard.store.save) &&
      building.level > 0
    );
  }

  /**
   * The Housing panel's own parts, shown or hidden: the chip, the blurb, what
   * lives there and the foot. The plain card's health block, footer,
   * numbers and Details step aside for it.
   */
  private renderHousing(building: YardBuilding): void {
    const yard = this.yard;
    const on = yard !== undefined && this.isHousing(building);
    this.element.classList.toggle("building-panel--housing", on);
    this.chip.hidden = !on;
    this.blurb.hidden = !on;
    this.housingSlot.hidden = !on;
    this.footer.hidden = !on;
    // A Housing has its own foot and menu.
    this.cardFoot.hidden = on;
    if (on) {
      this.healthSlot.hidden = true;
      this.info.hidden = true;
      this.unlocks.hidden = true;
    } else {
      return;
    }

    const store = yard.store;
    const max = maxLevel(building.type, store.kind);
    // `isHousing` only turns this branch on past the first build, so `level`
    // is always at least 1 here.
    this.chip.textContent =
      building.level >= max ? `Level ${building.level} · max` : `Level ${building.level}`;
    const count = housingBuildings(store.save, store.now()).length;
    this.blurb.textContent =
      count > 1
        ? `Where your monsters live. Your ${count} ${store.kind === "inferno" ? "Compounds" : "Housings"} share one space: bigger space, bigger army.`
        : "Where your monsters live. Its space is your army's: bigger space, bigger army.";

    if (!this.housing) {
      this.housing = new HousingView({
        binding: yard,
        onHatch: () => yard.scene.openMonsters?.(MonstersTabId.HATCH),
        showExpansion: true,
      });
      this.housingSlot.replaceChildren(this.housing.element);
    }
    this.housing.setFocus(building.id);
    this.housing.render();
    this.renderMore(building);
  }

  /** The "···" menu: Recycle (or why not) and the Details. */
  private renderMore(building: YardBuilding): void {
    const yard = this.yard;
    if (!yard) return;
    const model = panelModel(building, yard.store);
    const items: HTMLButtonElement[] = [];
    const recycle = model.recycle;
    if (recycle) {
      const label = recycle.toStorage ? "Put this Housing in storage" : "Recycle this Housing";
      const item = menuItem(label, () => {
        this.toggleMore(false);
        this.confirmingRecycle = building.id;
        this.render();
        this.actions.querySelector<HTMLButtonElement>(".building-recycle__confirm")?.focus();
      });
      if (recycle.blocked) {
        item.disabled = true;
        item.title = recycle.blocked.message;
      }
      items.push(item);
    }
    items.push(
      menuItem(this.detailsShown ? "Hide details" : "Show details", () => {
        this.toggleMore(false);
        this.detailsShown = !this.detailsShown;
        this.render();
      }),
    );
    this.moreMenu.replaceChildren(...items);
    const first = recycle ? (recycle.toStorage ? "Put in storage" : "Recycle this Housing") : "Details";
    this.moreButton.setAttribute("aria-label", `More: ${first}`);
    this.moreButton.title = recycle ? `More: ${first}, details` : "More: details";
  }

  private toggleMore(open: boolean): void {
    this.moreMenu.hidden = !open;
    this.moreButton.setAttribute("aria-expanded", String(open));
    if (open) {
      document.addEventListener("pointerdown", this.dismissMore, true);
      document.addEventListener("keydown", this.dismissMore, true);
      this.moreMenu.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    } else {
      document.removeEventListener("pointerdown", this.dismissMore, true);
      document.removeEventListener("keydown", this.dismissMore, true);
    }
  }

  /** A press outside the "···" menu, or Escape, closes it. */
  private readonly dismissMore = (event: Event): void => {
    if (event instanceof KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      this.toggleMore(false);
      this.moreButton.focus();
      return;
    }
    if (event.target instanceof Node && this.moreMenu.parentElement?.contains(event.target)) return;
    this.toggleMore(false);
  };

  private get inspectedYard(): Yard | undefined {
    return this.yard?.store.yard ?? this.inspection?.yard;
  }

  private renderInfo(building: YardBuilding): void {
    // Every row tells the level, on a foreign yard a level the server made up.
    const yard = this.inspectedYard;
    const { rows, list, yardList } = yard
      ? buildingInfo(building, yard.kind, yard.cellHeight, yard.landRangePct, yard.wild === true)
      : { rows: [], list: null, yardList: null };
    // With an upgrade to offer, what it changes sits in the upgrade plate
    // instead (`upgradeGains`), and only there: a fact is never said twice
    // (owner, desk win-layout1). The health is the health block's; only its
    // maximum's gain joins the plate, after the building's own stats
    // ("… · [heart] 64,000 → 80,000", owner, 18 Dec).
    const healthLabel = buildingHealthLabel(building.type);
    const changed = rows.filter((row) => row.next);
    this.gains =
      this.yard && panelModel(building, this.yard.store).upgrade
        ? [...changed.filter((row) => row.label !== healthLabel), ...changed.filter((row) => row.label === healthLabel)]
        : [];
    const withNext = this.gains.length === 0;
    const shown = rows.filter((row) => row.label !== healthLabel && !this.gains.includes(row));
    this.info.replaceChildren();
    for (const row of shown) {
      const term = document.createElement("dt");
      term.append(infoLabel(row.label));
      const definition = document.createElement("dd");
      definition.append(...infoChange(row, withNext));
      this.info.append(term, definition);
    }
    this.info.hidden = shown.length === 0;

    this.unlocks.replaceChildren();
    this.unlocks.hidden = list === null;
    if (list) {
      const kind = yard?.kind ?? "main";
      // "Lv 3 unlocks", then each building's picture with its name and a
      // "+1" or NEW badge; the words whole on hover and for a screen reader.
      // The Under Hall adds a second group for what it lets the main yard
      // build ("Main yard"); one empty group says nothing.
      if (list.items.length === 0 && !yardList) {
        const none = document.createElement("p");
        none.className = "building-panel__none";
        none.textContent = "No new buildings";
        this.unlocks.append(unlockHeading(list), none);
        return;
      }
      if (list.items.length > 0) this.unlocks.append(unlockHeading(list), unlockTiles(list, kind));
      else this.unlocks.append(unlockHeading(list));
      if (yardList) this.unlocks.append(unlockHeading(yardList, true), unlockTiles(yardList, kind));
    }
  }

  private renderActions(building: YardBuilding): void {
    this.jobRefs = null;
    this.repairView = null;
    this.pendingButtons = [];
    const used = new Set<string>();
    const blocks: HTMLElement[] = [];
    const yard = this.yard;
    let health: HTMLElement | null = null;
    let recycle: HTMLElement | null = null;
    const housing = this.isHousing(building);

    if (yard) {
      const model = panelModel(building, yard.store);
      // The building on the yard shows its next look while Upgrade is offered (beta 8), even short of resources.
      // Not on a wall: its step finishes at once, so the badge would already
      // name the level after next beside "Reached level N" (astra round 3).
      const wallStep = WALL_TYPES.includes(building.type);
      yard.scene.previewUpgrade?.(building, wallStep ? null : (model.upgrade?.to ?? null));
      const repair = repairOffer(building.id, yard.store.save, yard.store.credits, yard.store.now());
      // Hurt: the repair plate is the health block; whole: the bar alone.
      health = building.used
        ? null
        : repair
          ? this.repairBlock(building, repair, used)
          : this.healthBlock(building);
      if (building.used) blocks.push(this.usedBlock(building));
      if (model.job) blocks.push(this.jobBlock(building, model.job, used));
      if (model.upgrade) blocks.push(this.upgradeBlock(building, model.upgrade, used, yard.store.resources));
      // Fully fortified is the bar's "F4" mark (owner pick "bar"): no plate, no
      // sentence. A rune yard keeps its own words (beta 12).
      if (model.fortify && (!model.fortify.maxed || this.runes())) {
        blocks.push(
          this.runes()
            ? this.runeBlock(building, model.fortify, used, yard.store.resources)
            : this.fortifyBlock(building, model.fortify, used, yard.store.resources),
        );
      }
      // The top level says nothing: the upgrade plate is simply gone (owner,
      // desk win-layout1: no "Level 3 is the highest level", no badge).
      // An outpost's harvesters bank by themselves: Flash's disabled
      // "Auto-Banking" (`BUILDINGINFO.as:130-131`), said here in words.
      if (yard.store.kind === "outpost" && isHarvester(building.type)) {
        blocks.push(note(`${AUTO_BANKING}.`));
      }
      if (model.batch) {
        const wall = WALL_TYPES.includes(building.type);
        const upgradeWalls = this.upgradeWalls;
        if (wall) {
          // A wall upgrades one at a time above, like any building (owner,
          // beta 8). With a built Yard Planner in this yard the planner's wall
          // picking is offered as well, this wall already picked, for the
          // player to add more; without one it is not offered at all.
          const unlocked =
            plannerToolBlock({ kind: yard.store.kind, buildings: yard.store.yard.buildings }) === null;
          if (upgradeWalls && unlocked && model.upgrade) {
            const button = actionButton("Pick more walls", () => upgradeWalls(building.id));
            button.classList.add("building-panel__walls");
            button.title = "Open the layout planner and pick more walls to raise together";
            blocks.push(button);
          }
        }
      }
      const open = housing ? null : this.openButton(model);
      if (open) blocks.push(open);
      if (model.recycle) {
        // Asked: the question and its two answers, above the footer. A
        // Housing's Recycle is in its "···" menu; everyone else's is the small
        // red plate in the footer.
        if (this.confirmingRecycle === building.id) blocks.push(this.recycleConfirm(building, model.recycle));
        if (!housing) recycle = this.recycleButton(building, model.recycle);
      }
    } else if (this.inspection) {
      health = this.healthBlock(building);
      blocks.push(...this.inspection.actions(building));
    } else {
      // Someone else's yard keeps its numbers to itself (owner report 2026-10-22).
      const open = this.openButton(null);
      if (open) blocks.push(open);
    }

    // Shiny buttons for actions this building no longer offers.
    for (const [key, button] of this.shiny) {
      if (!used.has(key)) {
        button.destroy();
        this.shiny.delete(key);
      }
    }

    this.healthSlot.replaceChildren(...(health && !housing ? [health] : []));
    this.healthSlot.hidden = !health || housing;
    this.recycleSlot.replaceChildren(...(recycle ? [recycle] : []));
    this.actions.replaceChildren(...blocks);
    this.actions.hidden = blocks.length === 0;
    this.syncPending();
  }

  /**
   * A whole building's health: the bar alone, its numbers on it and the "F4"
   * mark at its end (owner, desk win-layout1: health = ONE bar). Null when
   * the building's health is not known.
   */
  private healthBlock(building: YardBuilding): HTMLElement | null {
    if (building.maxHp === null) return null;
    const now = building.hp ?? building.maxHp;
    const { level, max } = this.fortifyMark(building);
    const bar = new HealthBar(
      { now, max: building.maxHp, tone: now < building.maxHp ? "damaged" : "whole" },
      buildingHealthLabel(building.type),
      level,
      max,
    );
    return bar.element;
  }

  /** The bar's "F4": the building's fortification and its ladder's top; 0 on a rune yard and someone else's. */
  private fortifyMark(building: YardBuilding): { level: number; max: number } {
    const kind = this.inspectedYard?.kind;
    if (!kind || this.runes() || building.fortification <= 0) return { level: 0, max: 0 };
    return { level: building.fortification, max: fortifyStepsOf(building.type, kind).length };
  }

  /** The door a building is: the Map Room's map, the Yard Planner's planner. */
  private openButton(model: PanelModel | null): HTMLElement | null {
    const building = this.building;
    if (!building) return null;
    if (model?.open === "map" && this.openMap) {
      const run = this.openMap;
      const button = actionButton("Open map", () => run(), "btn--primary");
      const randomMove = model.randomMove && this.yard ? this.randomMoveControl(model.randomMove) : [];
      if (model.openBlocked) {
        button.disabled = true;
        button.title = model.openBlocked;
        const wrap = document.createElement("div");
        wrap.className = "building-panel__block";
        wrap.append(button, gateText(model.openBlocked), ...randomMove);
        return wrap;
      }
      if (randomMove.length === 0) return button;
      const wrap = document.createElement("div");
      wrap.className = "building-panel__block building-panel__map-actions";
      wrap.append(button, ...randomMove);
      return wrap;
    }
    if (model?.open === "baiter" && this.yard) {
      const button = actionButton("Test attack", () => this.openBaiterWindow(model.openBlocked), "btn--primary");
      button.classList.add("building-panel__planner");
      button.setAttribute("aria-haspopup", "dialog");
      button.title = "A practice attack on your own yard. Nothing is saved.";
      if (model.openBlocked) {
        button.disabled = true;
        const wrap = document.createElement("div");
        wrap.className = "building-panel__block";
        wrap.append(button, gateText(model.openBlocked));
        return wrap;
      }
      return button;
    }
    const scene = this.yard?.scene;
    if (model?.open === "shop" && scene?.openShop) {
      const openShop = scene.openShop.bind(scene);
      const button = actionButton("Open Shop", () => openShop(), "btn--primary");
      button.classList.add("building-panel__planner");
      button.title = "Spend Shiny on workers, boosts and more";
      return button;
    }
    // A button, not open-on-tap, so repair and speed-up stay on this card (lead, 10 Nov).
    if (model?.open === "alliance" && scene?.openAlliance) {
      const openAlliance = scene.openAlliance.bind(scene);
      const button = actionButton("Alliance", () => openAlliance(), "btn--primary");
      button.classList.add("building-panel__planner");
      button.setAttribute("aria-haspopup", "dialog");
      button.title = "Join or found an alliance, and lead it";
      return button;
    }
    if (model?.open === "radio" && scene?.openRadio) {
      const openRadio = scene.openRadio.bind(scene);
      const button = actionButton("Discord alerts", () => openRadio(), "btn--primary");
      button.classList.add("building-panel__planner");
      button.setAttribute("aria-haspopup", "dialog");
      button.title = "Choose what the tower tells you on Discord";
      return button;
    }
    const site = model?.open === "siege" ? siteOfType(building.type) : null;
    if (site && scene?.openSiege) {
      // Flash's Open button on these two, named for the popup's tab (`BUILDINGINFO.as:240-245`).
      const button = actionButton(SITE_NAME[site], () => scene.openSiege?.(site), "btn--primary");
      button.classList.add("building-panel__planner");
      button.title = site === "lab" ? "Research Chaos Weapons" : "Build Chaos Weapons";
      return button;
    }
    if (this.planner && (model ? model.open === "planner" : isPlanner(building))) {
      const run = this.planner.open;
      const button = actionButton(this.planner.label, () => run(), "btn--primary");
      button.classList.add("building-panel__planner");
      button.title = this.planner.title;
      return button;
    }
    return null;
  }

  /**
   * "Move to a random spot" under the Map Room's Open map (#366): opens the
   * confirm with its warning, or, inside the week after a move, is greyed
   * out with when it opens again.
   */
  private randomMoveControl(offer: RandomMoveOffer): HTMLElement[] {
    const button = actionButton(RANDOM_MOVE_TEXT.button, () => this.openRandomMove(offer), "btn--ghost");
    button.classList.add("building-panel__random-move");
    button.setAttribute("aria-haspopup", "dialog");
    button.title = RANDOM_MOVE_TEXT.buttonTitle;
    if (!offer.blocked) return [button];
    button.disabled = true;
    button.title = offer.blocked;
    const gate = gateText(offer.blocked);
    gate.classList.add("building-panel__random-move-wait");
    return [button, gate];
  }

  private openRandomMove(offer: RandomMoveOffer): void {
    const yard = this.yard;
    if (!yard || offer.blocked) return;
    const store = yard.store;
    const openMap = this.openMap;
    new RandomMoveDialog({
      outposts: offer.outposts,
      move: () => moveToRandomSpot(),
      onMoved: (answer: RandomMoveResponse) => {
        // The map opens on the new home, not where it was left.
        forgetMapView();
        const coords = answer.coords;
        store.mergeWrite({
          ...(Array.isArray(coords) && coords.length === 2 ? { homebase: [coords[0], coords[1]] } : {}),
          outposts: [],
          ...(typeof answer.randommoveat === "number" ? { randommoveat: answer.randommoveat } : {}),
        });
        this.render();
      },
      ...(openMap ? { openMap } : {}),
      now: () => store.now(),
    }).mount(yard.modal ?? this.element.ownerDocument.body);
  }

  private repairBlock(building: YardBuilding, offer: RepairOffer, used: Set<string>): HTMLElement {
    const view = new RepairBlock(
      building.id,
      offer,
      {
        shinyButton: (key, label, onSpend) => this.shinyButton(key, label, onSpend),
        pending: (key, button) => this.pendingButtons.push({ key, button }),
        repair: () => void this.runRepair(building.id),
        repairNow: () => void this.runRepairNow(building.id),
        finish: () => void this.runRepairFinish(building.id),
      },
      used,
      this.fortifyMark(building).level,
      this.fortifyMark(building).max,
      buildingHealthLabel(building.type),
    );
    this.repairView = view;
    const armAll = this.armAll();
    if (armAll) view.element.append(armAll);
    return view.element;
  }

  /**
   * A used trap (owner, 22 Dec 2026): what it is, its price and **Arm**, and
   * under them the one button for every used trap when there are more.
   */
  private usedBlock(building: YardBuilding): HTMLElement {
    const block = document.createElement("section");
    block.className = "building-panel__block building-used";
    block.setAttribute("aria-label", "Used trap");
    const words = document.createElement("p");
    words.className = "building-used__words";
    words.textContent = "This trap went off. It does nothing until you arm it again.";
    block.append(words);
    const store = this.yard?.store;
    const offer = store ? armOffer(store, [building.id]) : null;
    if (!store || !offer) return block;

    block.append(this.costFactsLine(offer.cost, store.resources));
    const row = document.createElement("div");
    row.className = "map-row building-panel__buttons building-used__buttons";
    const arm = actionButton("Arm", () => void this.runArm(building.id, offer.ids), "btn--primary");
    arm.disabled = offer.short;
    if (offer.short) arm.title = "Not enough resources to arm this trap.";
    this.pendingButtons.push({ key: ARM_TRAPS_KEY, button: arm });
    row.append(whyWrap(arm, "building-used__arm"));
    block.append(row);
    const all = this.armAll(2);
    if (all) block.append(all);
    return block;
  }

  /** Arm all traps, when at least `least` are used; null otherwise. */
  private armAll(least = 1): HTMLElement | null {
    const store = this.yard?.store;
    const offer = store ? armOffer(store) : null;
    if (!offer || offer.ids.length < least) return null;
    const button = armAllButton(offer, () => void this.runArm(this.building?.id ?? 0, offer.ids));
    this.pendingButtons.push({ key: ARM_TRAPS_KEY, button });
    return whyWrap(button, "arm-all-wrap");
  }

  /**
   * An upgrade or fortify step's cost: the build tab's own chips, green when
   * held and red when short (#278), so the colour means the same thing here
   * as it does picking a new building. `Free` in words when there is nothing
   * to pay, as the Map Room's single-currency steps sometimes have.
   */
  /** Whether `building` is one of the main yard's Inferno buildings, priced in the Inferno purse (WP 6.1). */
  private infernoBuilding(building: YardBuilding): boolean {
    return isSurfaceInferno(building.type, this.yard?.store.kind ?? "main");
  }

  /** Whether this yard's fortify ladder is Brimstone runes: the player's Inferno yard (beta 12). */
  private runes(): boolean {
    return runesIn(this.yard?.store.kind);
  }

  private costFactsLine(cost: UpgradeOffer["cost"], resources: Resources, inferno = false): HTMLElement {
    const chips = costFactChips(cost, resources, inferno ? "inferno" : undefined);
    if (chips.length === 0) {
      const line = document.createElement("p");
      line.className = "building-panel__cost";
      line.append("Free");
      return line;
    }
    const line = document.createElement("ul");
    line.className = "building-panel__cost build-info__facts";
    line.setAttribute("aria-label", "Cost");
    line.append(...chips);
    return line;
  }

  private upgradeBlock(
    building: YardBuilding,
    offer: UpgradeOffer,
    used: Set<string>,
    resources: Resources,
  ): HTMLElement {
    const block = document.createElement("section");
    block.className = "building-panel__block building-upgrade";
    block.setAttribute("aria-label", `Upgrade to level ${offer.to}`);

    // "Lv 2 → 3", the clock, the cost, then what the level brings.
    const head = document.createElement("div");
    head.className = "building-panel__head";
    const title = document.createElement("h3");
    title.className = "building-panel__heading";
    title.textContent = `Lv ${offer.from} → ${offer.to}`;
    title.title = `Upgrade to level ${offer.to}`;
    // A wall's step is finished at once with no worker (D13): no time to show.
    head.append(title, ...(offer.seconds > 0 ? [stepTime(offer.seconds, "Upgrade time · 1 worker")] : []));
    // Builder's Weekend: the cost below is already the lower one.
    const off = offer.weekendOff ? weekendChip("builders") : null;
    if (off) head.append(off);
    block.append(head);

    // A main-yard Inferno building is paid from the Inferno purse (WP 6.1).
    const held = offer.inferno && this.yard ? purseFunds(this.yard.store.save).resources : resources;
    block.append(this.costFactsLine(offer.cost, held, offer.inferno));
    if (this.gains.length > 0) block.append(upgradeGains(this.gains));

    // Damaged: Upgrade and Instant grey out with no line about it; a tap on
    // either says why (owner, desk win-layout1: damaged=tap). Any other
    // reason is the card's one short hint, under the cost.
    if (offer.gate && offer.gate.reason !== "damaged") {
      const line = gateLine(offer.gate, this.yard?.store.kind, offer.inferno);
      line.id = this.gateId(building);
      block.append(line);
    }

    const row = document.createElement("div");
    row.className = "map-row building-panel__buttons building-upgrade__buttons";
    const upgrade = actionButton(
      "Upgrade",
      () => this.runOrAskForWorker(offer.gate, () => void this.runUpgrade(building.id)),
      "btn--primary",
    );
    tutTarget(upgrade, TutTarget.UPGRADE);
    upgrade.disabled = offer.gate !== null && offer.gate.reason !== "workers";
    if (upgrade.disabled && offer.gate) upgrade.title = gateSentence(offer.gate, this.yard?.store.kind, offer.inferno);
    if (offer.gate && offer.gate.reason !== "damaged") upgrade.setAttribute("aria-describedby", this.gateId(building));
    row.append(whyWrap(upgrade, "building-upgrade__main"));
    this.pendingButtons.push({ key: actionKey("upgrade", building.id), button: upgrade });
    const topUp = this.topUpButton(`${building.id}:topup`, offer.gate, used, (price) =>
      void this.runUpgrade(building.id, price),
    );
    if (topUp) {
      row.append(whyWrap(topUp.element, "building-upgrade__side"));
      this.pendingButtons.push({ key: actionKey("upgrade", building.id), button: topUp });
    }

    // The Map Room is never bought with Shiny (D16): Upgrade alone.
    if (offer.instant) {
      const instantKey = `${building.id}:instant`;
      used.add(instantKey);
      const instant = this.shinyButton(instantKey, "Instant", () =>
        void this.runInstant(building.id),
      );
      tutTarget(instant.element, TutTarget.INSTANT);
      instant.setPrice(offer.instantPrice);
      instant.setBlocked(offer.instantGate ? gateSentence(offer.instantGate, this.yard?.store.kind) : null);
      row.append(whyWrap(instant.element, "building-upgrade__side"));
      this.pendingButtons.push({ key: actionKey("instant", building.id), button: instant });
    }

    block.append(row);
    return block;
  }

  /**
   * A Brimstone rune, on the Inferno yard's Under Hall, Resource Pods and four
   * towers (beta 12): the Inferno's Fortify, with its own words and what the
   * next rune brings ("Health +25% → +50%", "Slow 4% → 6%"), the step's price
   * and time, the one reason it cannot start, and that a tower does not fire
   * while its rune is carved. Four runes says so.
   */
  private runeBlock(
    building: YardBuilding,
    offer: FortifyOffer,
    used: Set<string>,
    resources: Resources,
  ): HTMLElement {
    if (offer.maxed) {
      const done = note(`${RUNE_NAME} ${offer.max} of ${offer.max}: ${runeEffect(offer.max)}.`);
      done.classList.add("building-rune__maxed");
      return done;
    }

    const block = document.createElement("section");
    block.className = "building-panel__block building-fortify building-rune";
    block.setAttribute("aria-label", `${RUNE_NAME} ${offer.to}`);

    const head = document.createElement("div");
    head.className = "building-panel__head";
    const title = document.createElement("h3");
    title.className = "building-panel__heading";
    title.textContent = `${RUNE_NAME} ${offer.to}`;
    title.title = `${runeLevelText(offer.from, offer.max)} now.`;
    head.append(title, stepTime(offer.seconds, "Carving time · 1 worker"));
    const off = offer.weekendOff ? weekendChip("builders") : null;
    if (off) head.append(off);
    block.append(head);

    block.append(this.costFactsLine(offer.cost, resources));
    const percent = (value: number): InfoValue => ({ text: `${value}%` });
    block.append(
      upgradeGains([
        {
          label: "Health",
          now: { text: `+${runeHealthPercent(offer.from)}%` },
          next: { text: `+${runeHealthPercent(offer.to)}%` },
        },
        { label: "Slows attackers", now: percent(runeSlowPercent(offer.from)), next: percent(runeSlowPercent(offer.to)) },
        {
          label: "Aura",
          now: { text: offer.from > 0 ? `${runeAuraRadius(offer.from)}` : "none" },
          next: { text: `${runeAuraRadius(offer.to)} range` },
        },
      ]),
    );

    const gateId = `${this.gateId(building)}-fortify`;
    const said = offer.gate !== null && offer.gate.reason !== "damaged";
    if (offer.gate && said) {
      const line = gateLine(offer.gate, this.yard?.store.kind);
      line.id = gateId;
      block.append(line);
    } else if (!offer.gate && !NON_TOWER_FORTIFY_TYPES.has(building.type)) {
      block.append(gateText("A tower does not fire while its rune is carved."));
    }

    const row = document.createElement("div");
    row.className = "map-row building-panel__buttons";
    const carve = actionButton(
      offer.from === 0 ? "Add rune" : "Upgrade rune",
      () => this.runOrAskForWorker(offer.gate, () => void this.runFortify(building.id)),
      "btn--primary",
    );
    carve.disabled = offer.gate !== null && offer.gate.reason !== "workers";
    if (carve.disabled && offer.gate) carve.title = gateSentence(offer.gate, this.yard?.store.kind);
    if (said) carve.setAttribute("aria-describedby", gateId);
    row.append(whyWrap(carve, "building-upgrade__main"));
    this.pendingButtons.push({ key: FortifyKey.start(building.id), button: carve });
    const topUp = this.topUpButton(`${building.id}:fortify-topup`, offer.gate, used, (price) =>
      void this.runFortify(building.id, price),
    );
    if (topUp) {
      row.append(whyWrap(topUp.element, "building-upgrade__side"));
      this.pendingButtons.push({ key: FortifyKey.start(building.id), button: topUp });
    }
    block.append(row);
    return block;
  }

  /**
   * Fortify, on a home yard's silo, Town Hall and towers or an outpost's core and towers (#191): Flash's `btn_fortify`
   * and its options popup (`client/scripts/BUILDINGINFO.as:263-265`,
   * `:571-572`), with the step's price and time, the one reason it cannot
   * start, and Flash's warning that a tower does not fire while it fortifies
   * (`msg_inactivefortify`, `BFOUNDATION.as:2207-2210`). Fully fortified
   * has no plate: the health bar's "F4" mark says it (owner pick "bar").
   */
  private fortifyBlock(
    building: YardBuilding,
    offer: FortifyOffer,
    used: Set<string>,
    resources: Resources,
  ): HTMLElement {
    const block = document.createElement("section");
    block.className = "building-panel__block building-fortify";
    block.setAttribute("aria-label", `Fortify to F${offer.to}`);

    const head = document.createElement("div");
    head.className = "building-panel__head";
    const title = document.createElement("h3");
    title.className = "building-panel__heading";
    title.textContent = `Fortify to F${offer.to}`;
    title.title = `Fortified F${offer.from} of ${offer.max}.`;
    head.append(title, stepTime(offer.seconds, "Fortify time · 1 worker"));
    // Builder's Weekend: the cost below is already the lower one.
    const off = offer.weekendOff ? weekendChip("builders") : null;
    if (off) head.append(off);
    block.append(head);

    block.append(this.costFactsLine(offer.cost, resources));

    const gateId = `${this.gateId(building)}-fortify`;
    const said = offer.gate !== null && offer.gate.reason !== "damaged";
    if (offer.gate && said) {
      const line = gateLine(offer.gate, this.yard?.store.kind);
      line.id = gateId;
      block.append(line);
    } else if (!offer.gate && !NON_TOWER_FORTIFY_TYPES.has(building.type)) {
      block.append(gateText("Stops firing while fortifying."));
    }

    const row = document.createElement("div");
    row.className = "map-row building-panel__buttons";
    const fortify = actionButton(
      "Fortify",
      () => this.runOrAskForWorker(offer.gate, () => void this.runFortify(building.id)),
      "btn--primary",
    );
    fortify.disabled = offer.gate !== null && offer.gate.reason !== "workers";
    if (fortify.disabled && offer.gate) fortify.title = gateSentence(offer.gate, this.yard?.store.kind);
    if (said) fortify.setAttribute("aria-describedby", gateId);
    row.append(whyWrap(fortify, "building-upgrade__main"));
    this.pendingButtons.push({ key: FortifyKey.start(building.id), button: fortify });
    const topUp = this.topUpButton(`${building.id}:fortify-topup`, offer.gate, used, (price) =>
      void this.runFortify(building.id, price),
    );
    if (topUp) {
      row.append(whyWrap(topUp.element, "building-upgrade__side"));
      this.pendingButtons.push({ key: FortifyKey.start(building.id), button: topUp });
    }
    block.append(row);
    return block;
  }

  private jobBlock(building: YardBuilding, job: JobOffer, used: Set<string>): HTMLElement {
    const block = document.createElement("section");
    block.className = "building-panel__block building-job";
    block.setAttribute("aria-label", "Current job");

    const head = document.createElement("div");
    head.className = "building-panel__head";
    const title = document.createElement("h3");
    title.className = "building-panel__heading";
    title.textContent =
      job.kind === "upgrade"
        ? `${JOB_HEADING.upgrade} ${job.to}`
        : job.kind === "fortify" && this.runes()
          ? `${RUNE_JOB} ${building.fortification + 1}`
          : JOB_HEADING[job.kind];
    const countdown = document.createElement("span");
    countdown.className = "building-panel__time building-job__countdown";
    head.append(title, countdown);

    const bar = document.createElement("div");
    bar.className = "building-job__bar";
    bar.setAttribute("role", "progressbar");
    bar.setAttribute("aria-label", "Progress");
    bar.setAttribute("aria-valuemin", "0");
    bar.setAttribute("aria-valuemax", "100");
    const fill = document.createElement("div");
    fill.className = "building-job__fill";
    bar.append(fill);
    block.append(head, bar);

    const refs: JobRefs = { countdown, bar, fill };
    this.jobRefs = refs;
    this.drawJobClock(job, refs);

    if (job.paused) block.append(gateText("Paused until the building is repaired."));

    const speedups = [job.finish, job.minusOne, job.minusTwo].filter(
      (offer): offer is SpeedupOffer => offer !== null,
    );
    if (speedups.length > 0) {
      const row = document.createElement("div");
      row.className = "map-row map-row--wrap building-panel__buttons";
      for (const offer of speedups) row.append(this.speedupControl(building, offer, used));
      block.append(row);
    }

    if (job.cancel) block.append(this.cancelControl(building, job.cancel));
    return block;
  }

  /** Finish now, −1 h or −2 h. A free finish (SP1) is a plain button; the rest spend Shiny. */
  private speedupControl(
    building: YardBuilding,
    offer: SpeedupOffer,
    used: Set<string>,
  ): HTMLElement {
    const key = actionKey("speedup", building.id);
    if (offer.item === "SP1") {
      const button = actionButton("Finish free", () => void this.runSpeedup(building.id, "SP1"));
      tutTarget(button, TutTarget.FINISH);
      button.title = "Five minutes or less left: finishing costs nothing.";
      button.disabled = offer.blocked !== null;
      this.pendingButtons.push({ key, button });
      return button;
    }
    const slot = speedupSlot(offer.item);
    const shinyKey = `${building.id}:${slot}`;
    used.add(shinyKey);
    const button = this.shinyButton(shinyKey, SPEEDUP_LABEL[offer.item], () => {
      const item = this.currentSpeedupItem(slot);
      if (item) void this.runSpeedup(building.id, item);
    });
    applySpeedup(button, offer);
    if (slot === "finish") tutTarget(button.element, TutTarget.FINISH);
    this.pendingButtons.push({ key, button });
    return button.element;
  }

  /** The item the finish slot sells right now: SP4 turns into SP1 in the last five minutes. */
  private currentSpeedupItem(slot: "finish" | "minusOne" | "minusTwo"): SpeedupItem | null {
    const building = this.building;
    if (!building || !this.yard) return null;
    const job = jobOffer(building, this.yard.store);
    return job?.[slot]?.item ?? null;
  }

  /** Keeps the Shiny buttons' prices and states in step with the clock. */
  private updateSpeedups(building: YardBuilding, job: JobOffer): void {
    for (const slot of ["finish", "minusOne", "minusTwo"] as const) {
      const offer = job[slot];
      const button = this.shiny.get(`${building.id}:${slot}`);
      if (!offer) continue;
      // The finish slot crossing five minutes changes from Shiny to free: redraw.
      if ((offer.item === "SP1") !== !button) {
        this.render();
        return;
      }
      if (button) applySpeedup(button, offer);
    }
    this.syncPending();
  }

  private cancelControl(building: YardBuilding, offer: CancelOffer): HTMLElement {
    const wrap = document.createElement("div");
    wrap.className = "building-cancel";
    const key = actionKey("cancel", building.id);

    const underConstruction = building.countdown?.kind === "build";
    // Stopping a fortification (#191): `btn_stopfortify` and its confirmation
    // (`BUILDINGINFO.as:512-513`, `BFOUNDATION.FortifyCancel`, `:2218-2220`).
    const fortifying = building.countdown?.kind === "fortify";
    // On the Inferno a fortification is a Brimstone rune being carved (beta 12).
    const carving = fortifying && this.runes();
    if (this.confirmingCancel !== building.id) {
      const openLabel = carving
        ? "Stop carving"
        : fortifying
          ? "Stop fortifying"
          : underConstruction
            ? "Cancel build"
            : "Cancel upgrade";
      const button = actionButton(openLabel, () => {
        this.confirmingCancel = building.id;
        this.render();
        this.actions.querySelector<HTMLButtonElement>(".building-cancel__confirm")?.focus();
      });
      button.classList.add("btn--ghost", "building-cancel__open");
      this.pendingButtons.push({ key, button });
      wrap.append(button);
      return wrap;
    }

    wrap.classList.add("building-cancel--confirming");
    wrap.setAttribute("role", "group");
    wrap.setAttribute("aria-label", "Confirm cancel");
    const question = document.createElement("p");
    question.className = "building-cancel__question";
    const icons = realmIcons(this.infernoBuilding(building));
    const refund = costAmounts(offer.refund, undefined, icons);
    question.append(
      carving ? "Stop carving the rune and get back " : fortifying ? "Stop fortifying and get back " : "Cancel and get back ",
      refund ?? "nothing",
      "? Progress is lost.",
    );
    wrap.append(question);
    const lost = costAmounts(offer.lost, undefined, icons);
    if (lost) {
      const warning = document.createElement("p");
      warning.className = "building-cancel__lost";
      warning.append("Your storage is full: ", lost, " will not fit and is lost.");
      wrap.append(warning);
    }

    const row = document.createElement("div");
    row.className = "map-row";
    const confirm = actionButton(fortifying ? "Yes, stop" : "Yes, cancel", () => {
      this.confirmingCancel = null;
      void this.runCancel(building.id);
    });
    confirm.classList.add("btn--danger", "building-cancel__confirm");
    const keepLabel = carving
      ? "Keep carving"
      : fortifying
        ? "Keep fortifying"
        : underConstruction
          ? "Keep building"
          : "Keep upgrading";
    const keep = actionButton(keepLabel, () => {
      this.confirmingCancel = null;
      this.render();
    });
    keep.classList.add("building-cancel__keep");
    row.append(confirm, keep);
    wrap.append(row);
    wrap.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      this.confirmingCancel = null;
      this.render();
    });
    this.pendingButtons.push({ key, button: confirm });
    return wrap;
  }

  /**
   * Recycle, at the foot of the actions: one inline confirmation that says
   * what comes back, what the storage cap turns away and, for Housing, which
   * monsters the cull would remove (§5.4). Recycling cannot be undone.
   */
  /**
   * The footer's small red Recycle (owner, desk win-layout1): greyed when it
   * cannot be used, and a tap on it then says why in a short bubble ("Take
   * the monsters out of this hatchery first."), never a line on the card.
   * A tap when it can opens the question above the footer; a second tap
   * closes it again.
   */
  private recycleButton(building: YardBuilding, offer: RecycleOffer): HTMLElement {
    const label = offer.toStorage ? "Put in storage" : "Recycle";
    const confirming = this.confirmingRecycle === building.id;
    const button = actionButton(label, () => {
      this.confirmingRecycle = confirming ? null : building.id;
      this.render();
      if (!confirming) this.actions.querySelector<HTMLButtonElement>(".building-recycle__confirm")?.focus();
    });
    button.classList.add("btn--ghost", "building-recycle__open");
    button.setAttribute("aria-expanded", String(confirming));
    if (offer.blocked) {
      button.disabled = true;
      button.title = offer.blocked.message;
    } else {
      this.pendingButtons.push({ key: recycleKey(building.id), button });
    }
    return whyWrap(button, "building-recycle");
  }

  /** The question Recycle asks, with what comes back and what is lost, and its two answers. */
  private recycleConfirm(building: YardBuilding, offer: RecycleOffer): HTMLElement {
    const wrap = document.createElement("div");
    wrap.className = "building-panel__block building-recycle building-recycle--confirming";
    const key = recycleKey(building.id);

    wrap.setAttribute("role", "group");
    wrap.setAttribute("aria-label", offer.toStorage ? "Confirm put in storage" : "Confirm recycle");
    const question = document.createElement("p");
    question.className = "building-recycle__question";
    if (offer.toStorage) {
      question.append(`Put this ${building.name} in storage? You can place it again later.`);
    } else {
      const refund = costAmounts(offer.refund, undefined, realmIcons(this.infernoBuilding(building)));
      question.append(
        `Recycle this ${building.name} and get back `,
        refund ?? "nothing",
        "? This cannot be undone.",
      );
    }
    wrap.append(question);
    const lost = costAmounts(offer.lost, undefined, realmIcons(this.infernoBuilding(building)));
    if (lost) {
      const warning = document.createElement("p");
      warning.className = "building-recycle__warning";
      warning.append("Your storage is full: ", lost, " will not fit and is lost.");
      wrap.append(warning);
    }
    const culled = cullText(offer.culled);
    if (culled) {
      const warning = document.createElement("p");
      warning.className = "building-recycle__warning building-recycle__cull";
      warning.textContent = `Your monsters will no longer fit. These are lost: ${culled}.`;
      wrap.append(warning);
    }
    const bunkered = cullText(offer.bunkered);
    if (bunkered) {
      const warning = document.createElement("p");
      warning.className = "building-recycle__warning building-recycle__cull";
      warning.textContent = `The monsters in this bunker go with it. These are lost: ${bunkered}.`;
      wrap.append(warning);
    }

    const row = document.createElement("div");
    row.className = "map-row";
    const confirm = actionButton(offer.toStorage ? "Yes, store it" : "Yes, recycle", () => {
      this.confirmingRecycle = null;
      void this.runRecycle(building.id, offer.bunkered);
    });
    confirm.classList.add("btn--danger", "building-recycle__confirm");
    const keep = actionButton("Keep it", () => {
      this.confirmingRecycle = null;
      this.render();
    });
    keep.classList.add("building-recycle__keep");
    row.append(confirm, keep);
    wrap.append(row);
    wrap.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      this.confirmingRecycle = null;
      this.render();
    });
    this.pendingButtons.push({ key, button: confirm });
    return wrap;
  }

  private drawJobClock(job: JobOffer, refs: JobRefs): void {
    refs.countdown.textContent = job.paused ? "Paused" : formatCountdown(job.remaining);
    const done = progressFraction(job.remaining, job.total);
    const percent = Math.round(done * 100);
    refs.fill.style.width = `${done * 100}%`;
    refs.bar.setAttribute("aria-valuenow", String(percent));
    refs.bar.setAttribute("aria-valuetext", `${percent}%, ${formatCountdown(job.remaining)} left`);
    refs.bar.classList.toggle("building-job__bar--paused", job.paused);
  }

  /**
   * Flash's top-up (`BRTOPUP`, `BUILDINGOPTIONSPOPUP.as:642-760`, issue
   * #393): when the only thing short is resources that fit in storage, buy
   * the shortfall with Shiny and start the job, tap then tap again. The price
   * on the button is sent along; the server works out its own and refuses
   * rather than charge another.
   */
  private topUpButton(
    key: string,
    gate: { readonly reason: string } | null,
    used: Set<string>,
    start: (price: number) => void,
  ): ShinyButton | null {
    if (!isTopUpGate(gate)) return null;
    const price = topUpPrice(gate.shortfall);
    if (price <= 0) return null;
    used.add(key);
    const button = this.shinyButton(key, "Top up", () => {
      // The price at the second tap, which a tick of income may have lowered.
      const current = this.topUpPrices.get(key);
      if (current !== undefined) start(current);
    });
    this.topUpPrices.set(key, price);
    button.setPrice(price);
    const credits = this.yard?.store.credits ?? 0;
    button.setBlocked(price > credits ? "Not enough Shiny." : null);
    return button;
  }

  private shinyButton(key: string, label: string, onSpend: () => void): ShinyButton {
    let button = this.shiny.get(key);
    if (!button) {
      button = new ShinyButton({ label, spell: formatAmount, onSpend });
      this.shiny.set(key, button);
    }
    return button;
  }

  private gateId(building: YardBuilding): string {
    return `building-gate-${building.id}`;
  }

  /** Disables every button whose request is in flight or queued. */
  private syncPending(): void {
    const store = this.yard?.store;
    if (!store) return;
    for (const { key, button } of this.pendingButtons) {
      const running = store.isRunning(key);
      if (button instanceof ShinyButton) {
        button.setBusy(running);
      } else if (running) {
        button.disabled = true;
        button.setAttribute("aria-busy", "true");
      } else if (button.getAttribute("aria-busy") === "true") {
        // Only undo what this set; a gate's own disable stays until the redraw.
        button.removeAttribute("aria-busy");
        button.disabled = false;
      }
    }
  }

  /* ── Actions ────────────────────────────────────────────────────────── */

  private async runUpgrade(id: number, topUp?: number): Promise<void> {
    const store = this.yard?.store;
    if (!store) return;
    const result = await store.upgrade(id, topUp);
    this.report(id, result, (report) =>
      report.seconds > 0 ? [`Upgrade to ${report.to} started.`] : [`Reached level ${report.to}.`],
    );
  }

  /**
   * Runs `go`, or, when the only thing stopping it is that every worker is
   * busy, opens the "all workers busy" box and runs `go` once one is free.
   */
  private runOrAskForWorker(gate: { readonly reason: string } | null, go: () => void): void {
    if (gate?.reason === "workers" && this.yard) openWorkersBusyBox(this.yard, go);
    else go();
  }

  private async runInstant(id: number): Promise<void> {
    const store = this.yard?.store;
    if (!store) return;
    const result = await store.instantUpgrade(id);
    this.report(id, result, (report) => [
      `Reached level ${report.to} for `,
      resourceAmount("shiny", formatAmount(report.credits)),
      ".",
    ]);
  }

  private async runSpeedup(id: number, item: SpeedupItem): Promise<void> {
    const store = this.yard?.store;
    if (!store) return;
    const result = await store.speedUp(id, item);
    this.report(id, result, (report) =>
      report.remaining <= 0
        ? [report.unused ? `Finished. ${unusedText(report.unused)} of it went unused.` : "Finished."]
        : [`${item === "SP3" ? "Two hours" : "An hour"} taken off.`],
    );
  }

  private async runFortify(id: number, topUp?: number): Promise<void> {
    const store = this.yard?.store;
    if (!store) return;
    const result = await fortifyActions(store).start(id, topUp);
    this.report(id, result, (report) =>
      this.runes() ? [`Carving ${RUNE_NAME} ${report.to}.`] : [`Fortifying to F${report.to}.`],
    );
  }

  private async runCancel(id: number): Promise<void> {
    const store = this.yard?.store;
    if (!store) return;
    if (store.building(id)?.countdown?.kind === "fortify") {
      const result = await fortifyActions(store).cancel(id);
      this.report(id, result, (report) => {
        const refund = costAmounts(report.refund);
        const stopped = this.runes() ? "Rune carving stopped." : "Fortifying stopped.";
        return refund ? [`${stopped} Got back `, refund, "."] : [stopped];
      });
      return;
    }
    // A building still under construction goes altogether (`build/cancel`, §5.3).
    if (store.building(id)?.countdown?.kind === "build") {
      const result = await buildActions(store).cancel(id);
      if (!result.ok) {
        this.report(id, result, () => []);
        return;
      }
      // The building is gone, and this panel with it; the refund floats on the
      // top bar, so no notice (owner, 13 Nov 2026).
      return;
    }
    const result = await store.cancelUpgrade(id);
    this.report(id, result, (report) => {
      const refund = costAmounts(report.refund, undefined, reportIcons(report));
      return refund ? ["Upgrade cancelled. Got back ", refund, "."] : ["Upgrade cancelled."];
    });
  }

  private async runArm(id: number, ids: readonly number[]): Promise<void> {
    const store = this.yard?.store;
    if (!store) return;
    const result = await armTrapsAction(store, ids);
    // Another device armed it: the redraw already shows it armed.
    if (!result.ok && result.refusal.local && result.refusal.reason === "notUsed") return;
    this.report(id, result, (report) => {
      const count = report.armed.length;
      return [count === 1 ? "Trap armed." : `${count} traps armed.`];
    });
  }

  private async runRepair(id: number): Promise<void> {
    const store = this.yard?.store;
    if (!store) return;
    const result = await repairActions(store).one(id);
    this.report(id, result, () => {
      const left = repairOffer(id, store.save, store.credits, store.now())?.damage.secondsLeft;
      return [left ? `Repairing: back to full health in ${describeSeconds(left)}.` : "Repaired."];
    });
  }

  private async runRepairFinish(id: number): Promise<void> {
    const store = this.yard?.store;
    if (!store) return;
    const result = await repairActions(store).finish(id);
    this.report(id, result, () => ["Repaired."]);
  }

  private async runRepairNow(id: number): Promise<void> {
    const store = this.yard?.store;
    if (!store) return;
    const result = await repairActions(store).now();
    this.report(id, result, (report) => {
      const count = report.repaired.length;
      const what = count === 1 ? "Repaired" : `Repaired ${count} buildings`;
      return report.credits > 0
        ? [`${what} for `, resourceAmount("shiny", formatAmount(report.credits)), "."]
        : [`${what}.`];
    });
  }

  /**
   * Recycles: the building is gone, so the scene closes this panel as the
   * answer lands. Only a storage move or a loss is said in the notice dock. A
   * refusal stays on the status line.
   */
  private async runRecycle(id: number, bunkered: Readonly<Record<string, number>>): Promise<void> {
    const yard = this.yard;
    if (!yard) return;
    const name = this.building?.name ?? "Building";
    const result = await recycleAction(yard.store, id);
    if (result.ok) {
      const line = recycledMessage(name, result.report, bunkered);
      if (line) yard.notices.show("yard-recycle", line, { level: "info", timeoutMs: 6_000 });
      return;
    }
    this.report(id, result, () => []);
  }

  /** Puts an action's outcome on the status line, if its building is still shown. */
  private report<Report>(
    id: number,
    result: YardActionResult<Report>,
    success: (report: Report) => (Node | string)[],
  ): void {
    if (this.building?.id !== id) return;
    if (result.ok) {
      this.setStatus({ tone: "good", content: success(result.report) });
    } else {
      this.setStatus({ tone: "bad", content: [refusalText(result.refusal)] });
      // A 409 leaves the panel showing a yard the server disagrees with until
      // the store's refresh lands; the redraw then re-derives every gate.
      if (this.building) this.render();
    }
  }

  private setStatus(status: Status | null): void {
    if (!status) {
      this.status.hidden = true;
      this.status.replaceChildren();
      return;
    }
    this.status.hidden = false;
    this.status.className = `building-panel__status building-panel__status--${status.tone}`;
    this.status.replaceChildren(...status.content);
  }

  /**
   * Opens the Baiter's practice-attack window over the yard (#126, #308): a
   * large window on the overlay's modal layer, the yard dimmed behind it.
   */
  private openBaiterWindow(blocked: string | null, view?: BaiterView): void {
    const building = this.building;
    const yard = this.yard;
    if (this.baiter || !building || !yard) return;
    const store = yard.store;
    const opened: BaiterPanel = new BaiterPanel({
      level: building.level,
      // The champion defends at the health the cage panel shows.
      save: () => withChampionsHealed(store.save, store.now()),
      blocked,
      onRun: (run) => yard.scene.runBaiter?.(run),
      ...(yard.scene.watchBaiter ? { onWatch: (run: BaiterRun) => yard.scene.watchBaiter?.(run) } : {}),
      ...(yard.scene.showBaiterReport
        ? { onReport: (test: RecordedTest) => yard.scene.showBaiterReport?.(test) }
        : {}),
      // A friend's test of this yard, and the friends' invites (beta 9 #4, design A).
      friends: {
        onTest: (invite) => {
          // The friend's army window stands alone: this panel goes with the Baiter window.
          this.closeBaiter();
          this.close();
          yard.scene.openFriendTest?.(invite);
        },
        ...(yard.scene.watchBaiter ? { onWatch: (run: BaiterRun) => yard.scene.watchBaiter?.(run) } : {}),
        ...(yard.scene.showFriendReport
          ? { onReport: (report: TestReport, run: BaiterRun | null) => yard.scene.showFriendReport?.(report, run) }
          : {}),
      },
      ...(view ? { view } : {}),
      onClose: () => {
        if (this.baiter !== opened) return;
        this.baiter = null;
        this.element.classList.remove(UNDER_WINDOW);
      },
    });
    this.baiter = opened;
    opened.mount(yard.modal ?? this.element.ownerDocument.body);
    // One window at a time: the side panel (and its close button) steps out of
    // sight while the Baiter window is over it, and comes back when it shuts.
    this.element.classList.add(UNDER_WINDOW);
    guideBus.emit("screen", { id: GuideScreen.BAITER, root: opened.element, header: null });
  }

  /** Opens the Baiter's test window when this Baiter may open it (a test's "Change army", #22 WP4), on `view`. */
  openBaiter(view?: BaiterView): void {
    const building = this.building;
    const yard = this.yard;
    if (!building || !yard) return;
    if (this.baiter) {
      if (view) this.baiter.show(view);
      return;
    }
    const model = panelModel(building, yard.store);
    if (model.open !== "baiter") return;
    // A damaged or busy Baiter still shows its friends' tabs; only Start waits.
    if (model.openBlocked && (!view || view === "army")) return;
    this.openBaiterWindow(model.openBlocked, view);
  }

  private closeBaiter(): void {
    this.baiter?.destroy();
    this.baiter = null;
    this.element.classList.remove(UNDER_WINDOW);
  }

  private dispose(): void {
    this.yard?.scene.previewUpgrade?.(null, null);
    this.closeBaiter();
    this.toggleMore(false);
    this.housing?.destroy();
    this.housing = null;
    this.unsubscribe?.();
    for (const button of this.shiny.values()) button.destroy();
    this.shiny.clear();
  }

  /* ── Details ────────────────────────────────────────────────────────── */

  private renderDetails(building: YardBuilding): void {
    this.facts.replaceChildren();
    this.countdowns = [];

    // The type id, the save's encoding, the footprint, position, id and art
    // file are a developer's; a player's Details are level, fortification,
    // health, the job and what it holds (#150).
    const dev = devDetails();
    // Someone else's yard keeps its level, and what would tell it, to itself.
    const foreign = this.inspectedYard === undefined;
    // Details hold only what the panel does not already show above them
    // (owner, 10 Nov: an upgrading Flinger's Details repeated its level, its
    // health and its countdown). Read after the rest of the panel is drawn.
    const shown = this.shownAbove(building);
    if (dev) this.add("Type id", String(building.type));
    if (!shown.level && !isSpurtzCannonType(building.type)) {
      this.add(
        "Level",
        building.level === 0
          ? dev
            ? "0 — foundation, still building"
            : "Still being built"
          : foreign
            ? "Hidden"
            : dev && building.raw.l === undefined
              ? "1 (the save omits the level at 1)"
              : String(building.level),
      );
    }

    if (dev) {
      const [width, height] = building.footprint;
      this.add("Footprint", `${width} x ${height} yard units`);
      this.add("Position", `${building.x}, ${building.y}`);
      this.add("Building id", String(building.id));
    }

    if (!foreign) {
      // A fortified building's step is the health bar's "F4" mark, and none
      // is the Fortify plate's "Fortify to F1": no row here (owner, desk
      // win-layout1: never say a fact twice).
      if (this.runes() && fortifyStepsOf(building.type, "inferno").length > 0) {
        // Only the rune buildings carry the row on the Inferno (beta 12).
        const level = building.fortification;
        this.add(
          RUNE_NAME,
          level > 0 ? `${runeLevelText(level)} · ${runeEffect(level)}` : "None",
          level > 0 ? "is-info" : undefined,
        );
      }
      if (!shown.health) this.addHealth(building);
      if (!shown.countdown) this.addCountdown(building);
    }
    this.addProduction(building, shown.repairing);
    if (dev) this.addArt(building);
    this.drawDetailsShown();
  }

  /**
   * Details' button in the footer and the fold under it: no button with
   * nothing to tell, the fold open while the player asked for it. A Housing
   * opens it from its "···" menu instead; its footer is its own.
   */
  private drawDetailsShown(): void {
    const has = this.facts.childElementCount > 0;
    const shown = has && this.detailsShown;
    this.detailsButton.hidden = !has;
    this.detailsButton.setAttribute("aria-expanded", String(shown));
    this.details.hidden = !shown;
    const housing = this.building !== null && this.isHousing(this.building);
    this.cardFoot.hidden = housing || (!has && this.recycleSlot.childElementCount === 0);
  }

  /**
   * Which of Details' facts the panel already shows above them: the level
   * in the title ("Flinger · Level 2"), a Housing's chip or the kind line
   * ("Under construction"); health on the heart row; the countdown in the
   * job block ("Upgrading to 3 · 7h 11m"); a repair in the repair block.
   */
  private shownAbove(building: YardBuilding): {
    level: boolean;
    health: boolean;
    countdown: boolean;
    repairing: boolean;
  } {
    const own = this.inspectedYard !== undefined;
    const housing = this.isHousing(building);
    const levelInTitle = own && building.level > 0 && !housing;
    // Its job plate ("Building · 2h 10m") says it is still being built.
    const underConstruction = own && building.level === 0 && this.jobRefs !== null;
    const actions = !this.actions.hidden;
    return {
      level: levelInTitle || (housing && !this.chip.hidden) || underConstruction,
      health: !this.healthSlot.hidden,
      countdown: actions && this.jobRefs !== null,
      repairing: actions && this.repairView !== null,
    };
  }

  private addHealth(building: YardBuilding): void {
    const label = buildingHealthLabel(building.type);
    if (building.hp === null) {
      this.add(
        label,
        building.maxHp === null
          ? devDetails()
            ? "Full (the save omits health above full)"
            : "Full"
          : `${building.maxHp.toLocaleString()} / ${building.maxHp.toLocaleString()}`,
      );
      return;
    }

    this.add(
      label,
      building.maxHp === null
        ? building.hp.toLocaleString()
        : `${building.hp.toLocaleString()} / ${building.maxHp.toLocaleString()}`,
      "is-danger",
    );
  }

  private addCountdown(building: YardBuilding): void {
    const countdown = building.countdown;
    if (!countdown) return;

    const label =
      countdown.kind === "build"
        ? "Building"
        : countdown.kind === "upgrade"
          ? "Upgrading"
          : countdown.kind === "fortify"
            ? this.runes()
              ? RUNE_JOB
              : "Fortifying"
            : "Rebuilding";

    const now = this.yard ? this.yard.store.now() : Date.now() / 1000;
    const term = document.createElement("dt");
    term.textContent = label;
    const definition = document.createElement("dd");
    definition.className = "is-info";
    definition.textContent = formatCountdown(countdown.endsAt - now);
    this.facts.append(term, definition);
    this.countdowns.push({ node: definition, endsAt: countdown.endsAt });
  }

  /**
   * Harvester fields: what its buffer holds, predicted to now on the own yard
   * (`harvest.ts`) and as saved elsewhere, and whether it is being repaired.
   * An own outpost's harvesters are never banked by hand: Flash showed a
   * disabled "Auto-Banking" there (`client/scripts/BUILDINGINFO.as:130-131`,
   * `:384-385`), and the server pays them into the main pool as they produce.
   */
  private addProduction(building: YardBuilding, repairShown: boolean): void {
    const store = this.yard?.store;
    const repairing = building.raw.rE === 1 && !repairShown;
    if (store?.kind === "outpost") {
      // An own outpost's harvester says Auto-banking in a note above (and
      // nothing else on an outpost banks), so Details does not repeat it.
      if (repairing) this.add("Repairing", "Yes", "is-info");
      return;
    }
    const now = store ? harvesterNow(building.raw, store.save, store.now()) : null;
    if (now) {
      this.add("Stored", `${formatAmount(now.stored)} / ${formatAmount(now.capacity)}`);
    } else if (typeof building.raw.st === "number") {
      this.add("Stored", formatAmount(building.raw.st));
    }
    if (repairing) this.add("Repairing", "Yes", "is-info");
  }

  /** Which picture this building is showing, which is the first thing to check
   * when one looks wrong. */
  private addArt(building: YardBuilding): void {
    const art = resolveArt(building.type, building.level, artStateFor(building.condition));
    if (!art) {
      this.add("Art", `No art for type ${building.type}`, "is-danger");
      return;
    }
    const folder = artFolder(building.type) ?? "";
    this.add("Art", `${folder}${art.top.url.slice(art.top.url.lastIndexOf("/") + 1)}`);
    if (art.level !== building.level && building.level > 0) {
      this.add("Art level", `${art.level} (this building's art changes at ${art.level})`);
    }
  }

  private add(label: string, value: string, className?: string): void {
    const term = document.createElement("dt");
    term.textContent = label;
    const definition = document.createElement("dd");
    definition.textContent = value;
    if (className) definition.className = className;
    this.facts.append(term, definition);
  }
}

/* ── Pieces ──────────────────────────────────────────────────────────────── */

const isPlanner = (building: YardBuilding): boolean => building.type === YARD_PLANNER_TYPE;

/** Each card's Details fold gets its own id, for its button's `aria-controls`. */
let detailsIds = 0;

const speedupSlot = (item: SpeedupItem): "finish" | "minusOne" | "minusTwo" =>
  item === "SP2" ? "minusOne" : item === "SP3" ? "minusTwo" : "finish";

/**
 * Time a held −1 h / −2 h loses on a shorter job, in whole minutes:
 * "35 min", "1 h 35 min", "2 h" (patch 6.3).
 */
export const unusedText = (seconds: number): string => {
  const minutes = Math.max(1, Math.round(seconds / 60));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
};

const applySpeedup = (button: ShinyButton, offer: SpeedupOffer): void => {
  button.setPrice(offer.price);
  button.setFree(offer.free);
  // A held −1 h / −2 h on a shorter job finishes it; say what is lost (patch 6.3).
  button.setNote(offer.unused > 0 ? ["Finishes now", `${unusedText(offer.unused)} unused`] : null);
  button.setBlocked(
    offer.blocked === "paused"
      ? "Repair the building first: its countdown is paused."
      : offer.blocked === "tooShort"
        ? offer.item === "SP4" || offer.free > 0
          ? "Five minutes or less left: finish it free."
          : `Less than ${offer.item === "SP3" ? "two hours" : "an hour"} left.`
        : offer.blocked === "credits"
          ? "Not enough Shiny."
          : null,
  );
};

const actionButton = (label: string, onClick: () => void, variant?: string): HTMLButtonElement => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = variant ? `btn ${variant}` : "btn";
  button.textContent = label;
  button.addEventListener("click", onClick);
  return button;
};

const menuItem = (label: string, onClick: () => void): HTMLButtonElement => {
  const item = document.createElement("button");
  item.type = "button";
  item.className = "btn btn--ghost building-panel__menu-item";
  item.setAttribute("role", "menuitem");
  item.textContent = label;
  item.addEventListener("click", onClick);
  return item;
};

const note = (text: string): HTMLElement => {
  const paragraph = document.createElement("p");
  paragraph.className = "building-panel__note";
  paragraph.textContent = text;
  return paragraph;
};

const gateText = (text: string): HTMLElement => {
  const paragraph = document.createElement("p");
  paragraph.className = "building-panel__gate";
  paragraph.textContent = text;
  return paragraph;
};

/** Icons for a main-yard Inferno building's amounts: Bone, Coal, Sulfur and Magma (WP 6.1). */
const realmIcons = (inferno: boolean): ResourceIconOptions => (inferno ? { realm: "inferno" } : {});

/** A report with a `purse` went to the Inferno purse, so its amounts are the Inferno's. */
const reportIcons = (report: object): ResourceIconOptions => realmIcons("purse" in report);

/** "2 × Monster Locker at level 3", or "a Monster Locker at level 3" for one. */
/** An unlock group's heading: "Lv 3 unlocks", or a smaller "Main yard" under it. */
const unlockHeading = (list: InfoList, sub = false): HTMLElement => {
  const heading = document.createElement("p");
  heading.className = sub ? "building-panel__label building-panel__label--sub" : "building-panel__label";
  heading.textContent = list.label;
  heading.title = list.title;
  return heading;
};

/** An unlock group's tiles: each building's picture, a "+1" or NEW badge and its name. */
const unlockTiles = (list: InfoList, kind: YardKind): HTMLElement => {
  const items = document.createElement("ul");
  items.className = "building-panel__unlock-list";
  items.setAttribute("aria-label", list.title);
  for (const unlock of list.items) {
    const words = unlockText(unlock);
    const item = document.createElement("li");
    item.className = unlock.isNew ? "unlock-tile unlock-tile--new" : "unlock-tile";
    item.title = words;
    item.setAttribute("aria-label", words);
    const picture = document.createElement("img");
    picture.className = "unlock-tile__picture";
    picture.src = buttonUrl(unlock.type, unlock.yard ?? kind);
    picture.alt = "";
    picture.width = 60;
    picture.height = 80;
    picture.decoding = "async";
    picture.draggable = false;
    const badge = document.createElement("span");
    badge.className = unlock.isNew ? "unlock-tile__badge chip chip--accent" : "unlock-tile__badge chip";
    badge.setAttribute("aria-hidden", "true");
    badge.textContent = unlock.isNew ? "NEW" : `+${unlock.added}`;
    const name = document.createElement("span");
    name.className = "unlock-tile__name";
    name.setAttribute("aria-hidden", "true");
    name.textContent = unlock.name;
    item.append(picture, badge, name);
    items.append(item);
  }
  return items;
};

const requirementText = ([type, count, level]: readonly [number, number, number], kind: YardKind): string =>
  `${count === 1 ? "a" : `${count} ×`} ${typeName(type, kind)} at level ${level}`;

/**
 * Why a gate stops the upgrade, as plain words: what a disabled button's
 * tooltip and accessible name carry, where no icon can go.
 */
export const gateSentence = (gate: UpgradeGate, kind: YardKind = "main", inferno = false): string => {
  const hall = hallWord(kind);
  switch (gate.reason) {
    case "underHall":
      return `Needs Under Hall ${gate.need}.`;
    case "busy":
      return "Busy with another job.";
    case "training":
      return "Training a monster. Open it and cancel the training first.";
    case "damaged":
      return "Repair first.";
    case "townHall":
      return gate.have <= 0 ? `Build a ${hall} first.` : `Needs ${hall} ${gate.need}.`;
    case "maxLevel":
      return "Max level.";
    case "requirements":
      return `Needs ${gate.requirements.map((entry) => requirementText(entry, kind)).join(", ")}.`;
    case "shortfall":
      if (inferno) return gate.overCap ? NEED_MORE_PODS : "Not enough Inferno resources.";
      if (kind === "inferno") return gate.overCap ? NEED_MORE_PODS : "Not enough resources.";
      return gate.overCap ? NEED_MORE_SILOS : "Not enough resources.";
    case "workers":
      return gate.total === 1 ? "Your worker is busy." : `All ${gate.total} workers are busy.`;
    case "credits":
      return "Not enough Shiny.";
  }
};

/**
 * The one line under the cost that says why Upgrade is disabled, amounts
 * drawn with their icons: the Inferno's for a main-yard Inferno building.
 */
export const gateLine = (gate: UpgradeGate, kind: YardKind = "main", inferno = false): HTMLElement => {
  const line = gateText("");
  if (gate.reason === "shortfall" && !gate.overCap) {
    line.append("Need ", costAmounts(gate.shortfall, undefined, realmIcons(inferno)) ?? "", " more.");
  } else if (gate.reason === "credits") {
    line.append("Need ", resourceAmount("shiny", formatAmount(gate.need)), " more.");
  } else {
    line.textContent = gateSentence(gate, kind, inferno);
  }
  return line;
};

/**
 * An info value: text, an amount with its icon (all four icons for an
 * amount of every resource, a silo's "+7,500"), or a row of icons. `icons`
 * false leaves them off, for the "→ next" half whose "now" already has them.
 */
const infoValue = (value: InfoValue, icons = true): Node => {
  if ("text" in value) return document.createTextNode(value.text);
  if ("resources" in value) {
    const row = document.createElement("span");
    row.className = "building-panel__icons";
    if (value.resources.length === 0) row.textContent = "None";
    for (const key of value.resources) row.append(resourceIcon(key));
    return row;
  }
  const text = `${value.prefix ?? ""}${formatAmount(value.amount)}${value.suffix ?? ""}`;
  if (!icons) return document.createTextNode(text);
  if (value.resource) return resourceAmount(value.resource, text);
  const all = document.createElement("span");
  all.className = "building-panel__all";
  const row = document.createElement("span");
  row.className = "building-panel__icons";
  row.append(...RESOURCE_KEYS.map((key) => resourceIcon(key)));
  all.append(row, text);
  return all;
};

/** The rows whose word a painted icon says: health and damage. */
const LABEL_ICONS: Readonly<Record<string, GameIconName>> = {
  Health: "health",
  "Cage health": "health",
  Damage: "damage",
  "Damage per shot": "damage",
};

/** A row's name: its painted icon where it has one (the word on hover), or the word. */
const infoLabel = (label: string): Node => {
  const name = LABEL_ICONS[label];
  return name ? gameIcon(name, { size: 16, label }) : document.createTextNode(label);
};

/**
 * A row's value now and, when `withNext`, "→ next", the gain in green.
 * `nowIcons` false draws "now" without its icons too.
 */
const infoChange = (row: InfoRow, withNext = true, nowIcons = true): Node[] => {
  if (!withNext || !row.next) return [infoValue(row.now, nowIcons)];
  const arrow = document.createElement("span");
  arrow.className = "building-panel__arrow";
  arrow.textContent = " → ";
  const next = document.createElement("span");
  next.className = row.down ? "building-panel__next building-panel__next--down" : "building-panel__next";
  next.append(infoValue(row.next, "resources" in row.next));
  return [infoValue(row.now, nowIcons), arrow, next];
};

/**
 * What an upgrade brings, beside its button: each changed row as its icon
 * (or word) and "now → next", "[claw] 30/s → 36/s · Range 190 → 200".
 */
const upgradeGains = (rows: readonly InfoRow[]): HTMLElement => {
  const list = document.createElement("ul");
  list.className = "building-upgrade__gains";
  list.setAttribute("aria-label", "Next level");
  for (const row of rows) {
    const item = document.createElement("li");
    item.className = "building-upgrade__gain";
    item.dataset["row"] = row.label;
    // A silo's four icons are on its row above: here just "+7,500 → +15,000".
    const everyResource = "amount" in row.now && !row.now.resource;
    item.append(infoLabel(row.label), " ", ...infoChange(row, true, !everyResource));
    list.append(item);
  }
  return list;
};

/** A step's time beside its heading: the hourglass and "4h 0m", the rest on hover. */
const stepTime = (seconds: number, words: string): HTMLElement => {
  const time = document.createElement("span");
  time.className = "building-panel__time";
  time.title = words;
  time.append(iconAmount("time", describeSeconds(seconds), { label: words, tooltip: false }));
  return time;
};

/** "3 × Pokey, 1 × Octo-ooze", or null for none. */
const cullText = (culled: Readonly<Record<string, number>>): string | null => {
  const entries = Object.entries(culled);
  if (entries.length === 0) return null;
  return entries.map(([id, count]) => `${count} × ${monsterEntry(id)?.name ?? id}`).join(", ");
};

/**
 * What a recycle came to, for the notice: where a stored decoration went, or
 * what was lost with the building (and what came back). Null for a plain
 * recycle, whose refund floats on the top bar. `bunkered` is what a Monster
 * Bunker held when the player confirmed: the server deletes it with the
 * bunker and does not report it.
 */
export const recycledMessage = (
  name: string,
  report: RecycleReport,
  bunkered: Readonly<Record<string, number>> = {},
): HTMLElement | null => {
  const line = document.createElement("span");
  if (report.stored) {
    // Where to find it again (#128): the Build menu's Decorations tab.
    line.append(`${name} put in storage. Place it again from Build, Decorations.`);
    return line;
  }
  const lost = costAmounts(report.lost, undefined, reportIcons(report));
  const culled = cullText(report.culled);
  const emptied = cullText(bunkered);
  // A plain recycle says nothing: the building goes and the refund floats on
  // the top bar (owner, 13 Nov 2026). What was lost with it still has to be said.
  if (!lost && !culled && !emptied) return null;
  const refund = costAmounts(report.refund, undefined, reportIcons(report));
  line.append(`${name} recycled`);
  if (refund) line.append(" for ", refund);
  line.append(".");
  if (lost) line.append(" ", lost, " did not fit in storage.");
  if (culled) line.append(` Housing shrank: ${culled} lost.`);
  if (emptied) line.append(` ${emptied} lost with it.`);
  return line;
};

/** A refusal for the status line: the server's own sentence. */
const refusalText = (refusal: YardRefusal): string =>
  refusal.reason === "network"
    ? "Could not reach the server. Try again."
    : refusal.message || "That did not work.";

/** A gate a top-up clears: resources short, none of them over its storage cap. */
const isTopUpGate = (
  gate: { readonly reason: string } | null,
): gate is { readonly reason: "shortfall"; readonly shortfall: Partial<Record<"r1" | "r2" | "r3" | "r4", number>>; readonly overCap: boolean } =>
  gate !== null && gate.reason === "shortfall" && !(gate as { overCap?: boolean }).overCap;
