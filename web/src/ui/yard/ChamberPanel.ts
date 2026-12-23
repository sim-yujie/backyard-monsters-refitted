import type { YardRefusal } from "@/api/yard";
import { ChampionKey, championActions, type ChampionActions } from "@/api/yardChampion";
import { buttonUrl, silhouetteUrl } from "@/game/yard/buildButtonArt";
import {
  CHAMPION_CAGE_TYPE,
  CHAMPION_CHAMBER_TYPE,
  chamberCards,
  chamberLockLine,
  chamberView,
  championPicture,
  freezeGate,
  freezeProblem,
  thawGate,
  type ChamberCard,
  type ChamberView,
  type ChampionStats,
  type ThawProblem,
} from "@/game/yard/championModel";
import { championCrop, showPortrait } from "@/game/portraits";
import { Popup } from "@/ui/Popup";
import type { ChampionEntry } from "@/game/yard/championCatalogue";
import type { YardStore } from "@/game/yard/YardStore";
import { formatAmount, formatCountdown } from "@/ui/format";
import { gameIcon } from "@/ui/gameIcon";
import "@/ui/styles/champion.css";
import { FREEZE_SHORT, actHint, actTile, buffWord, frost } from "./ChampionPanel";
import { refusalText } from "@/ui/dom";

/**
 * The Champion Chamber: the Champion tab's own view, Cage | Chamber |
 * Abilities (`ChampionTab.ts`; owner, 30 Nov 2026; `docs/design/yard-buildings.md`
 * §7.2; issue #125). The chamber's panel opens it with **Open Champion Chamber**.
 *
 * Like the original's chamber popup (`client/scripts/CHAMPIONCHAMBERPOPUP.as:42-110`),
 * every champion is a card in one row: the one in the cage first with
 * **Freeze**, then each frozen one, iced over, with **Thaw**, so a swap is
 * two taps side by side. The row scrolls sideways (snapping card by card;
 * a phone swipes, a wide screen gets arrows when the cards do not fit). A
 * card shows the picture, name, level and two numbers; a tap on it opens
 * the rest (every stat, the feeding clock, the reason a button is locked).
 * Why the Thaws are locked is one line over the row ({@link chamberLockLine}),
 * not a line on every card. Both actions are free and can be undone.
 */

type Status = { readonly tone: "good" | "bad"; readonly content: string };

export interface ChamberPanelOptions {
  readonly store: YardStore;
  /** The routes; `championActions(store)` unless a test swaps them. */
  readonly actions?: ChampionActions;
  /** Where a card's details pop up (the Monsters screen's layer); the page by default. */
  readonly popups?: () => HTMLElement;
}

/** The few words under a locked Thaw in a card's details; the head line keeps {@link thawGate}'s sentence. */
export const THAW_SHORT: Readonly<Record<ThawProblem, string>> = {
  noChamber: "Needs a Chamber",
  chamberBuilding: "Chamber being built",
  damaged: "Repair the Chamber",
  noCage: "Needs a Cage",
  cageBuilding: "Cage being built",
  cageFull: "Cage is full",
};

/** How long a done or refused line stays over the row before the lock line comes back. */
/** What a frozen champion keeps: the Chamber's foot line and its detail pop-up's. */
export const FROZEN_KEEPS = "Frozen: keeps its level, never hungry.";

const STATUS_SECONDS = 4;

export class ChamberPanel {
  readonly element: HTMLElement;
  /**
   * The line over the row: why the Thaws are locked, or what the last tap
   * did. The tab may put it beside its view switch (a phone on its side has
   * no height to spare).
   */
  readonly head: HTMLElement;

  private readonly store: YardStore;
  private readonly actions: ChampionActions;
  private readonly popups: () => HTMLElement;
  private readonly body: HTMLElement;
  private readonly row: HTMLUListElement;
  private readonly prev: HTMLButtonElement;
  private readonly next: HTMLButtonElement;
  private readonly rail: HTMLElement;
  private shape = "";
  private view: ChamberView | null = null;
  private status: (Status & { readonly until: number }) | null = null;
  private actButtons = new Map<string, HTMLButtonElement>();
  /** The open card's details, redrawn with the row; null while closed. */
  private detail: { readonly popup: Popup; readonly id: string } | null = null;
  /** The details' "fed for" countdown, redrawn each tick. */
  private fedClock: { readonly node: HTMLElement; readonly endsAt: number } | null = null;
  private readonly resize: ResizeObserver | null;

