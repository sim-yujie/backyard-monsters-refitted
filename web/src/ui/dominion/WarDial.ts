import { artUrl } from "@/artUrl";
import { el } from "@/ui/dom";
import { formatCountdown } from "@/ui/format";
import { prefersReducedMotion } from "@/ui/reducedMotion";
import { showWhy } from "@/ui/yard/whyBubble";
import { DAILY_ATTACKS } from "./dailyAttacks";
import "./warDial.css";

/**
 * The war dial (owner, 2 Jan 2027: "I dont want a text counter. Its a game,
 * not an app"): the day's attacks left, as a painted steel and wood gauge. Its
 * needle, a catapult arm, swings from green (all of them) over to red (none)
 * and the brass plate has the number. The yard wears it in Collect's place,
 * the map on the day's panel. A tap says when the attacks come back.
 *
 * The pictures (`public/ui/dominion/war-dial-*.webp`) are the face, the needle
 * and the plate, which a small dial wears larger so its number stays readable.
 */

export interface WarDialView {
  readonly preparing?: boolean;
  readonly now: number;
  readonly startsAt: number;
  readonly day: number;
  readonly endsAt: number;
  readonly attacksLeft: number;
}

const DAY = 86_400;
/** How far the needle leans at either end. At 90 its cup would leave the painted band. */
const SWING = 86;
const part = (name: string): string => `url("${artUrl(`/ui/dominion/war-dial-${name}.webp`)}")`;

/** The needle's lean in degrees: left on green with every attack left, right on red with none. */
export const needleAngle = (left: number, limit = DAILY_ATTACKS): number => {
  const share = Math.min(1, Math.max(0, left / limit));
  return Math.round((1 - 2 * share) * SWING * 10) / 10 || 0;
};

/** Words that stay on one line of the bubble, so it never says "23h" over "53m". */
const together = (words: string): string => words.replaceAll(" ", "\u00a0");

/** What a tap says: what the number is, and when the attacks come back. */
export const dialWords = (view: WarDialView, now: number): string => {
  if (view.preparing) return `You get ${DAILY_ATTACKS} attacks a day once the event begins.`;
  const tomorrow = view.startsAt + view.day * DAY;
  const last = tomorrow >= view.endsAt;
  const wait = formatCountdown(Math.max(1, (last ? view.endsAt : tomorrow) - now));
  return [view.attacksLeft > 0 ? `${view.attacksLeft} of ${DAILY_ATTACKS} attacks left.` : "No attacks left today.",
    last ? `The season ends in ${wait}.` : `Resets in ${wait}.`].map(together).join(" ");
};

/** What the last dial showed. An attack changes screens, so the next dial's needle starts from there. */
let last: { readonly season: number; readonly left: number } | null = null;

/** For the tests: the next dial starts on its own number. */
export const forgetDial = (): void => { last = null; };

export class WarDial {
  readonly element = el("button", "war-dial");
  private readonly needle = el("span", "war-dial__needle");
  private readonly number = el("span", "war-dial__number");
  private view: WarDialView | null = null;
  private shown: number | null = null;

  /** `now` is the event's clock, which keeps counting between two answers of the server. */
  constructor(private readonly now: () => number | undefined, bubble: "above" | "below" = "above") {
    const { element } = this;
    element.type = "button";
    element.hidden = true;
    for (const name of ["face", "needle", "plate"]) element.style.setProperty(`--dial-${name}`, part(name));
    const arm = el("span", "war-dial__arm");
    arm.append(this.needle);
    const plate = el("span", "war-dial__plate");
    plate.append(this.number);
    element.append(el("span", "war-dial__glass"), arm, plate);
    for (const child of element.children) child.setAttribute("aria-hidden", "true");
    element.addEventListener("click", () => {
      if (this.view) showWhy(element, dialWords(this.view, this.now() ?? this.view.now), bubble);
    });
  }

  /** Nothing once the season is over. Before it begins the dial rests on green, dark and with no number on it. */
  update(view: WarDialView): void {
    this.view = view;
    const { element } = this;
    const preparing = view.preparing === true;
    element.hidden = !preparing && view.now >= view.endsAt;
    element.dataset["state"] = preparing ? "waiting" : view.attacksLeft > 0 ? "ready" : "spent";
    if (preparing || element.hidden) {
      this.shown = null;
      this.number.textContent = "";
      this.turn(DAILY_ATTACKS);
      element.setAttribute("aria-label", `${DAILY_ATTACKS} attacks a day once the event begins`);
      return;
    }
    const left = view.attacksLeft;
    if (this.shown === left) return;
    const before = this.shown ?? (last?.season === view.startsAt ? last.left : left);
    if (before !== left && !prefersReducedMotion()) {
      element.classList.remove("war-dial--turning");
      this.turn(before);
      // Drawn there first, so the change below is a swing and not a jump.
      element.getBoundingClientRect();
      element.classList.add("war-dial--turning");
    }
    this.turn(left);
    this.shown = left;
    last = { season: view.startsAt, left };
    this.number.textContent = String(left);
    element.setAttribute("aria-label", `${left} of ${DAILY_ATTACKS} attacks left today`);
  }

  private turn(left: number): void {
    this.needle.style.transform = `rotate(${needleAngle(left)}deg)`;
  }
}
