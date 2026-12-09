import type { WastelandFriendCall, WastelandState, WastelandYard } from "@/api/wasteland";
import {
  RING_KIND_WORDS,
  STATUS_WORDS,
  clearedCount,
  nextRing,
  opensAt,
  readyYards,
  ringDay,
  ringProgress,
  timeLeft,
  toughnessSkulls,
  yardLine,
  yardName,
} from "@/game/wasteland/wastelandMap";
import { Popup } from "@/ui/Popup";
import { CALL_ICON, STATUS_ICON, SnowflakeMap } from "./SnowflakeMap";
import "@/ui/styles/wasteland.css";

/**
 * The Frozen Wasteland's map screen (Frostmaw's Christmas event): the
 * snowflake of 43 Frostmaw yards, opened from the Frostmaw portal north of
 * the yard (`game/yard/plugins/frozenRift.ts`).
 *
 * ROUND 2 PROTOTYPES, LOOK NOT CHOSEN. The owner turned down round 1's four
 * looks (9 Dec 2026: "Too messy and clumped together. Can it be spread out in
 * a bigger map? The icons too clustered so i cant see the snowflake
 * pattern"). Three directions from the design advice (a Codex stand-in, neon
 * being out of quota: `docs/design/wasteland-map/codex-standin-advice-r2.md`),
 * each a big spread-out snowflake (`SnowflakeMap.ts`) with no names printed
 * at the default zoom, zoom and drag on every one, and the card in space kept
 * for it beside the map (under it on an upright phone), never over it:
 *
 * - `a` The Shattered Seal: a big game window; the snowflake is one carved ice
 *   crystal with the yards set in it; the rings' days on top.
 * - `b` Frostmaw Expanse: full screen; a snowfield crossed by six frost
 *   ridges; the targets list in the rail till a yard is picked.
 * - `c` Six Broken Marches: a big game window; six glacier territories in dark
 *   water round the throne's island, numbered I-VI, beside the list of yards
 *   ready to attack (a row lights its yard).
 */

export type WastelandLook = "a" | "b" | "c";
export const WASTELAND_LOOKS: readonly WastelandLook[] = ["a", "b", "c"];

export interface WastelandActions {
  /** Attack `yard` of the map shown (the player's own, or the friend's who called). Resolves once started or refused. */
  readonly attack: (yard: WastelandYard, owner: number | null) => Promise<void> | void;
  /** Call for help on `baseid`, or end the call (null). Resolves with the fresh map. */
  readonly callForHelp: (baseid: string | null) => Promise<WastelandState | null>;
  /** Opens a friend's map, to help them. */
  readonly openFriend: (call: WastelandFriendCall) => Promise<WastelandState | null>;
  /** Back to the player's own map. */
  readonly openOwn: () => Promise<WastelandState | null>;
  /** The Ice Throne's Krampus. */
  readonly claimKrampus: () => Promise<void> | void;
  readonly onClose?: () => void;
}

export const WASTELAND_TITLE = "Frozen Wasteland";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const button = (label: string, className: string, onClick: () => void): HTMLButtonElement => {
  const node = el("button", className, label);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
};

export { STATUS_ICON };

/** What B's rail shows when no yard is picked: the targets (its default) or the friends' calls; on a phone, nothing till asked. */
type Drawer = "none" | "targets" | "calls";

/** Millions, one decimal at most: 3M, 1.2M. */
const millions = (amount: number): string => `${Math.round(amount / 100_000) / 10}M`;

/** A yard card's loot line: what beating it flat pays (the ring's payout), and on the throne his Krampus too. */
export const lootWords = (loot: { readonly each: number; readonly goo: number } | undefined, throne: boolean): string => {
  const pay = loot ? `${millions(loot.each)} each of Twigs, Pebbles, Putty · ${millions(loot.goo)} Goo` : "";
  if (!throne) return pay;
  return pay ? `Your own Krampus, and ${pay}` : "Your own Krampus";
};

