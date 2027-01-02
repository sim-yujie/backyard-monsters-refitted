import type { AutoAttackPlanResponse, RepeatAllowance } from "@/api/autoAttack";
import { CellType, isFogCell, isWaterCell, type MapCell } from "@/api/types";
import type { CampVerdict } from "@/game/autoAttack/campVerdict";
import { repeatPlanMemory, type RepeatPlanMemory } from "@/game/autoAttack/repeatPlanMemory";
import type { OffsetCell } from "@/game/HexGrid";
import {
  movesLineText,
  nextRepeatBackText,
  nextRepeatButtonText,
  noPlanHint,
  planSourceText,
  repeatRefusal,
  repeatsLeftLabel,
  repeatsCountText,
  waitText,
} from "@/ui/attack/autoAttackText";
import { missingList, roomList } from "@/ui/attack/AutoAttackFlow";
import { el, icon } from "@/ui/maproom1/icons";
import type { CellPanelAction } from "./CellPanel";
import "@/ui/styles/autoattack.css";

/**
 * The map cell panel's Repeat attack (issue #221): on a Map Room 2 wild camp,
 * a button under Attack that repeats the player's last attack played by hand
 * on a camp of the same tribe and level, and a line under its button saying
 * which attack it repeats, or why it cannot run and exactly what is missing.
 *
 * The map answers it itself (`campVerdict.ts`, by the server's own rule) from
 * what it holds, as the window opens and whenever any of that changes
 * ({@link AutoAttackControl.recheck}), and no request is sent. Only when the map
 * cannot say (monsters would have to move in from other yards, or a yard of the
 * player's is not loaded) does it ask the server (`POST
 * /worldmapv2/autoattackplan`), once for each thing that could change the
 * answer; the next paragraphs are about that. The button hands
 * the answer to the map ({@link AutoAttackControlOptions.onRepeat}), which
 * starts the attack at once (the base window shows the army) or opens the
 * sheet for "Move and attack"; nothing runs from the control itself. A camp the player has no plan for shows nothing but
 * a hint on how to get one, or, when the server says the camp is not fresh,
 * a warning that attacking it would not save a plan, with a "Damaged" chip
 * when the camp's damage reads 0% (patch 8.3).
 *
 * The button shows at once (patch 10.1, owner's fix C): the session's last
 * answer for the camp, or for another camp of its tribe and level that could
 * run (`repeatPlanMemory.ts`), is shown while the server is asked again, and
 * a damage change keeps the answer shown while it is asked again, so the
 * button neither flickers nor moves. A failed ask is tried once more. A tap
 * before the fresh answer is in waits for it: the same plan, still able to
 * run, runs; anything else opens the sheet. Only events ask (the window
 * opening, the camp's damage changing); nothing polls.
 *
 * The cap (owner, beta 12): 100 Repeat attacks in any rolling 23 hours, kept
 * by the server, which sends what is left with every answer. {@link meter}
 * shows it above the button ("Repeats left", "73 / 100", a smooth bar, green
 * then yellow then orange as it drains, and "Next one back in 2h 10m"); at 0 the button greys and says when the next is
 * back. The countdown runs on {@link tick}; when the next one is due the
 * server is asked again (once per due time), so nothing polls.
 */

/** The chip's words, and its tooltip: the damage is real but rounds to 0%. */
export const SCRATCH_CHIP_TEXT = "Damaged";
export const SCRATCH_CHIP_TITLE = "Damaged below 1%";

export interface AutoAttackControlOptions {
  /** `getAutoAttackPlan`. */
  readonly plan: (baseid: string) => Promise<AutoAttackPlanResponse>;
  /**
   * Starts Repeat attack on the camp (`AutoAttackFlow`), with the server's
   * fresh answer: straight away when it can run, else its sheet. `confirm`:
   * open the sheet even for an answer that could run (the plan changed under
   * a tap made before it came). A null answer: the server could not be
   * asked; the flow asks itself.
   */
  readonly onRepeat: (
    cell: OffsetCell,
    baseid: string,
    answer: AutoAttackPlanResponse | null,
    options?: { readonly confirm?: boolean },
  ) => void;
  /**
   * The map's own answer for a camp. Absent: the server is asked about every
   * camp. The same object means nothing changed.
   */
  readonly local?: (cell: OffsetCell, payload: MapCell | undefined) => CampVerdict | null;
  /** Local unix seconds; `Date.now` by default. An event with a clock of its own passes that. */
  readonly now?: () => number;
  /** The session's memory of answers; the shared one by default. */
  readonly memory?: RepeatPlanMemory;
}

