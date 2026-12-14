import type { Mr2WelcomeStatus } from "@/api/events";
import { FIRST_OPEN_ART } from "@/game/maproom/takeover";
import { STARTER_KIT_SUMMARIES } from "@/game/yard/starterKits";
import { gameIcon } from "@/ui/gameIcon";
import { eventsArt } from "./eventsArt";
import { el } from "@/ui/dom";
import { paintPassTimeline, passDay, passDaysOf, passStartsText, passTimeline } from "./passTimeline";

/**
 * The "Frontier Pass" card on the Events page (owner, 9 Nov 2026; 7 sets in
 * 10 days, owner 11 Nov): while the player's 10 days run, the days left, a
 * timeline of the 10 days (the days gone, today lit, the days left, and the
 * days a reward was used), the cheap wild takeover and the free Regular kit,
 * each with how many are left of 7 and today's state (Ready today, Used
 * today, back tomorrow, or All used), a Go to Map Room 2 button while one is
 * ready, and a "?" that opens a short note. Short words, pictures and numbers
 * (owner prefers little text).
 *
 * The server decides everything (`GET /bm/events` `mr2Welcome`). The card
 * stays all 10 days, rewards used or not (owner, 9 Nov: it left once both
 * were used); null only when the days are over, and then there is no card.
 * The days are daily resets (owner, 28 Nov 2026): a pass starts at the
 * next reset after joining (`startsAt`, 00:00 UTC; until then the card says
 * "Starts in 6h", the rewards wait and no day is lit), each reset starts
 * the next day, and the pass ends at `endsAt`, the reset after day 10. A pass
 * from before patch 9.1 keeps its old end rounded up to a reset, one day
 * later: the track still has 10 marks and its day 10 lasts two days (the
 * days left count both). A reward used today is back at the daily reset,
 * which the panel's tick shows without a new answer.
 */

const DAY = 86_400;

/** The pass's length in days (server `MR2_WELCOME_DAYS`). */
export const WELCOME_DAYS = 10;

/** How many of each reward the pass gives, one a day at most (server `MR2_WELCOME_SETS`). */
export const WELCOME_SETS = 7;

export const WELCOME_TITLE = "Frontier Pass";

/** The "?" note: one lead line, then one line per reward and one for the days. */
export const WELCOME_HELP = {
  lead: `Frontier Pass: ${WELCOME_SETS} sets over your first ${WELCOME_DAYS} days in Map Room 2.`,
  takeover: "Wild camp takeover: 10% of the resources. Paying Shiny does not use it.",
  kit: "Regular Starter Kit free, on any outpost. Builds over time, no worker.",
  days: `Starts at the next 00:00 UTC. 1 set a day, on any ${WELCOME_SETS} of the ${WELCOME_DAYS} days.`,
} as const;

/** The state words on a reward. */
export const WELCOME_STATE_TEXT = {
  soon: "Ready soon",
  ready: "Ready today",
  today: "Used today, back tomorrow",
  done: "All used",
} as const;

type RewardState = keyof typeof WELCOME_STATE_TEXT;

/** "8 days left", "1 day left", from the server's end and clock. */
export const welcomeDaysText = (endsAt: number, now: number): string => {
  const days = Math.max(1, Math.ceil((endsAt - now) / DAY));
  return days === 1 ? "1 day left" : `${days} days left`;
};

/** "Starts in 6h 12m", before the pass's first reset. */
export const welcomeStartsText = passStartsText;

/** "5/7 left". */
export const welcomeLeftText = (left: number, sets: number): string => `${left}/${sets} left`;

/**
 * Which of the 10 days `at` falls on, counted in daily resets: 1 on the UTC
 * day the pass started, 2 after the next 00:00 UTC, kept inside 1 to 10 (a
 * pass from before 9.1 has its extra day on day 10).
 */
export const welcomeDay = (startsAt: number, at: number): number => passDay(startsAt, at, WELCOME_DAYS);

const picture = (src: string, alt: string): HTMLImageElement => {
  const image = el("img", "events-welcome__picture");
  image.src = src;
  image.alt = alt;
  image.width = 44;
  image.height = 44;
  image.decoding = "async";
  return image;
};

const KIT_THUMBNAIL = STARTER_KIT_SUMMARIES.find((kit) => kit.id === 1)?.thumbnail ?? "";

const REWARD_STATES: readonly RewardState[] = ["soon", "ready", "today", "done"];

/** Puts `state`'s mark and words on a reward row. */
const paintRewardState = (row: HTMLElement, state: RewardState): void => {
  row.dataset["state"] = state;
  for (const name of REWARD_STATES) row.classList.toggle(`events-welcome__reward--${name}`, name === state);
  const chip = row.querySelector<HTMLElement>(".events-welcome__state");
  if (!chip) return;
  chip.className = `events-welcome__state events-welcome__state--${state}`;
  // A gift while ready, a clock until it starts or until tomorrow, the claimed tick once all are used.
  const mark =
    state === "ready"
      ? eventsArt("gift", 16, "events-welcome__state-mark")
      : state === "today" || state === "soon"
        ? gameIcon("time", { size: 16, decorative: true, className: "events-welcome__state-mark" })
        : eventsArt("tick", 16, "events-welcome__state-mark");
  chip.replaceChildren(mark, el("span", "", WELCOME_STATE_TEXT[state]));
};

/**
 * Brings a reward used today back at the daily reset (the panel's tick): a
 * row waiting on `data-back-at` turns Ready today once `now` reaches it.
 */
export const paintWelcomeReward = (row: HTMLElement, now: number): void => {
  const backAt = Number(row.dataset["backAt"]);
  if (!Number.isFinite(backAt) || now < backAt) return;
  delete row.dataset["backAt"];
  paintRewardState(row, "ready");
};

