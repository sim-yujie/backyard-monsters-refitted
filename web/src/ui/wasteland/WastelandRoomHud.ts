import type { WastelandFriendCall, WastelandState, WastelandYard } from "@/api/wasteland";
import { artUrl } from "@/artUrl";
import { FROSTMAW_NAMES } from "@/game/combat/rules/frostmaw";
import type { RoomLook } from "@/game/wasteland/mapRoom";
import {
  STATUS_WORDS,
  clearedCount,
  opensAt,
  readyYards,
  ringProgress,
  timeLeft,
  toughnessSkulls,
  yardLine,
  yardName,
} from "@/game/wasteland/wastelandMap";
import { mayLook } from "@/game/wasteland/wastelandLook";
import { gameIconUrl } from "@/ui/gameIcon";
import { resourceAmount } from "@/ui/resourceIcon";
import { Panel } from "@/ui/Panel";
import { frostmawSaying, type FrostmawSaying } from "@/game/raid/frostmawVoice";
import { FrostmawSays, frostmawFace } from "@/ui/frostmaw/FrostmawSays";
import "@/ui/styles/wasteland-room.css";

/**
 * The Frozen Wasteland map room's HTML over its painted scene
 * (`app/scenes/WastelandScene.ts`; owner, 9 Dec 2026: "a proper map room
 * rather than a panel"): the game's own windows and dock buttons, so it reads
 * as the Map Room does. On top the goal and the rings' days; bottom left Yard
 * (back home) and Frostmaw's face (a tap: he says his last line again, owner
 * 12 Dec 2026), bottom right Friends and the zoom; the tapped yard's card in a
 * game window at the right (at the bottom on an upright phone), with the one
 * Attack and Call for help. Each yard's name and painted status badge ride
 * over its painted camp, placed by the scene every frame the camera moves.
 */

export interface RoomHudActions {
  readonly back: () => void;
  readonly attack: (yard: WastelandYard, owner: number | null) => Promise<void> | void;
  /** A yard's View (owner, 12 Dec 2026): the yard as it is now, on the map shown (`wastelandLook.ts`). */
  readonly view: (yard: WastelandYard) => Promise<void> | void;
  /** A friend's call row's View: their called yard. */
  readonly viewCall: (call: WastelandFriendCall) => Promise<void> | void;
  readonly callForHelp: (baseid: string | null) => Promise<WastelandState | null>;
  readonly openFriend: (call: WastelandFriendCall) => Promise<WastelandState | null>;
  readonly openOwn: () => Promise<WastelandState | null>;
  readonly claimKrampus: () => Promise<void> | void;
  readonly select: (baseid: string | null) => void;
  readonly zoom: (factor: number) => void;
}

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

/**
 * Each ring by the camps the player sees on it (critique r4: "Outer leaves"
 * and "inner junctions" read as the map's own terms, not the game's).
 */
/** Millions, one decimal at most: 3M, 1.2M. */
const millions = (amount: number): string => `${Math.round(amount / 100_000) / 10}M`;

/** A camp card's loot: each of Twigs, Pebbles, Putty and Goo a flatten pays; nothing while the ring's payout is unknown. */
export const lootAmounts = (
  loot: { readonly each: number; readonly goo: number } | undefined,
): ReadonlyArray<readonly ["r1" | "r2" | "r3" | "r4", string]> =>
  loot ? [["r1", millions(loot.each)], ["r2", millions(loot.each)], ["r3", millions(loot.each)], ["r4", millions(loot.goo)]] : [];

/** A camp's frost towers in words (owner, 11 Dec 2026: two per arm, the throne all five). */
export const frostTowerWords = (types: readonly number[]): string =>
  types.length === 0
    ? "Rime Walls and Ice Spike Traps"
    : types.length >= 5
      ? "All five frost towers"
      : types.map((type) => FROSTMAW_NAMES[type] ?? "").join(" and ");

export const RING_CAMPS = ["Drifts", "Gates", "Hollows", "Keeps", "Ice Throne"] as const;

type BadgeName = "open" | "locked" | "waiting" | "call" | "cleared" | "throne";