  constructor(options: ChamberPanelOptions) {
    this.store = options.store;
    this.actions = options.actions ?? championActions(options.store);
    this.popups = options.popups ?? (() => document.body);

    this.element = document.createElement("section");
    this.element.className = "champion chamber";
    this.element.setAttribute("aria-label", "Champion Chamber");

    this.head = document.createElement("p");
    this.head.className = "chamber__head";
    this.head.setAttribute("role", "status");
    this.head.hidden = true;

    this.row = document.createElement("ul");
    this.row.className = "chamber__cards chamber__row";
    this.row.setAttribute("aria-label", "Champions");
    this.row.addEventListener("scroll", () => this.syncArrows(), { passive: true });
    this.prev = arrow("prev", "Earlier champions", () => this.step(-1));
    this.next = arrow("next", "More champions", () => this.step(1));
    this.rail = document.createElement("div");
    this.rail.className = "chamber__rail";
    this.rail.append(this.prev, this.row, this.next);

    this.body = document.createElement("div");
    this.body.className = "champion__body";
    this.element.append(this.head, this.body);

    this.resize = typeof ResizeObserver === "function" ? new ResizeObserver(() => this.syncArrows()) : null;
    this.resize?.observe(this.row);
  }

  /** Redraws from the store: called on open and on every yard change. Keeps the row's scroll and open details. */
  show(): void {
    const view = chamberView(this.store.save, this.store.now());
    this.view = view;
    this.shape = shapeOf(view);
    this.actButtons.clear();
    const left = this.row.scrollLeft;

    if (view.kind === "noChamber") {
      this.body.replaceChildren(note("This Champion Chamber is gone."));
    } else if (view.kind === "building") {
      this.body.replaceChildren(emptyBlock("The chamber takes champions once it is built.", this.store));
    } else if (!view.active && view.frozen.length === 0) {
      this.body.replaceChildren(emptyBlock("No champion on ice yet. Freeze one from its cage.", this.store));
    } else {
      const cards = chamberCards(view);
      this.row.replaceChildren(...cards.map((card) => this.card(card, view)));
      this.row.dataset["count"] = String(cards.length);
      // Flash's long sentence, cut to what a frozen champion keeps.
      const foot = note(FROZEN_KEEPS);
      foot.classList.add("chamber__foot");
      this.body.replaceChildren(this.rail, foot);
      this.row.scrollLeft = left;
    }
    this.drawHead();
    this.drawDetail();
    this.syncPending();
    this.syncArrows();
  }

  /** Once a second: the details' clock, the head line's timeout, and a redraw when what can be pressed has changed. */
  tick(): void {
    const now = this.store.now();
    if (shapeOf(chamberView(this.store.save, now)) !== this.shape) {
      this.show();
      return;
    }
    if (this.status && Date.now() >= this.status.until) {
      this.status = null;
      this.drawHead();
    }
    if (this.fedClock) this.fedClock.node.textContent = formatCountdown(this.fedClock.endsAt - now);
  }

  /** Marks the buttons busy while one of the chamber's requests runs. */
  syncPending(): void {
    for (const [key, button] of this.actButtons) {
      const type = Number(key.split(":")[1]);
      button.disabled = this.store.isRunning(key.startsWith("freeze") ? ChampionKey.freeze : ChampionKey.thaw(type));
    }
  }

  destroy(): void {
    this.resize?.disconnect();
    this.detail?.popup.close();
    this.detail = null;
    this.element.remove();
  }

  /* ── The row ──────────────────────────────────────────────────────── */

  /** One card: the picture, name, level and two numbers (a tap opens the rest), then Freeze or Thaw. */
  private card(card: ChamberCard, view: ChamberView): HTMLElement {
    const caged = card.kind === "caged";
    const entry = caged ? card.view.entry : card.frozen.entry;
    const level = caged ? card.view.level : card.frozen.level;
    const name = caged ? card.view.name : card.frozen.name;
    const stats = caged ? card.view.stats : card.frozen.stats;
    const item = document.createElement("li");
    item.className = `chamber-card chamber-card--${caged ? "caged" : "frozen"}`;
    item.dataset["champion"] = entry.id;
    if (entry.kind === "special") item.classList.add("chamber-card--special");

    const open = document.createElement("button");
    open.type = "button";
    open.className = "chamber-card__open";
    open.setAttribute(
      "aria-label",
      `${name}${name !== entry.name ? `, ${entry.name}` : ""}, level ${level} of ${entry.levels}, ${
        caged ? "in the cage" : "frozen"
      }. Details`,
    );
    open.title = "Details";
    open.addEventListener("click", () => this.openDetail(entry.id));
    const title = document.createElement("strong");
    title.className = "chamber-card__name";
    title.textContent = name;
    open.append(frame(entry, level, caged ? "caged" : "frozen"), title, keyStats(entry.id, stats));
    item.append(open, this.actButton(card, view, "compact"));
    return item;
  }

