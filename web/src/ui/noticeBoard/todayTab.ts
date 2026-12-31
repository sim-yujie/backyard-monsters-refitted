import type { EventReward } from "@/api/events";
import type { GameNotification } from "@/api/notifications";
import type { QuestPeriod, QuestSetView, QuestView, QuestsView } from "@/api/quests";
import { achievementLineText } from "@/game/achievements/unlockText";
import { shortAmount } from "@/game/events/eventsModel";
import { baiterOpener } from "@/game/baiter/baiterOpener";
import { fameStar } from "@/ui/fame/fameStar";
import { friendLineBaiter, friendLineTab, friendLineText, isFameLine } from "@/game/friends/friendText";
import { friendsOpener } from "@/game/friends/friendsView";
import { sentText } from "@/game/mail/mailbox";
import { starterChecklistFeed } from "@/game/noticeBoard/boardLinks";
import { CHECKLIST_TITLE } from "@/ui/events/starterChecklist";
import { canSwap, loginDays, progressText, questPicture, questTitle, utcDayOf } from "@/game/quests/questsModel";
import type { YardKind } from "@/game/yard/buildingCostData";
import { el } from "@/ui/dom";
import { gameIcon, type GameIconName } from "@/ui/gameIcon";
import { formatCountdown } from "@/ui/format";
import { resourceIcon } from "@/ui/resourceIcon";
import { AWAY_PREFIX, jobLineText } from "@/ui/yard/JobNotices";
import { artUrl } from "../../artUrl";
import { CLAIM_ALL, needsOwnButton } from "./claimAll";
import { registerBoardTab, type BoardContext, type BoardTab, type ClaimAllOffer, type PosterSpec } from "./contract";
import { alertIds, digestAlerts, digestLine, isAttackAlert } from "./alertDigest";
import {
  posterBody,
  posterButton,
  posterHead,
  posterIcon,
  posterPicture,
  progressBar,
  refusalLine,
  resourceChip,
  tick,
  timeChip,
} from "./poster";

/**
 * The board's Today tab (owner, 14 and 15 Dec 2026), in order (phones swipe
 * through them in this order): the daily Shiny claim (2, 2, 3, 3, 5, 5, 10);
 * today's daily quests with Claim and the one free Swap; the weekly quests
 * (3, the all-3 chest, the countdown to Monday); the Alerts (the old bell's
 * list: the last 20, unread dots, Mark all read). Under them, for new players, a
 * small "First steps 0/4" line that brings up the yard's checklist card.
 * Since 15 Dec 2026 the quests live only here: the Quests window and its
 * button are gone, and so is the bell (its count is on the board's button).
 * Pictures before words: coins for the days, the quest's own picture, a
 * painted icon on each alert.
 *
 * It takes over the daily login card's pop-up. "Korath unlocked" is no
 * poster (owner, 17 Dec 2026): its own pop-up shows after the board closes.
 */

/** The claim being sent, as `ctx.claiming()` names it. */
export const LOGIN_CLAIM = "login";
export const questClaimKey = (slot: number, period: QuestPeriod = "daily"): string => `${period}:${slot}`;
export const bonusClaimKey = (period: QuestPeriod): string => `bonus:${period}`;
export const BONUS_CLAIM = bonusClaimKey("daily");
export const swapClaimKey = (slot: number): string => `swap:${slot}`;

/** The last refusal a Today poster got, by claim key, until the next claim. */
const refusals = new Map<string, string>();

const claim = async (ctx: BoardContext, key: string, send: () => Promise<string | null>): Promise<void> => {
  refusals.delete(key);
  const refused = await send();
  if (refused) refusals.set(key, refused);
  ctx.changed();
};

/* ── 1. Daily Shiny ───────────────────────────────────────────────────── */