/** A yard's badge by its status: swords to attack, a lock, an hourglass for later, the green flag once cleared. */
const statusBadge = (status: WastelandYard["status"]): BadgeName => status;

/** The key to the badges, as Map Room 2 keys its marks. */
const KEY: ReadonlyArray<readonly [BadgeName, string]> = [
  ["open", "Attack"],
  ["locked", "Clear prior yards"],
  ["waiting", "Timed"],
  ["cleared", "Cleared"],
  ["call", "Called"],
];

/** The painted status badges (Codex, `art-samples/wasteland-room/`). */
export const badgeUrl = (name: BadgeName): string =>
  artUrl(`/assets/wasteland/room/badge-${name}.webp`);

const dockButton = (label: string, picture: string, className: string, onClick: () => void): HTMLButtonElement => {
  const node = button("", `yard-dock__button ${className}`, onClick);
  const disc = el("span", "yard-dock__disc");
  const img = el("img", "yard-dock__picture");
  img.src = picture;
  img.alt = "";
  img.draggable = false;
  disc.append(img);
  node.append(disc, el("span", "yard-dock__label", label));
  return node;
};

/** One yard's floating name and badge. */
interface YardTag {
  readonly root: HTMLElement;
  readonly badge: HTMLImageElement;
  /** The horn beside the swords on a yard the player called friends to. */
  readonly horn: HTMLImageElement;
  readonly name: HTMLElement;
}

export class WastelandRoomHud {
  readonly element: HTMLElement;
  private state: WastelandState | null = null;
  private selected: string | null = null;
  private callsOpen = false;
  private busy = false;
  private readonly top: HTMLElement;
  private readonly tags = new Map<string, YardTag>();
  private readonly tagLayer: HTMLElement;
  private readonly side: HTMLElement;
  /** The key again, down the left edge where the top bar has no room for it (a phone on its side). */
  private readonly sideKey: HTMLElement;
  private readonly dockLeft: HTMLElement;
  private readonly dockRight: HTMLElement;
  private readonly friends: HTMLButtonElement;
  private readonly friendsCount: HTMLElement;
  private readonly toast: HTMLElement;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  /** When the toast goes, ms (`Date.now()`): Frostmaw speaks after it, never under it. */
  private toastUntil = 0;
  /** Frostmaw's speaker box over the left dock (`FrostmawSays`). */
  private readonly says: FrostmawSays;
  /** His dock button, which the box's tail points at. */
  private readonly frostmawButton: HTMLButtonElement;
  private sayTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly timer: ReturnType<typeof setInterval>;

