import type { GoalView } from "@/api/goals";
import { monsterPortrait } from "@/game/portraits";
import { tutTarget } from "@/game/guide/targets";
import { formatAmount } from "@/ui/format";
import { centreWindow, type CentreWindow } from "@/ui/centreWindow";
import { Panel } from "@/ui/Panel";
import { resourceAmount } from "@/ui/resourceIcon";
import { REWARD_KEYS, type ClaimFigure } from "./claimFigure";
import "./goals.css";
import { artUrl } from "../../artUrl";
import { el } from "@/ui/dom";
import { gameIcon } from "@/ui/gameIcon";
import { kitMeter } from "@/ui/kitMeter";
import { openDiscordLinkHere } from "@/ui/discord/DiscordLinkDialog";
import { whyWrap } from "@/ui/yard/whyBubble";

/**
 * The Goals panel (`docs/design/tutorial.md` §6.3, issue #227): what is
 * ready to claim first, each with a Claim button that says what will
 * actually arrive (rewards are capped at storage, Q2); then the next five
 * open goals, with progress where a goal counts something; then a folded
 * list of what is claimed. Goals whose prereq is not claimed yet never reach
 * the client.
 *
 * A view only: the plugin (`game/yard/plugins/goals.ts`) fetches the list,
 * works out each figure, claims and plays the balls.
 *
 * On the Inferno yard the same panel is Flash's Quests window
 * (`docs/design/inferno.md` WP 4.3, {@link INFERNO_QUEST_WORDS}): the ready
 * quests, then the open ones, thirteen rows in all (`QUESTSPOPUP.as:161-183`),
 * with the Compound for Housing and a Shiny chip on the five quests that pay
 * some.
 */

/** How many open goals show under "Up next". */
export const NEXT_COUNT = 5;

/** The guide's names for the panel and its Claim buttons (package b points at them). */
export const GOALS_PANEL_TARGET = "goals-panel";
export const GOALS_CLAIM_TARGET = "goals-claim";

export type GoalsPanelView =
  | { readonly kind: "loading" }
  | { readonly kind: "error"; readonly message: string }
  | {
      readonly kind: "list";
      readonly goals: readonly GoalView[];
      /** What each ready goal's claim would pay now. */
      readonly figures: ReadonlyMap<string, ClaimFigure>;
      /** The goal being claimed, whose button waits. */
      readonly claiming: string | null;
      /** A refusal to show, under its goal. */
      readonly refusal: { readonly id: string; readonly message: string } | null;
    };

/** The panel's words, and how many rows it lists. */
export interface GoalsPanelWords {
  readonly title: string;
  readonly loading: string;
  readonly allDone: string;
  /** Where monster rewards go: "Housing", "your Compound". */
  readonly housing: string;
  /**
   * Ready and open rows together at most (Flash's Quests window: 13), or
   * undefined for every ready goal and {@link NEXT_COUNT} open ones.
   */
  readonly rows?: number;
}

/** The surface's Goals. */
export const GOAL_WORDS: GoalsPanelWords = {
  title: "Goals",
  loading: "Loading your goals…",
  allDone: "Every goal is done. Nice work!",
  housing: "Housing",
};

/** The Inferno's Quests window, in Flash's words (`msg_questi_housing`, `QUESTSPOPUP.as`). */
export const INFERNO_QUEST_WORDS: GoalsPanelWords = {
  title: "Quests",
  loading: "Loading your quests…",
  allDone: "Every quest is done. Nice work!",
  housing: "your Compound",
  rows: 13,
};

export interface GoalsPanelOptions {
  onClaim(goal: GoalView, button: HTMLButtonElement): void;
  onRetry(): void;
  onClose(): void;
  /** The surface's {@link GOAL_WORDS} when absent. */
  words?: GoalsPanelWords;
}