const claimPoster = (quests: QuestsView, day: string): PosterSpec => ({
  id: "claim",
  kind: "claim",
  title: "Daily Shiny",
  // The desktop board's middle column, over the daily quests (owner, 15 Dec 2026).
  newKey: quests.login.claimedToday ? null : `login:${day}`,
  build: (ctx) => {
    const body = posterBody();
    const { login } = quests;
    const days = el("ol", "nb-days");
    for (const one of loginDays(login)) {
      const state = one.state === "next" ? "later" : one.state;
      const coin = el("li", `nb-day nb-day--${state}${one.day === login.shiny.length ? " nb-day--last" : ""}`);
      coin.append(el("span", "nb-day__n", `Day ${one.day}`));
      const prize = el("span", "nb-day__prize");
      prize.append(resourceIcon("shiny", { decorative: true }), el("span", "nb-day__shiny", String(one.shiny)));
      coin.append(prize);
      if (one.state === "claimed") coin.append(el("span", "nb-day__tick", "✓"));
      coin.setAttribute("aria-label", `Day ${one.day}: ${one.shiny} Shiny${one.state === "claimed" ? ", claimed" : ""}`);
      days.append(coin);
    }
    // Today's day is the lit coin: no "Day 1 of 7" over it (window layout, rule 9).
    body.append(posterHead("Daily Shiny"), days);
    if (login.claimedToday) {
      const done = el("p", "nb-claim__done");
      done.append(tick(), el("span", "", "Come back tomorrow"));
      body.append(done);
    } else {
      const amount = login.shiny[login.day - 1] ?? 0;
      const sending = ctx.claiming() === LOGIN_CLAIM;
      const button = posterButton(
        sending ? "Claiming…" : `Claim ${amount}`,
        () => void claim(ctx, LOGIN_CLAIM, () => ctx.claimLogin()),
        "primary",
        resourceIcon("shiny", { decorative: true }),
      );
      button.classList.add("nb-btn--big", "nb-claim__button");
      button.disabled = ctx.claiming() !== null;
      body.append(button);
    }
    const refused = refusals.get(LOGIN_CLAIM);
    if (refused) body.append(refusalLine(refused));
    return body;
  },
});

/* ── 2. Daily and weekly quests ───────────────────────────────────────── */

/** A quest's reward as a chip: Shiny, a resource, or the gift icon with its count. */
const rewardChip = (rewards: readonly EventReward[]): HTMLElement => {
  const first = rewards[0];
  if (first?.kind === "shiny") return resourceChip("shiny", `+${first.amount}`);
  if (first?.kind === "resources") {
    const entry = Object.entries(first.amounts).find(([, amount]) => typeof amount === "number" && amount > 0);
    if (entry) return resourceChip(entry[0] as "r1", `+${shortAmount(entry[1] as number)}`);
  }
  const chip = el("span", "nb-res");
  chip.append(posterIcon("gift", 16));
  return chip;
};

/** The countdown chip's words: "5h 3m" until the quests turn over. */
export const resetWords = (seconds: number): string => (seconds > 0 ? formatCountdown(seconds) : "Soon");

/**
 * The clock chip with the time left until new quests (`at`, unix s). The
 * door's tick moves every one on the open board each second ({@link tickCountdowns}).
 */
const resetChip = (at: number, now: number, period: QuestPeriod): HTMLElement => {
  const chip = timeChip(resetWords(at - now));
  chip.classList.add("nb-quests__reset");
  const words = chip.lastElementChild as HTMLElement;
  words.dataset["nbEnds"] = String(at);
  chip.title = period === "daily" ? "New daily quests in" : "New weekly quests in";
  return chip;
};

/** Moves every quest countdown under `root` on to `now` (the door calls it each second while the board is open). */
export const tickCountdowns = (root: ParentNode, now: number): void => {
  for (const words of root.querySelectorAll<HTMLElement>("[data-nb-ends]")) {
    words.textContent = resetWords(Number(words.dataset["nbEnds"]) - now);
  }
};

/* ── A daily quest turned over: its Swap (owner, 15 Dec 2026) ─────────── */

