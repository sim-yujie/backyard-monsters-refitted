import type { WastelandFriendCall, WastelandState, WastelandYard } from "@/api/wasteland";
import { artUrl } from "@/artUrl";
import { FROSTMAW_NAMES } from "@/game/combat/rules/frostmaw";
import {
  STATUS_WORDS,
  clearedCount,
  goalWords,
  opensAt,
  readyYards,
  ringProgress,
  timeLeft,
  toughnessSkulls,
  yardLine,
  yardName,
} from "@/game/wasteland/wastelandMap";
import { HELPER_MAX_DAMAGE, finalBlowWords } from "@/game/wasteland/helperCap";
import { helpedByWords, yardHelps } from "@/game/wasteland/helped";
import { mayLook } from "@/game/wasteland/wastelandLook";
import { gameIcon, gameIconUrl } from "@/ui/gameIcon";
import { resourceAmount } from "@/ui/resourceIcon";
import { Panel } from "@/ui/Panel";
import "@/ui/styles/wasteland-room.css";
import "@/ui/styles/kit-modes.css";

/**
 * The Frozen Wasteland map room's HTML over its painted scene
 * (`app/scenes/WastelandScene.ts`; owner, 9 Dec 2026: "a proper map room
 * rather than a panel"): the game's own windows and dock buttons, so it reads
 * as the Map Room does. On top the goal and the rings' days; bottom left Yard
 * (back home), bottom right Friends and the zoom; the tapped yard's card in a
 * game window at the right (at the bottom on an upright phone), with the one
 * Attack and Call for help. Each yard's name and painted status badge ride
 * over its painted camp, placed by the scene every frame the camera moves.
 */

export interface RoomHudActions {
  readonly back: () => void;
  readonly attack: (yard: WastelandYard, owner: number | null) => Promise<void> | void;
  /**
   * A yard's View (owner, 12 Dec 2026): the yard as it is now (`wastelandLook.ts`), `state` the map it is
   * on: the own, or a friend's call (only their called yard).
   */
  readonly view: (yard: WastelandYard, state: WastelandState) => Promise<void> | void;
  /** A friend's call row's View: their called yard. */
  readonly viewCall: (call: WastelandFriendCall) => Promise<void> | void;
  readonly callForHelp: (baseid: string | null) => Promise<WastelandState | null>;
  /**
   * A friend's call row's Help: their map's answer for the call (the server's carries only the called yard),
   * shown as that one yard's card over the own map ({@link WastelandRoomHud.showFriendCall}).
   */
  readonly openFriend: (call: WastelandFriendCall) => Promise<WastelandState | null>;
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

/** "3 of 3 paid today" once the day's paid helps are used up (report 128): another help pays nothing until midnight UTC. */
const allPaidToday = (state: WastelandState): string | null => {
  const { helpsPaidToday: paid = 0, helpsPerDay: most } = state;
  return most !== undefined && paid >= most ? `${paid} of ${most} paid today` : null;
};
const PAID_AGAIN = "Helps pay Shiny again from midnight UTC.";

/**
 * A called yard's deal as icons and numbers: the call's horn, the damage a
 * helper must deal, and the Shiny it pays; the sentence on hover and for a
 * screen reader.
 */
const callDeal = (state: WastelandState, sentence: string, paid: string | null = null): HTMLElement => {
  const line = el("p", "wl-card__note wl-card__deal");
  const horn = el("img", "wl-card__deal-horn");
  horn.src = badgeUrl("call");
  horn.alt = "";
  line.append(horn, el("span", "wl-card__deal-need", `${state.helperMinDamage}%`), " → ", paid ?? resourceAmount("shiny", state.helperShiny, { change: "gain" }));
  line.title = sentence;
  line.setAttribute("aria-label", sentence);
  return line;
};

/**
 * Each ring by the camps the player sees on it (critique r4: "Outer leaves"
 * and "inner junctions" read as the map's own terms, not the game's).
 */
/** Millions, one decimal at most: 3M, 1.2M. */
/** The closing notice shows for this long before the run ends (owner, 28 Dec 2026). */
export const CLOSING_NOTICE_SECONDS = 7 * 24 * 60 * 60;

/** When the event closes and what that means, in the player's own time; null while the end is far off. */
export const closingWords = ({ endsAt, now }: Pick<WastelandState, "endsAt" | "now">): { readonly when: string; readonly lost: string; readonly kept: string; readonly back: string } | null => {
  if (endsAt === null || endsAt - now > CLOSING_NOTICE_SECONDS) return null;
  const end = new Date(endsAt * 1000);
  const day = end.toLocaleDateString("en-GB", { day: "numeric", month: "long" });
  const time = end.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return {
    when: `Closes ${day}, ${time} your time.`,
    lost: "Progress on this map will be lost.",
    // Left out where the bar has little room (a phone on its side).
    kept: "You keep what you have won.",
    back: "The event will return soon.",
  };
};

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

/** Why the map does not show. */
const closedWords = (state: WastelandState): string => {
  if (state.gone) return "The Frozen Wasteland is gone, buried in the snow.";
  if (!state.on && !state.everyday) return "The Frozen Wasteland is closed: the Frostmaw event is over.";
  return "The Frozen Rift has not opened yet.";
};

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
  /**
   * A friend's called yard, its card shown over the own map (owner, 16 Dec 2026: a player sees only their own
   * Frozen Wasteland and the yards friends ask them to help on, never a friend's whole map).
   */
  private friend: { readonly state: WastelandState; readonly yard: WastelandYard } | null = null;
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
  private readonly timer: ReturnType<typeof setInterval>;