  constructor(
    host: HTMLElement,
    private readonly actions: RoomHudActions,
    look: RoomLook,
  ) {
    this.element = el("div", `wasteland wl-room wl-room--${look}`);
    this.tagLayer = el("div", "wl-room__tags");
    this.tagLayer.setAttribute("aria-hidden", "true");

    this.top = el("section", "map-status wl-room__top");
    this.top.setAttribute("aria-label", "Frozen Wasteland");

    const left = el("div", "wl-room__dock wl-room__dock--left");
    left.append(dockButton("Yard", gameIconUrl("townhall", 64), "wl-room__back", () => actions.back()));
    // His face beside Yard: the Wasteland is his, and a tap has him say his last words again.
    const frostmaw = button("", "yard-dock__button wl-room__frostmaw", () => {
      if (this.says.shown) {
        this.says.hide();
        return;
      }
      // Talking to him puts the yard's card and the friends' list away (on a phone they share his spot).
      if (this.callsOpen) {
        this.callsOpen = false;
        this.render();
      }
      if (this.selected) actions.select(null);
      this.say(this.says.said ?? frostmawSaying("enter"));
    });
    frostmaw.setAttribute("aria-label", "Frostmaw");
    const disc = el("span", "yard-dock__disc");
    disc.append(frostmawFace(false, look === "classic"));
    frostmaw.append(disc, el("span", "yard-dock__label", "Frostmaw"));
    left.append(frostmaw);
    this.frostmawButton = frostmaw;

    const right = el("div", "wl-room__dock wl-room__dock--right");
    this.friends = dockButton("Friends", badgeUrl("call"), "wl-room__friends", () => {
      this.callsOpen = !this.callsOpen;
      if (this.callsOpen) this.hush();
      if (this.callsOpen) actions.select(null);
      this.render();
    });
    this.friendsCount = el("span", "yard-dock__badge");
    this.friendsCount.hidden = true;
    this.friends.querySelector(".yard-dock__disc")?.append(this.friendsCount);
    const zoom = el("div", "zoom-controls wl-room__zoom");
    const zoomIn = button("+", "btn btn--ghost wl-room__zoom-btn", () => actions.zoom(1.35));
    zoomIn.setAttribute("aria-label", "Zoom in");
    const zoomOut = button("−", "btn btn--ghost wl-room__zoom-btn", () => actions.zoom(1 / 1.35));
    zoomOut.setAttribute("aria-label", "Zoom out");
    zoom.append(zoomOut, zoomIn);
    right.append(zoom, this.friends);
    this.dockLeft = left;
    this.dockRight = right;

    this.side = el("div", "wl-room__side");
    this.sideKey = el("ul", "wl-room__key wl-room__key--side");
    this.sideKey.setAttribute("aria-hidden", "true");
    this.toast = el("p", "wl-room__toast");
    this.toast.hidden = true;
    this.toast.setAttribute("role", "status");

    this.element.append(this.tagLayer, this.top, this.sideKey, left, right, this.side, this.toast);
    this.says = new FrostmawSays(this.element, "room", () => this.frostmawButton.classList.remove("wl-room__frostmaw--talking"));
    host.append(this.element);
    this.timer = setInterval(() => this.tick(), 1000);
  }

  destroy(): void {
    clearInterval(this.timer);
    if (this.toastTimer) clearTimeout(this.toastTimer);
    if (this.sayTimer) clearTimeout(this.sayTimer);
    this.says.destroy();
    this.element.remove();
  }

  setState(state: WastelandState): void {
    this.state = state;
    this.busy = false;
    if (state.owner && state.call) this.selected = state.call.baseid;
    if (this.selected && !state.yards.some((yard) => yard.baseid === this.selected)) this.selected = null;
    this.buildTags(state);
    this.render();
  }

  select(baseid: string | null): void {
    this.selected = baseid;
    if (baseid) {
      this.callsOpen = false;
      // A yard's card has the screen now.
      this.hush();
    }
    this.render();
  }

  get hasState(): boolean {
    return this.state !== null;
  }

  get picked(): string | null {
    return this.selected;
  }

  notice(message: string): void {
    this.toast.textContent = message;
    this.toast.hidden = false;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastUntil = Date.now() + 4000;
    this.toastTimer = setTimeout(() => (this.toast.hidden = true), 4000);
  }

  /**
   * Frostmaw says `saying` in his box over the left dock, once the toast has
   * gone (on a phone they would stand on each other) and not over a yard's
   * card or the friends' list (he waits for neither: he says nothing then).
   */
  say(saying: FrostmawSaying, ms?: number): void {
    if (this.sayTimer) clearTimeout(this.sayTimer);
    this.sayTimer = null;
    const wait = this.toast.hidden ? 0 : Math.max(0, this.toastUntil - Date.now()) + 150;
    const speak = (): void => {
      this.sayTimer = null;
      if (this.selected || this.callsOpen) return;
      if (ms === undefined) this.says.say(saying);
      else this.says.say(saying, ms);
      this.frostmawButton.classList.add("wl-room__frostmaw--talking");
      this.placeSays();
    };
    if (wait > 0) this.sayTimer = setTimeout(speak, wait);
    else speak();
  }

  /**
   * His bubble just over his dock button, its tail pointing down at the
   * button's middle (the button moves: beside Yard, or over it on an upright phone).
   */
  private placeSays(): void {
    if (!this.says.shown) return;
    const room = this.element.getBoundingClientRect();
    const face = this.frostmawButton.querySelector(".yard-dock__disc")?.getBoundingClientRect();
    if (!face || face.width === 0) return;
    const box = this.says.element;
    box.style.bottom = `${Math.round(room.bottom - face.top + 18)}px`;
    const left = box.getBoundingClientRect().left;
    const tail = Math.max(24, Math.min(box.offsetWidth - 24, face.left + face.width / 2 - left));
    box.style.setProperty("--frostmaw-tail-x", `${Math.round(tail)}px`);
  }