/**
 * Tapping a daily quest in progress turns its card over (a 3D flip, ~300 ms;
 * at once when the device asks for less motion) to "Swap this quest?" with
 * Yes and No: Yes is the day's free swap, and the new quest turns to the
 * front; No, Escape or a tap anywhere else turns it back. With the day's swap
 * used the back says so and turns back by itself. Weekly quests do not turn.
 *
 * Which card is over is kept here, not on the card: the board draws its
 * posters again after every answer, and the card must stay where it was. The
 * door forgets it when the board closes ({@link resetTodayFlip}).
 */
interface QuestFlip {
  readonly slot: number;
  /** `offer`: Yes / No; `used`: the day's swap is gone; `swapping`: Yes was pressed, the answer is on its way. */
  readonly side: "offer" | "used" | "swapping";
}

/** How long "Swap used today" shows before the card turns back by itself. */
export const USED_BACK_MS = 2_000;

let flip: QuestFlip | null = null;
/** The card of the quest turned over, as last drawn. */
let flipRow: HTMLElement | null = null;
/** A slot whose new quest turns to the front at the next draw (after a swap). */
let turnToFront: number | null = null;
let usedTimer: ReturnType<typeof setTimeout> | null = null;
let stopOutside: (() => void) | null = null;

const forgetOutside = (): void => {
  stopOutside?.();
  stopOutside = null;
};

const clearUsedTimer = (): void => {
  if (usedTimer !== null) clearTimeout(usedTimer);
  usedTimer = null;
};

/** Forgets the card turned over (the board closed), and its timer and listener. */
export const resetTodayFlip = (): void => {
  flip = null;
  flipRow = null;
  turnToFront = null;
  clearUsedTimer();
  forgetOutside();
};

/** Shows `row`'s front or its back: the faces' classes, which one can be reached, where the focus goes. */
const showFace = (row: HTMLElement, over: boolean, focus: boolean): void => {
  const card = row.querySelector<HTMLElement>(".nb-quest__flip");
  const front = row.querySelector<HTMLElement>(".nb-quest__front");
  const back = row.querySelector<HTMLElement>(".nb-quest__back");
  if (!card || !front || !back) return;
  card.classList.toggle("nb-quest__flip--over", over);
  front.inert = over;
  back.inert = !over;
  front.setAttribute("aria-hidden", String(over));
  back.setAttribute("aria-hidden", String(!over));
  if (!focus) return;
  if (over) (back.querySelector<HTMLElement>("[data-swap-yes]") ?? back).focus({ preventScroll: true });
  else front.focus({ preventScroll: true });
};

/** Turns `row`'s card back to its front. */
const turnBack = (row: HTMLElement, focus = true): void => {
  flip = null;
  flipRow = null;
  clearUsedTimer();
  forgetOutside();
  showFace(row, false, focus && row.contains(document.activeElement));
};

/** Turns the card back when a tap lands anywhere but on it (the card as last drawn). */
const watchOutside = (): void => {
  forgetOutside();
  const outside = (event: Event): void => {
    const row = flipRow;
    if (!row?.isConnected) {
      forgetOutside();
      return;
    }
    if (event.target instanceof Node && row.contains(event.target)) return;
    if (flip && flip.side !== "swapping") turnBack(row, false);
  };
  document.addEventListener("pointerdown", outside, true);
  stopOutside = () => document.removeEventListener("pointerdown", outside, true);
};

/** Turns `row`'s card over to `side`. A tap anywhere else, or Escape, turns it back. */
const turnOver = (row: HTMLElement, slot: number, side: "offer" | "used"): void => {
  if (flipRow && flipRow !== row && flipRow.isConnected) turnBack(flipRow, false);
  flip = { slot, side };
  flipRow = row;
  showFace(row, true, true);
  watchOutside();
  clearUsedTimer();
  if (side === "used") {
    usedTimer = setTimeout(() => {
      usedTimer = null;
      if (flip?.slot === slot && flipRow?.isConnected) turnBack(flipRow);
    }, USED_BACK_MS);
  }
};