  /**
   * Freeze (the caged card) or Thaw (a frozen one). On the card, compact: the
   * building's picture and the word, and for a locked Freeze the need; a
   * locked Thaw's reason is the head line's. In the details, the cage's full tile.
   */
  private actButton(card: ChamberCard, view: ChamberView, size: "compact" | "tile", hint?: HTMLElement): HTMLButtonElement {
    if (card.kind === "caged") {
      const active = card.view;
      const problem = freezeProblem(this.store.save, active);
      const sentence = freezeGate(this.store.save, active) ?? `Freeze ${active.name}: it keeps its level and does not get hungry.`;
      const press = () => void this.run(() => this.actions.freeze(), `${active.name} is frozen.`);
      const button =
        size === "tile"
          ? actTile({
              act: "freeze",
              type: CHAMPION_CHAMBER_TYPE,
              kind: this.store.kind,
              word: "Freeze",
              short: problem ? FREEZE_SHORT[problem] : "Keeps its level",
              sentence,
              locked: problem !== null,
              missing: false,
              hint: hint ?? actHint(),
              onPress: press,
            })
          : compactAct(
              "freeze",
              CHAMPION_CHAMBER_TYPE,
              this.store.kind,
              "Freeze",
              problem ? FREEZE_SHORT[problem] : null,
              sentence,
              problem !== null,
              () => (problem ? this.refuse(sentence) : press()),
            );
      this.actButtons.set(`freeze:${active.entry.t}:${size}`, button);
      return button;
    }
    const frozen = card.frozen;
    const special = frozen.entry.kind === "special";
    const problem = card.problem;
    const sentence =
      thawGate(view, special) ??
      (special ? `Thaw ${frozen.name} to wake beside the cage.` : `Thaw ${frozen.name}: it goes into the Champion Cage.`);
    // Not "back in": a champion claimed straight into the Chamber (owned Krampus) was never in the cage (patch 11.10).
    const done = special ? `${frozen.name} is awake beside the cage.` : `${frozen.name} is in the cage now.`;
    const press = () => void this.run(() => this.actions.thaw(frozen.entry.t), done);
    const button =
      size === "tile"
        ? actTile({
            act: "thaw",
            type: CHAMPION_CAGE_TYPE,
            kind: this.store.kind,
            word: "Thaw",
            short:
              problem === "cageFull" && view.kind === "ready" && view.active
                ? `Freeze ${view.active.name} first`
                : problem
                  ? THAW_SHORT[problem]
                  : special
                    ? "Wakes beside the cage"
                    : "Into the cage",
            sentence,
            locked: problem !== null,
            missing: problem === "noCage",
            hint: hint ?? actHint(),
            onPress: press,
          })
        : compactAct(
            "thaw",
            CHAMPION_CAGE_TYPE,
            this.store.kind,
            "Thaw",
            null,
            sentence,
            problem !== null,
            () => (problem ? this.refuse(sentence) : press()),
            problem === "noCage",
          );
    this.actButtons.set(`thaw:${frozen.entry.t}:${size}`, button);
    return button;
  }

  private step(direction: -1 | 1): void {
    const first = this.row.firstElementChild as HTMLElement | null;
    const gap = Number.parseFloat(getComputedStyle(this.row).columnGap) || 0;
    const width = (first?.getBoundingClientRect().width ?? this.row.clientWidth) + gap;
    this.row.scrollBy?.({ left: direction * width, behavior: "smooth" });
  }

  /** The arrows only while the cards do not all fit; each greys at its end. */
  private syncArrows(): void {
    const row = this.row;
    const overflow = row.scrollWidth > row.clientWidth + 2;
    this.rail.classList.toggle("chamber__rail--overflow", overflow);
    this.prev.hidden = !overflow;
    this.next.hidden = !overflow;
    this.prev.disabled = row.scrollLeft <= 4;
    this.next.disabled = row.scrollLeft + row.clientWidth >= row.scrollWidth - 4;
  }

  /* ── The head line ────────────────────────────────────────────────── */