export class WastelandScreen {
  readonly popup: Popup;
  private state: WastelandState | null = null;
  private selected: string | null = null;
  private drawer: Drawer = "none";
  /** C's list under the card. */
  private list: "targets" | "calls" = "targets";
  private busy = false;
  private readonly root: HTMLElement;
  private readonly status: HTMLElement;
  private readonly flake: SnowflakeMap;
  private readonly timer: ReturnType<typeof setInterval>;

  constructor(
    host: HTMLElement,
    private readonly actions: WastelandActions,
    private readonly look: WastelandLook = "a",
  ) {
    this.popup = new Popup({
      title: WASTELAND_TITLE,
      className: `wasteland wasteland--${look}`,
      onClose: () => {
        clearInterval(this.timer);
        globalThis.removeEventListener?.("resize", this.fitUnderHud);
        this.flake.destroy();
        actions.onClose?.();
      },
    });
    this.flake = new SnowflakeMap({
      style: look === "b" ? "expanse" : look === "c" ? "marches" : "seal",
      onPick: (baseid) => this.select(baseid),
    });
    this.root = el("div", "wl");
    this.status = el("p", "wl-status", "Loading the Frozen Wasteland…");
    this.popup.setContent(this.status, this.root);
    this.popup.mount(host);
    this.fitUnderHud();
    globalThis.addEventListener?.("resize", this.fitUnderHud);
    this.timer = setInterval(() => this.tick(), 1000);
  }

  /**
   * Off a phone the window opens under the yard's top bar and never grows past
   * the screen below it (layout rules): `--wl-top` on the scrim is the top
   * bar's bottom, which wasteland.css keeps the window under. The bar's height
   * changes with the screen, so it is measured, as the middle windows do
   * (`ui/centreWindow.ts`).
   */
  private readonly fitUnderHud = (): void => {
    const hud = document.querySelector(".hud");
    const bottom = hud && hud.getClientRects().length > 0 ? Math.max(0, Math.ceil(hud.getBoundingClientRect().bottom)) : 0;
    this.popup.backdrop.style.setProperty("--wl-top", `${bottom}px`);
  };

  /** The map, fresh from the server. */
  setState(state: WastelandState): void {
    this.state = state;
    this.busy = false;
    this.setStatus(!state.on ? "The Frozen Wasteland is closed: the Frostmaw event is over." : !state.riftOpen ? "The Frozen Rift has not opened yet." : null);
    // On a friend's map, the yard they called for help on.
    if (state.owner && state.call) this.selected = state.call.baseid;
    if (this.selected && !state.yards.some((yard) => yard.baseid === this.selected)) this.selected = null;
    this.render();
  }

  setStatus(text: string | null): void {
    this.status.textContent = text ?? "";
    this.status.hidden = text === null;
  }

  /** Picks a yard (null: none) and shows its card. Every yard has one, the Ice Throne too. */
  select(baseid: string | null): void {
    this.selected = baseid;
    if (baseid) this.drawer = "none";
    this.render();
    if (!baseid) return;
    // On an upright phone the card is under the map: bring it in.
    this.popup.element.querySelector(".wl-card")?.scrollIntoView?.({ block: "nearest" });
  }

  /** Opens B's drawer (tests and the flow clip). */
  show(drawer: Drawer): void {
    this.drawer = drawer;
    if (drawer !== "none") this.selected = null;
    this.render();
  }

  /** The map part, for the clip's zoom. */
  get map(): SnowflakeMap {
    return this.flake;
  }

  close(): void {
    this.popup.close();
  }

  private tick(): void {
    if (!this.popup.element.isConnected) {
      clearInterval(this.timer);
      return;
    }
    if (!this.state) return;
    this.state = { ...this.state, now: this.state.now + 1 };
    for (const node of this.popup.element.querySelectorAll<HTMLElement>("[data-countdown]")) {
      node.textContent = timeLeft(Number(node.dataset["countdown"]), this.state.now);
    }
  }

  /* ── The look's layout ───────────────────────────────────────────── */

  private render(): void {
    const state = this.state;
    this.root.replaceChildren();
    if (!state || !state.on) return;
    if (state.owner) this.root.append(this.friendBanner(state));
    if (this.look === "b") this.renderB(state);
    else if (this.look === "c") this.renderC(state);
    else this.renderA(state);
    this.flake.render(state, this.selected);
  }