/** The back of a daily quest's card: "Swap this quest?" with Yes and No, or "Swap used today". */
const questBack = (ctx: BoardContext, quest: QuestView, title: string, swapsLeft: number): HTMLElement => {
  const back = el("div", "nb-quest__back");
  back.tabIndex = -1;
  if (!canSwap(quest, swapsLeft)) {
    back.classList.add("nb-quest__back--used");
    back.append(el("span", "nb-quest__ask", "Swap used today"), el("span", "nb-quest__later", "A new one tomorrow"));
    back.setAttribute("role", "status");
    return back;
  }
  const key = swapClaimKey(quest.slot);
  const swapping = ctx.claiming() === key;
  const ask = el("span", "nb-quest__ask", "Swap this quest?");
  const yes = posterButton(swapping ? "…" : "Yes", () => {
    const row = back.closest<HTMLElement>(".nb-quest");
    flip = { slot: quest.slot, side: "swapping" };
    clearUsedTimer();
    forgetOutside();
    refusals.delete(key);
    void ctx.swapQuest(quest.slot).then((refused) => {
      flip = null;
      if (refused) refusals.set(key, refused);
      else turnToFront = quest.slot;
      // Not drawn again (the board closed, or a test): the card turns back where it is.
      if (row?.isConnected) showFace(row, false, false);
      ctx.changed();
    });
  });
  yes.classList.add("nb-quest__yes");
  yes.dataset["swapYes"] = String(quest.slot);
  yes.setAttribute("aria-label", `Yes, swap ${title}`);
  yes.disabled = ctx.claiming() !== null;
  const no = posterButton("No", () => {
    const row = back.closest<HTMLElement>(".nb-quest");
    if (row) turnBack(row);
  }, "ghost");
  no.classList.add("nb-quest__no");
  no.dataset["swapNo"] = String(quest.slot);
  no.setAttribute("aria-label", `No, keep ${title}`);
  no.disabled = swapping;
  const buttons = el("span", "nb-quest__answer");
  buttons.append(yes, no);
  back.append(ask, buttons);
  back.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || flip?.side === "swapping") return;
    event.stopPropagation();
    const row = back.closest<HTMLElement>(".nb-quest");
    if (row) turnBack(row);
  });
  return back;
};

/**
 * One quest's card. In progress: its picture, name, bar and reward; a daily
 * one is a button that turns the card over to its Swap ({@link turnOver}).
 * Finished: a glowing border and "Tap to claim" for the bar, and the card is
 * the Claim. Claimed: a tick.
 */
const questRow = (ctx: BoardContext, period: QuestPeriod, quest: QuestView, swapsLeft: number): HTMLElement => {
  const state = quest.claimed ? "claimed" : quest.ready ? "ready" : "open";
  const row = el("li", `nb-quest nb-quest--${state}`);
  row.dataset["slot"] = String(quest.slot);
  const title = questTitle(quest);
  const turns = period === "daily" && state === "open";
  const claimKey = questClaimKey(quest.slot, period);
  const front = el(turns || state === "ready" ? "button" : "div", "nb-quest__front");
  const pic = el("span", "nb-quest__pic");
  pic.append(posterPicture(questPicture(quest), "nb-quest__img"));
  const words = el("span", "nb-quest__words");
  const progress = el("span", "nb-quest__progress");
  if (state === "ready") {
    progress.append(el("span", "nb-quest__tap", ctx.claiming() === claimKey ? "Claiming…" : "Tap to claim"));
  } else {
    progress.append(
      progressBar(Math.min(quest.have, quest.need), quest.need),
      el("span", "nb-quest__count", progressText(quest)),
    );
  }
  words.append(el("span", "nb-quest__name", title), progress);
  const reward = quest.claimed ? tick() : rewardChip(quest.rewards);
  reward.classList.add("nb-quest__reward");
  front.append(pic, words, reward);
  if (front instanceof HTMLButtonElement) {
    front.type = "button";
    front.disabled = state === "ready" && ctx.claiming() !== null;
  }
  if (state === "ready") {
    front.dataset["claim"] = claimKey;
    front.setAttribute("aria-label", `Claim: ${title}`);
    front.title = "Tap to claim";
    front.addEventListener("click", () => void claim(ctx, claimKey, () => ctx.claimQuest(period, quest.slot)));
  }
  if (!turns) {
    row.append(front);
    return row;
  }
  // A daily quest in progress: a card with its Swap on the back.
  const free = canSwap(quest, swapsLeft);
  front.dataset["swap"] = String(quest.slot);
  front.setAttribute("aria-label", `${title}, ${progressText(quest)}. ${free ? "Press to swap it" : "Swap used today"}`);
  front.title = free ? "Tap to swap this quest (1 free a day)" : "The day's free swap is used";
  front.addEventListener("click", () => turnOver(row, quest.slot, free ? "offer" : "used"));
  const card = el("div", "nb-quest__flip");
  card.append(front, questBack(ctx, quest, title, swapsLeft));
  row.append(card);
  const over = flip?.slot === quest.slot;
  // Drawn again while over: it stays over, and a tap elsewhere still turns it back.
  if (over) {
    flipRow = row;
    if (flip?.side !== "swapping" && stopOutside === null) watchOutside();
  }
  showFace(row, over || turnToFront === quest.slot, false);
  if (turnToFront === quest.slot) {
    // Swapped: drawn over, then turned to its new front once it is on the board.
    turnToFront = null;
    requestAnimationFrame(() => requestAnimationFrame(() => showFace(row, false, row.contains(document.activeElement))));
  } else if (over && flip?.side === "used" && usedTimer === null) {
    turnBack(row, false);
  }
  return row;
};