/**
 * "10 Octo-oozes" (Flash's names take an s). A name already ending in s or x
 * stays as it is: "20 Valgos", "5 Sabnox", not "Valgoss" or "Sabnoxs".
 */
export const monstersText = (count: number, name: string): string =>
  `${formatAmount(count)} ${count === 1 || /[sx]$/i.test(name) ? name : `${name}s`}`;

/** A siege weapon reward as Flash's reward popup listed it: "1 Marilyn Monstroe" (`QUESTS.as:1846-1847`). */
export const siegeText = (count: number, name: string): string => `${formatAmount(count)} ${name}`;

/**
 * Why a Chaos weapon reward cannot be claimed, in the greyed Claim's tap
 * bubble (window roll-out batch 3, owner 18 Dec 2026: "too wordy. Just
 * disable"; Flash's `msg_quest_noroomsiegeweapon` said it in two sentences).
 */
export const SIEGE_ROOM_NOTE = "No room: build a Chaos Factory, or use its weapon first";

/** Why a monster reward cannot be claimed, in the greyed Claim's tap bubble: "No room in Housing". */
export const housingRoomNote = (housing: string): string => `No room in ${housing}`;

/** The one hint under a Claim the storage cap cuts: the player can spend first. */
export const STORAGE_FULL_HINT = "Storage full";

/** The monster reward: its small portrait and "10 Octo-oozes". */
const monsterChip = (goal: GoalView): HTMLElement | null => {
  if (!goal.monsters) return null;
  const chip = el("span", "goals-monsters");
  const portrait = monsterPortrait(goal.monsters.id, "icon");
  const image = el("img", "goals-monsters__image");
  image.src = portrait.src;
  image.alt = "";
  if (portrait.fallback) {
    const fallback = portrait.fallback;
    image.addEventListener("error", () => (image.src = fallback), { once: true });
  }
  chip.append(image, el("span", "goals-monsters__text", monstersText(goal.monsters.count, goal.monsters.name)));
  return chip;
};

/** The siege weapon reward (SW4-SW12): its siege button picture and "1 Marilyn Monstroe". */
const siegeChip = (goal: GoalView): HTMLElement | null => {
  if (!goal.siege) return null;
  const chip = el("span", "goals-monsters goals-siege");
  const image = el("img", "goals-monsters__image");
  image.src = artUrl(`/assets/siegebuttons/${goal.siege.id}.png`);
  image.alt = "";
  chip.append(image, el("span", "goals-monsters__text", siegeText(goal.siege.count, goal.siege.name)));
  return chip;
};

/** The reward as listed: "icon 2,000 icon 2,000", the Shiny, the monsters, the siege weapon. */
const rewardRow = (goal: GoalView): HTMLElement => {
  const row = el("div", "goals-reward");
  for (const key of REWARD_KEYS) {
    if (goal.reward[key] > 0) row.append(resourceAmount(key, goal.reward[key]));
  }
  if (goal.shiny) row.append(resourceAmount("shiny", goal.shiny));
  const monsters = monsterChip(goal);
  if (monsters) row.append(monsters);
  const siege = siegeChip(goal);
  if (siege) row.append(siege);
  return row;
};

/**
 * The Claim button: "Claim" and what will land per resource, "+1,000" in
 * green as a gain (`amountChange.ts`); a resource the cap cuts is marked and
 * the button ends "(storage full)".
 */