  /** A: The Shattered Seal. The rings' days on top, the crystal, the card or the summary beside it. */
  private renderA(state: WastelandState): void {
    this.root.append(this.objective(state), this.thawTrack(state));
    const grid = el("div", "wl-grid");
    const mapPane = el("div", "wl-pane wl-pane--map");
    mapPane.append(this.flake.element, this.legend());
    const rail = el("aside", "wl-pane wl-rail");
    const yard = this.selectedYard();
    if (yard) rail.append(this.yardCard(state, yard));
    else rail.append(this.summary(state), el("p", "wl-hint", "Tap a yard on the snowflake to see it."), this.callsList(state));
    grid.append(mapPane, rail);
    this.root.append(grid);
  }

  /** B: Frostmaw Expanse, full screen. The card, the targets or the friends' calls in a rail kept for them. */
  private renderB(state: WastelandState): void {
    this.root.append(this.objective(state));
    const stage = el("div", "wl-stage");
    const mapPane = el("div", "wl-pane wl-pane--map");
    mapPane.append(this.flake.element, this.legend(true));
    const rail = el("aside", "wl-pane wl-rail");
    const yard = this.selectedYard();
    if (yard) rail.append(this.yardCard(state, yard));
    else if (this.drawer === "calls") rail.append(this.callsList(state));
    else rail.append(this.summary(state), this.yardList(state, true));
    // An upright phone or one on its side keeps the map whole until something is picked.
    stage.classList.toggle("wl-stage--open", yard !== undefined || this.drawer !== "none");
    stage.append(mapPane, rail);
    const dock = el("div", "wl-dock-row");
    const targets = button(`⚔ Targets (${readyYards(state).length})`, "wl-dock", () => this.show(this.drawer === "targets" ? "none" : "targets"));
    targets.setAttribute("aria-pressed", String(this.drawer === "targets"));
    const calls = button(this.callsLabel(state, `${CALL_ICON} Friends`), "wl-dock", () => this.show(this.drawer === "calls" ? "none" : "calls"));
    calls.setAttribute("aria-pressed", String(this.drawer === "calls"));
    dock.append(targets, calls);
    this.root.append(stage, dock);
  }

  /** C: Six Broken Marches. The names live in the list, beside the map. */
  private renderC(state: WastelandState): void {
    this.root.append(this.objective(state));
    const grid = el("div", "wl-grid");
    const mapPane = el("div", "wl-pane wl-pane--map");
    mapPane.append(this.flake.element, this.legend());
    const side = el("aside", "wl-pane wl-rail wl-rail--list");
    // The picked yard first; then the ready list or the friends' calls, one at a time (critique r1).
    const yard = this.selectedYard();
    if (yard) side.append(this.yardCard(state, yard));
    const tabs = el("div", "wl-tabs tab-row");
    tabs.setAttribute("role", "group");
    tabs.setAttribute("aria-label", "Show");
    const tab = (which: "targets" | "calls", label: string): HTMLButtonElement => {
      const node = button(label, "wl-tab", () => {
        this.list = which;
        this.render();
      });
      node.setAttribute("aria-pressed", String(this.list === which));
      return node;
    };
    tabs.append(tab("targets", `⚔ Ready (${readyYards(state).length})`), tab("calls", this.callsLabel(state, `${CALL_ICON} Friends`)));
    side.append(tabs);
    if (this.list === "calls") side.append(this.callsList(state));
    else side.append(this.yardList(state, true));
    grid.append(mapPane, side);
    this.root.append(grid);
  }

  /* ── Parts ───────────────────────────────────────────────────────── */

  private selectedYard(): WastelandYard | undefined {
    return this.selected ? this.state?.yards.find((one) => one.baseid === this.selected) : undefined;
  }

  private callsLabel(state: WastelandState, word: string): string {
    return state.friendCalls.length > 0 ? `${word} (${state.friendCalls.length})` : word;
  }