/** The quests poster's body: the rows, the all-done chest and the countdown. Daily and weekly alike. */
const questSetBody = (
  ctx: BoardContext,
  period: QuestPeriod,
  title: string,
  set: QuestSetView,
  resetsAt: number,
  swapsLeft: number,
): HTMLElement => {
  const body = posterBody();
  const done = set.quests.filter((quest) => quest.claimed || quest.have >= quest.need).length;
  const list = el("ul", "nb-quests");
  for (const quest of set.quests) list.append(questRow(ctx, period, quest, swapsLeft));
  const bonusKey = bonusClaimKey(period);
  const bonus = el("div", "nb-quests__bonus");
  bonus.dataset["bonus"] = period;
  bonus.append(
    posterPicture(artUrl("/assets/popups/loot.png"), "nb-quests__chest"),
    el("span", "nb-quests__bonus-words", `${done}/${set.quests.length}`),
  );
  bonus.title = `Finish all ${set.quests.length}: ${done} done`;
  if (set.bonus.claimed) {
    bonus.append(tick());
  } else if (set.bonus.ready) {
    const button = posterButton(
      ctx.claiming() === bonusKey ? "…" : `Claim ${set.bonus.shiny}`,
      () => void claim(ctx, bonusKey, () => ctx.claimBonus(period)),
      "primary",
      resourceIcon("shiny", { decorative: true }),
    );
    button.dataset["claim"] = bonusKey;
    button.disabled = ctx.claiming() !== null;
    bonus.append(button);
  } else {
    bonus.append(resourceChip("shiny", `+${set.bonus.shiny}`));
  }
  // How many are done is said once, at the chest, as each row says its own "0/3" (rule 9).
  body.append(posterHead(title), list);
  const mine = (key: string): boolean =>
    key === bonusKey || key.startsWith(`${period}:`) || (period === "daily" && key.startsWith("swap:"));
  for (const key of [...refusals.keys()].filter(mine)) body.append(refusalLine(refusals.get(key) ?? ""));
  const foot = el("div", "nb-quests__foot");
  foot.append(bonus, resetChip(resetsAt, ctx.now(), period));
  body.append(foot);
  return body;
};

/**
 * A quests poster's NEW key: the day (or the week) it shows, and what is
 * waiting for a Claim, so a quest finished later in the day makes the button
 * glow again (the Quests button's red number is gone, owner 15 Dec 2026).
 */