  private drawHead(): void {
    const view = this.view;
    const head = this.head;
    const status = this.status;
    if (status) {
      head.hidden = false;
      head.className = `chamber__head chamber__head--${status.tone}`;
      head.textContent = status.content;
      return;
    }
    const lock = view ? chamberLockLine(view) : null;
    head.hidden = lock === null;
    head.className = "chamber__head chamber__head--lock";
    head.dataset["problem"] = lock?.problem ?? "";
    head.textContent = lock?.text ?? "";
  }

  /** A tap on a locked button: its reason in the head line, which flashes. */
  private refuse(sentence: string): void {
    this.setStatus({ tone: "bad", content: sentence });
    this.head.classList.remove("chamber__head--flash");
    void this.head.offsetWidth;
    this.head.classList.add("chamber__head--flash");
  }

  /* ── A card's details ─────────────────────────────────────────────── */

  private openDetail(id: string): void {
    this.detail?.popup.close();
    const popup = new Popup({
      title: "Champion",
      className: "chamber-detail kit win-chamber",
      onClose: () => {
        if (this.detail?.popup === popup) {
          this.detail = null;
          this.fedClock = null;
        }
      },
    });
    this.detail = { popup, id };
    this.drawDetail();
    popup.mount(this.popups());
  }

  /** Fills the open details from the current row, or closes them when that champion has left it. */
  private drawDetail(): void {
    const detail = this.detail;
    if (!detail) return;
    const view = this.view;
    const card = view ? chamberCards(view).find((one) => (one.kind === "caged" ? one.view : one.frozen).entry.id === detail.id) : undefined;
    if (!view || !card) {
      detail.popup.close();
      return;
    }
    const caged = card.kind === "caged";
    const one = caged ? card.view : card.frozen;
    detail.popup.setTitle(one.name);
    const box = document.createElement("div");
    box.className = "chamber-detail__box";
    const level = document.createElement("p");
    level.className = "chamber-detail__level";
    level.textContent = `Level ${one.level} of ${one.entry.levels} · ${
      caged ? "In the cage" : one.entry.kind === "special" ? "Frozen (lives beside the cage)" : "Frozen"
    }`;
    const health = caged ? Math.floor(card.view.health) : card.frozen.health;
    const max = one.maxHealth;
    let fed: HTMLElement;
    this.fedClock = null;
    if (caged) {
      const hungry = card.view.hunger !== "fed";
      fed = hungry
        ? fedChip(null, `${one.name} is hungry.`)
        : fedChip(card.view.hungryAt - this.store.now(), `${one.name} stays fed for`, "Hungry in");
      if (!hungry) this.fedClock = { node: fed.querySelector("strong")!, endsAt: card.view.hungryAt };
    } else {
      fed =
        card.frozen.fedFor > 0
          ? fedChip(card.frozen.fedFor, `Once thawed, ${one.name} stays fed for`, "Fed for", "once thawed")
          : fedChip(null, `${one.name} is hungry as soon as it thaws.`);
    }
    const words = document.createElement("div");
    words.className = "chamber-detail__words";
    words.append(level, statChips(one.entry.id, one.stats, health, max), fed);
    const hint = actHint();
    const act = this.actButton(card, view, "tile", hint);
    const acts = document.createElement("div");
    acts.className = "champion__acts chamber-detail__acts";
    acts.append(act);
    box.append(frame(one.entry, one.level, caged ? "caged" : "frozen", "chamber-detail__frame"), words);
    detail.popup.setContent(box, acts, hint, note(FROZEN_KEEPS));
    this.syncPending();
  }

  private async run(
    send: () => Promise<{ ok: true } | { ok: false; refusal: YardRefusal }>,
    done: string,
  ): Promise<void> {
    const result = await send();
    this.setStatus(result.ok ? { tone: "good", content: done } : { tone: "bad", content: refusalText(result.refusal) });
    if (result.ok) this.detail?.popup.close();
    this.show();
  }

  private setStatus(status: Status): void {
    this.status = { ...status, until: Date.now() + STATUS_SECONDS * 1000 };
    this.drawHead();
  }
}

/** What the tick compares: which tiles can be pressed. */
const shapeOf = (view: ChamberView): string => {
  if (view.kind !== "ready") return view.kind;
  return [
    view.damaged,
    view.cage,
    view.active ? `${view.active.entry.id}:${view.active.hunger}:${view.active.health >= view.active.maxHealth}` : "-",
    view.frozen.map((one) => one.entry.id).join(),
  ].join("|");
};

