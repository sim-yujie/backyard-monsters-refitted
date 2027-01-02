import type { PracticeView } from "@/api/dominionTypes";
import { MAIN_YARD, outpostTarget, type OwnYardEntry } from "@/game/yard/ownYards";
import { YardSwitcher } from "@/ui/yard/YardSwitcher";
import { el } from "@/ui/dom";
import { gameIcon, type GameIconName } from "@/ui/gameIcon";
import { Hud } from "@/ui/Hud";
import { hudNewOn, markHudNew } from "@/ui/hudLayout";
import { YardChangeReason, type YardListener, type YardStore } from "@/game/yard/YardStore";
import { readYard } from "@/game/yard/yardModel";
import { HudArranger, HUD_NEW_BUBBLES } from "@/ui/yard/HudArranger";
import { YardDock, dockButton } from "@/ui/yard/YardDock";
import { ZoomControl, type ZoomControlOptions } from "@/ui/ZoomControl";
import { attackRefusal } from "./attackAccess";
import { eventYardLoad } from "./eventYardLoad";
import { allow } from "./why";
import { WarDial } from "./WarDial";
import "./eventHud.css";

export interface EventHudOptions {
  readonly mode: "preparation" | "practice" | "shared";
  readonly onReturn: () => void;
  readonly onSignOut: () => void;
  readonly onStart?: () => void;
  readonly onLayout: () => void;
  readonly onSelectYard?: (cell: number) => void;
  readonly onMap?: () => void;
  readonly onBuild?: () => void;
  readonly onKits?: () => void;
  readonly onActivity?: () => void;
  /** Board: the leaderboard, in the place of the main yard's Notice Board. */
  readonly onBoard?: () => void;
  readonly onTime?: () => void;
  readonly onAttack?: () => void;
  readonly zoom?: ZoomControlOptions;
  /** One zoom step, for the view buttons (Settings). */
  readonly onZoom?: (direction: 1 | -1) => void;
  /** Event time, which keeps counting between two snapshots. */
  readonly now?: () => number;
}

export interface EventHudState {
  readonly pending?: boolean;
  readonly editing?: boolean;
  readonly building?: boolean;
  readonly carrying?: boolean;
  /** Attacks on the player they have not looked at yet. */
  readonly unseen?: number;
}

const NO_ACTION = () => undefined;
const PREPARING = "Available when the event begins.";
const OVER = "The season is over.";
const WAIT = "Please wait a moment.";
const inMainYard = (label: string) => `Return to your main yard to use ${label}.`;

/** A Dominion yard uses the same status bar and round dock as the main yard. */
export class EventHud {
  readonly hud: Hud;
  readonly dock: YardDock;
  readonly zoom: ZoomControl | null;
  private readonly switcher: YardSwitcher;
  private readonly practice?: HTMLButtonElement;
  private readonly viewTools = el("div", "yard-viewtools dominion-yard-viewtools");
  private readonly map: HTMLButtonElement;
  /** In Collect's place: resources are collected by themselves here. */
  private readonly collect = el("div", "yard-collect war-dial-slot");
  private readonly dial: WarDial;
  private readonly friends: HTMLButtonElement;
  private readonly tools: HTMLButtonElement[];
  private readonly modernLayout: boolean;
  private readonly badge = el("span", "yard-dock__badge yard-dock__badge--warning");
  private arranger: HudArranger | null = null;
  private unmark: (() => void) | null = null;
  /** The own yard whose shield and bonus are up, and who redraws them. */
  private facts = "";
  private readonly factListeners = new Set<YardListener>();
  private view: PracticeView | null = null;