export const questsNewKey = (prefix: string, period: string, set: QuestSetView): string => {
  const ready = set.quests.filter((quest) => quest.ready && !quest.claimed).map((quest) => quest.slot);
  const bonus = set.bonus.ready && !set.bonus.claimed;
  if (ready.length === 0 && !bonus) return `${prefix}:${period}`;
  return `${prefix}:${period}:ready:${ready.join(".")}${bonus ? ":bonus" : ""}`;
};

const questsPoster = (quests: QuestsView, day: string): PosterSpec => ({
  id: "quests",
  kind: "quests",
  title: "Daily quests",
  newKey: questsNewKey("quests", day, quests.daily),
  build: (ctx) => questSetBody(ctx, "daily", "Daily quests", quests.daily, quests.nextDayAt, quests.daily.swapsLeft),
});

/** The week a weekly set belongs to: the UTC day it began (the Monday before the next). */
export const weekOf = (quests: QuestsView): string => utcDayOf(quests.nextWeekAt - 7 * 86_400);

const weeklyPoster = (quests: QuestsView): PosterSpec => ({
  id: "weekly",
  kind: "weekly",
  title: "Weekly quests",
  size: "tall",
  newKey: questsNewKey("weekly", weekOf(quests), quests.weekly),
  build: (ctx) => questSetBody(ctx, "weekly", "Weekly quests", quests.weekly, quests.nextWeekAt, 0),
});

/* ── 3. The starter checklist's line ─────────────────────────────────── */

/**
 * The new player's starter checklist lives on the yard only (owner, 15 Dec
 * 2026: "yard card only; the board shows a small 'First steps 0/4' line that
 * opens it"). The line sits under Today's posters; a tap closes the board
 * and brings up the yard's card (unfolded, glowing). NO reward on it.
 */
export const starterLine = (ctx: BoardContext): HTMLElement | null => {
  const feed = starterChecklistFeed();
  const steps = feed?.steps() ?? null;
  if (!feed || !steps) return null;
  const done = steps.filter((step) => step.done).length;
  const line = el("button", "nb-steps");
  line.type = "button";
  line.append(
    gameIcon("goals", { size: 24, decorative: true, className: "nb-steps__icon" }),
    el("span", "nb-steps__title", CHECKLIST_TITLE),
    el("span", "nb-steps__count", `${done}/${steps.length}`),
    el("span", "nb-steps__go"),
  );
  line.setAttribute("aria-label", `${CHECKLIST_TITLE}: ${done} of ${steps.length} done. Show the list on your yard`);
  line.title = `${CHECKLIST_TITLE}: show the list on your yard`;
  line.addEventListener("click", () => {
    ctx.close();
    feed.open();
  });
  return line;
};

/** How many rewards Today's Claim All would take: the login day, finished quests, all-done bonuses. */
export const todayReady = (quests: QuestsView): number =>
  (quests.login.claimedToday ? 0 : 1) +
  [quests.daily, quests.weekly].reduce(
    (sum, set) =>
      sum + set.quests.filter((quest) => quest.ready && !needsOwnButton(quest.rewards)).length + (set.bonus.ready ? 1 : 0),
    0,
  );

const todayClaimAll = (ctx: BoardContext): ClaimAllOffer | null =>
  ctx.quests && {
    ready: todayReady(ctx.quests),
    sending: ctx.claiming() === CLAIM_ALL,
    disabled: ctx.claiming() !== null,
    press: () => void ctx.claimAll(),
  };

/* ── 4. Alerts ────────────────────────────────────────────────────────── */

/**
 * Which yard's names an alert's buildings take: the Inferno's (the server
 * marks its rows; seen from the Inferno itself, its own rows), else the
 * surface's.
 */
const alertYardKind = (alert: GameNotification, here: Pick<BoardContext["mounts"]["store"], "kind" | "baseid"> | null): YardKind =>
  alert.inferno === true || (here?.kind === "inferno" && alert.baseid !== null && alert.baseid === (here.baseid ?? null))
    ? "inferno"
    : "main";