/**
 * A champion's picture in its frame, with its level and where it is. The
 * picture is cut to the creature ({@link championCrop}), as the raid alert's
 * is: the whole frame left a level-1 Korath a speck. Krallen keeps her frame.
 */
const frame = (entry: ChampionEntry, level: number, state: "caged" | "frozen", extra = ""): HTMLElement => {
  const box = document.createElement("span");
  box.className = `chamber-card__frame${extra ? ` ${extra}` : ""}`;
  const image = document.createElement("img");
  image.className = "chamber-card__picture";
  showPortrait(image, championPicture(entry, level));
  image.alt = "";
  image.width = 150;
  image.height = 150;
  image.decoding = "async";
  const crop = championCrop(entry.id, level);
  if (crop) {
    box.classList.add("chamber-card__frame--cut");
    box.style.setProperty("--crop-size", `${crop.size}%`);
    box.style.setProperty("--crop-x", `${crop.x}%`);
    box.style.setProperty("--crop-y", `${crop.y}%`);
  }
  if (state === "frozen") box.classList.add("chamber-card__frame--frozen");
  const badge = document.createElement("span");
  badge.className = "champion__stage-level chamber-card__level";
  badge.textContent = `L${level}`;
  badge.setAttribute("aria-hidden", "true");
  const where = document.createElement("span");
  where.className = "chamber-card__where";
  where.setAttribute("aria-hidden", "true");
  if (state === "frozen") where.append(frost());
  else where.textContent = "In cage";
  box.append(image, badge, where);
  if (entry.kind === "special") {
    // Krallen: the second champion, beside the cage, so her Thaw stays open while it is full.
    const second = document.createElement("span");
    second.className = "chamber-card__second";
    second.textContent = "2nd slot";
    second.title = "Your second champion: lives beside the cage";
    box.append(second);
  }
  return box;
};

/** The card's two numbers: health, then damage, or the buff for a champion that buffs (Fomor). */
const keyStats = (id: string, stats: ChampionStats): HTMLElement => {
  const list = document.createElement("ul");
  list.className = "champion__stats chamber-card__stats";
  list.setAttribute("aria-label", "Stats");
  list.append(
    chip("health", `Health ${formatAmount(stats.health)}`, gameIcon("health", { size: 16, label: "Health", tooltip: false }), short(stats.health)),
    stats.buff > 0
      ? chip("buff", `${buffWord(id)} ${stats.buff}%`, `${buffWord(id)} `, `${stats.buff}%`)
      : chip("damage", `Damage ${formatAmount(stats.damage)}`, gameIcon("damage", { size: 16, label: "Damage", tooltip: false }), short(stats.damage)),
  );
  return list;
};

/** 140,000 as 140K and 6,500 as 6.5K, so two numbers sit side by side on a narrow card; the details have them whole. */
const short = (value: number): string => {
  if (value >= 1_000_000) return `${Math.round(value / 100_000) / 10}M`;
  if (value >= 100_000) return `${Math.round(value / 1_000)}K`;
  if (value >= 1_000) return `${Math.round(value / 100) / 10}K`;
  return formatAmount(value);
};

/** A card's Freeze or Thaw: the building's small picture and the word; a locked Freeze adds its need. */
const compactAct = (
  act: "freeze" | "thaw",
  type: number,
  kind: YardStore["kind"],
  word: string,
  need: string | null,
  sentence: string,
  locked: boolean,
  onPress: () => void,
  missing = false,
): HTMLButtonElement => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `chamber-card__act chamber-card__act--${act}`;
  button.classList.toggle("chamber-card__act--locked", locked);
  button.title = sentence;
  if (locked) {
    button.setAttribute("aria-disabled", "true");
    button.dataset["uiSound"] = "error";
  }
  const art = document.createElement("img");
  art.className = "chamber-card__act-art";
  art.src = (missing ? silhouetteUrl(type, kind) : null) ?? buttonUrl(type, kind);
  art.alt = "";
  art.width = 30;
  art.height = 40;
  art.decoding = "async";
  art.draggable = false;
  const words = document.createElement("span");
  words.className = "chamber-card__act-words";
  const strong = document.createElement("strong");
  strong.className = "chamber-card__act-word";
  strong.textContent = word;
  words.append(strong);
  if (need) {
    const small = document.createElement("span");
    small.className = "chamber-card__act-need";
    small.textContent = need;
    small.setAttribute("aria-hidden", "true");
    words.append(small);
  }
  const spoken = document.createElement("span");
  spoken.className = "u-visually-hidden";
  spoken.textContent = `. ${sentence}`;
  button.append(art, words, spoken);
  button.addEventListener("click", onPress);
  return button;
};