  constructor(private readonly options: EventHudOptions) {
    this.modernLayout = hudNewOn();
    this.hud = new Hud({
      layout: "corner",
      scenes: [],
      onSceneSelect: NO_ACTION,
      onSignOut: options.onSignOut,
      accountBasics: true,
      spendingDisabled: true,
    });
    this.dock = new YardDock({
      onMap: () => options.onMap?.(),
      onLayout: () => options.onLayout(),
      onBuild: () => options.onBuild?.(),
      onKits: () => options.onKits?.(),
      ...(options.onAttack && { onAttack: options.onAttack }),
      ...(this.modernLayout && { bubbleItems: HUD_NEW_BUBBLES }),
    });
    this.dock.element.classList.add("dominion-yard-dock");
    this.map = this.dock.element.querySelector<HTMLButtonElement>('[data-dock="map"]')!;
    this.dial = new WarDial(() => options.now?.());
    this.collect.append(this.dial.element);
    this.dock.element.querySelector(".yard-collect")!.replaceWith(this.collect);
    const friends = this.nativeButton("friends", "Friends", "friends");
    friends.classList.add("friends-button");
    this.friends = friends;
    this.tools = [
      this.nativeButton("board", "Leaderboard", "event", options.onBoard),
      this.nativeButton("settings", "Settings", "tools", () => this.hud.openSettings()),
      this.nativeButton("shop", "Shop", "resourcebomb"),
    ];
    const extras = [
      this.nativeButton("goals", "Goals", "goals"),
      this.nativeButton("defences", "Defences", "shield", options.onActivity),
      this.nativeButton("alliance", "Alliance", "alliance"),
      this.nativeButton("daydream", "Daydream", "camera"),
    ];
    for (const extra of extras) this.dock.placeInRow(extra);
    this.badge.hidden = true;
    extras[1]!.querySelector(".yard-dock__disc")!.append(this.badge);
    this.switcher = new YardSwitcher({
      onSelect: target => {
        if (target === MAIN_YARD) options.onReturn();
        else options.onSelectYard?.(Number(target.baseid));
      },
    });
    this.switcher.element.classList.add("dominion-switcher");
    if (options.mode === "practice") {
      this.practice = el("button", "yard-switcher__arrow dominion-switcher__practice");
      this.practice.type = "button";
      this.switcher.element.querySelector(".yard-switcher__capsule")!.append(this.practice);
    }
    const preparing = options.mode === "preparation";
    this.zoom = options.zoom ? new ZoomControl(options.zoom) : null;
    allow(this.map, false, preparing ? PREPARING : "Loading the event map.");
  }

  mount(container: HTMLElement): this {
    this.unmark = markHudNew(this.modernLayout);
    this.hud.mount(container);
    this.dock.mount(container);
    this.dock.element.querySelector(".yard-dock__left")?.append(this.friends, this.switcher.element);
    const tools = el("div", "dominion-yard-dock__tools");
    tools.append(...this.tools);
    this.dock.element.append(tools);
    if (this.zoom) {
      this.zoom.mount(this.viewTools);
      container.append(this.viewTools);
    }
    if (this.modernLayout) {
      const { onZoom } = this.options;
      this.arranger = new HudArranger({
        layer: container, dock: this.dock.element, hud: this.hud.element,
        refit: () => this.hud.fit(),
        ...(onZoom && { onZoom }),
      });
    }
    return this;
  }