export const claimButton = (goal: GoalView, figure: ClaimFigure | undefined): HTMLButtonElement => {
  const button = tutTarget(el("button", "btn btn--primary goals-claim"), GOALS_CLAIM_TARGET);
  button.type = "button";
  button.dataset["goal"] = goal.id;
  button.append(el("span", "goals-claim__label", "Claim"));
  const amounts = el("span", "goals-claim__amounts");
  for (const key of REWARD_KEYS) {
    const reward = goal.reward[key];
    if (reward <= 0) continue;
    const credited = figure?.credited[key] ?? reward;
    // A capped chip's own title says more than "800 gained".
    const chip = resourceAmount(key, credited, {
      className: "goals-claim__amount",
      change: "gain",
      tooltip: credited >= reward,
    });
    if (credited < reward) {
      chip.classList.add("goals-claim__amount--capped");
      chip.title = `${formatAmount(reward)} reward, ${formatAmount(credited)} fits in storage`;
    }
    amounts.append(chip);
  }
  // Shiny has no cap: it always arrives whole.
  if (goal.shiny) {
    amounts.append(resourceAmount("shiny", goal.shiny, { className: "goals-claim__amount", change: "gain" }));
  }
  if (goal.monsters) {
    amounts.append(el("span", "goals-claim__amount", `+${monstersText(goal.monsters.count, goal.monsters.name)}`));
  }
  if (goal.siege) {
    amounts.append(el("span", "goals-claim__amount", `+${siegeText(goal.siege.count, goal.siege.name)}`));
  }
  if (amounts.childElementCount > 0) button.append(amounts);
  return button;
};

export class GoalsPanel {
  readonly element: HTMLElement;
  private readonly panel: Panel;
  private readonly options: GoalsPanelOptions;
  private readonly words: GoalsPanelWords;
  private claimedOpen = false;
  private first: string | null = null;

  /** Its place in the middle of the screen, one window at a time (`ui/centreWindow.ts`). */
  private readonly centre: CentreWindow;

  constructor(options: GoalsPanelOptions) {
    this.options = options;
    this.words = options.words ?? GOAL_WORDS;
    this.panel = new Panel({
      title: this.words.title,
      // `kit`: the junkyard kit (kit.css); `win-goals`: this window's own
      // name, for a background of its own later (owner, 18 Dec 2026).
      className: "goals-panel kit win-goals",
      closeOnEscape: true,
      onClose: () => {
        this.centre.closed();
        options.onClose();
      },
    });
    this.element = tutTarget(this.panel.element, GOALS_PANEL_TARGET);
    this.centre = centreWindow(this.element, () => this.close());
    this.render({ kind: "loading" });
  }

  /** The title row, where a tips "?" can go. */
  get header(): HTMLElement {
    return this.panel.titlebar;
  }

  mount(container: HTMLElement): this {
    this.panel.mount(container);
    this.centre.opened();
    return this;
  }

  close(): void {
    this.panel.close();
  }

  /** Keeps goal `id` on top of those ready: the one the player was sent here for. */
  putFirst(id: string): void {
    this.first = id;
  }

  render(view: GoalsPanelView): void {
    if (view.kind === "loading") {
      this.panel.setContent(el("p", "goals-status", this.words.loading));
      return;
    }
    if (view.kind === "error") {
      const retry = el("button", "btn goals-status__retry", "Try again");
      retry.type = "button";
      retry.addEventListener("click", () => this.options.onRetry());
      const box = el("div", "goals-status");
      box.append(el("p", "goals-status__text", view.message), retry);
      this.panel.setContent(box);
      return;
    }

    const { rows } = this.words;
    const ready = view.goals
      .filter((goal) => goal.status === "ready")
      .sort((a, b) => Number(b.id === this.first) - Number(a.id === this.first))
      .slice(0, rows);
    const nextCount = rows === undefined ? NEXT_COUNT : rows - ready.length;
    const open = view.goals.filter((goal) => goal.status === "open");
    // A goal done with a button here (Fan-Tastic) is always in sight, after the others: in order it would wait for 60 goals.
    const next = [...open.filter((goal) => !goal.connect).slice(0, nextCount), ...open.filter((goal) => goal.connect)];
    const claimed = view.goals.filter((goal) => goal.status === "claimed");
    const sections: HTMLElement[] = [];

    if (ready.length > 0) {
      sections.push(this.section("Ready to claim", ready.map((goal) => this.readyRow(goal, view))));
    }
    if (next.length > 0) {
      sections.push(this.section("Up next", next.map((goal) => this.openRow(goal))));
    }
    if (ready.length === 0 && next.length === 0) {
      sections.push(el("p", "goals-status", this.words.allDone));
    }
    if (claimed.length > 0) sections.push(this.claimedList(claimed));
    this.panel.setContent(...sections);
  }

