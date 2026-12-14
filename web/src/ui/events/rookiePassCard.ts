import type { RookiePassStatus } from "@/api/events";
import { el } from "@/ui/dom";
import { formatCountdown } from "@/ui/format";
import { gameIcon, gameIconUrl } from "@/ui/gameIcon";
import { eventsArt } from "./eventsArt";
import { passDaysOf, passTimeline } from "./passTimeline";
import { welcomeDaysText } from "./mr2WelcomeCard";

/**
 * The "Rookie Pass" card at the top of the Events page (owner, 14 Dec 2026,
 * server `services/events/rookiePass.ts`): a new player's 10 UTC days from
 * the day the tutorial ended, with 7 free -1 h building speed-ups, one a day.
 * Drawn like the Frontier Pass (`mr2WelcomeCard.ts`, the shared track
 * `passTimeline.ts`): the days left, the 10-day track with a stopwatch over
 * each day a coupon was claimed, the coupon row (how many are left of 7,
 * today's state), and a Claim button while one is ready. No pop-up: the
 * Events button's badge says a claim is ready.
 *
 * The card is gone once the 10 days are over or all 7 are claimed (the
 * server sends null). Today's claim closes at 00:00 UTC, which on day 1 may
 * be soon: while it is ready the card says how long is left.
 */

export const ROOKIE_TITLE = "Rookie Pass";

/** The claim key on the page (`button[data-claim]`, `EventsPanel.showFirstClaim`). */
export const ROOKIE_CLAIM_KEY = "rookie-pass";

export const ROOKIE_HELP = {
  lead: "Rookie Pass: 7 free building speed-ups in your first 10 days.",
  coupon: "-1h off a building's build or upgrade. Keep any you claim.",
  days: "1 a day, any 7 of the 10 days. Days end at 00:00 UTC.",
} as const;

/** "Ends in 3h 10m": how long today's claim stays open. */
export const rookieEndsText = (nextDayAt: number, now: number): string =>
  `Today's ends in ${formatCountdown(Math.max(1, nextDayAt - now))}`;

/** "Next in 5h 12m": when tomorrow's opens. */
export const rookieNextText = (nextDayAt: number, now: number): string =>
  nextDayAt > now ? `Next in ${formatCountdown(nextDayAt - now)}` : "Next one is ready";

const STOPWATCH = gameIconUrl("speedup", 48);

/** The card's options. */
export interface RookieCardOptions {
  /** A claim is on its way. */
  readonly claiming: boolean;
  /** Why the last claim failed. */
  readonly refusal: string | null;
  readonly onClaim: () => void;
}

/** The days the coupons were claimed, as stopwatches on the track. */
const timeline = (status: RookiePassStatus, now: number): HTMLElement =>
  passTimeline(status.startsAt, status.days, now, [
    {
      key: "coupon",
      src: STOPWATCH,
      words: "Speed-up claimed",
      days: passDaysOf(status.startsAt, status.claims, status.days),
      width: 18,
      height: 18,
    },
  ]);

const helpLine = (icon: HTMLElement, text: string): HTMLElement => {
  const line = el("li", "events-welcome__help-line");
  line.append(icon, el("span", "", text));
  return line;
};

/** The coupon row: the stopwatch, "-1h" and how many are left, and today's state. */
const couponRow = (status: RookiePassStatus, now: number): HTMLElement => {
  const row = el("li", "events-welcome__reward events-rookie__coupon");
  const state = status.ready ? "ready" : "today";
  row.classList.add(`events-welcome__reward--${state}`);
  row.dataset["state"] = state;
  const picture = gameIcon("speedup", { size: 32, decorative: true, className: "events-welcome__picture" });
  const words = el("div", "events-welcome__words");
  const figures = el("span", "events-welcome__figures");
  figures.append(
    el("span", "events-welcome__figure", "-1h"),
    el("span", "events-welcome__left", `${status.left}/${status.sets} left`),
  );
  words.append(el("span", "events-welcome__name", "Building speed-up"), figures);
  const chip = el("span", `events-welcome__state events-welcome__state--${state}`);
  if (status.ready) {
    const ends = el("span", "", rookieEndsText(status.nextDayAt, now));
    ends.dataset["rookieEnds"] = String(status.nextDayAt);
    chip.append(eventsArt("gift", 16, "events-welcome__state-mark"), ends);
  } else {
    const next = el("span", "", rookieNextText(status.nextDayAt, now));
    next.dataset["rookieNext"] = String(status.nextDayAt);
    chip.append(gameIcon("time", { size: 16, decorative: true, className: "events-welcome__state-mark" }), next);
  }
  row.append(picture, words, chip);
  return row;
};