  update(view: PracticeView & { readonly preparing?: boolean }, state: EventHudState = {}): void {
    const { options } = this;
    const tile = view.yard;
    const preparing = options.mode === "preparation" || view.preparing === true;
    const active = !preparing && view.now < view.endsAt;
    this.switcher.element.inert = !!state.editing || !!state.pending;
    const usable = state.pending !== true;
    const ownYard = tile?.mine === true;
    const outpost = tile?.kind === "outpost";
    const noMap = preparing ? PREPARING : WAIT;
    allow(this.map, !preparing && usable && !!options.onMap, noMap);
    this.dock.setLayout({
      disabled: !ownYard || (!preparing && !active) || !usable,
      open: state.editing === true,
      label: state.editing ? "Close layout" : "Layout",
      title: ownYard ? "Arrange your buildings and save layouts." : "Choose one of your own yards to edit it.",
    });
    this.dock.setBuild({
      disabled: !active || !ownYard || !outpost || !usable || !options.onBuild,
      carrying: state.carrying === true,
      open: state.building === true || state.carrying === true,
    });
    const build = this.dock.element.querySelector<HTMLButtonElement>('[data-dock="build"]')!;
    build.hidden = !!tile && !ownYard;
    allow(build, !build.disabled, preparing ? PREPARING : !active ? OVER : !usable ? WAIT : "You can only build in your outposts.");
    const layout = this.dock.element.querySelector<HTMLButtonElement>('[data-dock="layout"]');
    if (layout) allow(layout, !layout.disabled, !ownYard ? "You can only arrange your own yards." : !active && !preparing ? OVER : WAIT);
    this.dial.update({ ...view, preparing });
    // An own outpost has its Kits there.
    this.collect.hidden = (outpost && ownYard) || this.dial.element.hidden;
    const kits = this.dock.element.querySelector<HTMLButtonElement>('[data-dock="kits"]')!;
    kits.hidden = !outpost || !ownYard;
    allow(kits, active && outpost && ownYard && usable && !!options.onKits, active ? WAIT : OVER);
    if (options.onAttack) {
      const reason = preparing ? PREPARING : attackRefusal(view, tile);
      const attack = this.dock.element.querySelector<HTMLButtonElement>('[data-dock="attack"]')!;
      attack.hidden = tile === null || ownYard;
      this.dock.setAttack({
        disabled: reason !== null || !usable,
        title: reason ?? "Attack this yard.",
        busy: !usable,
      });
      allow(attack, !attack.disabled, reason ?? WAIT);
    }
    const defs = this.dock.element.querySelector<HTMLButtonElement>('[data-dock="defences"]');
    if (defs) allow(defs, !preparing && !!options.onActivity && usable, preparing ? PREPARING : WAIT);
    const unseen = state.unseen ?? 0;
    this.badge.hidden = unseen === 0;
    this.badge.textContent = String(unseen);
    if (unseen) defs?.setAttribute("aria-label", `Defences. ${unseen} new`);
    else defs?.removeAttribute("aria-label");

    const destinations: OwnYardEntry[] = [
      { target: MAIN_YARD, title: "Return to Main yard", current: false, name: "", pinned: false },
      { target: { kind: "main", baseid: String(view.home) }, title: "Dominion Yard",
        current: tile?.id === view.home, name: "", pinned: false },
    ];
    for (const cell of view.cells) {
      if (!cell.mine || cell.kind !== "outpost") continue;
      destinations.push({
        target: outpostTarget(String(cell.id), { col: cell.x, row: cell.y }),
        title: "Outpost", name: "Outpost", current: tile?.id === cell.id, pinned: false,
      });
    }
    // Where the open outpost stands among the player's own, as the arrows walk them.
    const outposts = destinations.slice(2);
    const place = `Outpost ${outposts.findIndex(entry => entry.current) + 1}/${outposts.length}`;
    const detail = preparing ? "Preparation" : !active ? "Season over"
      : !ownYard ? "Scouting" : outpost ? place : `Day ${view.day} of 14`;
    const status = active ? `Day ${view.day} of 14 · ${view.attacksLeft} attacks left today` : detail;
    this.switcher.setDestinations(destinations, "Dominion", detail,
      `${this.practice ? "Bot practice · " : ""}${status}. Switch yards or return to Main Yard.`);
    if (this.practice) {
      const label = preparing ? "Start Practice" : "Practice Time";
      const run = preparing ? options.onStart : options.onTime;
      if (this.practice.title !== label) {
        this.practice.title = label;
        this.practice.setAttribute("aria-label", label);
        this.practice.replaceChildren(preparing ? "Start" : gameIcon("time", {
          size: 32, decorative: true, className: "yard-switcher__arrow-art",
        }));
        this.practice.onclick = run ?? null;
      }
      this.practice.disabled = !usable || !run;
    }
    this.hud.setStorageCaps({ r1: view.cap, r2: view.cap, r3: view.cap, r4: view.cap });
    // On the home yard, as the normal game: what all the player's yards make.
    this.hud.setIncome(active && ownYard && !outpost ? view.income ?? null : null);
    this.hud.setResources(view.resources, undefined, { float: !preparing });
    this.updateFacts(view, active);
  }

  /** The shield's time left and an outpost's land and height bonus, in the normal game's own places. */
  private updateFacts(view: PracticeView, active: boolean): void {
    this.view = view;
    const tile = view.yard;
    const facts = active && tile?.mine ? `${tile.id}:${tile.height}:${tile.lf}` : "";
    if (facts === this.facts) {
      for (const listener of this.factListeners) listener({ reason: YardChangeReason.REFRESH, completed: [], predicted: [] });
      return;
    }
    this.facts = facts;
    this.hud.showYardFacts(facts ? { store: this.factStore(view) } : null);
  }

  /** The read side of a yard store, as far as the strip needs it. No Shop, so no boosts, and no level to gain. */
  private factStore(first: PracticeView): YardStore {
    const current = () => this.view ?? first;
    const load = eventYardLoad(first, first.yard!);
    const store = {
      kind: first.yard!.kind,
      yard: readYard(load),
      get save() { return { ...load, protected: current().yard?.shieldUntil ?? 0 }; },
      get resources() { return current().resources; },
      credits: 0, eventCoins: 0, yardLevel: null,
      now: () => this.options.now?.() ?? current().now,
      subscribe: (listener: YardListener) => {
        this.factListeners.add(listener);
        return () => { this.factListeners.delete(listener); };
      },
    };
    return store as unknown as YardStore;
  }

  get bottom(): number { return (this.modernLayout ? this.switcher.element : this.hud.element).getBoundingClientRect().bottom; }

  destroy(): void {
    this.arranger?.destroy();
    this.arranger = null;
    this.unmark?.();
    this.unmark = null;
    this.zoom?.destroy();
    this.viewTools.remove();
    this.switcher.destroy();
    this.dock.destroy();
    this.hud.destroy();
  }

  private nativeButton(name: string, label: string, picture: GameIconName, run?: () => void): HTMLButtonElement {
    const { element } = dockButton(name, label, gameIcon(picture, { size: 32, decorative: true }), run ?? NO_ACTION);
    allow(element, !!run, inMainYard(label));
    return element;
  }
}