  private countdown(at: number, now: number): HTMLElement {
    const node = el("span", "wl-countdown", timeLeft(at, now));
    node.dataset["countdown"] = String(at);
    return node;
  }

  /** One line on top: the goal and the next ring's countdown (critique r1: the task before the schedule). */
  private objective(state: WastelandState): HTMLElement {
    const next = nextRing(state);
    const strip = el("div", "wl-strip");
    strip.append(el("strong", "", `${clearedCount(state)}/43 cleared`), el("span", "", " · Clear inward to the Ice Throne"));
    if (next) strip.append(el("span", "wl-strip__next", ` · ${next.name} open in `), this.countdown(next.at, state.now));
    return strip;
  }

  /** The key to the marks: shape for the kind, colour and sign for the status. */
  private legend(compact = false): HTMLElement {
    const key = el("ul", `wl-legend${compact ? " wl-legend--compact" : ""}`);
    key.setAttribute("aria-label", "Key");
    const item = (className: string, sign: string, words: string): HTMLLIElement => {
      const li = el("li", "wl-legend__item");
      li.append(el("span", `wl-legend__mark ${className}`, sign), el("span", "", words));
      return li;
    };
    key.append(
      item("wl-legend__mark--open", STATUS_ICON.open, "Open"),
      item("wl-legend__mark--cleared", STATUS_ICON.cleared, "Cleared"),
      item("wl-legend__mark--locked", "", "Locked"),
      item("wl-legend__mark--waiting", "", "Later"),
    );
    if (!compact) key.append(item("wl-legend__mark--junction", "", "Gate / Keep (tougher)"));
    return key;
  }

  private friendBanner(state: WastelandState): HTMLElement {
    const banner = el("div", "wl-banner");
    banner.append(
      el("span", "", `${CALL_ICON} Helping ${state.owner!.username}: attack the yard they called you to.`),
      button("My Wasteland", "btn btn--secondary wl-banner__back", () => void this.actions.openOwn().then((fresh) => fresh && this.setState(fresh))),
    );
    return banner;
  }

  /** The five rings as a track: day, name, cleared of all, or the countdown. */
  private thawTrack(state: WastelandState): HTMLElement {
    const track = el("ol", "wl-thaw");
    track.setAttribute("aria-label", "When each ring opens");
    for (const ring of state.rings) {
      const progress = ringProgress(state, ring.ring);
      const open = ring.opensAt <= state.now;
      const chip = el("li", `wl-thaw__chip wl-thaw__chip--${open ? (progress.cleared === progress.of ? "done" : "open") : "waiting"}`);
      chip.append(el("span", "wl-thaw__day", `Day ${ringDay(state, ring.ring) ?? "?"}`), el("span", "wl-thaw__name", ring.name));
      if (open) chip.append(el("span", "wl-thaw__count", `${progress.cleared}/${progress.of}`));
      else chip.append(this.countdown(ring.opensAt, state.now));
      track.append(chip);
    }
    return track;
  }

  private summary(state: WastelandState): HTMLElement {
    const box = el("div", "wl-summary");
    const done = clearedCount(state);
    const bar = el("div", "wl-meter");
    const fill = el("div", "wl-meter__fill");
    fill.style.width = `${Math.round((done / 43) * 100)}%`;
    bar.append(fill);
    box.append(
      el("strong", "wl-summary__count", `${done} / 43 yards cleared`),
      bar,
      el("p", "wl-summary__prize", "Clear the Ice Throne in the middle to win your own Krampus."),
    );
    const ready = readyYards(state).length;
    if (ready > 0) box.append(el("p", "wl-summary__ready", `${STATUS_ICON.open} ${ready} yard${ready === 1 ? "" : "s"} ready to attack`));
    return box;
  }