/**
 * Where the answer for the shown camp stands. `settled` false: the answer
 * shown is remembered, or from before the camp's damage changed, and the
 * server is being asked again (or could not be).
 */
export type AutoAttackPlanState =
  | { readonly status: "none" }
  | { readonly status: "loading" }
  | { readonly status: "failed" }
  | { readonly status: "answered"; readonly answer: AutoAttackPlanResponse; readonly settled: boolean };

/**
 * What a tap ran on, against the fresh answer: the same plan (played on the
 * same camp at the same time) at the same fee, and still able to run from the
 * window as it is (nothing refusing it, nothing to move).
 */
export const sameRunnablePlan = (shown: AutoAttackPlanResponse, fresh: AutoAttackPlanResponse): boolean =>
  !!shown.plan &&
  !!fresh.plan &&
  fresh.plan.recordedOn.baseid === shown.plan.recordedOn.baseid &&
  fresh.plan.recordedAt === shown.plan.recordedAt &&
  (fresh.fee ?? 0) === (shown.fee ?? 0) &&
  runsFromWindow(fresh);

/**
 * An answer the window's button runs at once: a plan, nothing refusing it
 * (`repeatRefusal`, so every refusal kind it knows), nothing to move first.
 */
export const runsFromWindow = (answer: AutoAttackPlanResponse): boolean =>
  !!answer.plan && repeatRefusal(answer) === null && (answer.moves?.length ?? 0) === 0;

const sameAnswer = (one: AutoAttackPlanResponse, other: AutoAttackPlanResponse): boolean =>
  JSON.stringify(one) === JSON.stringify(other);

/** The button's own words. */
const REPEAT_WORDS = "Repeat attack";
/**
 * The bar's colour by share left (owner, 16 Dec: "green to yellow to orange"):
 * over half green, over a fifth yellow, a fifth or less orange; 0 a hatched red
 * track. Of 100: 51+ green, 21-50 yellow, 1-20 orange.
 */
const HIGH_SHARE = 0.5;
const LOW_SHARE = 0.2;

/** The meter's colour band for an allowance. */
export const repeatsBand = (repeats: Pick<RepeatAllowance, "left" | "cap">): "high" | "mid" | "low" | "empty" => {
  if (repeats.left <= 0 || repeats.cap <= 0) return "empty";
  const share = repeats.left / repeats.cap;
  return share > HIGH_SHARE ? "high" : share > LOW_SHARE ? "mid" : "low";
};

/** A Map Room 2 wild camp's base id and tribe, or null for anything else. */
const campOf = (payload: MapCell | undefined): { baseid: string; tribe: string; level: number } | null => {
  if (!payload || isWaterCell(payload) || payload.b !== CellType.WILD_MONSTER) return null;
  return { baseid: payload.bid, tribe: payload.n, level: payload.l };
};

export class AutoAttackControl implements CellPanelAction {
  readonly button: HTMLButtonElement;
  readonly detail: HTMLElement;
  /** "Damaged" for a camp scratched below 1%, where the panel's damage chip goes. */
  readonly damageChip: HTMLElement;
  /**
   * "Repeats left 73 / 100", a smooth bar, "Next one back in 2h 10m": shown
   * with a plan. Not part of {@link detail}: the window places it, right above
   * the button (`BaseWindow`).
   */
  readonly meter: HTMLElement;

  private readonly options: AutoAttackControlOptions;
  private readonly buttonWords: HTMLElement;
  private readonly meterLabel: HTMLElement;
  private readonly meterCount: HTMLElement;
  private readonly meterBar: HTMLElement;
  private readonly meterFill: HTMLElement;
  private readonly meterNext: HTMLElement;
  /** The allowance shown, for the countdown. */
  private repeats: RepeatAllowance | null = null;
  /** The due time already asked about, so a due countdown asks once. */
  private askedForBack: number | null = null;
  private readonly line: HTMLElement;
  private readonly missing: HTMLElement;
  private cell: OffsetCell | null = null;
  private camp: { baseid: string; tribe: string; level: number } | null = null;
  private key: string | null = null;
  private payload: MapCell | undefined;
  /** The map's last word on the shown camp. */
  private verdict: CampVerdict | null = null;
  /** What the server was last asked about ({@link CampVerdict} `key`). */
  private askedKey: string | null = null;
  private state: AutoAttackPlanState = { status: "none" };
  /** Bumped per request, so a slow answer for an old cell is dropped. */
  private request = 0;
  /** The answer on its way for the shown camp (null: it could not be had), for a tap made before it. */
  private pending: Promise<AutoAttackPlanResponse | null> | null = null;
  /** A tap is waiting for the fresh answer: further taps do nothing. */
  private waiting = false;