  /** Frostmaw stops talking (and what he was about to say is dropped). */
  private hush(): void {
    if (this.sayTimer) clearTimeout(this.sayTimer);
    this.sayTimer = null;
    this.says.hide();
  }

  /**
   * What the snowflake's first look keeps clear of, CSS px: the top bar's foot,
   * the docks' height, and the docks' inner edges (the left dock's right, the
   * right dock's left).
   */
  clearance(): {
    readonly top: number;
    readonly bottom: number;
    readonly side: number;
    readonly dockLeft: number;
    readonly dockRight: number;
    /** The top bar's right edge: in a corner (a phone on its side) it need not push the snowflake down. */
    readonly barRight: number;
  } {
    const box = this.element.getBoundingClientRect();
    const top = this.top.getBoundingClientRect();
    const left = this.dockLeft.getBoundingClientRect();
    const right = this.dockRight.getBoundingClientRect();
    return {
      top: Math.round(top.bottom - box.top + 12),
      bottom: Math.round(box.bottom - Math.min(left.top, right.top) + 4),
      // The badges ride up and right of the camps at the snowflake's edge.
      side: 30,
      dockLeft: Math.round(left.right - box.left + 6),
      dockRight: Math.round(right.left - box.left - 6),
      barRight: Math.round(top.right - box.left + 6),
    };
  }

  /** Keeps the card below the top bar, however many lines the bar takes. */
  measure(): void {
    const box = this.element.getBoundingClientRect();
    this.element.style.setProperty("--wl-top-h", `${Math.round(this.top.getBoundingClientRect().bottom - box.top)}px`);
    this.placeSays();
  }