  /** The yards ready to attack (B's Targets), the most damaged first. */
  private yardList(state: WastelandState, readyOnly = false): HTMLElement {
    const list = el("div", "wl-list");
    const groups: [string, WastelandYard[]][] = readyOnly
      ? [["Ready to attack", readyYards(state)]]
      : [
          ["Open now", readyYards(state)],
          ["Locked", state.yards.filter((yard) => yard.status === "locked")],
        ];
    for (const [title, yards] of groups) {
      if (yards.length === 0) continue;
      list.append(el("h3", "wl-heading", `${title} (${yards.length})`));
      // Rows pick; the one Attack is on the picked yard's card (critique r1: a stack of Attack buttons pulled the eye off the map).
      for (const yard of yards) list.append(this.yardRow(state, yard, false));
    }
    if (list.childElementCount === 0) list.append(el("p", "wl-hint", "Nothing to attack right now. The next ring opens soon."));
    return list;
  }

  /** One yard as a row: name, state, damage, Attack. Hovering it lights its yard on the map. */
  private yardRow(state: WastelandState, yard: WastelandYard, attack: boolean): HTMLElement {
    const row = el("div", `wl-row wl-row--${yard.status}`);
    const pick = button("", "wl-row__pick", () => this.select(yard.baseid));
    pick.dataset["baseid"] = yard.baseid;
    pick.append(
      el("span", `wl-row__icon wl-row__icon--${yard.kind}`, state.call?.baseid === yard.baseid ? CALL_ICON : STATUS_ICON[yard.status] || "·"),
      el("span", "wl-row__name", yardName(yard)),
      el("span", "wl-row__line", yard.status === "open" ? `${RING_KIND_WORDS[yard.ring]} · ${toughnessSkulls(yard.toughness)}` : yardLine(state, yard)),
    );
    row.append(pick);
    row.addEventListener("mouseenter", () => this.flake.highlight(yard.baseid));
    row.addEventListener("mouseleave", () => this.flake.highlight(null));
    if (yard.status === "open" && yard.damage) {
      const bar = el("div", "wl-row__bar");
      const fill = el("div", "wl-row__fill");
      fill.style.width = `${yard.damage}%`;
      bar.append(fill);
      row.append(bar);
    }
    if (attack) row.append(this.attackButton(state, yard, "wl-row__go"));
    return row;
  }

  private attackButton(state: WastelandState, yard: WastelandYard, className: string): HTMLButtonElement {
    const own = state.owner === null;
    const go = button(own ? "Attack" : "Help attack", `btn btn--primary ${className}`, () => void this.attack(yard));
    go.disabled = this.busy || yard.status !== "open" || (!own && state.call?.baseid !== yard.baseid);
    go.dataset["attack"] = yard.baseid;
    return go;
  }