/** What an alert's row says, in plain words (its tooltip and screen reader line). */
export const alertText = (alert: GameNotification, yard: YardKind = alert.inferno === true ? "inferno" : "main"): string =>
  alert.kind === "achievement"
    ? achievementLineText(alert.jobs)
    : alert.kind === "friend"
      ? friendLineText(alert.jobs)
      : jobLineText(alert.kind, alert.jobs, yard);

/** The painted icon an alert's row leads with: an attack, a finished job, an achievement, a friend, a catch-up. */
const alertIcon = (alert: GameNotification): GameIconName => {
  if (isAttackAlert(alert)) return "swords";
  if (alert.kind === "achievement") return "goals";
  if (alert.kind === "friend") return "friends";
  if (alert.kind === "away") return "time";
  return "levelup";
};

/** At most this many rows (the server keeps the last 20 of 7 days). */
export const ALERT_ROWS = 20;

/**
 * Which yard an alert is about, when it is not the yard on screen: "Main yard"
 * seen from an outpost or the Inferno, "Inferno" (the server marks its rows),
 * or "Outpost". An achievement or a friend's doing is the account's, of no
 * yard: none.
 */
export const alertYard = (alert: GameNotification, here: string | null): string[] =>
  alert.kind === "achievement" || alert.kind === "friend" || alert.baseid === here
    ? []
    : [alert.baseid === null ? "Main yard" : alert.inferno === true ? "Inferno" : "Outpost"];

/** "While you were away: unlock finished: X" -> "Unlock finished: X". */
export const dropAway = (text: string): string =>
  text.startsWith(AWAY_PREFIX) ? capitalise(text.slice(AWAY_PREFIX.length)) : text;

const capitalise = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