  /** The screen box the map should keep its yards clear of (the card, the bar), CSS px. */
  get covered(): { readonly top: number; readonly card: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number } | null } {
    const card = this.side.firstElementChild as HTMLElement | null;
    const box = this.element.getBoundingClientRect();
    const top = this.top.getBoundingClientRect().bottom - box.top;
    if (!card) return { top, card: null };
    const at = card.getBoundingClientRect();
    return { top, card: { left: at.left - box.left, top: at.top - box.top, right: at.right - box.left, bottom: at.bottom - box.top } };
  }

  /**
   * Moves each yard's name and badge to its screen point (the scene's camera):
   * `at` gives the marker's top-centre in CSS px; `names` whether the names fit.
   */
  place(at: (baseid: string) => { readonly x: number; readonly y: number; readonly foot: number }, names: boolean, scale = 1): void {
    this.tagLayer.classList.toggle("wl-room__tags--names", names);
    // Far out (a phone's whole snowflake) the badges shrink, and only the ones to act on stay: open and called.
    this.tagLayer.classList.toggle("wl-room__tags--far", scale < 0.58);
    this.tagLayer.style.setProperty("--wl-tag-scale", scale.toFixed(2));
    for (const [baseid, tag] of this.tags) {
      const point = at(baseid);
      tag.root.style.transform = `translate(${Math.round(point.x)}px, ${Math.round(point.y)}px)`;
      tag.name.style.transform = `translate(-50%, ${Math.round(point.foot - point.y)}px)`;
    }
  }

  private tick(): void {
    if (!this.state) return;
    this.state = { ...this.state, now: this.state.now + 1 };
    for (const node of this.element.querySelectorAll<HTMLElement>("[data-countdown]")) {
      node.textContent = timeLeft(Number(node.dataset["countdown"]), this.state.now);
    }
  }

  private countdown(at: number, now: number): HTMLElement {
    const node = el("span", "wl-countdown", timeLeft(at, now));
    node.dataset["countdown"] = String(at);
    return node;
  }

  private buildTags(state: WastelandState): void {
    for (const yard of state.yards) {
      let tag = this.tags.get(yard.baseid);
      if (!tag) {
        const root = el("div", "wl-tag");
        const badge = el("img", "wl-tag__badge");
        badge.alt = "";
        badge.draggable = false;
        const horn = el("img", "wl-tag__horn");
        horn.alt = "";
        horn.draggable = false;
        horn.src = badgeUrl("call");
        const name = el("span", "wl-tag__name");
        root.append(badge, horn, name);
        this.tagLayer.append(root);
        tag = { root, badge, horn, name };
        this.tags.set(yard.baseid, tag);
      }
      const called = state.call?.baseid === yard.baseid;
      tag.root.className = `wl-tag wl-tag--${yard.status} wl-tag--${yard.kind}${called ? " wl-tag--called" : ""}`;
      tag.root.dataset["baseid"] = yard.baseid;
      tag.name.textContent = yardName(yard);
      // Every yard its status's badge (critique r4: a dark locked camp read as cleared); a called yard keeps its swords, the horn beside them.
      tag.badge.src = badgeUrl(statusBadge(yard.status));
      tag.horn.hidden = !called;
    }
  }

  private render(): void {
    const state = this.state;
    this.top.replaceChildren();
    this.side.replaceChildren();
    this.element.classList.remove("wl-room--side-open");
    for (const [baseid, tag] of this.tags) tag.root.classList.toggle("wl-tag--picked", baseid === this.selected);
    if (!state) {
      this.top.append(el("p", "wl-room__goal", "Loading the Frozen Wasteland…"));
      return;
    }
    if (!state.on || !state.riftOpen) {
      this.top.append(el("p", "wl-room__goal", !state.on ? "The Frozen Wasteland is closed: the Frostmaw event is over." : "The Frozen Rift has not opened yet."));
      return;
    }
    // The goal and the next ring; on a friend's map, whose.
    const title = el("h1", "wl-room__title", state.owner ? `${state.owner.username}'s Wasteland` : "Frozen Wasteland");
    const goal = el("p", "wl-room__goal");
    // What to do first, the timer second (critique r4: a phone led with the timer, read as a reason to wait).
    goal.append(
      el("strong", "", `${clearedCount(state)}/43 cleared`),
      el("span", "wl-room__goal-more", " · Clear inward to the Ice Throne"),
      this.cue(),
    );
    // The next ring's opening: here where the rings' chips are hidden (phones), on its chip elsewhere.
    const next = state.rings.find((ring) => ring.opensAt > state.now);
    if (next) {
      const when = el("span", "wl-room__next");
      when.append(el("span", "wl-room__sep", " · "), `${RING_CAMPS[next.ring] ?? next.name} open in `, this.countdown(next.opensAt, state.now));
      goal.append(when);
    }
    this.top.append(title, goal, this.rings(state), this.key());
    this.sideKey.replaceChildren(...this.key().children);
    if (state.owner) {
      this.top.append(button("My Wasteland", "btn btn--secondary wl-room__mine", () => void this.actions.openOwn().then((fresh) => fresh && this.setState(fresh))));
    }

    this.friendsCount.textContent = String(state.friendCalls.length);
    this.friendsCount.hidden = state.friendCalls.length === 0;
    this.friends.setAttribute("aria-pressed", String(this.callsOpen));

    this.measure();
    const yard = this.selected ? state.yards.find((one) => one.baseid === this.selected) : undefined;
    if (yard) this.side.append(this.card(state, yard).element);
    else if (this.callsOpen) this.side.append(this.calls(state).element);
    this.element.classList.toggle("wl-room--side-open", this.side.childElementCount > 0);
  }

  /** The five rings as small chips: done, open (cleared of all) or the countdown. */
  private rings(state: WastelandState): HTMLElement {
    const track = el("ol", "wl-room__rings");
    track.setAttribute("aria-label", "Rings");
    for (const ring of state.rings) {
      const progress = ringProgress(state, ring.ring);
      const open = ring.opensAt <= state.now;
      const chip = el("li", `wl-room__ring wl-room__ring--${open ? (progress.cleared === progress.of ? "done" : "open") : "waiting"}`);
      chip.append(el("span", "wl-room__ring-name", RING_CAMPS[ring.ring] ?? ring.name));
      if (open) chip.append(el("span", "wl-room__ring-count", `${progress.cleared}/${progress.of}`));
      else chip.append(this.countdown(ring.opensAt, state.now));
      track.append(chip);
    }
    return track;
  }

  /** The phone's short cue: attack the camps with swords, inward. */
  private cue(): HTMLElement {
    const cue = el("span", "wl-room__goal-short", " · Attack ");
    const swords = el("img", "wl-room__cue-badge");
    swords.src = badgeUrl("open");
    swords.alt = "swords";
    cue.append(swords, " camps, clear inward");
    return cue;
  }

  /** The key to the badges. */
  private key(): HTMLElement {
    const list = el("ul", "wl-room__key");
    list.setAttribute("aria-label", "Key");
    for (const [badge, word] of KEY) {
      const item = el("li", `wl-room__key-item wl-room__key-item--${badge}`);
      const img = el("img", "wl-room__key-badge");
      img.src = badgeUrl(badge);
      img.alt = "";
      item.append(img, word);
      list.append(item);
    }
    return list;
  }

  /** The tapped yard's card, a game window. */
  private card(state: WastelandState, yard: WastelandYard): Panel {
    const own = state.owner === null;
    const panel = new Panel({ title: yardName(yard), className: `wl-room__card wl-card--${yard.status}`, onClose: () => this.actions.select(null) });
    panel.element.dataset["baseid"] = yard.baseid;
    const body = el("div", `wl-card wl-card--${yard.status} wl-card--${yard.kind}`);
    body.setAttribute("aria-live", "polite");
    const chip = el("span", `wl-chip wl-chip--${yard.status}`);
    const badge = el("img", "wl-room__chip-badge");
    badge.alt = "";
    badge.src = badgeUrl(statusBadge(yard.status));
    chip.append(badge, " ");
    const at = yard.status === "waiting" ? opensAt(state, yard) : null;
    if (at !== null) chip.append("Opens in ", this.countdown(at, state.now));
    else chip.append(STATUS_WORDS[yard.status]);
    body.append(chip);
    const needs = yard.fedBy
      .map((baseid) => state.yards.find((one) => one.baseid === baseid))
      .filter((one): one is WastelandYard => one !== undefined && one.status !== "cleared");
    const facts = el("dl", "wl-facts");
    const fact = (term: string, value: string) => facts.append(el("dt", "", term), el("dd", "", value));
    if (yard.status !== "open" && yard.status !== "cleared" && needs.length > 0) fact("Needs", needs.map(yardName).join(", "));
    fact("Ring", `${RING_CAMPS[yard.ring] ?? ""} · ${yard.ring + 1} of 5`);
    const danger = el("dd", "wl-danger");
    danger.append(el("span", "wl-danger__skulls", toughnessSkulls(yard.toughness)), el("span", "wl-danger__of", `${Math.max(1, Math.min(5, yard.toughness))}/5`));
    facts.append(el("dt", "", "Danger"), danger);
    if (yard.frostTowers) fact("Frost", frostTowerWords(yard.frostTowers));
    const loot = el("dd", "wl-loot");
    if (yard.kind === "throne") loot.append(el("strong", "wl-loot__prize", "Your own Krampus"));
    // What beating it flat pays (owner, 9 Dec 2026): the ring's payout from the run's numbers.
    for (const [key, amount] of lootAmounts(state.rings.find((ring) => ring.ring === yard.ring)?.loot)) {
      loot.append(resourceAmount(key, amount, { className: "wl-loot__amount" }));
    }
    facts.append(el("dt", "", "Loot"), loot);
    body.append(facts);
    if (yard.status === "open") {
      const bar = el("div", "wl-meter wl-meter--damage");
      const fill = el("div", "wl-meter__fill");
      fill.style.width = `${yard.damage ?? 0}%`;
      bar.append(fill, el("span", "wl-meter__mark"));
      // The same words as the View's title (review r1): the damage is the yard's, kept between attacks.
      // Two lines: the damage, then when it clears.
      const line = el("p", "wl-card__line wl-card__line--damage");
      line.append(el("span", "", `${yard.damage ?? 0}% destroyed (saved)`), el("span", "", "Clears at 90%"));
      body.append(bar, line);
    } else if (yard.status === "cleared" || (yard.status === "locked" && needs.length === 0)) {
      body.append(el("p", "wl-card__line", yardLine(state, yard)));
    }
    const actions = el("div", "wl-card__actions");
    // View (owner, 12 Dec 2026): look at the yard first, next to Attack; locked and waiting yards too.
    if (mayLook(state, yard)) {
      const look = button("View", "btn btn--secondary wl-card__view", () => void this.actions.view(yard));
      look.dataset["view"] = yard.baseid;
      look.disabled = this.busy;
      look.setAttribute("aria-label", `View ${yardName(yard)}`);
      actions.append(look);
    }
    if (yard.status === "open") {
      const go = button(own ? "Attack" : "Help attack", "btn btn--primary wl-card__go", () => void this.attack(yard));
      go.disabled = this.busy || (!own && state.call?.baseid !== yard.baseid);
      go.dataset["attack"] = yard.baseid;
      actions.append(go);
      if (own) {
        const called = state.call?.baseid === yard.baseid;
        actions.append(button(called ? "Stop calling" : "Call for help", "btn btn--secondary wl-card__help", () => void this.call(called ? null : yard.baseid)));
      }
    }
    // Claimed: where to find him (the claim puts him in the cage, or frozen in the Chamber; owned Krampus, #653).
    if (own && yard.kind === "throne" && state.throne.claimed) {
      body.append(el("p", "wl-card__line", "Krampus is yours: find him in your Champion Cage or Chamber."));
    }
    if (own && yard.kind === "throne" && state.throne.cleared && !state.throne.claimed) {
      const claim = button("Claim Krampus", "btn btn--primary wl-card__claim", () => void this.actions.claimKrampus());
      claim.disabled = !state.throne.claimable;
      actions.append(claim);
    }
    if (actions.childElementCount > 0) body.append(actions);
    if (own && yard.status === "open") {
      body.append(el("p", "wl-card__note", state.call?.baseid === yard.baseid ? `Called: a friend who deals ${state.helperMinDamage}% damage or finishes it off earns ${state.helperShiny} Shiny.` : "Friends who help earn Shiny."));
    }
    panel.setContent(body);
    return panel;
  }

  private calls(state: WastelandState): Panel {
    const panel = new Panel({ title: "Friends' calls", className: "wl-room__card wl-room__calls", onClose: () => { this.callsOpen = false; this.render(); } });
    const box = el("div", "wl-calls");
    if (state.friendCalls.length === 0) box.append(el("p", "wl-hint", "No friend has called for help."));
    for (const call of state.friendCalls) {
      const row = el("div", "wl-call");
      row.append(
        el("span", "wl-call__name", call.username),
        el("span", "wl-call__line", `Needs help · +${state.helperShiny} Shiny`),
        this.callView(call),
        button("Help", "btn btn--primary wl-call__go", () => void this.actions.openFriend(call).then((fresh) => fresh && this.setState(fresh))),
      );
      box.append(row);
    }
    const ready = readyYards(state).length;
    if (state.owner === null) box.append(el("p", "wl-hint", `${ready} of your yards ready to attack.`));
    panel.setContent(box);
    return panel;
  }

  /** A call row's View: the friend's called yard. */
  private callView(call: WastelandFriendCall): HTMLButtonElement {
    const look = button("View", "btn btn--secondary wl-call__view", () => void this.actions.viewCall(call));
    look.setAttribute("aria-label", `View ${call.username}'s called yard`);
    look.dataset["view"] = call.baseid;
    return look;
  }

  private async attack(yard: WastelandYard): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.render();
    try {
      await this.actions.attack(yard, this.state?.owner?.userid ?? null);
    } finally {
      this.busy = false;
      if (this.element.isConnected) this.render();
    }
  }

  private async call(baseid: string | null): Promise<void> {
    const fresh = await this.actions.callForHelp(baseid);
    if (fresh) this.setState(fresh);
  }
}
