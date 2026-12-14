import { el } from "@/ui/dom";
import { formatCountdown } from "@/ui/format";

/**
 * A daily pass's track of days (server `services/events/dailyPass.ts`), shared
 * by the Frontier Pass (`mr2WelcomeCard.ts`) and the Rookie Pass
 * (`rookiePassCard.ts`): the days as numbered dots on a track, the days gone
 * filled, today lit and bigger, the days left hollow; over each day a reward
 * was used, its picture. Numbers and pictures, no words (the words on hover
 * and for a screen reader). The days are daily resets (00:00 UTC) counted
 * from `startsAt`.
 */

const DAY = 86_400;

/** The UTC day number (days since 1970) `at` falls in; a new one at each daily reset. */
const utcDayNumber = (at: number): number => Math.floor(at / DAY);

/**
 * Which of the pass's `days` days `at` falls on, counted in daily resets: 1 on
 * the UTC day the pass started, 2 after the next 00:00 UTC, kept inside 1 to `days`.
 */
export const passDay = (startsAt: number, at: number, days: number): number =>
  Math.min(days, Math.max(1, utcDayNumber(at) - utcDayNumber(startsAt) + 1));

/** "Starts in 6h 12m", before a pass's first reset. */
export const passStartsText = (startsAt: number, now: number): string =>
  `Starts in ${formatCountdown(Math.max(1, startsAt - now))}`;

/** A reward's stamp over the days it was used. */
export interface PassStamp {
  readonly key: string;
  readonly src: string;
  /** "Wild camp takeover used". */
  readonly words: string;
  readonly days: ReadonlySet<number>;
  readonly width: number;
  readonly height: number;
}

/** A day mark's state: gone, today or still to come (`today` 0 before the pass starts). */
const markState = (day: number, today: number): "gone" | "today" | "left" =>
  day < today ? "gone" : day === today ? "today" : "left";

const MARK_STATES = ["gone", "today", "left"] as const;

/**
 * Brings a track's marks to `now` (the Events page's tick): the day that is
 * today lit, the days before it gone. Its own start and length are on it.
 */
export const paintPassTimeline = (timeline: HTMLElement, now: number): void => {
  const start = Number(timeline.dataset["welcomeStart"]);
  const days = Number(timeline.dataset["passDays"]) || 10;
  const today = now < start ? 0 : passDay(start, now, days);
  timeline.setAttribute("aria-label", today === 0 ? passStartsText(start, now) : `Day ${today} of ${days}`);
  for (const mark of timeline.querySelectorAll<HTMLElement>("[data-day]")) {
    const state = markState(Number(mark.dataset["day"]), today);
    for (const name of MARK_STATES) mark.classList.toggle(`events-welcome__mark--${name}`, name === state);
    if (state === "today") mark.setAttribute("aria-current", "date");
    else mark.removeAttribute("aria-current");
  }
};

/** The days a list of uses (unix seconds) fall on. */
export const passDaysOf = (startsAt: number, uses: readonly number[], days: number): Set<number> =>
  new Set(uses.map((at) => passDay(startsAt, at, days)));

/** The track: `days` marks, each with the stamps of the rewards used that day. */
export const passTimeline = (startsAt: number, days: number, now: number, stamps: readonly PassStamp[]): HTMLElement => {
  const list = el("ol", "events-welcome__timeline");
  list.dataset["welcomeStart"] = String(startsAt);
  list.dataset["passDays"] = String(days);
  for (let day = 1; day <= days; day++) {
    const mark = el("li", "events-welcome__mark");
    mark.dataset["day"] = String(day);
    const onDay = stamps.filter((stamp) => stamp.days.has(day));
    const slot = el("span", "events-welcome__mark-used");
    for (const stamp of onDay) {
      const image = el("img", "events-welcome__mark-picture");
      image.src = stamp.src;
      image.alt = "";
      image.decoding = "async";
      image.dataset["usedReward"] = stamp.key;
      image.width = stamp.width;
      image.height = stamp.height;
      slot.append(image);
    }
    const dot = el("span", "events-welcome__mark-dot", String(day));
    const words = [`Day ${day}`, onDay.map((stamp) => stamp.words).join(", ")].filter(Boolean).join(": ");
    mark.title = words;
    mark.setAttribute("aria-label", words);
    mark.append(slot, dot);
    list.append(mark);
  }
  // Nothing used yet: no empty stamp row over the dots.
  list.classList.toggle("events-welcome__timeline--unused", stamps.every((stamp) => stamp.days.size === 0));
  paintPassTimeline(list, now);
  return list;
};