  constructor(options: AutoAttackControlOptions) {
    this.options = options;

    this.button = document.createElement("button");
    this.button.type = "button";
    this.button.className = "btn btn--outline mr2-cell__secondary auto-attack-action__button";
    this.buttonWords = el("span", "", REPEAT_WORDS);
    this.button.append(icon("attack", 18, "map-icon"), this.buttonWords);
    this.button.addEventListener("click", () => this.repeat());

    this.meter = el("div", "auto-attack-meter");
    const meterHead = el("div", "auto-attack-meter__head");
    this.meterCount = el("span", "auto-attack-meter__count");
    this.meterLabel = el("span", "auto-attack-meter__label");
    meterHead.append(this.meterLabel, this.meterCount);
    this.meterBar = el("div", "auto-attack-meter__bar");
    this.meterBar.setAttribute("role", "meter");
    this.meterBar.setAttribute("aria-valuemin", "0");
    this.meterFill = el("span", "auto-attack-meter__fill");
    this.meterBar.append(this.meterFill);
    this.meterNext = el("p", "auto-attack-meter__next");
    this.meter.append(meterHead, this.meterBar, this.meterNext);
    this.meter.hidden = true;

    this.line = el("span", "auto-attack-action__line");
    this.missing = document.createElement("div");
    this.missing.className = "auto-attack-action__missing";
    this.detail = document.createElement("div");
    this.detail.className = "auto-attack-action";
    this.detail.append(this.line, this.missing);

    this.damageChip = el("span", "mr2-chip mr2-chip--danger auto-attack-scratch");
    this.damageChip.title = SCRATCH_CHIP_TITLE;
    this.damageChip.append(icon("alert", 16, "map-icon"), el("span", "", SCRATCH_CHIP_TEXT));
    this.damageChip.hidden = true;

    this.render();
  }

  setCell(cell: OffsetCell, payload: MapCell | undefined): void {
    const camp = campOf(payload);
    const key =
      camp && payload && !isWaterCell(payload) && !isFogCell(payload)
        ? `${camp.baseid}:${payload.dm}:${payload.d}`
        : null;
    const sameCell = this.cell?.col === cell.col && this.cell?.row === cell.row;
    this.cell = cell;
    this.payload = payload;
    if (sameCell && key === this.key) {
      this.recheck();
      return;
    }
    const sameCamp = sameCell && !!camp && camp.baseid === this.camp?.baseid;
    this.key = key;
    this.camp = camp;
    this.verdict = null;
    this.askedKey = null;
    if (camp) {
      // The same camp, its damage changed: what is shown stays while the server is asked again.
      if (sameCamp && this.state.status === "answered") this.state = { ...this.state, settled: false };
      else {
        const damage = payload && !isWaterCell(payload) && !isFogCell(payload) && "dm" in payload ? payload.dm : 0;
        const recalled = this.memory.recall(camp, damage);
        this.state = recalled ? { status: "answered", answer: recalled.answer, settled: false } : { status: "loading" };
      }
      if (this.options.local) this.recheck();
      else void this.fetch();
    } else {
      this.request += 1;
      this.pending = null;
      this.state = { status: "none" };
    }
    this.render();
  }

  /** The shown camp's answer may have moved: after an auto-attack, say. */
  refresh(): void {
    if (!this.camp) return;
    if (this.options.local) this.recheck();
    else void this.fetch();
  }

  /**
   * Takes the map's own answer for the shown camp, if it has another one now.
   * Called once a second and when something it is worked out from changes;
   * asks the server only where the map cannot say, and only once for the same
   * facts.
   */
  recheck(): void {
    const { cell, camp } = this;
    const verdict = (cell && camp && this.options.local?.(cell, this.payload)) || null;
    if (!verdict || verdict === this.verdict) return;
    const before = this.verdict;
    this.verdict = verdict;
    if (verdict.kind === "answer") {
      // An answer still on its way from the server is for facts that are gone.
      this.request += 1;
      this.pending = null;
      this.askedKey = null;
      this.state = { status: "answered", answer: verdict.answer, settled: verdict.settled };
      if (before?.kind !== "answer" || !sameAnswer(before.answer, verdict.answer)) this.render();
    } else if (verdict.kind === "ask" && verdict.key !== this.askedKey) {
      this.askedKey = verdict.key;
      if (this.state.status === "answered") this.state = { ...this.state, settled: false };
      void this.fetch();
    }
  }