const alertRow = (ctx: BoardContext, alert: GameNotification): HTMLElement => {
  const row = el("li", `nb-alert${alert.read ? "" : " nb-alert--unread"}`);
  row.dataset["id"] = String(alert.id);
  row.tabIndex = 0;
  const yard = alertYardKind(alert, ctx.mounts.store);
  // Every alert happened while the player was away and says when: no "While you were away:" before it (rule 9).
  const words = dropAway(alertText(alert, yard));
  // A building named in an alert about the yard on screen (the main yard, this outpost or the Inferno) is a
  // button that shows it, as the bell's list did.
  const here = ctx.mounts.store.baseid ?? null;
  const select =
    alert.baseid === here
      ? (buildingId: number): void => {
          ctx.close();
          ctx.mounts.scene.focusBuilding(buildingId);
        }
      : null;
  // A redraw keeps the row's place (the "+N" chip opens the rest of its pictures).
  const redraw = (): void => row.replaceWith(alertRow(ctx, alert));
  // An achievement or a friend's row is its words; any other a digest of headlines and pictures.
  const line = digestLine(alert, yard, select, redraw) ?? el("span", "", words);
  line.classList.add("nb-alert__text");
  const badge = el("span", "nb-alert__icon");
  badge.append(alert.kind === "friend" && isFameLine(alert.jobs) ? fameStar("nb-alert__fame") : posterIcon(alertIcon(alert), 24));
  if (!alert.read) badge.append(el("span", "nb-alert__dot"));
  const what = el("span", "nb-alert__what");
  const meta = el("span", "nb-alert__meta", [sentText(alert.at, ctx.now()), ...alertYard(alert, here)].join(" · "));
  what.append(line, meta);
  row.append(badge, what);
  row.title = words;
  row.setAttribute("aria-label", `${alert.read ? "" : "Unread: "}${words}`);
  const tab = alert.kind === "friend" ? friendLineTab(alert.jobs) : null;
  const baiter = alert.kind === "friend" ? friendLineBaiter(alert.jobs) : null;
  const read = (): void => {
    // A merged row stands for several alerts: all of them are read.
    if (!alert.read) {
      const ids = alertIds(alert);
      void ctx.alerts.markRead(ids.length === 1 && ids[0] !== undefined ? ids[0] : ids);
    }
    const openBaiter = baiter ? baiterOpener() : null;
    const openFriends = tab ? friendsOpener() : null;
    if (baiter && openBaiter) {
      ctx.close();
      openBaiter(baiter);
    } else if (tab && openFriends) {
      ctx.close();
      openFriends(tab);
    }
  };
  // A building's button selects it and, bubbling up, marks the row read too.
  row.addEventListener("click", read);
  row.addEventListener("keydown", (event) => {
    if (event.target !== row || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    read();
  });
  return row;
};

/**
 * The Alerts poster (owner, 15 Dec 2026: it replaces "While you were away"
 * and the bell): the last 20 alerts, newest first, an unread dot on each new
 * one, and Mark all read. A tap on a row marks it read; a friend's row opens
 * Friends (or the Baiter's tests), a building in a row shows it on the yard.
 * Never NEW itself: its unread count goes on the Today sign and the button.
 */
const alertsPoster = (): PosterSpec => ({
  id: "alerts",
  kind: "alerts",
  title: "Alerts",
  // The desktop board's whole first column, so it shows many rows (owner, 15 Dec 2026).
  size: "tall",
  newKey: null,
  build: (ctx) => {
    const body = posterBody("nb-alerts__body");
    const { list, failed } = ctx.alerts;
    // The new ones are the rows with a dot, and their count is on the Today sign: no "11 new" line.
    body.append(posterHead("Alerts"));
    if (list === null) {
      if (failed) {
        body.append(el("p", "nb-poster__line", "Your alerts could not load."));
        body.append(posterButton("Try again", () => void ctx.alerts.load(), "ghost"));
      } else {
        body.append(el("p", "nb-poster__line nb-alerts__loading", "Loading…"));
      }
      return body;
    }
    // Every attack of the last 14 days, with Replay and Revenge (owner, beta 13: they were in the mail).
    const attacks = posterButton("See all attacks", () => ctx.mounts.scene.openAttacks(), "ghost");
    attacks.classList.add("nb-alerts__attacks");
    if (list.length === 0) {
      const quiet = el("div", "nb-alerts__quiet");
      quiet.append(posterIcon("shield", 32), el("span", "", "All quiet in your yard"));
      body.append(quiet, attacks);
      return body;
    }
    const rows = el("ul", "nb-alerts");
    rows.setAttribute("aria-label", "Your alerts");
    // The same kind of alert on the same yard within an hour is one row (the server joins new ones already).
    const shown = digestAlerts(list.slice(0, ALERT_ROWS));
    rows.append(...shown.map((alert) => alertRow(ctx, alert)));
    // Over the list, so it is in sight however long the list is.
    const all = posterButton("Mark all read", () => void ctx.alerts.markRead("all"), "ghost");
    all.classList.add("nb-alerts__all");
    all.disabled = !list.some((alert) => !alert.read);
    const head = el("div", "nb-alerts__buttons");
    head.append(all, attacks);
    body.append(head, rows);
    return body;
  },
});

/* ── The tab ──────────────────────────────────────────────────────────── */

export const todayPosters = (ctx: BoardContext): PosterSpec[] => {
  const quests = ctx.quests;
  const posters: PosterSpec[] = [];
  const day = utcDayOf(ctx.now());
  // Phones swipe in this order. The desktop board places them (noticeBoard.css): the Alerts down the
  // first column, the Daily Shiny over the daily quests in the middle, the weekly quests down the third.
  if (quests) {
    posters.push(claimPoster(quests, day), questsPoster(quests, day));
    if (quests.weekly.quests.length > 0) posters.push(weeklyPoster(quests));
  }
  posters.push(alertsPoster());
  return posters;
};

export const todayTab: BoardTab = {
  id: "today",
  label: "Today",
  icon: "goals",
  posters: todayPosters,
  // The unread alerts count on the Today sign and the button, as they did on the bell.
  count: (ctx) => ctx.alerts.unread,
  strip: starterLine,
  claimAll: todayClaimAll,
  takesOver: ["loginCard"],
  emptyLine: "Loading today's posters…",
};

/** Forgets the refusals, for tests. */
export const resetTodayTab = (): void => refusals.clear();

export const registerTodayTab = (): void => registerBoardTab(todayTab);