  private section(title: string, rows: HTMLElement[]): HTMLElement {
    const section = el("section", "goals-section");
    const list = el("ul", "goals-list");
    list.append(...rows);
    section.append(el("h3", "goals-section__title kit-sign", title), list);
    return section;
  }

  private head(goal: GoalView, row: HTMLElement): void {
    row.append(el("h4", "goals-row__name", goal.name));
    if (goal.description && goal.description !== goal.name) {
      row.append(el("p", "goals-row__description", goal.description));
    }
  }

  private readyRow(goal: GoalView, view: Extract<GoalsPanelView, { kind: "list" }>): HTMLElement {
    const row = el("li", "goals-row goals-row--ready");
    row.dataset["goal"] = goal.id;
    this.head(goal, row);
    const figure = view.figures.get(goal.id);
    const button = claimButton(goal, figure);
    const noRoom = (goal.monsters !== undefined || goal.siege !== undefined) && goal.room === false;
    button.disabled = view.claiming !== null || noRoom;
    if (view.claiming === goal.id) {
      button.classList.add("goals-claim--busy");
      button.setAttribute("aria-busy", "true");
    }
    // No room: the Claim is greyed, and a tap on it says why (whyBubble.ts).
    if (noRoom && goal.monsters) button.dataset["why"] = housingRoomNote(this.words.housing);
    else if (noRoom && goal.siege) button.dataset["why"] = SIEGE_ROOM_NOTE;
    button.addEventListener("click", () => this.options.onClaim(goal, button));
    row.append(whyWrap(button, "goals-claim__wrap"));
    if (figure?.capped && !noRoom) {
      const hint = el("p", "goals-row__hint");
      hint.append(gameIcon("storagefull", { size: 24, decorative: true, className: "goals-row__hint-icon" }), STORAGE_FULL_HINT);
      row.append(hint);
    }
    if (view.refusal?.id === goal.id) {
      const note = el("p", "goals-row__note goals-row__note--refused", view.refusal.message);
      note.setAttribute("role", "alert");
      row.append(note);
    }
    return row;
  }

  private openRow(goal: GoalView): HTMLElement {
    const row = el("li", "goals-row");
    row.dataset["goal"] = goal.id;
    this.head(goal, row);
    // Progress is a bar with its numbers on it, the reward beside it (owner,
    // 18 Dec 2026: "progress bars instead of sentences with numbers").
    const foot = el("div", "goals-row__foot");
    if (goal.progress) {
      const { have, need } = goal.progress;
      foot.append(kitMeter(have, need, { label: `${goal.name} progress`, className: "goals-row__progress" }));
    }
    foot.append(rewardRow(goal));
    if (goal.connect) {
      const connect = el("button", "btn btn--primary goals-row__connect", "Join Our Discord");
      connect.type = "button";
      connect.addEventListener("click", () => void openDiscordLinkHere());
      foot.append(connect);
    }
    row.append(foot);
    return row;
  }

  private claimedList(claimed: readonly GoalView[]): HTMLElement {
    const details = el("details", "goals-claimed kit-plate");
    details.open = this.claimedOpen;
    details.addEventListener("toggle", () => (this.claimedOpen = details.open));
    details.append(el("summary", "goals-claimed__summary", `Claimed ${formatAmount(claimed.length)}`));
    const list = el("ul", "goals-claimed__list");
    for (const goal of claimed) {
      const item = el("li", "goals-claimed__item", goal.name);
      if (goal.baseline) item.title = "Done before Goals arrived";
      list.append(item);
    }
    details.append(list);
    return details;
  }
}