/** One reward row: its picture, its short name and figure, how many are left of 7, and today's state. */
const reward = (
  src: string,
  alt: string,
  name: string,
  figure: string,
  key: string,
  left: number,
  sets: number,
  usedToday: boolean,
  nextDayAt: number,
  now: number,
  startsAt: number,
): HTMLElement => {
  const row = el("li", "events-welcome__reward");
  row.dataset["reward"] = key;
  const words = el("div", "events-welcome__words");
  const figures = el("span", "events-welcome__figures");
  figures.append(el("span", "events-welcome__figure", figure), el("span", "events-welcome__left", welcomeLeftText(left, sets)));
  words.append(el("span", "events-welcome__name", name), figures);
  row.append(picture(src, alt), words, el("span", "events-welcome__state"));
  const state: RewardState = now < startsAt ? "soon" : left <= 0 ? "done" : usedToday ? "today" : "ready";
  paintRewardState(row, state);
  // Waiting for the first reset or for tomorrow's: Ready today when it comes.
  if (state === "soon" || state === "today") {
    row.dataset["backAt"] = String(state === "soon" ? startsAt : nextDayAt);
    paintWelcomeReward(row, now);
  }
  return row;
};

/**
 * Brings the timeline's marks to `now` (the panel's tick): the day that is
 * today lit, the days before it gone (`passTimeline.ts`).
 */
export const paintWelcomeTimeline = paintPassTimeline;

/**
 * The 10 days on the shared pass track (`passTimeline.ts`); over each day a
 * reward was used, its picture (one per reward a day, the takeover's tower
 * over the kit's yard in one narrow stamp centred on the dot).
 */
const timeline = (status: Mr2WelcomeStatus, now: number): HTMLElement =>
  passTimeline(status.startsAt, WELCOME_DAYS, now, [
    {
      key: "takeover",
      src: FIRST_OPEN_ART,
      words: "Wild camp takeover used",
      days: passDaysOf(status.startsAt, status.takeoverUses, WELCOME_DAYS),
      width: 16,
      height: 16,
    },
    {
      key: "kit",
      src: KIT_THUMBNAIL,
      words: "Regular Starter Kit used",
      days: passDaysOf(status.startsAt, status.kitUses, WELCOME_DAYS),
      width: 20,
      height: 12,
    },
  ]);

const helpLine = (icon: HTMLElement, text: string): HTMLElement => {
  const line = el("li", "events-welcome__help-line");
  line.append(icon, el("span", "", text));
  return line;
};

/**
 * The card. `onGo` opens Map Room 2. The "?" shows and hides the note in
 * place, so it works the same on a phone.
 */
export const mr2WelcomeCard = (status: Mr2WelcomeStatus, now: number, onGo: () => void): HTMLElement => {
  const card = el("article", "events-card events-card--mr2-welcome");
  card.dataset["event"] = "mr2-welcome";

  const head = el("div", "events-card__head events-welcome__head");
  const title = el("h3", "events-card__title", WELCOME_TITLE);
  const days = el("p", "events-card__countdown events-welcome__days");
  days.append(gameIcon("time", { size: 24, decorative: true, className: "events-welcome__time" }));
  const ahead = now < status.startsAt;
  const daysText = el(
    "span",
    "events-welcome__days-text",
    ahead ? welcomeStartsText(status.startsAt, now) : welcomeDaysText(status.endsAt, now),
  );
  // Before the first reset the line counts down to it; the page is read again when it comes.
  if (ahead) daysText.dataset["welcomeStarts"] = String(status.startsAt);
  else daysText.dataset["welcomeEnds"] = String(status.endsAt);
  days.append(daysText);

  const help = el("button", "btn btn--ghost events-welcome__help-button", "?");
  help.type = "button";
  help.setAttribute("aria-label", "What is the Frontier Pass?");
  help.setAttribute("aria-expanded", "false");
  help.title = "What is the Frontier Pass?";
  head.append(title, days, help);

  const note = el("div", "events-welcome__help");
  note.id = "events-welcome-help";
  note.hidden = true;
  help.setAttribute("aria-controls", note.id);
  const lines = el("ul", "events-welcome__help-lines");
  lines.append(
    helpLine(picture(FIRST_OPEN_ART, ""), WELCOME_HELP.takeover),
    helpLine(picture(KIT_THUMBNAIL, ""), WELCOME_HELP.kit),
    helpLine(gameIcon("time", { size: 24, decorative: true }), WELCOME_HELP.days),
  );
  note.append(el("p", "events-welcome__help-lead", WELCOME_HELP.lead), lines);
  help.addEventListener("click", () => {
    note.hidden = !note.hidden;
    help.setAttribute("aria-expanded", String(!note.hidden));
  });

  const sets = status.sets;
  const rewards = el("ul", "events-welcome__rewards");
  rewards.append(
    reward(FIRST_OPEN_ART, "An outpost", "Wild camp takeover", "10% price", "takeover", status.takeoverLeft, sets, status.takeoverToday, status.nextDayAt, now, status.startsAt),
    reward(KIT_THUMBNAIL, "The Regular Starter Kit", "Regular Starter Kit", "Free", "kit", status.kitLeft, sets, status.kitToday, status.nextDayAt, now, status.startsAt),
  );

  card.append(head, note, timeline(status, now), rewards);

  // Nothing ready today: nothing to do on Map Room 2 for the pass until tomorrow.
  if (status.takeover || status.kit) {
    const go = el("button", "btn btn--primary events-welcome__go", "Go to Map Room 2");
    go.type = "button";
    go.addEventListener("click", () => onGo());
    card.append(go);
  }
  return card;
};