/** The card. */
export const rookiePassCard = (status: RookiePassStatus, now: number, options: RookieCardOptions): HTMLElement => {
  const card = el("article", "events-card events-card--rookie");
  card.dataset["event"] = "rookie-pass";

  const head = el("div", "events-card__head events-welcome__head");
  const title = el("h3", "events-card__title", ROOKIE_TITLE);
  const days = el("p", "events-card__countdown events-welcome__days");
  days.append(gameIcon("time", { size: 24, decorative: true, className: "events-welcome__time" }));
  const daysText = el("span", "events-welcome__days-text", welcomeDaysText(status.endsAt, now));
  daysText.dataset["welcomeEnds"] = String(status.endsAt);
  days.append(daysText);

  const help = el("button", "btn btn--ghost events-welcome__help-button", "?");
  help.type = "button";
  help.setAttribute("aria-label", "What is the Rookie Pass?");
  help.setAttribute("aria-expanded", "false");
  help.title = "What is the Rookie Pass?";
  head.append(title, days, help);

  const note = el("div", "events-welcome__help");
  note.id = "events-rookie-help";
  note.hidden = true;
  help.setAttribute("aria-controls", note.id);
  const lines = el("ul", "events-welcome__help-lines");
  lines.append(
    helpLine(gameIcon("speedup", { size: 24, decorative: true }), ROOKIE_HELP.coupon),
    helpLine(gameIcon("time", { size: 24, decorative: true }), ROOKIE_HELP.days),
  );
  note.append(el("p", "events-welcome__help-lead", ROOKIE_HELP.lead), lines);
  help.addEventListener("click", () => {
    note.hidden = !note.hidden;
    help.setAttribute("aria-expanded", String(!note.hidden));
  });

  const rewards = el("ul", "events-welcome__rewards");
  rewards.append(couponRow(status, now));
  card.append(head, note, timeline(status, now), rewards);

  if (status.ready) {
    const claim = el("button", "btn btn--primary events-welcome__go events-claim events-rookie__claim");
    claim.type = "button";
    claim.dataset["claim"] = ROOKIE_CLAIM_KEY;
    claim.append(gameIcon("speedup", { size: 24, decorative: true }), el("span", "", "Claim -1h speed-up"));
    claim.setAttribute("aria-label", "Claim today's free -1 hour building speed-up");
    claim.disabled = options.claiming;
    if (options.claiming) claim.classList.add("events-claim--busy");
    claim.addEventListener("click", () => options.onClaim());
    card.append(claim);
  }
  if (options.refusal) {
    const refusal = el("p", "events-refusal", options.refusal);
    refusal.setAttribute("role", "alert");
    card.append(refusal);
  }
  return card;
};

/** Moves the card's countdowns on to `now` (the Events page's tick). */
export const tickRookieCard = (root: HTMLElement, now: number): void => {
  for (const line of root.querySelectorAll<HTMLElement>("[data-rookie-ends]")) {
    line.textContent = rookieEndsText(Number(line.dataset["rookieEnds"]), now);
  }
  for (const line of root.querySelectorAll<HTMLElement>("[data-rookie-next]")) {
    line.textContent = rookieNextText(Number(line.dataset["rookieNext"]), now);
  }
};