  constructor(
    host: HTMLElement,
    private readonly actions: RoomHudActions,
  ) {
    // One interface for both looks (owner, 17 Dec 2026): the HUD has no look of its own; the map painting does.
    this.element = el("div", "wasteland wl-room");
    this.tagLayer = el("div", "wl-room__tags");
    this.tagLayer.setAttribute("aria-hidden", "true");

    this.top = el("section", "map-status wl-room__top");
    this.top.setAttribute("aria-label", "Frozen Wasteland");

    const left = el("div", "wl-room__dock wl-room__dock--left");
    left.append(dockButton("Yard", gameIconUrl("townhall", 64), "wl-room__back", () => actions.back()));

    const right = el("div", "wl-room__dock wl-room__dock--right");
    this.friends = dockButton("Friends", badgeUrl("call"), "wl-room__friends", () => {
      this.callsOpen = !this.callsOpen;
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
    right.append(zoom);
    this.dockLeft = left;
    this.dockRight = right;

    this.side = el("div", "wl-room__side");
    this.sideKey = el("ul", "wl-room__key wl-room__key--side");
    this.sideKey.setAttribute("aria-hidden", "true");
    this.toast = el("p", "wl-room__toast");
    this.toast.hidden = true;
    this.toast.setAttribute("role", "status");

    this.element.append(this.tagLayer, this.top, this.sideKey, left, right, this.side, this.toast);
    host.append(this.element);
    this.timer = setInterval(() => this.tick(), 1000);
  }

  destroy(): void {
    clearInterval(this.timer);
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.element.remove();
  }

  setState(state: WastelandState): void {
    this.state = state;
    this.busy = false;
    if (this.selected && !state.yards.some((yard) => yard.baseid === this.selected)) this.selected = null;
    this.buildTags(state);
    this.render();
  }

  select(baseid: string | null): void {
    this.selected = baseid;
    this.friend = null;
    if (baseid) this.callsOpen = false;
    this.render();
  }

  get hasState(): boolean {
    return this.state !== null;
  }

  /**
   * A friend's call (`state`: their map's answer, carrying only the called yard): that yard's card over the own
   * map, with View and Help attack; its close goes back to the friends' calls. False, and said, when the call has
   * gone (answered, ended, the yard cleared).
   */
  showFriendCall(state: WastelandState): boolean {
    const yard = state.owner && state.call ? state.yards.find((one) => one.baseid === state.call!.baseid) : undefined;
    if (!state.owner || !yard || !mayLook(state, yard)) {
      this.notice(`${state.owner?.username ?? "Your friend"} no longer needs help there.`);
      return false;
    }
    this.selected = null;
    this.callsOpen = false;
    this.friend = { state, yard };
    this.render();
    return true;
  }

  /** The friend whose called yard's card is shown, or null. */
  get friendShown(): number | null {
    return this.friend?.state.owner?.userid ?? null;
  }

  /** The own map's picked yard (none while a friend's called yard is shown: its baseid is of their map, not this one). */
  get picked(): string | null {
    return this.friend ? null : this.selected;
  }

  notice(message: string): void {
    this.toast.textContent = message;
    this.toast.hidden = false;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => (this.toast.hidden = true), 4000);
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
    for (const [baseid, tag] of this.tags) tag.root.classList.toggle("wl-tag--picked", baseid === this.picked);
    // The everyday Wasteland is the player's alone: no friends' calls (owner, 27 Dec 2026). Before the answer, unknown.
    if (state && !state.everyday) this.dockRight.append(this.friends);
    else this.friends.remove();
    if (!state) {
      this.top.append(el("p", "wl-room__goal", "Loading the Frozen Wasteland…"));
      return;
    }
    if (!state.on || !state.riftOpen) {
      this.top.append(el("p", "wl-room__goal", closedWords(state)));
      return;
    }
    // The goal and the next ring.
    const title = el("h1", "wl-room__title", "Frozen Wasteland");
    const goal = el("p", "wl-room__goal");
    // What to do first, the timer second (critique r4: a phone led with the timer, read as a reason to wait).
    goal.append(
      el("strong", "", `${clearedCount(state)}/43 cleared`),
      el("span", "wl-room__goal-more", ` · ${goalWords(state)}`),
      this.cue(),
    );
    // The next ring's opening: here where the rings' chips are hidden (phones), on its chip elsewhere.
    const next = state.rings.find((ring) => ring.opensAt > state.now);
    if (next) {
      const when = el("span", "wl-room__next");
      when.append(el("span", "wl-room__sep", " · "), `${RING_CAMPS[next.ring] ?? next.name} open in `, this.countdown(next.opensAt, state.now));
      goal.append(when);
    }
    this.top.append(title, goal);
    const closing = closingWords(state);
    if (closing) {
      const line = el("p", "wl-room__closing");
      line.append(el("strong", "", closing.when), ` ${closing.lost} `, el("span", "wl-room__closing-kept", `${closing.kept} `), closing.back);
      this.top.append(line);
    }
    this.top.append(this.rings(state), this.key(state));
    this.sideKey.replaceChildren(...this.key(state).children);

    this.friendsCount.textContent = String(state.friendCalls.length);
    this.friendsCount.hidden = state.friendCalls.length === 0;
    this.friends.setAttribute("aria-pressed", String(this.callsOpen));

    this.measure();
    const yard = this.selected ? state.yards.find((one) => one.baseid === this.selected) : undefined;
    if (this.friend) this.side.append(this.card(this.friend.state, this.friend.yard).element);
    else if (yard) this.side.append(this.card(state, yard).element);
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
  private key(state: WastelandState): HTMLElement {
    const list = el("ul", "wl-room__key");
    list.setAttribute("aria-label", "Key");
    for (const [badge, word] of KEY) {
      if (badge === "call" && state.everyday) continue;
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
    // A friend's called yard: whose, and its close goes back to the friends' calls.
    const panel = new Panel({
      title: own ? yardName(yard) : `${state.owner?.username ?? ""}'s ${yardName(yard)}`,
      // The junkyard kit (window roll-out batch 5): the patchwork, the Wasteland family's class.
      className: `wl-room__card kit win-wasteland wl-card--${yard.status}${own ? "" : " wl-room__card--friend"}`,
      onClose: own ? () => this.actions.select(null) : () => this.closeFriend(),
    });
    panel.element.dataset["baseid"] = yard.baseid;
    const body = el("div", `wl-card wl-card--${yard.status} wl-card--${yard.kind}`);
    body.setAttribute("aria-live", "polite");
    const chip = el("span", `wl-chip kit-pill wl-chip--${yard.status}`);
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
    const facts = el("dl", "wl-facts kit-plate");
    const fact = (term: string, value: string) => facts.append(el("dt", "", term), el("dd", "", value));
    if (yard.status !== "open" && yard.status !== "cleared" && needs.length > 0) fact("Needs", needs.map(yardName).join(", "));
    fact("Ring", `${RING_CAMPS[yard.ring] ?? ""} · ${yard.ring + 1} of 5`);
    const danger = el("dd", "wl-danger");
    danger.append(el("span", "wl-danger__skulls", toughnessSkulls(yard.toughness)), el("span", "wl-danger__of", `${Math.max(1, Math.min(5, yard.toughness))}/5`));
    // The skulls say it: the word only for a screen reader (owner, 18 Dec 2026: graphics over text).
    facts.append(el("dt", "wl-facts__quiet", "Danger"), danger);
    if (yard.frostTowers) fact("Frost", frostTowerWords(yard.frostTowers));
    const loot = el("dd", "wl-loot");
    if (yard.kind === "throne") loot.append(el("strong", "wl-loot__prize", state.everyday ? "Your own Krampus" : "Your own Krampus + Krampus Skull Shrine"));
    // What beating it flat pays (owner, 9 Dec 2026): the ring's payout from the run's numbers.
    for (const [key, amount] of lootAmounts(state.rings.find((ring) => ring.ring === yard.ring)?.loot)) {
      loot.append(resourceAmount(key, amount, { className: "wl-loot__amount" }));
    }
    facts.append(el("dt", "wl-facts__quiet", "Loot"), loot);
    body.append(facts);
    if (yard.status === "open") {
      // The damage as the kit's bar with its number on it, the 90% it clears at (a helper's 89%) a notch
      // (window layout rule 9: a bar, not a sentence with numbers); the words on hover and for a screen reader.
      const damage = yard.damage ?? 0;
      const stop = own ? 90 : HELPER_MAX_DAMAGE;
      const bar = el("div", "wl-meter wl-meter--damage kit-bar kit-bar--warn");
      const sentence = `${damage}% destroyed (saved). ${own ? "Clears at 90%" : `Helpers stop at ${HELPER_MAX_DAMAGE}%`}.`;
      bar.setAttribute("role", "img");
      bar.setAttribute("aria-label", sentence);
      bar.title = sentence;
      const fill = el("span", "wl-meter__fill kit-bar__fill");
      fill.style.width = `${damage}%`;
      const mark = el("span", "wl-meter__mark");
      mark.style.left = `${stop}%`;
      const text = el("span", "kit-bar__text wl-card__line--damage");
      text.append(gameIcon("yarddamage", { size: 24, decorative: true }), `${damage}%`, el("span", "wl-meter__goal", `/ ${stop}%`));
      bar.append(fill, mark, text);
      body.append(bar);
    } else if (yard.status === "cleared" || (yard.status === "locked" && needs.length === 0)) {
      body.append(el("p", "wl-card__line", yardLine(state, yard)));
    }
    const actions = el("div", "wl-card__actions kit-foot");
    // View (owner, 12 Dec 2026): look at the yard first, next to Attack; locked and waiting yards too.
    if (mayLook(state, yard)) {
      const look = button("View", "btn btn--secondary wl-card__view", () => void this.actions.view(yard, state));
      look.dataset["view"] = yard.baseid;
      look.disabled = this.busy;
      look.setAttribute("aria-label", `View ${yardName(yard)}`);
      actions.append(look);
    }
    if (yard.status === "open") {
      const go = button(own ? "Attack" : "Help attack", "btn btn--primary wl-card__go", () => void this.attack(yard, state));
      go.disabled = this.busy || (!own && state.call?.baseid !== yard.baseid);
      go.dataset["attack"] = yard.baseid;
      actions.append(go);
      if (own && !state.everyday) {
        const called = state.call?.baseid === yard.baseid;
        const help = button(called ? "Stop calling" : "Call for help", "btn btn--secondary wl-card__help", () => void this.call(called ? null : yard.baseid));
        if (!called) help.title = "Friends who help earn Shiny. Only you can clear it.";
        actions.append(help);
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
    // Who helped (patch 11.9, owner 16 Dec 2026): the friends paid for helping on this yard, own map only.
    // Under the buttons, with the call's note: on a short phone Attack stays in sight, this scrolls.
    const helped = helpedByWords(yardHelps(state, yard.baseid));
    if (helped) body.append(el("p", "wl-card__line wl-card__helped", helped));
    // The call's deal as icons and numbers once called ("[horn] 30% → +50 Shiny"); before, the words ride on
    // Call for help's tooltip (owner, 18 Dec 2026: "too wordy").
    if (own && yard.status === "open" && state.call?.baseid === yard.baseid) {
      body.append(callDeal(state, `Called: a friend who deals ${state.helperMinDamage}% damage earns ${state.helperShiny} Shiny. Only you can clear it.`));
    }
    // The helper's Help card (owner, 13 Dec 2026): they weaken the yard, their friend finishes it.
    if (!own && yard.status === "open" && state.call?.baseid === yard.baseid) {
      const paid = allPaidToday(state);
      const deal = paid ? `${paid}. ${PAID_AGAIN}` : `Deal ${state.helperMinDamage}% for ${state.helperShiny} Shiny.`;
      body.append(callDeal(state, `${finalBlowWords(state.owner?.username)} ${deal}`, paid));
    }
    panel.setContent(body);
    return panel;
  }

  private calls(state: WastelandState): Panel {
    const panel = new Panel({ title: "Friends' calls", className: "wl-room__card kit win-wasteland wl-room__calls", onClose: () => { this.callsOpen = false; this.render(); } });
    const box = el("div", "wl-calls");
    if (state.friendCalls.length === 0) box.append(el("p", "wl-hint", "No friend has called for help."));
    for (const call of state.friendCalls) {
      const row = el("div", "wl-call kit-plate");
      const deal = el("span", "wl-call__line");
      const paid = allPaidToday(state);
      deal.title = `Weaken their yard · ${paid ? `${paid}. ${PAID_AGAIN}` : `+${state.helperShiny} Shiny`}`;
      deal.append(paid ?? resourceAmount("shiny", state.helperShiny, { change: "gain" }));
      row.append(
        el("span", "wl-call__name", call.username),
        deal,
        this.callView(call),
        button("Help", "btn btn--primary wl-call__go", () => void this.actions.openFriend(call).then((fresh) => fresh && this.showFriendCall(fresh))),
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

  /** A friend's called yard's card closed: back to the friends' calls. */
  private closeFriend(): void {
    this.friend = null;
    this.callsOpen = true;
    this.render();
  }

  private async attack(yard: WastelandYard, state: WastelandState): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.render();
    try {
      await this.actions.attack(yard, state.owner?.userid ?? null);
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