  /** The countdown; once the next Repeat is due, the server is asked again (once). */
  tick(wallSeconds: number): void {
    const nowSeconds = this.options.now?.() ?? wallSeconds;
    this.recheck();
    const repeats = this.repeats;
    if (!repeats || this.meter.hidden) return;
    this.showCountdown(repeats, nowSeconds);
    const due = repeats.nextBackAt;
    if (due !== null && nowSeconds >= due && this.askedForBack !== due) {
      this.askedForBack = due;
      // The map counts its own answers' Repeats down itself (`recheck`).
      if (this.verdict?.kind !== "answer") void this.fetch();
    }
  }

  /** What is shown, for the tests. */
  get view(): AutoAttackPlanState {
    return this.state;
  }

  destroy(): void {
    this.request += 1;
    this.button.remove();
    this.detail.remove();
    this.meter.remove();
    this.damageChip.remove();
  }

  private get memory(): RepeatPlanMemory {
    return this.options.memory ?? repeatPlanMemory;
  }

  /** Asks the server for the shown camp, keeping what is shown until it answers. */
  private async fetch(): Promise<void> {
    const camp = this.camp;
    if (!camp) return;
    const request = ++this.request;
    if (this.state.status !== "answered") {
      this.state = { status: "loading" };
      this.render();
    }
    const pending = this.ask(camp);
    this.pending = pending;
    const answer = await pending;
    if (request !== this.request) return;
    if (answer) this.state = { status: "answered", answer, settled: true };
    // Nothing new to show: a remembered answer stays, refused to a tap (`repeat`) until one comes.
    else if (this.state.status !== "answered") this.state = { status: "failed" };
    this.render();
  }