  /** The yard's card: name, status, facts, why not yet, Attack and Call for help. */
  private yardCard(state: WastelandState, yard: WastelandYard): HTMLElement {
    const own = state.owner === null;
    const card = el("section", `wl-card wl-card--${yard.status} wl-card--${yard.kind}`);
    card.setAttribute("aria-live", "polite");
    card.dataset["baseid"] = yard.baseid;
    const head = el("div", "wl-card__head");
    const waitingChip = yard.status === "waiting";
    head.append(el("h3", "wl-card__name", yardName(yard)));
    if (!waitingChip) head.append(this.chip(state, yard));
    const close = button("×", "btn btn--ghost btn--icon wl-card__close", () => this.select(null));
    close.setAttribute("aria-label", "Close the yard card");
    head.append(close);
    // What it still waits for comes before the loot (critique r2: on a short screen it fell below the card).
    const needs = yard.fedBy
      .map((baseid) => state.yards.find((one) => one.baseid === baseid))
      .filter((one): one is WastelandYard => one !== undefined && one.status !== "cleared");

    const facts = el("dl", "wl-facts");
    const fact = (term: string, value: string) => facts.append(el("dt", "", term), el("dd", "", value));
    if (yard.status !== "open" && yard.status !== "cleared" && needs.length > 0) fact("Needs", `${needs.map(yardName).join(", ")} (ringed)`);
    fact("Ring", RING_KIND_WORDS[yard.ring] ?? "");
    fact("Danger", toughnessSkulls(yard.toughness));
    fact("Loot", lootWords(state.rings.find((ring) => ring.ring === yard.ring)?.loot, yard.kind === "throne"));
    if (yard.status === "open") {
      const bar = el("div", "wl-meter wl-meter--damage");
      const fill = el("div", "wl-meter__fill");
      fill.style.width = `${yard.damage ?? 0}%`;
      bar.append(fill, el("span", "wl-meter__mark"));
      card.append(head, facts, bar, el("p", "wl-card__line", `Damage: ${yard.damage ?? 0}% · Clears at 90%. Damage stays between attacks.`));
    } else {
      // A waiting yard's chip (on its own line, under the name) says when it opens; its Needs row what else.
      card.append(head);
      if (waitingChip) card.append(this.chip(state, yard));
      card.append(facts);
      if (yard.status === "cleared" || (yard.status === "locked" && needs.length === 0)) card.append(el("p", "wl-card__line", yardLine(state, yard)));
      if (yard.status === "waiting" && opensAt(state, yard) === null) card.append(el("p", "wl-card__line", yardLine(state, yard)));
    }
    const actions = el("div", "wl-card__actions");
    if (yard.status === "open") actions.append(this.attackButton(state, yard, "wl-card__go"));
    if (own && yard.status === "open") {
      const called = state.call?.baseid === yard.baseid;
      actions.append(
        button(called ? "Stop calling" : `${CALL_ICON} Call for help`, "btn btn--secondary wl-card__help", () => void this.call(called ? null : yard.baseid)),
      );
    }
    // Claimed: where to find him (the claim puts him in the cage, or frozen in the Chamber).
    if (own && yard.kind === "throne" && state.throne.claimed) {
      card.append(el("p", "wl-card__line", "Krampus is yours: find him in your Champion Cage or Chamber."));
    }
    if (own && yard.kind === "throne" && state.throne.cleared && !state.throne.claimed) {
      const claim = button("Claim Krampus", "btn btn--primary wl-card__claim", () => void this.actions.claimKrampus());
      claim.disabled = !state.throne.claimable;
      if (!state.throne.claimable) claim.title = "Krampus joins yards soon. Your claim is kept.";
      actions.append(claim);
    }
    if (actions.childElementCount > 0) card.append(actions);
    if (own && yard.status === "open") {
      card.append(el("p", "wl-card__note", state.call?.baseid === yard.baseid ? `Your friends can see this call. A friend who clears it earns ${state.helperShiny} Shiny.` : "Friends who help earn Shiny. You can also clear it alone."));
    }
    return card;
  }

  /** The card's status chip; a waiting yard's says when. */
  private chip(state: WastelandState, yard: WastelandYard): HTMLElement {
    const node = el("span", `wl-chip wl-chip--${yard.status}`, `${STATUS_ICON[yard.status]} `);
    if (yard.status === "waiting") {
      const at = opensAt(state, yard);
      if (at !== null) {
        node.append("Opens in ", this.countdown(at, state.now));
        return node;
      }
    }
    node.append(STATUS_WORDS[yard.status]);
    return node;
  }

  private callsList(state: WastelandState): HTMLElement {
    const box = el("section", "wl-calls");
    box.append(el("h3", "wl-heading", `${CALL_ICON} Friends asking for help`));
    if (state.friendCalls.length === 0) {
      box.append(el("p", "wl-hint", "No friend has called for help. When one does, they show here."));
      return box;
    }
    for (const call of state.friendCalls) {
      const row = el("div", "wl-call");
      row.append(
        el("span", "wl-call__name", call.username),
        el("span", "wl-call__line", `Needs help on a yard · +${state.helperShiny} Shiny`),
        button("Help", "btn btn--primary wl-call__go", () => void this.actions.openFriend(call).then((fresh) => fresh && this.setState(fresh))),
      );
      box.append(row);
    }
    return box;
  }

  private async attack(yard: WastelandYard): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.render();
    try {
      await this.actions.attack(yard, this.state?.owner?.userid ?? null);
    } finally {
      this.busy = false;
      if (this.popup.element.isConnected) this.render();
    }
  }

  private async call(baseid: string | null): Promise<void> {
    const fresh = await this.actions.callForHelp(baseid);
    if (fresh) this.setState(fresh);
  }
}