/** ‹ or ›: one card along, for a mouse; a finger swipes. */
const arrow = (side: "prev" | "next", label: string, onPress: () => void): HTMLButtonElement => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `chamber__arrow chamber__arrow--${side}`;
  button.setAttribute("aria-label", label);
  button.textContent = side === "prev" ? "\u2039" : "\u203A";
  button.hidden = true;
  button.addEventListener("click", onPress);
  return button;
};

export { arrow as chamberArrow, compactAct as chamberActionButton, frame as chamberFrame, keyStats as chamberKeyStats };

/** Health, damage and speed as painted-icon chips; Buff (no icon yet) by its word, when it has one. */
const statChips = (id: string, stats: ChampionStats, health: number, maxHealth: number): HTMLElement => {
  const list = document.createElement("ul");
  list.className = "champion__stats chamber-card__stats";
  list.setAttribute("aria-label", "Stats");
  const hurt = health < maxHealth;
  const speed = String(Math.round(stats.speed * 10) / 10);
  list.append(
    chip(
      "health",
      hurt ? `Health ${formatAmount(health)} of ${formatAmount(maxHealth)}` : `Health ${formatAmount(maxHealth)}`,
      gameIcon("health", { size: 16, label: "Health", tooltip: false }),
      hurt ? `${formatAmount(health)}/${formatAmount(maxHealth)}` : formatAmount(maxHealth),
    ),
    chip(
      "damage",
      `Damage ${formatAmount(stats.damage)}`,
      gameIcon("damage", { size: 16, label: "Damage", tooltip: false }),
      formatAmount(stats.damage),
    ),
    chip("speed", `Speed ${speed}`, gameIcon("speed", { size: 16, label: "Speed", tooltip: false }), speed),
  );
  if (stats.buff > 0) list.append(chip("buff", `${buffWord(id)} ${stats.buff}%`, `${buffWord(id)} `, `${stats.buff}%`));
  return list;
};

const chip = (key: string, title: string, icon: HTMLElement | string, value: string): HTMLElement => {
  const item = document.createElement("li");
  item.className = "champion__stat";
  item.dataset["stat"] = key;
  item.title = title;
  const strong = document.createElement("strong");
  strong.textContent = value;
  item.append(icon, strong);
  return item;
};

/** How long it stays fed (the clock icon, a word or two and a time), or an amber "Hungry". */
const fedChip = (seconds: number | null, sentence: string, before = "", after = ""): HTMLElement => {
  const line = document.createElement("p");
  line.className = "chamber-card__fed";
  line.classList.toggle("chamber-card__fed--hungry", seconds === null);
  line.title = seconds === null ? sentence : `${sentence} ${formatCountdown(seconds)}.`;
  const spoken = document.createElement("span");
  spoken.className = "u-visually-hidden";
  spoken.textContent = seconds === null ? sentence : `${sentence} `;
  const strong = document.createElement("strong");
  strong.textContent = seconds === null ? "Hungry" : formatCountdown(seconds);
  if (seconds === null) strong.setAttribute("aria-hidden", "true");
  // One run of words beside the clock, so it wraps as a sentence, not as columns.
  const words = document.createElement("span");
  words.className = "chamber-card__fed-words";
  const shown = (text: string): HTMLElement => {
    const span = document.createElement("span");
    span.setAttribute("aria-hidden", "true");
    span.textContent = text;
    return span;
  };
  if (before && seconds !== null) words.append(shown(`${before} `));
  words.append(strong);
  if (after && seconds !== null) words.append(shown(` ${after}`));
  line.append(gameIcon("time", { size: 16, decorative: true }), spoken, words);
  return line;
};

/** No champion to show: the chamber's own picture and one line. */
const emptyBlock = (text: string, store: YardStore): HTMLElement => {
  const block = document.createElement("div");
  block.className = "chamber__empty";
  const art = document.createElement("img");
  art.className = "chamber__empty-art";
  art.src = buttonUrl(CHAMPION_CHAMBER_TYPE, store.kind);
  art.alt = "";
  art.width = 90;
  art.height = 120;
  art.decoding = "async";
  art.draggable = false;
  block.append(art, note(text));
  return block;
};

const note = (text: string): HTMLElement => {
  const element = document.createElement("p");
  element.className = "champion__note";
  element.textContent = text;
  return element;
};