  /** The server's answer for a camp, tried twice; remembered for the session. Null when both failed. */
  private async ask(camp: { baseid: string; tribe: string; level: number }): Promise<AutoAttackPlanResponse | null> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const answer = await this.options.plan(camp.baseid);
        this.memory.remember(camp, answer, runsFromWindow(answer));
        return answer;
      } catch {
        // Once more, at once (no timer): a dropped request should not hide the button for good.
      }
    }
    return null;
  }

  private render(): void {
    const state = this.state;
    const camp = this.camp;
    this.missing.replaceChildren();
    this.missing.hidden = true;
    this.detail.classList.remove("auto-attack-action--refused", "auto-attack-action--warn");
    this.line.classList.remove("auto-attack-action__line--warn");
    this.detail.querySelector(".auto-attack-action__history")?.remove();
    this.damageChip.hidden = true;
    this.showMeter(state.status === "answered" && state.answer.plan ? (state.answer.repeats ?? null) : null);

    if (!camp || state.status === "none" || state.status === "failed") {
      this.button.hidden = true;
      this.detail.hidden = true;
      return;
    }

    if (state.status === "loading") {
      this.button.hidden = true;
      this.detail.hidden = true;
      return;
    }

    const { answer } = state;
    // A camp the server says is not fresh, though its damage rounds to 0%:
    // the panel shows no damage chip of its own, so this one says it.
    this.damageChip.hidden = !(answer.fresh === false && answer.damage <= 0);
    if (!answer.plan) {
      this.button.hidden = true;
      this.detail.hidden = false;
      const hint = noPlanHint(camp.tribe, camp.level, answer.fresh);
      if (hint.warn) {
        // The sign hangs beside the words, as on Attack over (neon, 23 Nov 2026).
        this.detail.classList.add("auto-attack-action--warn");
        this.line.classList.add("auto-attack-action__line--warn");
        this.line.replaceChildren(icon("alert", 14, "map-icon auto-attack-action__warn-icon"), el("span", "", hint.text));
      } else this.line.textContent = hint.text;
      return;
    }

    const refusal = repeatRefusal(answer);
    const source = planSourceText(answer.plan, camp.baseid, this.now());
    this.button.hidden = false;
    this.detail.hidden = false;
    this.button.disabled = refusal !== null;
    this.button.title = refusal ?? source;
    this.button.setAttribute("aria-label", `Repeat attack. ${refusal ?? source}`);
    this.button.classList.toggle("auto-attack-action__button--capped", this.capped);
    if (this.repeats && this.capped) this.showCountdown(this.repeats, this.now());
    // Smart Repeat attack: monsters move into the yards in range first.
    const moves = answer.moves?.length ?? 0;
    this.line.textContent = refusal
      ? repeatRefusal(answer, "panel")
      : moves > 0
        ? `${source}. ${movesLineText(moves)}.`
        : `${source}.`;
    if (refusal) {
      this.detail.classList.add("auto-attack-action--refused");
      // Smart Repeat attack (astra): show the same portraits and housing facts as the sheet.
      if (answer.missing.length > 0) this.missing.append(missingList(answer.missing));
      else this.missing.append(...roomList(answer));
      this.missing.hidden = this.missing.children.length === 0;
      // Smart Repeat attack (astra): explain the saved attack before its refusal.
      this.detail.prepend(el("p", "auto-attack-action__history", source));
    }
  }

  /** None left (the cap): the button greys and counts down to the next one, and the meter says why. */
  get capped(): boolean {
    return !this.meter.hidden && !!this.repeats && this.repeats.left <= 0;
  }

  /** The meter for an allowance, or hidden without one (no plan, or an older server). */
  private showMeter(repeats: RepeatAllowance | null): void {
    this.repeats = repeats;
    this.meter.hidden = repeats === null;
    this.button.classList.remove("auto-attack-action__button--capped");
    this.buttonWords.textContent = REPEAT_WORDS;
    if (!repeats) return;
    const share = repeats.cap > 0 ? Math.max(0, Math.min(1, repeats.left / repeats.cap)) : 0;
    const label = repeatsLeftLabel(repeats);
    this.meterLabel.textContent = label;
    this.meterBar.setAttribute("aria-label", label);
    this.meterCount.textContent = repeatsCountText(repeats);
    this.meterFill.style.width = `${Math.round(share * 1_000) / 10}%`;
    this.meterBar.setAttribute("aria-valuemax", String(repeats.cap));
    this.meterBar.setAttribute("aria-valuenow", String(repeats.left));
    this.meterBar.setAttribute("aria-valuetext", `${repeats.left} of ${repeats.cap} ${repeats.daily ? "attacks" : "Repeat attacks"} left`);
    const band = repeatsBand(repeats);
    for (const name of ["high", "mid", "low", "empty"] as const) {
      this.meter.classList.toggle(`auto-attack-meter--${name}`, band === name);
    }
    this.showCountdown(repeats, this.now());
  }

  /** The time-dependent words: the meter's small line, and the greyed button's. */
  private showCountdown(repeats: RepeatAllowance, nowSeconds: number): void {
    const next = nextRepeatBackText(repeats, nowSeconds);
    this.meterNext.hidden = next === null;
    this.meterNext.textContent = next ?? "";
    const capped = this.button.classList.contains("auto-attack-action__button--capped");
    const words = capped ? nextRepeatButtonText(repeats, nowSeconds) : REPEAT_WORDS;
    if (this.buttonWords.textContent !== words) this.buttonWords.textContent = words;
    // The base window's phone plate has short words of its own ("Repeat"): the wait alone there.
    const short = this.button.querySelector(".yard-card__label--short");
    const shortWords = capped && repeats.nextBackAt !== null ? waitText(repeats.nextBackAt - nowSeconds) : "Repeat";
    if (short && short.textContent !== shortWords) short.textContent = shortWords;
  }

  private repeat(): void {
    const { cell, camp, state } = this;
    if (!cell || !camp || state.status !== "answered" || this.button.disabled || this.waiting) return;
    if (state.settled) {
      this.options.onRepeat(cell, camp.baseid, state.answer);
      return;
    }
    // Tapped before the fresh answer: it decides. The window may close meanwhile; the tap still counts.
    const shown = state.answer;
    const pending = this.pending ?? this.ask(camp);
    this.waiting = true;
    void pending.then((fresh) => {
      this.waiting = false;
      if (!fresh) this.options.onRepeat(cell, camp.baseid, null);
      else if (sameRunnablePlan(shown, fresh)) this.options.onRepeat(cell, camp.baseid, fresh);
      else this.options.onRepeat(cell, camp.baseid, fresh, { confirm: true });
    });
  }

  private now(): number {
    return (this.options.now ?? (() => Date.now() / 1000))();
  }
}
